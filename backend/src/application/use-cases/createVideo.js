import { normalizeVideoStatus } from '../../domain/video/videoRules.js';

/**
 * Application Use Case: Create Video Thumbnail (Strict Channel-Only)
 * ដក orchestration ចេញពី `routes/thumbnails.js` (POST /api/thumbnails)
 */
export const createCreateVideoUseCase = ({
  uploadMedia,
  createThumbnailRecord,
  syncEpisodes,
  postToTargets,
}) => {
  return async ({
    videoTitle,
    videoThumbnail,
    description,
    sendAs = 'DOCUMENT',
    status = 'ONGOING',
    postTargets,
    postToChannel,
    episodes,
  }) => {
    const normalizedStatus = normalizeVideoStatus(status);
    const normalizedSendAs =
      String(sendAs || 'DOCUMENT').toUpperCase() === 'PHOTO' ? 'PHOTO' : 'DOCUMENT';

    const storedMedia = await uploadMedia(videoThumbnail);
    const resolvedThumbnail = storedMedia.url;

    const record = await createThumbnailRecord({
      videoTitle,
      videoThumbnail: resolvedThumbnail,
      description,
      status: normalizedStatus,
    });

    const syncedEpisodes =
      Array.isArray(episodes) && episodes.length > 0
        ? await syncEpisodes(record.id, episodes)
        : [];

    // Strict Channel-Only: bot ត្រូវបានបិទជានិច្ច
    const targets = postTargets
      ? {
          bot: false,
          free: Boolean(postTargets.free),
          vip: Boolean(postTargets.vip),
          backup: Boolean(postTargets.backup),
          storage: postTargets.storage !== false,
        }
      : postToChannel === false
      ? { bot: false, free: false, vip: false, backup: false, storage: false }
      : { bot: false, free: true, vip: true, backup: true, storage: true };

    const anyTargetSelected =
      targets.free || targets.vip || targets.backup || targets.storage;

    const postResult = anyTargetSelected
      ? await postToTargets({
          thumbnailId: record.id,
          videoTitle,
          videoThumbnail: resolvedThumbnail,
          description,
          status: normalizedStatus,
          sendAs: normalizedSendAs,
          targets,
        })
      : {
          postedChannels: [],
          failedChannels: [],
          botSentCount: 0,
          botFailedCount: 0,
          sentPosts: [],
        };

    return {
      record,
      episodes: syncedEpisodes,
      postResult,
      channelPosted: postResult.postedChannels.length > 0,
    };
  };
};
