/**
 * Logger រួម (pino) សម្រាប់គ្រប់ module។
 *
 * គោលការណ៍៖
 * - **Production** → JSON មួយបន្ទាត់ក្នុងមួយ log (ងាយ ship ទៅ Loki/CloudWatch/ELK)
 * - **Development** (មិនមែន production) → pretty ដោយ `pino-pretty` បើមាន បើគ្មាន → JSON
 * - `LOG_LEVEL` គ្រប់គ្រង level (default `info`)។ ក្នុង test បិទស្ងាត់ (`silent`) តាមលំនាំដើម។
 *
 * ការឆ្លាក់ឈ្មោះវាលសម្ងាត់ (redact) ធ្វើនៅទីនេះតែម្តង ដើម្បីកុំឱ្យ token/password
 * លេចចូល log ពីកន្លែងណាមួយដែលភ្លេច។
 */
import pino from 'pino';
import { pushLogEntry } from '../services/logBufferService.js';

const isProduction = process.env.NODE_ENV === 'production';
// Node test runner កំណត់ NODE_TEST_CONTEXT — បិទ log ដើម្បីកុំឱ្យរំខាន test output
const isTestEnv = () => process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);

const resolveLevel = () => {
  const fromEnv = (process.env.LOG_LEVEL || '').trim().toLowerCase();
  if (fromEnv) return fromEnv;
  return isTestEnv() ? 'silent' : 'info';
};

const loadPrettyTransport = () => {
  if (isProduction || isTestEnv()) return undefined;
  if ((process.env.LOG_PRETTY || '').trim().toLowerCase() === 'false') return undefined;
  try {
    // pino-pretty ជា optional dependency — បើមិនបានដំឡើង ប្រើ JSON ធម្មតា
    import.meta.resolve('pino-pretty');
    return {
      target: 'pino-pretty',
      options: {
        colorize: true,
        translateTime: 'SYS:yyyy-mm-dd HH:MM:ss',
        ignore: 'pid,hostname,service',
        messageFormat: '{msg}',
        singleLine: true,
      },
    };
  } catch {
    return undefined;
  }
};

const baseLogger = pino({
  level: resolveLevel(),
  base: { service: 'nika-backend' },
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: [
      'password',
      '*.password',
      'token',
      '*.token',
      'authorization',
      'req.headers.authorization',
      'req.headers.cookie',
      'secret',
      '*.secret',
    ],
    censor: '[redacted]',
  },
  transport: loadPrettyTransport(),
});

/**
 * ជំនួយតូច៖ បើ `msg` មាន `{field}` ត្រូវនឹង key ក្នុង payload → ជំនួសតម្លៃពិត។
 * pino ខ្លួនឯងមិនធ្វើ interpolation ទេ ដូច្នេះបើមិនជំនួស `docker logs` នឹងឃើញ `{orderId}` ស្ងួត។
 * ធ្វើតែលើ `msg` — មិនប៉ះ field ដទៃ និងមិន throw ឡើយ។
 */
const interpolate = (payload, msg) => {
  if (typeof msg !== 'string' || !msg.includes('{')) return msg;
  if (!payload || typeof payload !== 'object') return msg;
  return msg.replace(/\{([A-Za-z_$][\w$]*)\}/g, (full, key) =>
    Object.prototype.hasOwnProperty.call(payload, key) && payload[key] !== undefined
      ? String(payload[key])
      : full
  );
};

const wrapLogger = (instance) =>
  new Proxy(instance, {
    get(target, prop) {
      if (['info', 'warn', 'error', 'debug', 'trace', 'fatal'].includes(prop)) {
        return (...args) => {
          const [first, second, ...rest] = args;
          if (typeof first === 'string') {
            const msg = interpolate(undefined, first);
            pushLogEntry({ level: prop, message: msg });
            return target[prop](msg, ...(second === undefined ? [] : [second, ...rest]));
          }
          const msg = interpolate(first, second);
          pushLogEntry({ level: prop, message: msg, meta: first });
          return target[prop](first, msg, ...rest);
        };
      }
      if (prop === 'child') return (bindings) => wrapLogger(target.child(bindings));
      const value = target[prop];
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });

/**
 * Logger ដែលបន្ថែម interpolation លើ pino។ ប្រើដូច pino ធម្មតា៖
 * `logger.info({ orderId }, 'បានបង្កើត {orderId}')`
 */
export const logger = wrapLogger(baseLogger);

/**
 * បង្កើត child logger ដែលមាន context ថេរ (ឧ. module name, channelId)។
 * @param {Record<string, unknown>} bindings
 */
export const createLogger = (bindings = {}) => logger.child(bindings);

/** ជំនួយសម្រាប់សរសេរ error ដោយរក្សា stack */
export const logError = (err, msg, meta = {}) => {
  logger.error({ ...meta, err }, msg);
};

export default logger;
