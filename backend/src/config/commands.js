/**
 * បញ្ជី Commands សម្រាប់បង្ហាញលើ Telegram Bot Menu Button
 * ចំណាំ៖ Telegram Bot API អនុញ្ញាតតែអក្សរតូច លេខ និងសញ្ញា underscore (_) ប៉ុណ្ណោះ
 */
export const BOT_COMMANDS = [
  { command: 'start', description: '🚀 ចាប់ផ្ដើម និងជ្រើសរើសកញ្ចប់ VIP' },
  { command: 'payment', description: '💳 ជាវកញ្ចប់ $1/ខែ ឬ $5/មួយជីវិត' },
  { command: 'mychannel', description: '📢 ទទួល Link ចូល Channel (ពេល Channel ខូច)' },
  { command: 'profile', description: '👤 មើលព័ត៌មានគណនី និងស្ថានភាព VIP' },
  { command: 'help', description: '📖 ការណែនាំអំពីរបៀបប្រើប្រាស់' },
  { command: 'video_thumbnail', description: '🖼️ ព័ត៌មាន Video & Thumbnail' },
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
