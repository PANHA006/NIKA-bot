import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import {
  broadcastAdMessage,
  resolveBroadcastAudience,
} from '../../services/broadcastService.js';
import { jobQueue } from '../../services/jobQueue.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';

const router = Router();

const getSyncThreshold = () => {
  const raw = Number(process.env.BROADCAST_SYNC_THRESHOLD);
  return Number.isFinite(raw) && raw >= 0 ? raw : 200;
};

/**
 * បាញ់សារផ្សាយពាណិជ្ជកម្ម (Send Broadcast Ad)
 * POST /api/broadcast/send
 *
 * • បើអ្នកទទួល ≤ BROADCAST_SYNC_THRESHOLD → ផ្ញើភ្លាម (200)
 * • បើច្រើនជាង → ដាក់ក្នុង Job Queue និងតប 202 ជាមួយ jobId/logId
 */
router.post('/send', async (req, res) => {
  try {
    const { title, message, targetGroup, photoUrl, buttonText, buttonUrl } = req.body;

    if (!message) {
      return res.status(400).json({ success: false, error: 'សារផ្សាយពាណិជ្ជកម្ម (message) គឺចាំបាច់' });
    }

    const campaignTitle = title || 'Ad Campaign';
    const group = targetGroup || 'ALL';
    const audience = await resolveBroadcastAudience(group);
    const total = audience.length;

    // 🧵 បើអ្នកទទួលច្រើន និង Queue ដំណើរការ → ផ្ញើនៅ Background
    if (jobQueue.isReady() && total > getSyncThreshold()) {
      const log = await prisma.broadcastLog.create({
        data: {
          title: campaignTitle,
          message,
          targetGroup: group,
          status: 'RUNNING',
          total,
          sentCount: 0,
          failedCount: 0,
        },
      });

      const jobId = await jobQueue.enqueueBroadcast({
        logId: log.id,
        title: campaignTitle,
        message,
        targetGroup: group,
        photoUrl: photoUrl || null,
        buttonText: buttonText || null,
        buttonUrl: buttonUrl || null,
      });

      if (jobId) {
        return res.status(202).json({
          success: true,
          queued: true,
          jobId,
          logId: log.id,
          message: `បានដាក់ពិធីការផ្សាយទៅ ${total} នាក់ក្នុងជួរ (Background)។ សូមតាមដានវឌ្ឍនភាព។`,
          data: { total, sentCount: 0, failedCount: 0, status: 'RUNNING', logId: log.id },
        });
      }

      // Enqueue បរាជ័យ → លុប Log ដែលមិនបានប្រើ រួចផ្ញើបែប Synchronous
      await prisma.broadcastLog.delete({ where: { id: log.id } }).catch(() => {});
    }

    const result = await broadcastAdMessage({
      title: campaignTitle,
      message,
      targetGroup: group,
      photoUrl,
      buttonText,
      buttonUrl,
      audience,
    });

    return res.json({
      success: true,
      queued: false,
      message: `បានផ្ញើ Ad ទៅកាន់សមាជិក ${result.sentCount}/${result.total} នាក់។`,
      data: result,
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * តាមដានវឌ្ឍនភាពនៃការផ្សាយ (Job progress)
 * GET /api/broadcast/jobs/:id  (id = BroadcastLog ID)
 */
router.get('/jobs/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid job ID' });
    }

    const log = await prisma.broadcastLog.findUnique({ where: { id } });
    if (!log) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញពិធីការផ្សាយនេះទេ' });
    }

    return res.json({
      success: true,
      data: {
        logId: log.id,
        title: log.title,
        status: log.status,
        total: log.total,
        sentCount: log.sentCount,
        failedCount: log.failedCount,
        createdAt: log.createdAt,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

/**
 * ទាញយកប្រវត្តិការបាញ់ Ad កន្លងមក
 * GET /api/broadcast/logs
 */
router.get('/logs', async (req, res) => {
  try {
    const { page, limit, skip, search } = parsePaginationParams(req.query);
    const targetGroup =
      typeof req.query.targetGroup === 'string' ? req.query.targetGroup.trim().toUpperCase() : '';

    const where = {};
    if (targetGroup && targetGroup !== 'ALL_GROUPS') {
      where.targetGroup = targetGroup;
    }
    if (search) {
      where.OR = [
        { title: { contains: search, mode: 'insensitive' } },
        { message: { contains: search, mode: 'insensitive' } },
      ];
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [logs, total, totalCampaigns, campaignsToday, agg] = await Promise.all([
      prisma.broadcastLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.broadcastLog.count({ where }),
      prisma.broadcastLog.count(),
      prisma.broadcastLog.count({ where: { createdAt: { gte: startOfToday } } }),
      prisma.broadcastLog.aggregate({
        _sum: { sentCount: true, failedCount: true },
      }),
    ]);

    return res.json({
      success: true,
      data: logs,
      pagination: buildPaginationMeta(page, limit, total),
      summary: {
        totalCampaigns,
        totalSent: agg?._sum?.sentCount || 0,
        totalFailed: agg?._sum?.failedCount || 0,
        campaignsToday,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
