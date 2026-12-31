import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import {
  checkGatewayPaymentStatus,
  activateSubscription,
} from '../../services/paymentService.js';
import { createFulfillActivatedPaymentUseCase } from '../../application/use-cases/fulfillActivatedPayment.js';
import {
  prismaPaymentUserRepository,
  prismaUserStateStore,
} from '../../infrastructure/persistence/prisma/paymentRepository.js';
import { telegramPaymentNotifier } from '../../infrastructure/telegram/telegramPaymentNotifier.js';
import { requireAdminAuth } from '../../middlewares/auth.js';
import { timingSafeEqualStr } from '../../services/authService.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';
import { sendServerError } from '../../utils/httpError.js';
import { verifyWebhookSignature } from '../../utils/webhookSignature.js';
import { logger } from '../../utils/logger.js';


const router = Router();

const fulfillActivatedPayment = createFulfillActivatedPaymentUseCase({
  userRepo: prismaPaymentUserRepository,
  stateStore: prismaUserStateStore,
  notifier: telegramPaymentNotifier,
});

/**
 * Webhook ទទួលដំណឹងពី Payment Gateway (https://lorndavid.online/)
 * POST /api/payment/webhook
 */
router.post('/webhook', async (req, res) => {
  try {
    // 🔒 Fail-closed: បើគ្មាន Secret កំណត់ទេ បដិសេធ Webhook ទាំងស្រុង
    const expectedSecret = process.env.PAYMENT_WEBHOOK_SECRET || '';
    if (!expectedSecret) {
      logger.error('PAYMENT_WEBHOOK_SECRET is not configured — rejecting webhook');
      return res.status(503).json({
        success: false,
        error: 'Webhook disabled: PAYMENT_WEBHOOK_SECRET is not configured',
      });
    }

    const providedSecret = String(
      req.headers['x-webhook-secret'] || req.headers['x-api-key'] || ''
    );
    if (!timingSafeEqualStr(providedSecret, expectedSecret)) {
      return res.status(401).json({ success: false, error: 'Invalid webhook secret' });
    }

    // 🔐 ស្រេចចិត្ត — បើកំណត់ PAYMENT_WEBHOOK_HMAC_SECRET នោះត្រូវផ្ទៀងផ្ទាត់ HMAC លើ body ផង
    // (ការពារ spoof/replay បើ secret header ធ្លាយ)
    const hmacSecret = process.env.PAYMENT_WEBHOOK_HMAC_SECRET || '';
    if (hmacSecret) {
      const signature =
        req.headers['x-webhook-signature'] || req.headers['x-hub-signature-256'] || '';
      if (!verifyWebhookSignature(req.rawBody, signature, hmacSecret)) {
        return res.status(401).json({ success: false, error: 'Invalid webhook signature' });
      }
    }

    const payload = req.body || {};
    logger.info({ payload }, 'Received payment gateway webhook');

    const orderId = payload.order_id || payload.orderId || payload.bill_number;
    const status = payload.status || (payload.paid ? 'PAID' : 'PENDING');
    const transactionRef = payload.transaction_ref || payload.transactionRef || payload.hash;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'Missing order_id in webhook payload' });
    }

    const payment = await prisma.payment.findUnique({ where: { orderId } });
    if (!payment) {
      return res.status(404).json({ success: false, error: 'Unknown order_id' });
    }

    // 💰 ផ្ទៀងផ្ទាត់ចំនួនទឹកប្រាក់ បើ Gateway ផ្ញើមក
    const reportedAmount = payload.amount ?? payload.total_amount;
    if (reportedAmount !== undefined && reportedAmount !== null) {
      const expectedAmount = Number(payment.amount);
      const receivedAmount = Number(reportedAmount);
      if (!Number.isFinite(receivedAmount) || Math.abs(receivedAmount - expectedAmount) > 0.009) {
        logger.warn({ orderId, reportedAmount, expectedAmount }, 'Amount mismatch for {orderId}: gateway={reportedAmount} db={expectedAmount}');
        return res.status(400).json({ success: false, error: 'Amount mismatch' });
      }
    }

    // ប្រសិនបើសារបញ្ជាក់ថាការបង់ប្រាក់បានជោគជ័យ
    const normalizedStatus = String(status || '').trim().toUpperCase();
    if (normalizedStatus === 'PAID' || normalizedStatus === 'SUCCESS' || normalizedStatus === 'COMPLETED') {
      const activateResult = await activateSubscription(orderId, transactionRef);

      if (activateResult.success) {
        // ♻️ Webhook ស្ទួន — កុំផ្ញើ Invite Link ម្ដងទៀត
        if (activateResult.alreadyProcessed) {
          return res.json({ success: true, message: 'Webhook already processed (idempotent).' });
        }

        const { payment: activatedPayment } = activateResult;
        await fulfillActivatedPayment({
          userId: activatedPayment.userId,
          payment: activatedPayment,
          subscription: activateResult.subscription,
          orderId,
        });

        return res.json({
          success: true,
          message: 'Webhook processed successfully, subscription activated & invite sent.',
        });
      }

      return res.status(500).json({
        success: false,
        error: activateResult.error || 'Failed to activate subscription',
      });
    }

    return res.json({ success: true, message: `Webhook recorded with status: ${status}` });
  } catch (error) {
    logger.error({ err: error }, 'Error handling payment webhook:');
    return sendServerError(req, res, error);
  }
});

/**
 * Pushback Webhook ពី ABA PayWay
 * POST /api/payment/aba-webhook
 * ផ្ទៀងផ្ទាត់ Double-Verification ជាមួយ check-transaction-2 មុននឹង Activate VIP
 */
router.post('/aba-webhook', async (req, res) => {
  try {
    const payload = req.body || {};
    const tranId = String(payload.tran_id || payload.tranId || payload.merchant_ref_no || '').trim();
    const status = String(payload.status ?? '').trim();

    if (!tranId) {
      return res.status(400).json({ success: false, error: 'Missing tran_id' });
    }

    const payment = await prisma.payment.findFirst({
      where: {
        OR: [{ orderId: tranId }, { transactionRef: tranId }],
      },
    });
    if (!payment) {
      return res.status(404).json({ success: false, error: 'Unknown tran_id' });
    }

    if (status === '00' || status === '0') {
      // Server-to-Server double-verification ជាមួយ ABA PayWay API (ការពារ Spoofing)
      const verified = await checkGatewayPaymentStatus(payment.orderId);
      if (!verified?.paid) {
        logger.warn({ orderId: payment.orderId, tranId, status }, 'ABA webhook rejected: check-transaction-2 not paid');
        return res.status(400).json({ success: false, error: 'Transaction not verified as paid' });
      }

      const activateResult = await activateSubscription(
        payment.orderId,
        payload.apv ? String(payload.apv) : payment.transactionRef
      );
      if (activateResult.success) {
        if (!activateResult.alreadyProcessed) {
          await fulfillActivatedPayment({
            userId: payment.userId,
            payment: activateResult.payment,
            subscription: activateResult.subscription,
            orderId: payment.orderId,
          });
        }
        return res.json({ success: true, message: 'ABA PayWay webhook verified & fulfilled' });
      }
      return res.status(500).json({ success: false, error: activateResult.error || 'Activation failed' });
    }

    return res.json({ success: true, message: `ABA webhook ignored with status: ${status}` });
  } catch (error) {
    logger.error({ err: error }, 'Error handling ABA PayWay webhook:');
    return sendServerError(req, res, error);
  }
});

/**
 * API សម្រាប់ពិនិត្យមើលស្ថានភាពការបង់ប្រាក់ (Check Status)
 * POST /api/payment/check
 */
router.post('/check', requireAdminAuth, async (req, res) => {
  try {
    const { order_id } = req.body;
    if (!order_id) {
      return res.status(400).json({ success: false, error: 'Missing order_id' });
    }

    const checkResult = await checkGatewayPaymentStatus(order_id);

    // បើ Gateway បញ្ជាក់ថា Paid តែ status ក្នុង DB នៅ PENDING
    if (checkResult.paid && checkResult.payment?.status !== 'SUCCESS') {
      const activateResult = await activateSubscription(order_id, checkResult.transactionRef);
      if (activateResult.success && !activateResult.alreadyProcessed) {
        await fulfillActivatedPayment({
          userId: checkResult.payment.userId,
          payment: activateResult.payment,
          subscription: activateResult.subscription,
          orderId: order_id,
        });
      }
    }

    return res.json(checkResult);
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

/**
 * ទាញយកបញ្ជីប្រវត្តិការបង់ប្រាក់ទាំងអស់ (សម្រាប់ Admin Dashboard)
 * GET /api/payment/list
 */
router.get('/list', requireAdminAuth, async (req, res) => {
  try {
    // ចំណាំ៖ មិនហៅ cleanupExpiredPayments() នៅទីនេះទេ
    // Dashboard poll រៀងរាល់ 10s → បើហៅទីនេះ នឹងបង្កើត DB writes និងសារ Telegram ស្ទួន។
    // Cleanup ត្រូវរត់តែក្នុង Timer តែមួយនៅ src/index.js (រាល់ ១ នាទី)។
    const { page, limit, skip, search } = parsePaginationParams(req.query);
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

    const where = {};
    if (statusFilter && statusFilter !== 'ALL') {
      where.status = statusFilter;
    }
    if (search) {
      where.OR = [
        { orderId: { contains: search, mode: 'insensitive' } },
        { user: { name: { contains: search, mode: 'insensitive' } } },
        { user: { username: { contains: search, mode: 'insensitive' } } },
      ];
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [
      payments,
      total,
      totalSuccess,
      paymentsToday,
      pendingToday,
      failedToday,
      revenueAgg,
    ] = await Promise.all([
      prisma.payment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          user: {
            select: { id: true, telegramId: true, name: true, username: true },
          },
        },
      }),
      prisma.payment.count({ where }),
      prisma.payment.count({ where: { status: 'SUCCESS' } }),
      prisma.payment.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.payment.count({ where: { status: 'PENDING', createdAt: { gte: startOfToday } } }),
      prisma.payment.count({ where: { status: 'FAILED', createdAt: { gte: startOfToday } } }),
      prisma.payment.aggregate({
        where: { status: 'SUCCESS' },
        _sum: { amount: true },
      }),
    ]);

    return res.json({
      success: true,
      // Prisma Decimal ត្រូវបម្លែងជា Number ដើម្បីរក្សា API contract (JSON number មិនមែន string)
      data: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      pagination: buildPaginationMeta(page, limit, total),
      summary: {
        totalSuccess,
        paymentsToday,
        pendingToday,
        failedToday,
        totalRevenue: Number(Number(revenueAgg?._sum?.amount ?? 0).toFixed(2)),
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

export default router;
