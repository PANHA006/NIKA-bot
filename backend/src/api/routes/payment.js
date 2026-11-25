import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import {
  checkGatewayPaymentStatus,
  activateSubscription,
} from '../../services/paymentService.js';
import {
  sendInviteLinkToUser,
  migrateSubscribersToNewChannel,
} from '../../services/channelService.js';

const router = Router();

/**
 * Webhook ទទួលដំណឹងពី Payment Gateway (https://lorndavid.online/)
 * POST /api/payment/webhook
 */
router.post('/webhook', async (req, res) => {
  try {
    const payload = req.body || {};
    console.log('🔔 ទទួលបាន Webhook ពី Payment Gateway:', JSON.stringify(payload));

    const orderId = payload.order_id || payload.orderId || payload.bill_number;
    const status = payload.status || (payload.paid ? 'PAID' : 'PENDING');
    const transactionRef = payload.transaction_ref || payload.transactionRef || payload.hash;

    if (!orderId) {
      return res.status(400).json({ success: false, error: 'Missing order_id in webhook payload' });
    }

    // ប្រសិនបើសារបញ្ជាក់ថាការបង់ប្រាក់បានជោគជ័យ
    if (status === 'PAID' || status === 'SUCCESS' || status === 'COMPLETED') {
      const activateResult = await activateSubscription(orderId, transactionRef);

      if (activateResult.success) {
        const { payment, subscription } = activateResult;
        // ស្វែងរក telegramId របស់ User
        const user = await prisma.user.findUnique({ where: { id: payment.userId } });

        if (user && user.telegramId) {
          // ផ្ញើ Invite Link ទៅកាន់ Telegram User ភ្លាមៗ
          await sendInviteLinkToUser(user.telegramId, payment.planType, orderId);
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
router.post('/check', async (req, res) => {
  try {
    const { order_id } = req.body;
    if (!order_id) {
      return res.status(400).json({ success: false, error: 'Missing order_id' });
    }

    const checkResult = await checkGatewayPaymentStatus(order_id);

    // បើ Gateway បញ្ជាក់ថា Paid តែ status ក្នុង DB នៅ PENDING
    if (checkResult.paid && checkResult.payment?.status !== 'SUCCESS') {
      const activateResult = await activateSubscription(order_id, checkResult.transactionRef);
      if (activateResult.success) {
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
router.get('/list', async (req, res) => {
  try {
    const payments = await prisma.payment.findMany({
      take: 50,
      orderBy: { createdAt: 'desc' },
      include: {
        user: {
          select: { id: true, telegramId: true, name: true, username: true },
        },
      },
    });

    return res.json({ success: true, data: payments });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * Endpoint សម្រាប់ Admin ធ្វើ Disaster Recovery (ប្ដូរ Channel ថ្មីពេល Channel ខូច)
 * POST /api/payment/channel/migrate
 */
router.post('/channel/migrate', async (req, res) => {
  try {
    const { new_channel_id } = req.body;
    if (!new_channel_id) {
      return res.status(400).json({ success: false, error: 'new_channel_id is required' });
    }

    const result = await migrateSubscribersToNewChannel(new_channel_id);
    return res.json({
      success: true,
      message: `Migration completed for ${result.sentCount} active members.`,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
