import { Router } from 'express';
import { prisma } from '../../database/prisma.js';
import { bot } from '../../config/bot.js';
import {
  clearChatLookupFailure,
  getChannelDiscussionId,
  getChannelSyncProgress,
  isChatLookupFailing,
  loadActiveChannelsFromDb,
  markChatLookupFailure,
  recoverChannelByRole,
  repostMissingVideosToChannel,
  setChannelDiscussionId,
} from '../../services/channelService.js';
import { getPublicInviteLinkCache } from '../../services/channelState.js';
import { jobQueue } from '../../services/jobQueue.js';
import { purgeNonVipMembersFromVipChats } from '../../services/paymentService.js';
import { createRecoverChannelUseCase } from '../../application/use-cases/recoverChannel.js';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination.js';
import { sendServerError } from '../../utils/httpError.js';
import { logger } from '../../utils/logger.js';


const router = Router();

const recoverChannelUseCase = createRecoverChannelUseCase({
  recoverChannel: recoverChannelByRole,
  isQueueReady: () => jobQueue.isReady(),
  enqueueMigration: (payload) => jobQueue.enqueueChannelMigration(payload),
  enqueueVideoSync: (payload) => jobQueue.enqueueChannelSync(payload),
  fallbackRepost: (payload) => repostMissingVideosToChannel(payload),
  onBackgroundError: (err) => logger.warn({ error: err.message }, 'Background video repost failed:'),
});
const VALID_ROLES = new Set(['VIP', 'SERVICE', 'FREE', 'BACKUP', 'STORAGE']);
const VALID_STATUSES = new Set(['LIVE', 'BANNED']);

// GET /api/channels - ទាញយកបញ្ជី Channels និង Summary (Total, Live, Banned)
router.get('/', async (req, res) => {
  try {
    const { page, limit, skip } = parsePaginationParams(req.query);
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';

    const where = {};
    if (statusFilter && statusFilter !== 'ALL') {
      where.status = statusFilter;
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { channelId: { contains: search, mode: 'insensitive' } },
        { role: { contains: search, mode: 'insensitive' } },
      ];
    }

    const [channels, total, totalChannels, liveChannels, bannedChannels] = await Promise.all([
      prisma.channel.findMany({
        where,
        orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }],
        skip,
        take: limit,
      }),
      prisma.channel.count({ where }),
      prisma.channel.count(),
      prisma.channel.count({ where: { status: 'LIVE' } }),
      prisma.channel.count({ where: { status: 'BANNED' } }),
    ]);

    const enrichedChannels = await Promise.all(
      channels.map(async (ch) => {
        let linkedChatId = getChannelDiscussionId(ch.channelId) || ch.discussionChatId || null;
        // F15 — បើ getChat បរាជ័យថ្មីៗ (negative cache) មិនត្រូវវាយ Telegram ម្ដងទៀតទេ
        if (
          linkedChatId === null &&
          ch.status === 'LIVE' &&
          bot?.telegram?.getChat &&
          !isChatLookupFailing(ch.channelId)
        ) {
          try {
            const chat = await bot.telegram.getChat(ch.channelId);
            linkedChatId = chat?.linked_chat_id ? String(chat.linked_chat_id) : null;
            setChannelDiscussionId(ch.channelId, linkedChatId);
            if (linkedChatId && linkedChatId !== ch.discussionChatId) {
              await prisma.channel
                .update({ where: { id: ch.id }, data: { discussionChatId: linkedChatId } })
                .catch(() => {});
            }
          } catch {
            // ចងចាំការបរាជ័យ ៥ នាទី ដើម្បីកាត់បន្ថយការហៅ Telegram ពេល dashboard poll
            markChatLookupFailure(ch.channelId);
          }
        }
        return {
          ...ch,
          linkedChatId,
          commentsEnabled: Boolean(linkedChatId),
        };
      })
    );

    return res.json({
      success: true,
      data: enrichedChannels,
      pagination: buildPaginationMeta(page, limit, total),
      summary: {
        totalChannels,
        liveChannels,
        bannedChannels,
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/channels - បន្ថែម Channel ថ្មី (ឧ. NIKA Backup)
router.post('/', async (req, res) => {
  try {
    const {
      name,
      channelId,
      role = 'BACKUP',
      status = 'LIVE',
      description = '',
      discussionChatId = '',
    } = req.body || {};
    const cleanName = String(name || '').trim();
    const cleanChannelId = String(channelId || '').trim();
    const cleanRole = String(role || 'BACKUP').trim().toUpperCase();
    const cleanStatus = String(status || 'LIVE').trim().toUpperCase();
    let cleanDiscussionId = String(discussionChatId || '').trim() || null;

    if (!cleanName || !cleanChannelId) {
      return res.status(400).json({ success: false, error: 'ឈ្មោះ Channel និង Channel ID គឺចាំបាច់' });
    }
    if (!VALID_ROLES.has(cleanRole)) {
      return res.status(400).json({ success: false, error: 'Role មិនត្រឹមត្រូវ (VIP, SERVICE, FREE, BACKUP, STORAGE)' });
    }
    if (!VALID_STATUSES.has(cleanStatus)) {
      return res.status(400).json({ success: false, error: 'Status មិនត្រឹមត្រូវ (LIVE, BANNED)' });
    }

    const existing = await prisma.channel.findUnique({ where: { channelId: cleanChannelId } });
    if (existing) {
      return res.status(409).json({ success: false, error: 'Channel ID នេះមានក្នុងប្រព័ន្ធរួចហើយ' });
    }

    if (!cleanDiscussionId && cleanStatus === 'LIVE' && bot?.telegram?.getChat) {
      try {
        const chat = await bot.telegram.getChat(cleanChannelId);
        cleanDiscussionId = chat?.linked_chat_id ? String(chat.linked_chat_id) : null;
      } catch {
        // ignore auto-detect failure on create
      }
    }

    const created = await prisma.channel.create({
      data: {
        name: cleanName,
        channelId: cleanChannelId,
        role: cleanRole,
        status: cleanStatus,
        isActive: cleanStatus === 'LIVE',
        discussionChatId: cleanDiscussionId,
        description: String(description || '').trim() || null,
      },
    });
    if (cleanDiscussionId) {
      setChannelDiscussionId(cleanChannelId, cleanDiscussionId);
    getPublicInviteLinkCache().clear();
    await loadActiveChannelsFromDb().catch(() => {});
    }

    return res.status(201).json({
      success: true,
      data: {
        ...created,
        linkedChatId: cleanDiscussionId,
        commentsEnabled: Boolean(cleanDiscussionId),
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// PUT /api/channels/:id - កែប្រែព័ត៌មាន Channel
router.put('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid channel ID' });
    }

    const existing = await prisma.channel.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Channel នេះទេ' });
    }

    const { name, channelId, role, status, description, discussionChatId } = req.body || {};
    const cleanName = name !== undefined ? String(name).trim() : existing.name;
    const cleanChannelId = channelId !== undefined ? String(channelId).trim() : existing.channelId;
    const cleanRole = role !== undefined ? String(role).trim().toUpperCase() : existing.role;
    const cleanStatus = status !== undefined ? String(status).trim().toUpperCase() : existing.status;
    const cleanDiscussionId =
      discussionChatId !== undefined
        ? String(discussionChatId || '').trim() || null
        : existing.discussionChatId;

    if (!cleanName || !cleanChannelId) {
      return res.status(400).json({ success: false, error: 'ឈ្មោះ Channel និង Channel ID មិនអាចទទេបានទេ' });
    }
    if (role !== undefined && !VALID_ROLES.has(cleanRole)) {
      return res.status(400).json({ success: false, error: `Role មិនត្រឹមត្រូវ (${cleanRole})` });
    }
    if (status !== undefined && !VALID_STATUSES.has(cleanStatus)) {
      return res.status(400).json({ success: false, error: `Status មិនត្រឹមត្រូវ (${cleanStatus})` });
    }

    const updated = await prisma.channel.update({
      where: { id },
      data: {
        name: cleanName,
        channelId: cleanChannelId,
        role: VALID_ROLES.has(cleanRole) ? cleanRole : existing.role,
        status: VALID_STATUSES.has(cleanStatus) ? cleanStatus : existing.status,
        isActive: cleanStatus === 'LIVE',
        discussionChatId: cleanDiscussionId,
        description: description !== undefined ? String(description || '').trim() || null : existing.description,
      },
    });
    setChannelDiscussionId(cleanChannelId, cleanDiscussionId);
    if (cleanChannelId !== existing.channelId) {
      setChannelDiscussionId(existing.channelId, null);
    }
    getPublicInviteLinkCache().clear();
    await loadActiveChannelsFromDb().catch(() => {});

    return res.json({
      success: true,
      data: {
        ...updated,
        linkedChatId: cleanDiscussionId,
        commentsEnabled: Boolean(cleanDiscussionId),
      },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// DELETE /api/channels/:id - លុប Channel
router.delete('/:id', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid channel ID' });
    }

    const existing = await prisma.channel.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Channel នេះទេ' });
    }

    await prisma.channel.delete({ where: { id } });
    setChannelDiscussionId(existing.channelId, null);
    getPublicInviteLinkCache().clear();
    await loadActiveChannelsFromDb().catch(() => {});
    return res.json({ success: true, message: 'បានលុប Channel ជោគជ័យ' });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/channels/:id/check - ពិនិត្យស្ថានភាព Channel ជាមួយ Telegram (LIVE / BANNED)
router.post('/:id/check', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid channel ID' });
    }
    const channel = await prisma.channel.findUnique({ where: { id } });
    if (!channel) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Channel នេះទេ' });
    }

    let nextStatus = 'LIVE';
    let linkedChatId = null;
    let checkMessage = 'Channel នៅដំណើរការធម្មតា (LIVE)';
    try {
      const chat = await bot.telegram.getChat(channel.channelId);
      linkedChatId = chat?.linked_chat_id ? String(chat.linked_chat_id) : null;
      setChannelDiscussionId(channel.channelId, linkedChatId);
      clearChatLookupFailure(channel.channelId);
    } catch (tgErr) {
      setChannelDiscussionId(channel.channelId, null);
      markChatLookupFailure(channel.channelId);
      nextStatus = 'BANNED';
      checkMessage = `Channel មានបញ្ហា ឬត្រូវបាន Ban (${tgErr.message})`;
    }

    const effectiveLinkedId = linkedChatId || channel.discussionChatId || null;
    if (nextStatus === 'LIVE' && effectiveLinkedId && bot?.telegram?.getChatMember) {
      try {
        const botId = bot?.telegram?.botInfo?.id || (await bot.telegram.getMe())?.id;
        if (botId) {
          const member = await bot.telegram.getChatMember(effectiveLinkedId, botId);
          const canDelete =
            member?.status === 'creator' ||
            (member?.status === 'administrator' && member?.can_delete_messages !== false);
          if (!canDelete) {
            checkMessage += ' (⚠️ Bot មិនទាន់មានសិទ្ធិ Delete Messages ក្នុង Discussion Group ទេ)';
          }
        }
      } catch {
        checkMessage += ' (⚠️ Bot មិនទាន់នៅក្នុង Discussion Group ទេ)';
      }
    }

    const updated = await prisma.channel.update({
      where: { id },
      data: {
        status: nextStatus,
        isActive: nextStatus === 'LIVE',
        ...(linkedChatId ? { discussionChatId: linkedChatId } : {}),
      },
    });

    return res.json({
      success: true,
      data: {
        ...updated,
        linkedChatId: effectiveLinkedId,
        commentsEnabled: Boolean(effectiveLinkedId),
      },
      message: checkMessage,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// GET /api/channels/sync-status - ទាញស្ថានភាព Progress នៃការ Restore/Sync វីដេអូ ១០០+
router.get('/sync-status', (_req, res) => {
  return res.json({ success: true, data: getChannelSyncProgress() });
});

// POST /api/channels/purge-free-vip - ស្កេន និងដក Free/Expired Users ចេញពី VIP Channel/Group
router.post('/purge-free-vip', async (req, res) => {
  try {
    const result = await purgeNonVipMembersFromVipChats();
    return res.json({
      success: true,
      data: result,
      message: `បានពិនិត្យ ${result.checkedUsers} នាក់ និងដកចេញ ${result.removedUsers} នាក់ពី VIP Channel`,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/channels/:id/sync-videos - បង្ហោះវីដេអូចាស់ៗដែលខ្វះទៅ Channel នេះជាជំហានៗ
router.post('/:id/sync-videos', async (req, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return res.status(400).json({ success: false, error: 'Invalid channel ID' });
    }
    const ch = await prisma.channel.findUnique({ where: { id } });
    if (!ch) {
      return res.status(404).json({ success: false, error: 'រកមិនឃើញ Channel នេះទេ' });
    }
    if (ch.role === 'SERVICE') {
      return res.status(400).json({ success: false, error: 'SERVICE Channel មិនបង្ហោះវីដេអូទេ' });
    }

    if (jobQueue.isReady()) {
      const jobId = await jobQueue.enqueueChannelSync({ channelId: ch.channelId, role: ch.role });
      if (jobId) {
        return res.status(202).json({
          success: true,
          queued: true,
          jobId,
          message: `បានដាក់ការបង្ហោះវីដេអូទៅ ${ch.name} ជាជំហានៗក្នុង Background Queue ហើយ។`,
        });
      }
    }

    const result = await repostMissingVideosToChannel({ channelId: ch.channelId, role: ch.role });
    return res.json({
      success: true,
      queued: false,
      data: result,
      message: `បានបង្ហោះវីដេអូ ${result.postedCount}/${result.totalMissing} ទៅ ${ch.name} ជោគជ័យ`,
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

// POST /api/channels/recover - Failover / Recover តាម Role (VIP, SERVICE, FREE)
router.post('/recover', async (req, res) => {
  try {
    const { targetRole = 'VIP', new_channel_id, newChannelId, repostVideos = true } = req.body || {};
    const normalizedRole = String(targetRole || 'VIP').trim().toUpperCase();
    if (!VALID_ROLES.has(normalizedRole)) {
      return res.status(400).json({ success: false, error: `Role មិនត្រឹមត្រូវ (${normalizedRole})` });
    }
    const targetId = newChannelId || new_channel_id;
    if (!targetId) {
      return res.status(400).json({ success: false, error: 'newChannelId is required' });
    }

    const { result, videoSyncQueued } = await recoverChannelUseCase({
      targetRole: normalizedRole,
      newChannelId: targetId,
      repostVideos,
    });

    return res.json({
      success: true,
      message:
        result.role === 'VIP'
          ? result.migrationQueued
            ? 'បានស្ដារ VIP Channel ថ្មី និងដាក់ជួរផ្ញើ Invite ទៅសមាជិក VIP ក្នុង Background ជោគជ័យ'
            : `បានស្ដារ VIP Channel ថ្មី និងផ្ញើ Invite ទៅ ${result.sentCount} នាក់ជោគជ័យ`
          : `បានប្ដូរ ${result.role} Channel ទៅកាន់ ${result.newChannelId} ជោគជ័យ`,
      data: { ...result, videoSyncQueued },
    });
  } catch (error) {
    return sendServerError(req, res, error);
  }
});

export default router;
