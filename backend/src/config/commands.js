import { logger } from '../utils/logger.js';

/**
 * បញ្ជី Commands សម្រាប់បង្ហាញលើ Telegram Bot Menu Button
 * ចំណាំ៖ Telegram Bot API អនុញ្ញាតតែអក្សរតូច លេខ និងសញ្ញា underscore (_) ប៉ុណ្ណោះ
 */
export const BOT_COMMANDS = [
  { command: 'start', description: '🚀 ចាប់ផ្ដើម និងមើលស្ថានភាពគណនី' },
  { command: 'join_channel', description: '📢 ទទួល Link ចូល VIP Channel' },
  { command: 'buy_channel', description: '💳 ជាវកញ្ចប់ VIP ($1/ខែ ឬ $5/មួយជីវិត)' },
  { command: 'profile', description: '👤 មើលព័ត៌មានគណនី និងថ្ងៃផុតកំណត់' },
  { command: 'video_thumbnail', description: '🖼️ ទាញយក Thumbnail & ព័ត៌មានវីដេអូ' },
  { command: 'help', description: '📖 បង្ហាញមជ្ឈមណ្ឌលជំនួយ' },
  { command: 'admin', description: '📞 ទំនាក់ទំនង Admin (Customer Support)' },
];

/**
 * ចុះឈ្មោះ Commands ទៅកាន់ Telegram API ដើម្បីឱ្យប៊ូតុង [Menu] បង្ហាញលើទូរស័ព្ទ User
 * @param {import('telegraf').Telegraf} bot 
 */
export const registerBotMenuCommands = async (bot) => {
  try {
    await bot.telegram.setMyCommands(BOT_COMMANDS);
    logger.info('✅ បានចុះឈ្មោះ Bot Commands Menu ទៅកាន់ Telegram ដោយជោគជ័យ!');
  } catch (error) {
    logger.warn({ error: error.message }, '⚠️ មិនអាចចុះឈ្មោះ Bot Commands Menu បានទេ (សូមពិនិត្យមើល Token):');
  }
};
