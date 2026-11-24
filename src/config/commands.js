/**
 * បញ្ជី Commands សម្រាប់បង្ហាញលើ Telegram Bot Menu Button
 * ចំណាំ៖ Telegram Bot API អនុញ្ញាតតែអក្សរតូច លេខ និងសញ្ញា underscore (_) ប៉ុណ្ណោះ (មិនអនុញ្ញាតសញ្ញា hyphen - ឡើយ)
 */
export const BOT_COMMANDS = [
  { command: 'start', description: '🚀 ចាប់ផ្ដើម និងទទួលសារស្វាគមន៍' },
  { command: 'help', description: '📖 ការណែនាំអំពីរបៀបប្រើប្រាស់' },
  { command: 'profile', description: '👤 មើលព័ត៌មានគណនីរបស់អ្នក' },
  { command: 'video_thumbnail', description: 'ព័ត៌មាន video, Thumbnail និង description' },
  { command: 'payment', description: '💳 ព័ត៌មានបង់ប្រាក់ និងកញ្ចប់សេវាកម្ម' },
];

/**
 * ចុះឈ្មោះ Commands ទៅកាន់ Telegram API ដើម្បីឱ្យប៊ូតុង [Menu] បង្ហាញលើទូរស័ព្ទ User
 * @param {import('telegraf').Telegraf} bot 
 */
export const registerBotMenuCommands = async (bot) => {
  try {
    await bot.telegram.setMyCommands(BOT_COMMANDS);
    console.log('✅ បានចុះឈ្មោះ Bot Commands Menu ទៅកាន់ Telegram ដោយជោគជ័យ!');
  } catch (error) {
    console.warn('⚠️ មិនអាចចុះឈ្មោះ Bot Commands Menu បានទេ (សូមពិនិត្យមើល Token):', error.message);
  }
};
