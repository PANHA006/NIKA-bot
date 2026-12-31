import { prisma } from '../database/prisma.js';
import { logger } from '../utils/logger.js';

export const DEFAULT_SUPPORT_USERNAME = 'users_your_baby';
export const DEFAULT_SERVICE_HOURS = '8:00 AM - 10:00 PM រៀងរាល់ថ្ងៃ';
export const DEFAULT_GATEWAY_ACCOUNT_ID = 'lorn_davit@bkrt';
export const DEFAULT_GATEWAY_MERCHANT_NAME = 'LuyRiel Merchant';
export const DEFAULT_GATEWAY_STORE_LABEL = 'NIKA Telegram Bot';

export const SUPPORT_USERNAME_KEY = 'SUPPORT_ADMIN_USERNAME';
export const SUPPORT_HOURS_KEY = 'SUPPORT_SERVICE_HOURS';
export const GATEWAY_ACCOUNT_ID_KEY = 'GATEWAY_ACCOUNT_ID';
export const GATEWAY_MERCHANT_NAME_KEY = 'GATEWAY_MERCHANT_NAME';
export const GATEWAY_STORE_LABEL_KEY = 'GATEWAY_STORE_LABEL';
export const PAYMENT_MAINTENANCE_KEY = 'PAYMENT_MAINTENANCE_ENABLED';

const TELEGRAM_USERNAME_RE = /^[a-zA-Z0-9_]{3,32}$/;

const cachedSettings = {
  supportUsername: null,
  serviceHours: null,
  gatewayAccountId: null,
  gatewayMerchantName: null,
  gatewayStoreLabel: null,
  paymentMaintenanceEnabled: null,
};

export const normalizeTelegramUsername = (raw) =>
  String(raw || '')
    .trim()
    .replace(/^@+/, '');

export const getSupportSettingsSync = () => {
  const rawUsername =
    cachedSettings.supportUsername ||
    process.env.SUPPORT_ADMIN_USERNAME?.trim() ||
    DEFAULT_SUPPORT_USERNAME;
  const username = normalizeTelegramUsername(rawUsername) || DEFAULT_SUPPORT_USERNAME;
  const serviceHours = cachedSettings.serviceHours || DEFAULT_SERVICE_HOURS;

  return {
    username,
    url: `https://t.me/${username}`,
    serviceHours,
  };
};

export const getGatewaySettingsSync = () => ({
  accountId:
    cachedSettings.gatewayAccountId ||
    process.env.GATEWAY_ACCOUNT_ID?.trim() ||
    DEFAULT_GATEWAY_ACCOUNT_ID,
  merchantName:
    cachedSettings.gatewayMerchantName ||
    process.env.GATEWAY_MERCHANT_NAME?.trim() ||
    DEFAULT_GATEWAY_MERCHANT_NAME,
  storeLabel:
    cachedSettings.gatewayStoreLabel ||
    process.env.GATEWAY_STORE_LABEL?.trim() ||
    DEFAULT_GATEWAY_STORE_LABEL,
});

export const getPaymentMaintenanceSettingsSync = () => {
  const enabled =
    cachedSettings.paymentMaintenanceEnabled !== null
      ? Boolean(cachedSettings.paymentMaintenanceEnabled)
      : String(process.env.PAYMENT_MAINTENANCE_ENABLED || '').trim().toLowerCase() === 'true';
  return { enabled };
};

export const resetSupportSettingsCache = () => {
  cachedSettings.supportUsername = null;
  cachedSettings.serviceHours = null;
  cachedSettings.gatewayAccountId = null;
  cachedSettings.gatewayMerchantName = null;
  cachedSettings.gatewayStoreLabel = null;
  cachedSettings.paymentMaintenanceEnabled = null;
};

export const loadSupportSettingsFromDb = async (db = prisma) => {
  try {
    if (typeof db.appSetting?.findMany !== 'function') return getSupportSettingsSync();
    const rows = await db.appSetting.findMany({
      where: {
        key: {
          in: [
            SUPPORT_USERNAME_KEY,
            SUPPORT_HOURS_KEY,
            GATEWAY_ACCOUNT_ID_KEY,
            GATEWAY_MERCHANT_NAME_KEY,
            GATEWAY_STORE_LABEL_KEY,
            PAYMENT_MAINTENANCE_KEY,
          ],
        },
      },
    });
    for (const row of rows || []) {
      if (row.key === SUPPORT_USERNAME_KEY && row.value) {
        cachedSettings.supportUsername = normalizeTelegramUsername(row.value);
      }
      if (row.key === SUPPORT_HOURS_KEY && row.value) {
        cachedSettings.serviceHours = String(row.value).trim();
      }
      if (row.key === GATEWAY_ACCOUNT_ID_KEY && row.value) {
        cachedSettings.gatewayAccountId = String(row.value).trim();
      }
      if (row.key === GATEWAY_MERCHANT_NAME_KEY && row.value) {
        cachedSettings.gatewayMerchantName = String(row.value).trim();
      }
      if (row.key === GATEWAY_STORE_LABEL_KEY && row.value) {
        cachedSettings.gatewayStoreLabel = String(row.value).trim();
      }
      if (row.key === PAYMENT_MAINTENANCE_KEY && row.value !== undefined) {
        cachedSettings.paymentMaintenanceEnabled = String(row.value).trim().toLowerCase() === 'true';
      }
    }
  } catch (error) {
    logger.warn({ error: error.message }, 'Could not load support settings from database:');
  }
  return getSupportSettingsSync();
};

export const updateSupportSettings = async (
  { supportUsername, serviceHours },
  db = prisma
) => {
  const cleanUsername = normalizeTelegramUsername(supportUsername);
  if (!TELEGRAM_USERNAME_RE.test(cleanUsername)) {
    const err = new Error('Telegram Admin Username ត្រូវតែមាន ៣-៣២ តួអក្សរ (a-z, 0-9, _)');
    err.status = 400;
    throw err;
  }

  const cleanHours = String(serviceHours || '').trim();
  if (!cleanHours) {
    const err = new Error('សូមបញ្ចូលម៉ោងបម្រើសេវាកម្ម');
    err.status = 400;
    throw err;
  }

  await Promise.all([
    db.appSetting.upsert({
      where: { key: SUPPORT_USERNAME_KEY },
      update: { value: cleanUsername },
      create: { key: SUPPORT_USERNAME_KEY, value: cleanUsername },
    }),
    db.appSetting.upsert({
      where: { key: SUPPORT_HOURS_KEY },
      update: { value: cleanHours },
      create: { key: SUPPORT_HOURS_KEY, value: cleanHours },
    }),
  ]);

  cachedSettings.supportUsername = cleanUsername;
  cachedSettings.serviceHours = cleanHours;

  return getSupportSettingsSync();
};

export const updateGatewaySettings = async (
  { gatewayAccountId, gatewayMerchantName, gatewayStoreLabel },
  db = prisma
) => {
  const cleanAccountId = String(gatewayAccountId || '').trim();
  const cleanMerchantName = String(gatewayMerchantName || '').trim();
  const cleanStoreLabel = String(gatewayStoreLabel || '').trim() || DEFAULT_GATEWAY_STORE_LABEL;

  if (!cleanAccountId || !cleanAccountId.includes('@')) {
    const err = new Error('Bakong Account ID មិនត្រឹមត្រូវទេ (ឧ. your_name@bkrt)');
    err.status = 400;
    throw err;
  }
  if (!cleanMerchantName) {
    const err = new Error('សូមបញ្ចូលឈ្មោះគណនី KHQR (Merchant Name)');
    err.status = 400;
    throw err;
  }

  await Promise.all([
    db.appSetting.upsert({
      where: { key: GATEWAY_ACCOUNT_ID_KEY },
      update: { value: cleanAccountId },
      create: { key: GATEWAY_ACCOUNT_ID_KEY, value: cleanAccountId },
    }),
    db.appSetting.upsert({
      where: { key: GATEWAY_MERCHANT_NAME_KEY },
      update: { value: cleanMerchantName },
      create: { key: GATEWAY_MERCHANT_NAME_KEY, value: cleanMerchantName },
    }),
    db.appSetting.upsert({
      where: { key: GATEWAY_STORE_LABEL_KEY },
      update: { value: cleanStoreLabel },
      create: { key: GATEWAY_STORE_LABEL_KEY, value: cleanStoreLabel },
    }),
  ]);

  cachedSettings.gatewayAccountId = cleanAccountId;
  cachedSettings.gatewayMerchantName = cleanMerchantName;
  cachedSettings.gatewayStoreLabel = cleanStoreLabel;

  return getGatewaySettingsSync();
};

export const updatePaymentMaintenanceSettings = async (
  { paymentMaintenanceEnabled },
  db = prisma
) => {
  const enabled = Boolean(paymentMaintenanceEnabled);
  await db.appSetting.upsert({
    where: { key: PAYMENT_MAINTENANCE_KEY },
    update: { value: enabled ? 'true' : 'false' },
    create: { key: PAYMENT_MAINTENANCE_KEY, value: enabled ? 'true' : 'false' },
  });

  cachedSettings.paymentMaintenanceEnabled = enabled;
  return getPaymentMaintenanceSettingsSync();
};
