/**
 * ឧបករណ៍បំលែង console.* → logger (ប្រើតែម្តងសម្រាប់ P2-3.5)។
 * បំលែងតែការហៅ `console.log|info|warn|error|debug(...)` ដែលជា **statement តែមួយ**។
 *
 * ច្បាប់សុវត្ថិភាព:
 * - បើមាន template literal ដែលមាន `${}` → បំលែងជា message ឥតភ្ជាប់ រួចដាក់អថេរជា field
 * - បើអាគុយម៉ង់ទី២ ជា Error (`err`, `error`) → បំលែងជា `{ err }`
 * - ដាក់ចំនួនបំលែង/បដិសេធត្រូវរាយការណ៍
 */
import fs from 'node:fs';
import path from 'node:path';

const LEVEL = { log: 'info', info: 'info', warn: 'warn', error: 'error', debug: 'debug' };

/** ទាញអថេរ `${x}` ចេញពី template → { msg, fields } */
function parseTemplate(raw) {
  const fields = [];
  const exprIds = new Set();
  let msg = '';
  let i = 0;
  let buffer = '';

  const flush = () => {
    if (buffer) {
      msg += buffer;
      buffer = '';
    }
  };

  while (i < raw.length) {
    if (raw[i] === '$' && raw[i + 1] === '{') {
      let depth = 0;
      let j = i + 1;
      for (; j < raw.length; j++) {
        if (raw[j] === '{') depth++;
        else if (raw[j] === '}') {
          depth--;
          if (depth === 0) break;
        }
      }
      const expr = raw.slice(i + 2, j).trim();
      flush();
      if (/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(expr)) {
        const key = expr.replace(/\./g, '_').replace(/^_+/, '');
        if (!fields.some((f) => f.key === key)) fields.push({ key, expr });
        msg += `{${key}}`;
      } else {
        const key = `v${exprIds.size + 1}`;
        exprIds.add(key);
        fields.push({ key, expr });
        msg += `{${key}}`;
      }
      i = j + 1;
      continue;
    }
    buffer += raw[i];
    i++;
  }
  flush();
  return { msg, fields };
}

/** បំបែកអាគុយម៉ង់កម្រិតកំពូលដោយក្បៀស */
function splitArgs(text) {
  const args = [];
  let depth = 0;
  let quote = null;
  let current = '';
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') {
        current += ch + (text[i + 1] ?? '');
        i++;
        continue;
      }
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      current += ch;
      continue;
    }
    if ('([{'.includes(ch)) depth++;
    if (')]}'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) {
      args.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) args.push(current);
  return args.map((a) => a.trim());
}

function transformCall(level, argsSource) {
  const args = splitArgs(argsSource);
  const extraFields = [];
  let errorArg = null;

  // អាគុយម៉ង់ទី២ (ឬទី១) ជា error object
  for (const a of args.slice(1)) {
    if (/^(err|error|e|apiErr|mediaError|msgError)$/.test(a)) {
      errorArg = a;
      break;
    }
    if (/^error\.message$/.test(a)) {
      errorArg = null;
      extraFields.push({ key: 'error', expr: 'error.message' });
      break;
    }
    if (/^err\.message$/.test(a)) {
      extraFields.push({ key: 'error', expr: 'err.message' });
      break;
    }
  }

  const first = args[0] ?? "''";
  let msg;
  let fields = [...extraFields];

  if (first.startsWith('`') && first.endsWith('`')) {
    const parsed = parseTemplate(first.slice(1, -1));
    msg = parsed.msg;
    fields = [...parsed.fields, ...fields];
  } else if (first.startsWith("'") || first.startsWith('"')) {
    msg = first.slice(1, -1);
  } else {
    // មិនអាចវិភាគដោយសុវត្ថិភាព
    return null;
  }

  // អាគុយម៉ង់បន្ថែមដែលមិនមែន error → field
  for (const a of args.slice(1)) {
    if (a === errorArg) continue;
    if (errorArg && /^(err|error)\.message$/.test(a)) continue;
    if (fields.some((f) => f.expr === a)) continue;
    if (/^[A-Za-z_$][\w$.]*$/.test(a)) {
      fields.push({ key: a.replace(/\./g, '_'), expr: a });
    } else {
      fields.push({ key: `extra${fields.length}`, expr: a });
    }
  }

  const payload = [];
  if (errorArg) payload.push(errorArg === 'err' ? 'err' : `err: ${errorArg}`);
  for (const f of fields) payload.push(f.key === f.expr ? f.key : `${f.key}: ${f.expr}`);

  const obj = payload.length ? `{ ${payload.join(', ')} }` : "''";
  const safeMsg = msg.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  return `logger.${LEVEL[level]}(${obj}, '${safeMsg}')`;
}

const REPORT = { converted: 0, skipped: [] };

function processFile(file) {
  const src = fs.readFileSync(file, 'utf8');
  let out = src;
  let changed = false;

  const re = /console\.(log|info|warn|error|debug)\(/g;
  let match;
  const edits = [];

  while ((match = re.exec(src)) !== null) {
    const start = match.index;
    const level = match[1];
    let depth = 0;
    let i = match.index + match[0].length - 1; // នៅលើ '('
    let quote = null;
    for (; i < src.length; i++) {
      const ch = src[i];
      if (quote) {
        if (ch === '\\') {
          i++;
          continue;
        }
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'" || ch === '`') {
        quote = ch;
        continue;
      }
      if (ch === '(') depth++;
      if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
    }
    const end = i + 1;
    const argsSource = src.slice(match.index + match[0].length, i);
    const replacement = transformCall(level, argsSource);
    if (!replacement) {
      REPORT.skipped.push(`${path.basename(file)}:${src.slice(0, start).split('\n').length}`);
      continue;
    }
    edits.push({ start, end, replacement });
  }

  if (!edits.length) return;

  // អនុវត្តពីចុងទៅដើម ដើម្បីកុំឱ្យ offset រំកិល
  for (const e of edits.reverse()) {
    out = out.slice(0, e.start) + e.replacement + out.slice(e.end);
    changed = true;
    REPORT.converted++;
  }

  if (changed && !/from '.*utils\/logger\.js'/.test(out)) {
    out = addImport(out, file);
  }
  fs.writeFileSync(file, out, 'utf8');
}

function addImport(code, file) {
  const rel = path.relative(path.dirname(file), path.resolve('src/utils/logger.js')).replace(/\\/g, '/');
  const importPath = rel.startsWith('.') ? rel : `./${rel}`;
  const line = `import { logger } from '${importPath}';\n`;
  // បន្ថែមក្រោយ import block ចុងក្រោយ ឬក្រោយ header comment
  const importRegex = /^import .*;$/gm;
  let lastIndex = -1;
  let m;
  while ((m = importRegex.exec(code)) !== null) {
    lastIndex = m.index + m[0].length;
  }
  if (lastIndex >= 0) {
    return `${code.slice(0, lastIndex)}\n${line}${code.slice(lastIndex).replace(/^(\r?\n)+/, '$1$1')}`;
  }
  return line + code;
}

const files = process.argv.slice(2);
for (const f of files) processFile(f);
console.log(JSON.stringify(REPORT, null, 1));
