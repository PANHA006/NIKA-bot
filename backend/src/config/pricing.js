export const BASE_PRICES = Object.freeze({
  MONTHLY: 4,
  LIFETIME: 15,
});

export const formatUsdShort = (amount) => {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '$0';
  return Number.isInteger(num) ? `$${num}` : `$${num.toFixed(2)}`;
};

export const formatUsdFull = (amount) => {
  const num = Number(amount);
  return Number.isFinite(num) ? `$${num.toFixed(2)}` : '$0.00';
};
