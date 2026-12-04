/**
 * Application Use Case: Recover / Failover a Channel by Role
 * ដក business orchestration ចេញពី `routes/channels.js` (POST /recover)
 */
export const createRecoverChannelUseCase = ({
  recoverChannel,
  isQueueReady,
  enqueueMigration,
  enqueueVideoSync,
  fallbackRepost,
  onBackgroundError = () => {},
}) => {
  return async ({ targetRole = 'VIP', newChannelId, repostVideos = true }) => {
    const cleanRole = String(targetRole || 'VIP').trim().toUpperCase();
    const isVipRole = cleanRole === 'VIP';
    const queueReady = Boolean(isQueueReady());

    const result = await recoverChannel({
      targetRole,
      newChannelId,
      asyncMigration: isVipRole && queueReady,
    });

    if (isVipRole && result.migrationQueued && queueReady) {
      await enqueueMigration({ newChannelId: result.newChannelId });
    }

    let videoSyncQueued = false;
    if (repostVideos !== false && result.role !== 'SERVICE') {
      if (queueReady) {
        const jobId = await enqueueVideoSync({
          channelId: result.newChannelId,
          role: result.role,
        });
        videoSyncQueued = Boolean(jobId);
      } else {
        fallbackRepost({
          channelId: result.newChannelId,
          role: result.role,
        }).catch(onBackgroundError);
      }
    }

    return {
      result,
      videoSyncQueued,
    };
  };
};
