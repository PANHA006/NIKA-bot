import crypto from 'node:crypto';
import QRCode from 'qrcode';
import { logger } from '../utils/logger.js';

const DEFAULT_ABA_PAYWAY_URL = 'https://checkout.payway.com.kh';

/**
 * បំប្លែង Date ទៅជាទម្រង់ UTC YYYYMMDDHHmmss សម្រាប់ ABA PayWay req_time
 * @param {Date} [date]
 * @returns {string}
 */
export const formatPaywayReqTime = (date = new Date()) => {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
};

/**
 * បង្កើត HMAC-SHA512 Base64 Hash សម្រាប់ ABA PayWay
 * @param {string} b4hash
 * @param {string} apiKey
 * @returns {string}
 */
export const computePaywayHash = (b4hash, apiKey) =>
  crypto.createHmac('sha512', String(apiKey || '')).update(String(b4hash || '')).digest('base64');

/**
 * បំប្លែង orderId ទៅជា tran_id <= 20 តួអក្សរ (តម្រូវការរបស់ ABA PayWay)
 * @param {string} orderId
 * @returns {string}
 */
export const toPaywayTranId = (orderId) =>
  String(orderId || '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .slice(-20);

export const getAbaPaywayConfig = () => ({
  baseUrl: String(process.env.ABA_PAYWAY_BASE_URL || DEFAULT_ABA_PAYWAY_URL).replace(/\/+$/, ''),
  merchantId: String(process.env.ABA_PAYWAY_MERCHANT_ID || '').trim(),
  apiKey: String(process.env.ABA_PAYWAY_API_KEY || '').trim(),
  callbackUrl: String(process.env.ABA_PAYWAY_CALLBACK_URL || '').trim(),
});

/**
 * បង្កើត KHQR តាម ABA PayWay API (/api/payment-gateway/v1/payments/generate-qr)
 */
export const generateAbaKhqr = async ({
  tranId,
  amount,
  currency = 'USD',
  lifetimeMin = 15,
  config = getAbaPaywayConfig(),
} = {}) => {
  if (!config.merchantId || !config.apiKey) {
    logger.warn('ABA_PAYWAY_MERCHANT_ID or ABA_PAYWAY_API_KEY is not configured');
    return { success: false, error: 'ABA PayWay credentials not configured' };
  }

  const reqTime = formatPaywayReqTime();
  const formattedAmount = Number(amount).toFixed(2);
  const paymentOption = 'abapay_khqr';
  const purchaseType = 'purchase';
  const callbackEncoded = config.callbackUrl
    ? Buffer.from(config.callbackUrl, 'utf8').toString('base64')
    : '';
  const lifetime = String(lifetimeMin);
  const qrImageTemplate = 'template3_color';

  const b4hash =
    reqTime +
    config.merchantId +
    tranId +
    formattedAmount +
    '' + // items
    '' + // first_name
    '' + // last_name
    '' + // email
    '' + // phone
    purchaseType +
    paymentOption +
    callbackEncoded +
    '' + // return_deeplink
    currency +
    '' + // custom_fields
    '' + // return_params
    '' + // payout
    lifetime +
    qrImageTemplate;

  const hash = computePaywayHash(b4hash, config.apiKey);

  const response = await fetch(`${config.baseUrl}/api/payment-gateway/v1/payments/generate-qr`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      req_time: reqTime,
      merchant_id: config.merchantId,
      tran_id: tranId,
      amount: formattedAmount,
      currency,
      purchase_type: purchaseType,
      payment_option: paymentOption,
      ...(callbackEncoded ? { callback_url: callbackEncoded } : {}),
      lifetime: Number(lifetime),
      qr_image_template: qrImageTemplate,
      hash,
    }),
  });

  if (!response.ok) {
    const bodyText =
      typeof response.text === 'function' ? (await response.text().catch(() => '')).slice(0, 300) : '';
    logger.warn({ status: response.status, bodyText, tranId }, 'ABA PayWay generate-qr returned HTTP error');
    return { success: false, error: `ABA PayWay HTTP ${response.status}` };
  }

  const data = await response.json();
  const qrString = data?.qrString || data?.qr_string || null;
  let qrImage = data?.qrImage || data?.qr_image || null;

  if (!qrImage && qrString) {
    qrImage = await QRCode.toDataURL(qrString, { width: 380, margin: 1 });
  }

  if (!qrImage && !qrString) {
    logger.warn({ data, tranId }, 'ABA PayWay generate-qr did not return qrString/qrImage');
    return { success: false, error: data?.status?.message || 'Missing QR from ABA PayWay' };
  }

  return { success: true, qrString, qrImage, tranId };
};

/**
 * ផ្ទៀងផ្ទាត់ប្រតិបត្តិការតាម ABA PayWay Check Transaction API (/api/payment-gateway/v1/payments/check-transaction-2)
 */
export const checkAbaTransaction = async ({ tranId, config = getAbaPaywayConfig() } = {}) => {
  if (!config.merchantId || !config.apiKey) {
    logger.warn({ tranId }, 'ABA_PAYWAY_MERCHANT_ID or ABA_PAYWAY_API_KEY is not configured');
    return { success: false, paid: false };
  }

  const reqTime = formatPaywayReqTime();
  const b4hash = `${reqTime}${config.merchantId}${tranId}`;
  const hash = computePaywayHash(b4hash, config.apiKey);

  const response = await fetch(`${config.baseUrl}/api/payment-gateway/v1/payments/check-transaction-2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    signal: AbortSignal.timeout(8000),
    body: JSON.stringify({
      req_time: reqTime,
      merchant_id: config.merchantId,
      tran_id: tranId,
      hash,
    }),
  });

  if (!response.ok) {
    logger.warn({ status: response.status, tranId }, 'ABA PayWay check-transaction-2 returned HTTP error');
    return { success: false, paid: false, serviceUnavailable: response.status >= 500 };
  }

  const payload = await response.json();
  const statusCode = String(payload?.status?.code ?? '');
  const tx = payload?.data || {};
  const paymentStatus = String(tx?.payment_status || '').toUpperCase();
  const isApproved =
    statusCode === '00' &&
    (paymentStatus === 'APPROVED' || paymentStatus === 'COMPLETED' || Number(tx?.payment_status_code) === 0);

  return {
    success: true,
    paid: isApproved,
    amount: tx?.total_amount ?? tx?.payment_amount ?? tx?.amount ?? null,
    currency: tx?.payment_currency ?? tx?.currency ?? null,
    apv: tx?.apv ?? null,
    raw: payload,
  };
};
