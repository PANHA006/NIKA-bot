/**
 * Pure HTML escaping & text masking rules (no external dependencies).
 */

export const escapeHtml = (value) => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
};

/**
 * លាក់តួអក្សរខ្លះដើម្បីរក្សាឯកជនភាព (ឧ. Ni***, us***, 721***67)
 */
export const maskText = (value, visibleStart = 2, visibleEnd = 0) => {
  const str = String(value ?? '').trim();
  if (!str) return '***';
  if (str.length <= visibleStart + visibleEnd) {
    return `${str.slice(0, 1)}***`;
  }
  const start = str.slice(0, visibleStart);
  const end = visibleEnd > 0 ? str.slice(-visibleEnd) : '';
  return `${start}***${end}`;
};
