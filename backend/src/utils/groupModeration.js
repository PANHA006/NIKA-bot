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
    console.warn(`⚠️ មិនអាចលុបសារ Join/Leave ក្នុង ${ctx.chat?.id}:`, error.message);
  }
  return true;
};
