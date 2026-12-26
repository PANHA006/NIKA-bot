import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { sendServerError } from '../../utils/httpError.js';

const router = Router();

// GET /api/stats - ស្ថិតិទូទៅសម្រាប់ Dashboard Overview
router.get('/', async (req, res) => {
  try {
    const now = new Date();
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      totalThumbnails,
      activeUsersToday,
      vipSubscribers,
      bannedUsers,
      paymentAgg,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.videoThumbnail.count(),
      prisma.user.count({
        where: {
          lastActive: {
            gte: oneDayAgo,
          },
        },
      }),
      typeof prisma.subscription?.findMany === 'function'
        ? prisma.subscription
            .findMany({
              where: {
                status: 'ACTIVE',
                // MONTHLY ដែលផុតកំណត់ហើយ មិនត្រូវរាប់ជា VIP ទេ
                OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
              },
              select: { userId: true },
              distinct: ['userId'],
            })
            .then((rows) => rows.length)
        : prisma.subscription.count({
            where: {
              status: 'ACTIVE',
              // MONTHLY ដែលផុតកំណត់ហើយ មិនត្រូវរាប់ជា VIP ទេ
              OR: [{ planType: 'LIFETIME' }, { expireDate: { gt: now } }],
            },
          }),
      prisma.user.count({
        where: { isBanned: true },
      }),
      prisma.payment.aggregate({
        where: { status: 'SUCCESS' },
        _sum: { amount: true },
        _count: true,
      }),
    ]);

    // Prisma Decimal មិនអាច JSON.stringify ដោយផ្ទាល់បានទេ — ត្រូវបម្លែងជា Number
    const totalRevenue = Number(paymentAgg._sum?.amount ?? 0);
    const totalChannels = prisma.channel?.count
      ? await prisma.channel.count({ where: { status: 'LIVE' } }).catch(() => 0)
      : [
          process.env.CHANNEL_ID,
          process.env.SERVICE_CHANNEL_ID,
          process.env.FREE_CHANNEL_ID,
        ].filter((id) => typeof id === 'string' && id.trim().length > 0).length;

    res.json({
      success: true,
      data: {
        totalUsers,
        totalThumbnails,
        activeUsersToday,
        vipSubscribers,
        bannedUsers,
        totalChannels,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalPayments: paymentAgg._count || 0,
        databaseStatus: 'Connected',
        timestamp: new Date(),
      },
    });
  } catch (error) {
    sendServerError(req, res, error, { field: 'message' });
  }
});

export default router;
