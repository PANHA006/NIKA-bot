import { escapeHtml } from '../channel/masking.js';

export const VIDEO_STATUSES = Object.freeze({
  ONGOING: 'ONGOING',
  COMPLETE: 'COMPLETE',
});

export const normalizeVideoStatus = (status) => {
  return String(status || VIDEO_STATUSES.ONGOING).trim().toUpperCase() === VIDEO_STATUSES.COMPLETE
    ? VIDEO_STATUSES.COMPLETE
    : VIDEO_STATUSES.ONGOING;
};

export const buildVideoCaption = (
  videoTitle,
  description,
  status = VIDEO_STATUSES.ONGOING,
  { episodeCount } = {}
) => {
  const safeTitle = escapeHtml(videoTitle);
  const hasEpisodeCount =
    episodeCount !== null && episodeCount !== undefined && episodeCount !== '';
  const countNum = Number(episodeCount);
  const episodeLine =
    hasEpisodeCount && Number.isFinite(countNum) && countNum >= 0
      ? `\n🎞️ <b>រឿងមាន:</b> ${countNum} ភាគ`
      : '';
  const statusLine =
    normalizeVideoStatus(status) === VIDEO_STATUSES.COMPLETE
      ? '\n✅ <b>ស្ថានភាព:</b> មានដល់ចប់ (Complete)'
      : '\n⏳ <b>ស្ថានភាព:</b> នៅមានភាគបន្ត (Ongoing)';
  const safeDesc = description ? `\n\n${escapeHtml(description)}` : '';
  return `🎬 <b>${safeTitle}</b>${episodeLine}${statusLine}${safeDesc}`;
};

export const parseMediaInput = (videoThumbnail) => {
  const dataUrlMatch =
    typeof videoThumbnail === 'string'
      ? videoThumbnail.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/)
      : null;

  const mediaInput = dataUrlMatch
    ? {
        source: Buffer.from(dataUrlMatch[2], 'base64'),
        filename: `thumbnail.${dataUrlMatch[1] === 'jpeg' ? 'jpg' : dataUrlMatch[1]}`,
      }
    : videoThumbnail;

  return { mediaInput, isDataUrl: Boolean(dataUrlMatch) };
};

/**
 * គណនាស្ថានភាព Channel Coverage សម្រាប់ Video មួយ (បានបង្ហោះប៉ុន្មាន / ខ្វះ Channel ណាខ្លះ)
 */
export const computeVideoChannelCoverage = (sentPosts = [], activeChannels = []) => {
  const posts = Array.isArray(sentPosts) ? sentPosts : [];
  const postedChatIds = new Set(
    posts.filter((p) => p?.chatId && p?.messageId).map((p) => String(p.chatId))
  );

  const posted = [];
  const missing = [];

  for (const ch of activeChannels) {
    if (!ch?.channelId || ch.role === 'SERVICE') continue;
    const item = { role: ch.role, name: ch.name, channelId: String(ch.channelId) };
    if (postedChatIds.has(String(ch.channelId))) {
      posted.push(item);
    } else {
      missing.push(item);
    }
  }

  return {
    posted,
    missing,
    postedCount: posted.length,
    totalTarget: posted.length + missing.length,
  };
};
