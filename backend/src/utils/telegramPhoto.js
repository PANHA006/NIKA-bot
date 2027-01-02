/**
 * ផ្ញើរូបភាព ឬ Document Buffer ទៅ Telegram Bot API ដោយប្រើ Node.js built-in fetch + FormData + Blob
 * ជៀសវាងបញ្ហា multipart/form-data stream hang របស់ telegraf/node-fetch លើ Node 26 / Vercel Serverless
 */
export const sendTelegramMediaBuffer = async ({
  method = 'sendPhoto',
  fieldName = 'photo',
  mimeType = 'image/png',
  botToken,
  chatId,
  buffer,
  filename = 'media.png',
  caption = '',
  parseMode = 'HTML',
  protectContent,
  replyMarkup,
  timeoutMs = 12000,
  fetchImpl = fetch,
}) => {
  if (!botToken) throw new Error('Missing botToken for sendTelegramMediaBuffer');
  if (!chatId) throw new Error('Missing chatId for sendTelegramMediaBuffer');
  if (!buffer) throw new Error('Missing buffer for sendTelegramMediaBuffer');

  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append(fieldName, new Blob([buffer], { type: mimeType }), filename);
  if (caption) form.append('caption', caption);
  if (parseMode) form.append('parse_mode', parseMode);
  if (typeof protectContent === 'boolean') {
    form.append('protect_content', String(protectContent));
  }
  if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));

  const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const desc = data?.description || `HTTP ${res.status}`;
    throw new Error(`Telegram ${method} failed: ${desc}`);
  }

  return data.result;
};

export const sendTelegramPhotoBuffer = (opts) =>
  sendTelegramMediaBuffer({
    ...opts,
    method: 'sendPhoto',
    fieldName: 'photo',
    mimeType: opts?.mimeType || 'image/png',
    filename: opts?.filename || 'khqr.png',
  });
