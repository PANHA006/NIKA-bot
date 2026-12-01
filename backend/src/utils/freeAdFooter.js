const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const DEFAULT_FOOTER_TEXT =
  '💎 ចង់មើលវីដេអូពេញគ្មានការរំខាន? ជាវ VIP ត្រឹម $1/ខែ ឬ $5/មួយជីវិត (/buy_channel)';

/**
 * បង្កើត HTML Footer សម្រាប់ Free Users (F20)
 * @returns {string|null}
 */
export const getFreeAdFooterHtml = () => {
  if (String(process.env.FREE_AD_FOOTER_ENABLED ?? 'true').toLowerCase() === 'false') {
    return null;
  }

  const text = (process.env.FREE_AD_FOOTER_TEXT || DEFAULT_FOOTER_TEXT).trim();
  if (!text) return null;

  const url = (process.env.FREE_AD_FOOTER_URL || '').trim();
  const safeText = escapeHtml(text);
  const linkPart = url ? ` — <a href="${escapeHtml(url)}">មើលបន្ថែម</a>` : '';

  return `<blockquote>📢 ${safeText}${linkPart}</blockquote>`;
};

/**
 * ភ្ជាប់ Sponsored Footer នៅខាងក្រោមសារសម្រាប់តែ Free Users ប៉ុណ្ណោះ
 * @param {string} content
 * @param {{ isVip?: boolean }} [options]
 * @returns {string}
 */
export const appendFreeAdFooter = (content, { isVip = false } = {}) => {
  if (isVip) return content;
  const footer = getFreeAdFooterHtml();
  if (!footer) return content;
  return `${content}\n\n${footer}`;
};
