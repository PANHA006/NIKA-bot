/**
 * ផ្ញើរូបភាព PNG Buffer ទៅ Telegram Bot API ដោយប្រើ Node.js built-in fetch + FormData + Blob
 * ជៀសវាងបញ្ហា multipart/form-data stream hang របស់ telegraf/node-fetch លើ Node 26 / Vercel Serverless
 */
export const sendTelegramPhotoBuffer = async ({
  botToken,
  chatId,
  buffer,
  filename = 'khqr.png',
  caption = '',
  parseMode = 'HTML',
  replyMarkup,
  timeoutMs = 10000,
  fetchImpl = fetch,
}) => {
  if (!botToken) throw new Error('Missing botToken for sendTelegramPhotoBuffer');
  if (!chatId) throw new Error('Missing chatId for sendTelegramPhotoBuffer');
  if (!buffer) throw new Error('Missing buffer for sendTelegramPhotoBuffer');

  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('photo', new Blob([buffer], { type: 'image/png' }), filename);
  if (caption) form.append('caption', caption);
  if (parseMode) form.append('parse_mode', parseMode);
  if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));

  const res = await fetchImpl(`https://api.telegram.org/bot${botToken}/sendPhoto`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(timeoutMs),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data?.ok) {
    const desc = data?.description || `HTTP ${res.status}`;
    throw new Error(`Telegram sendPhoto failed: ${desc}`);
  }

  return data.result;
};
