import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { broadcastAdMessage } from '../../services/broadcastService.js';

const router = Router();

/**
 * បាញ់សារផ្សាយពាណិជ្ជកម្ម (Send Broadcast Ad)
 * POST /api/broadcast/send
 */
router.post('/send', async (req, res) => {
  try {
    const { title, message, targetGroup, photoUrl, buttonText, buttonUrl } = req.body;

    if (!message) {
      return res.status(400).json({ success: false, error: 'សារផ្សាយពាណិជ្ជកម្ម (message) គឺចាំបាច់' });
    }

    const result = await broadcastAdMessage({
      title: title || 'Ad Campaign',
      message,
      targetGroup: targetGroup || 'ALL',
      photoUrl,
      buttonText,
      buttonUrl,
    });

    return res.json({
      success: true,
      message: `បានផ្ញើ Ad ទៅកាន់សមាជិក ${result.sentCount}/${result.total} នាក់។`,
      data: result,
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
    const logs = await prisma.broadcastLog.findMany({
      take: 20,
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: logs });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
});

export default router;
