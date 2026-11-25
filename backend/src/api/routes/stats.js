import { Router } from 'express';
import { prisma } from '../../database/prisma.js';

const router = Router();

// GET /api/stats - ស្ថិតិទូទៅសម្រាប់ Dashboard Overview
router.get('/', async (req, res) => {
  try {
    const totalUsers = await prisma.user.count();
    const totalThumbnails = await prisma.videoThumbnail.count();

    // រាប់ User ដែល active ក្នុងរយៈពេល ២៤ ម៉ោងចុងក្រោយ
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const activeUsersToday = await prisma.user.count({
      where: {
        lastActive: {
          gte: oneDayAgo,
        },
      },
    });

    // ស្ថិតិសមាជិក VIP និងចំណូល
    const vipSubscribers = await prisma.subscription.count({
      where: { status: 'ACTIVE' },
    });

    const successfulPayments = await prisma.payment.findMany({
      where: { status: 'SUCCESS' },
      select: { amount: true },
    });

    const totalRevenue = successfulPayments.reduce((acc, curr) => acc + (curr.amount || 0), 0);

    res.json({
      success: true,
      data: {
        totalUsers,
        totalThumbnails,
        activeUsersToday,
        vipSubscribers,
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalPayments: successfulPayments.length,
        databaseStatus: 'Connected',
        timestamp: new Date(),
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

export default router;
