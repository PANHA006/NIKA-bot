import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import {
  checkGatewayPaymentStatus,
  activateSubscription,
} from '../../services/paymentService.js';
import {
  sendInviteLinkToUser,
  recoverChannelByRole,
} from '../../services/channelService.js';
import { requireAdminAuth } from '../../middlewares/auth.js';
import { timingSafeEqualStr } from '../../services/authService.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';

const router = Router();

/**
 * Webhook ទទួលដំណឹងពី Payment Gateway (https://lorndavid.online/)
 * POST /api/payment/webhook
 */
router.post('/webhook', async (req, res) => {
  try {
    // 🔒 Fail-closed: បើគ្មាន Secret កំណត់ទេ បដិសេធ Webhook ទាំងស្រុង
    const expectedSecret = process.env.PAYMENT_WEBHOOK_SECRET || '';
    if (!expectedSecret) {
      console.error('❌ PAYMENT_WEBHOOK_SECRET មិនបានកំណត់ — បដិសេធ Webhook ទាំងស្រុង');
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

    const payload = req.body || {};
    console.log('🔔 ទទួលបាន Webhook ពី Payment Gateway:', JSON.stringify(payload));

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
        console.warn(
          `⚠️ Amount mismatch សម្រាប់ ${orderId}: gateway=${reportedAmount} db=${expectedAmount}`
        );
        return res.status(400).json({ success: false, error: 'Amount mismatch' });
      }
    }

    // ប្រសិនបើសារបញ្ជាក់ថាការបង់ប្រាក់បានជោគជ័យ
    if (status === 'PAID' || status === 'SUCCESS' || status === 'COMPLETED') {
      const activateResult = await activateSubscription(orderId, transactionRef);

      if (activateResult.success) {
        // ♻️ Webhook ស្ទួន — កុំផ្ញើ Invite Link ម្ដងទៀត
        if (activateResult.alreadyProcessed) {
          return res.json({ success: true, message: 'Webhook already processed (idempotent).' });
        }

        const { payment: activatedPayment } = activateResult;
        // ស្វែងរក telegramId របស់ User
        const user = await prisma.user.findUnique({ where: { id: activatedPayment.userId } });

        if (user && user.telegramId) {
          // ផ្ញើ Invite Link ទៅកាន់ Telegram User ភ្លាមៗ
          await sendInviteLinkToUser(user.telegramId, activatedPayment.planType, orderId);
        }

        return res.json({
          success: true,
          message: 'Webhook processed successfully, subscription activated & invite sent.',
        });
      }
    }

    return res.json({ success: true, message: `Webhook recorded with status: ${status}` });
  } catch (error) {
    console.error('❌ Error handling payment webhook:', error);
    return res.status(500).json({ success: false, error: error.message });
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
        const user = await prisma.user.findUnique({ where: { id: checkResult.payment.userId } });
        if (user) {
          await sendInviteLinkToUser(user.telegramId, checkResult.payment.planType, order_id);
        }
      }
    }

    return res.json(checkResult);
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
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
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * @deprecated (F25) — ប្រើ POST /api/channels/recover ជំនួស
 * រក្សាទុកសម្រាប់ client ចាស់ ប៉ុន្តែដាក់ header Deprecation + Sunset
 * POST /api/payment/channel/migrate
 */
router.post('/channel/migrate', requireAdminAuth, async (req, res) => {
  res.setHeader('Deprecation', 'true');
  res.setHeader('Link', '</api/channels/recover>; rel="successor-version"');
  res.setHeader('Sunset', 'Wed, 01 Apr 2026 00:00:00 GMT');

  try {
    const { new_channel_id, newChannelId, targetRole = 'VIP' } = req.body;
    const channelId = newChannelId || new_channel_id;
    if (!channelId) {
      return res.status(400).json({ success: false, error: 'new_channel_id is required' });
    }

    // ប្រើ implementation ដូច /api/channels/recover ដើម្បីកុំឱ្យមាន logic ស្ទួន
    const result = await recoverChannelByRole({ targetRole, newChannelId: channelId });
    return res.json({
      success: true,
      deprecated: true,
      message: `Migration completed for ${result.sentCount ?? 0} active members. Use /api/channels/recover instead.`,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
