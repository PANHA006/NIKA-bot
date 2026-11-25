import { prisma } from '../database/prisma.js';

const GATEWAY_BASE_URL = process.env.PAYMENT_GATEWAY_URL || 'https://lorndavid.online';

/**
 * បង្កើតវិក្កយបត្របង់ប្រាក់ និងទាញយក KHQR ពី Payment Gateway
 * @param {object} params - { userId, planType, amount }
 * @returns {Promise<{ success: boolean, payment: object, qrImage: string, qrString: string, error?: string }>}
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
    let transactionRef = null;

    // ២. ហៅ Payment Gateway API (https://lorndavid.online/)
    try {
      const response = await fetch(`${GATEWAY_BASE_URL}/api/payment/create`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({
          order_id: orderId,
          amount,
          currency: 'USD',
          description: `Subscription ${planName} for User ID ${userId}`,
          return_url: `${process.env.BACKEND_URL || 'http://localhost:5000'}/api/payment/callback`,
        }),
      });

      if (response.ok) {
        const data = await response.json();
        qrImage = data.qr_image || data.qrImage || data.data?.qr_image || null;
        qrString = data.qr_string || data.qrString || data.data?.qr_string || null;
        transactionRef = data.transaction_ref || data.transactionRef || data.id || null;
      } else {
        console.warn(`⚠️ Gateway API returned HTTP ${response.status}. Using fallback dynamic QR format.`);
      }
    } catch (apiErr) {
      console.warn('⚠️ មិនអាចតភ្ជាប់ Gateway API ដោយផ្ទាល់បានទេ (Falling back to dynamic KHQR payload):', apiErr.message);
    }

    // ក្នុងករណី API Gateway មិនទាន់ត្រឡប់រូប QR (Fallback QR code generator តាម Google Chart API)
    if (!qrImage) {
      const fallbackPayload = `KHQR:LORNDAVID:ORDER:${orderId}:AMOUNT:${amount.toFixed(2)}:USD`;
      qrString = fallbackPayload;
      qrImage = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(fallbackPayload)}`;
    }

    // ធ្វើបច្ចុប្បន្នភាពទិន្នន័យ QR ក្នុង Database
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        qrString,
        qrImage,
        transactionRef,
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
    };
  } catch (error) {
    console.error('❌ Error creating payment invoice:', error);
    return { success: false, error: error.message };
  }
};

/**
 * ពិនិត្យមើលស្ថានភាពការទូទាត់ប្រាក់ពី Gateway API (Check Status)
 * @param {string} orderId
 * @returns {Promise<{ success: boolean, paid: boolean, status: string, data?: object }>}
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

    // ហៅពិនិត្យលើ Gateway API
    let isPaid = false;
    let transactionRef = payment.transactionRef;

    try {
      const response = await fetch(`${GATEWAY_BASE_URL}/api/payment/check`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({ order_id: orderId }),
      });

      if (response.ok) {
        const data = await response.json();
        isPaid = data.paid === true || data.status === 'SUCCESS' || data.status === 'PAID';
        if (data.transaction_ref) transactionRef = data.transaction_ref;
      }
    } catch (err) {
      console.warn('⚠️ មិនអាច Check Gateway API បានទេ:', err.message);
    }

    return {
      success: true,
      paid: isPaid,
      status: isPaid ? 'SUCCESS' : payment.status,
      payment,
      transactionRef,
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
    // គណនាថ្ងៃផុតកំណត់ (LIFETIME = null, MONTHLY = +30 ថ្ងៃ)
    let expireDate = null;
    if (payment.planType === 'MONTHLY') {
      expireDate = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    }

    // Update payment record
    const updatedPayment = await prisma.payment.update({
      where: { id: payment.id },
      data: {
        status: 'SUCCESS',
        paidAt: now,
        transactionRef: transactionRef || payment.transactionRef || `TXN-${Date.now()}`,
      },
    });

    // បង្កើត ឬកែប្រែ Subscription របស់ User
    const existingSubscription = await prisma.subscription.findFirst({
      where: {
        userId: payment.userId,
        status: 'ACTIVE',
      },
    });

    let subscription;
    if (existingSubscription) {
      // ប្រសិនបើជា LIFETIME Update ឱ្យក្លាយជា LIFETIME ភ្លាម
      if (payment.planType === 'LIFETIME') {
        subscription = await prisma.subscription.update({
          where: { id: existingSubscription.id },
          data: {
            planType: 'LIFETIME',
            expireDate: null,
            updatedAt: now,
          },
        });
      } else {
        // បើបន្តប្រចាំខែ (Extend expireDate ថែម 30 ថ្ងៃពីថ្ងៃផុតកំណត់ចាស់ ឬពីឥឡូវ)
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
 * @param {string} telegramId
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

    // បើជា LIFETIME គឺមានសិទ្ធិជានិច្ច
    if (sub.planType === 'LIFETIME') {
      return { hasAccess: true, planType: 'LIFETIME', expireDate: null };
    }

    // បើជា MONTHLY ពិនិត្យកាលបរិច្ឆេទផុតកំណត់
    if (sub.expireDate && sub.expireDate > now) {
      return { hasAccess: true, planType: 'MONTHLY', expireDate: sub.expireDate };
    }

    // បើផុតកំណត់ហើយ Update status ទៅជា EXPIRED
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
