import { logger } from './logger.js';

/**
 * ពិនិត្យថាតើសារជា Join/Leave Service Message នៅក្នុង Group/Supergroup ឬអត់
 */
export const shouldDeleteServiceMessage = (message, chat) => {
  if (String(process.env.AUTO_DELETE_SERVICE_MESSAGES ?? 'true').toLowerCase() === 'false') {
    return false;
  }
  if (!chat || chat.type === 'private') return false;

  const hasJoined = Array.isArray(message?.new_chat_members) && message.new_chat_members.length > 0;
  const hasLeft = Boolean(message?.left_chat_member);
  return hasJoined || hasLeft;
};

/**
 * លុបសារ "User Joined / User Left" ដោយស្វ័យប្រវត្តិក្នុង Group/Discussion Group
 * ដើម្បីលាក់ Profile និងកុំឱ្យរំខាន Comment thread
 * @returns {Promise<boolean>} true បើជា service message ហើយបានដោះស្រាយរួច
 */
export const handleGroupServiceMessage = async (ctx) => {
  if (!shouldDeleteServiceMessage(ctx?.message, ctx?.chat)) {
    return false;
  }

  try {
    await ctx.deleteMessage();
  } catch (error) {
    logger.warn({ chatId: ctx.chat?.id, error: error.message }, 'Could not delete join/leave service message');
  }
  return true;
};

/**
 * ពិនិត្យថាតើការការពារមាតិកា (ហាម Download / Forward / Screenshot) ត្រូវបានបើកឬអត់
 */
export const isContentProtectionEnabled = () =>
  String(process.env.PROTECT_CHANNEL_CONTENT ?? 'true').toLowerCase() !== 'false';

/**
 * កំណត់ថាតើ Channel role ណាខ្លះត្រូវការពារហាម Forward/Save (ការពារតែ VIP ប៉ុណ្ណោះ; FREE, SERVICE, STORAGE, BACKUP អនុញ្ញាតឱ្យ Admin/User Forward/Download)
 */
export const shouldProtectChannelContent = (role) => {
  if (!isContentProtectionEnabled()) return false;
  return String(role || '').trim().toUpperCase() === 'VIP';
};

/**
 * សិទ្ធិសម្រាប់ Discussion Group៖ អនុញ្ញាតឱ្យ User Comment អក្សរ តែហាម Post វីដេអូ/រូបភាព/File
 */
export const COMMENT_ONLY_PERMISSIONS = {
  can_send_messages: true,
  can_send_audios: false,
  can_send_documents: false,
  can_send_photos: false,
  can_send_videos: false,
  can_send_video_notes: false,
  can_send_voice_notes: false,
  can_send_polls: false,
  can_send_other_messages: false,
  can_add_web_page_previews: false,
};

export const applyCommentOnlyGroupPermissions = async (chatId, telegram) => {
  if (!chatId || typeof telegram?.setChatPermissions !== 'function') return false;
  if (String(process.env.AUTO_ENFORCE_COMMENT_PERMISSIONS ?? 'true').toLowerCase() === 'false') {
    return false;
  }
  try {
    await telegram.setChatPermissions(chatId, COMMENT_ONLY_PERMISSIONS);
    return true;
  } catch {
    return false;
  }
};

const hasRestrictedGroupMedia = (msg) =>
  Boolean(
    msg?.video ||
      msg?.document ||
      msg?.photo ||
      msg?.audio ||
      msg?.voice ||
      msg?.video_note ||
      msg?.animation ||
      msg?.sticker
  );

/**
 * លុបវីដេអូ/File ដែល Member ធម្មតាព្យាយាម Post ក្នុង Discussion Group (លើកលែង Admin / Anonymous Admin / Channel Forward)
 */
export const handleUnauthorizedGroupMedia = async (ctx) => {
  const chat = ctx?.chat;
  const msg = ctx?.message;
  if (!chat || chat.type === 'private' || !msg) return false;
  if (!hasRestrictedGroupMedia(msg)) return false;

  // អនុញ្ញាតឱ្យ Channel Auto-Forward, Sender Chat (Channel/Group Anonymous), និង GroupAnonymousBot (1087968824)
  if (msg.is_automatic_forward || msg.sender_chat || ctx.from?.id === 1087968824) {
    return false;
  }

  // ពិនិត្យសិទ្ធិ Admin ប្រសិនបើជា User ធម្មតា
  if (ctx.from?.id && typeof ctx.telegram?.getChatMember === 'function') {
    const member = await ctx.telegram.getChatMember(chat.id, ctx.from.id).catch(() => null);
    if (member && (member.status === 'administrator' || member.status === 'creator')) {
      return false;
    }
  }

  try {
    await ctx.deleteMessage();
    return true;
  } catch {
    return false;
  }
};
