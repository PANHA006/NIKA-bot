import { prisma } from '../database/prisma.js';

const GATEWAY_BASE_URL = process.env.PAYMENT_GATEWAY_URL || 'https://lorndavid.online';
const GATEWAY_ACCOUNT_ID = process.env.GATEWAY_ACCOUNT_ID || 'lorn_davit@bkrt';
const GATEWAY_MERCHANT_NAME = process.env.GATEWAY_MERCHANT_NAME || 'LuyRiel Merchant';
const GATEWAY_STORE_LABEL = process.env.GATEWAY_STORE_LABEL || 'NIKA Telegram Bot';

/**
 * បង្កើតវិក្កយបត្របង់ប្រាក់ និងទាញយក KHQR ពី Gateway API (lorndavid.online)
 * Endpoint: POST /api/v1/khqr/generate
 * @param {object} params - { userId, planType, amount }
 * @returns {Promise<{ success: boolean, payment: object, qrImage: string, qrString: string, deeplink?: string, md5?: string, error?: string }>}
 */
export const createPaymentInvoice = async ({ userId, planType, amount }) => {
  try {
    const timestamp = Date.now();
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    const orderId = `INV-${timestamp}-${randomSuffix}`;
    const planName = planType === 'LIFETIME' ? 'VIP Lifetime ($5)' : 'VIP Monthly ($1)';

    // ១. កត់ត្រាព័ត៌មានបង់ប្រាក់ដំបូងក្នុង Database (Status: PENDING)
    const payment = await prisma.payment.create({
      data: {
        orderId,
        userId,
        amount,
        currency: 'USD',
        planType,
        status: 'PENDING',
      },
    });

    let qrImage = null;
    let qrString = null;
    let md5 = null;
    let deeplink = null;

    // ២. ហៅ Payment Gateway API ផ្លូវការ (/api/v1/khqr/generate)
    try {
      console.log(`🔄 កំពុងបង្កើត KHQR តាមរយៈ Gateway API (${orderId}, $${amount})...`);
      const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/khqr/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          accountId: GATEWAY_ACCOUNT_ID,
          merchantName: GATEWAY_MERCHANT_NAME,
          amount: parseFloat(amount),
          currency: 'USD',
          billNumber: orderId,
          storeLabel: GATEWAY_STORE_LABEL,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        md5 = data.md5;
        qrImage = data.qrImage || data.qrDataUrl;
        qrString = data.qrString || data.qr;
        deeplink = data.deeplink;
        console.log(`✅ Gateway KHQR បង្កើតជោគជ័យ! MD5: ${md5}, Deeplink: ${deeplink ? 'មាន' : 'គ្មាន'}`);
      } else {
        console.warn(`⚠️ Gateway API returned HTTP ${response.status}`);
      }
    } catch (apiErr) {
      console.warn('⚠️ មិនអាចតភ្ជាប់ Gateway API ដោយផ្ទាល់បានទេ:', apiErr.message);
    }

    // ក្នុងករណី API ជួបបញ្ហាជាយថាហេតុ (Fallback QR)
    if (!qrImage) {
      const fallbackPayload = `KHQR:LORNDAVID:ORDER:${orderId}:AMOUNT:${amount.toFixed(2)}:USD`;
      qrString = fallbackPayload;
      qrImage = `https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=${encodeURIComponent(fallbackPayload)}`;
    }

    // ធ្វើបច្ចុប្បន្នភាពទិន្នន័យ MD5 និង QR ក្នុង Database
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        qrString,
        qrImage: qrImage?.startsWith('data:image') ? 'BASE64_IMAGE' : qrImage, // កុំ save Base64 វែងពេកចូល DB
        transactionRef: md5 || `TXN-${orderId}`,
      },
    });

    return {
      success: true,
      payment: updatedPayment,
      orderId,
      amount,
      planType,
      qrImage,
      qrString,
      md5,
      deeplink,
    };
  } catch (error) {
    console.error('❌ Error creating payment invoice:', error);
    return { success: false, error: error.message };
  }
};

/**
 * ពិនិត្យមើលស្ថានភាពការទូទាត់ប្រាក់ពី Gateway API (Poll Settlement State)
 * Endpoint: GET /api/v1/check/:md5
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, paid: boolean, status: string, transactionRef?: string, payment?: object, error?: string }>}
 */
export const checkGatewayPaymentStatus = async (orderId) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { orderId },
      include: { user: true },
    });

    if (!payment) {
      return { success: false, paid: false, status: 'NOT_FOUND' };
    }

    if (payment.status === 'SUCCESS') {
      return { success: true, paid: true, status: 'SUCCESS', payment };
    }

    let isPaid = false;
    const md5 = payment.transactionRef;

    // ហៅពិនិត្យលើ Gateway API ផ្លូវការ (/api/v1/check/:md5)
    if (md5 && !md5.startsWith('TXN-')) {
      try {
        console.log(`🔍 កំពុងផ្ទៀងផ្ទាត់លើ NBC Ledger តាមរយៈ Gateway (/api/v1/check/${md5})...`);
        const response = await fetch(`${GATEWAY_BASE_URL}/api/v1/check/${md5}`);
        
        if (response.ok) {
          const status = await response.json();
          // responseCode === 0 មានន័យថា Settlement & verified on NBC ledger
          if (status.responseCode === 0) {
            isPaid = true;
            console.log(`🎉 ការទូទាត់ត្រូវបានផ្ទៀងផ្ទាត់ជោគជ័យលើ NBC Ledger! MD5: ${md5}`);
          } else {
            console.log(`⏳ ស្ថានភាពបង់ប្រាក់៖ ${status.responseMessage || 'រង់ចាំផ្ទេរប្រាក់'}`);
          }
        }
      } catch (err) {
        console.warn('⚠️ មិនអាច Check Gateway API បានទេ:', err.message);
      }
    }

    return {
      success: true,
      paid: isPaid,
      status: isPaid ? 'SUCCESS' : payment.status,
      payment,
      transactionRef: md5,
    };
  } catch (error) {
    console.error('❌ Error checking payment status:', error);
    return { success: false, paid: false, status: 'ERROR', error: error.message };
  }
};

/**
 * Activate សមាជិកភាពក្រោយពេលបង់ប្រាក់ជោគជ័យ
 * @param {string} orderId
 * @param {string} [transactionRef]
 * @returns {Promise<{ success: boolean, payment: object, subscription: object }>}
 */
export const activateSubscription = async (orderId, transactionRef = null) => {
  try {
    const payment = await prisma.payment.findUnique({
      where: { orderId },
      include: { user: true },
    });

    if (!payment) {
      throw new Error(`រកមិនឃើញ Payment ID: ${orderId}`);
    }

    const now = new Date();
    let expireDate = null;
    if (payment.planType === 'MONTHLY') {
      expireDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    }

    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'SUCCESS',
        paidAt: now,
        transactionRef: transactionRef || payment.transactionRef || `TXN-${Date.now()}`,
      },
    });

    const existingSubscription = await prisma.subscription.findFirst({
      where: {
        userId: payment.userId,
        status: 'ACTIVE',
      },
    });

    let subscription;
    if (existingSubscription) {
      if (existingSubscription.planType === 'LIFETIME' || payment.planType === 'LIFETIME') {
        subscription = await prisma.subscription.update({
          where: { id: existingSubscription.id },
          data: {
            planType: 'LIFETIME',
            expireDate: null,
            updatedAt: now,
          },
        });
      } else {
        const baseDate = existingSubscription.expireDate && existingSubscription.expireDate > now
          ? existingSubscription.expireDate
          : now;
        const newExpire = new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000);

        subscription = await prisma.subscription.update({
          where: { id: existingSubscription.id },
          data: {
            expireDate: newExpire,
            updatedAt: now,
          },
        });
      }
    } else {
      subscription = await prisma.subscription.create({
        data: {
          userId: payment.userId,
          planType: payment.planType,
          status: 'ACTIVE',
          startDate: now,
          expireDate,
        },
      });
    }

    console.log(`✅ សមាជិកភាពត្រូវបាន Activate ដោយជោគជ័យសម្រាប់ User ID: ${payment.userId} (${payment.planType})`);
    return { success: true, payment: updatedPayment, subscription };
  } catch (error) {
    console.error('❌ Error activating subscription:', error);
    return { success: false, error: error.message };
  }
};

/**
 * ពិនិត្យមើលថាតើ User មាន Subscription សកម្ម (Active) ឬអត់
 * @param {string|number} telegramId
 * @returns {Promise<{ hasAccess: boolean, planType?: string, expireDate?: Date }>}
 */
export const checkUserActiveSubscription = async (telegramId) => {
  try {
    const user = await prisma.user.findUnique({
      where: { telegramId: telegramId.toString() },
      include: {
        subscriptions: {
          where: { status: 'ACTIVE' },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    });

    if (!user || user.subscriptions.length === 0) {
      return { hasAccess: false };
    }

    const sub = user.subscriptions[0];
    const now = new Date();

    if (sub.planType === 'LIFETIME') {
      return { hasAccess: true, planType: 'LIFETIME', expireDate: null };
    }

    if (sub.expireDate && sub.expireDate > now) {
      return { hasAccess: true, planType: 'MONTHLY', expireDate: sub.expireDate };
    }

    await prisma.subscription.update({
      where: { id: sub.id },
      data: { status: 'EXPIRED' },
    });

    return { hasAccess: false, planType: 'MONTHLY', isExpired: true };
  } catch (error) {
    console.error('❌ Error checking user subscription:', error);
    return { hasAccess: false };
  }
};
