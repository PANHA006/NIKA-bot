import { Markup } from 'telegraf';

/**
 * ប៊ូតុង Keyboard ខាងក្រោមអេក្រង់ (Persistent Reply Keyboard)
 * បង្ហាញនៅខាងក្រោមរហូត ដើម្បីឱ្យ User ងាយស្រួលចុចដោយមិនបាច់វាយ Command
 */
export const mainMenuKeyboard = Markup.keyboard([
  ['📢 ចូល VIP Channel', '💳 ជាវកញ្ចប់ ($1 / $5)'],
  ['👤 គណនីរបស់ខ្ញុំ', '🖼️ Video Thumbnail'],
  ['📖 ការណែនាំ (Help)', '📞 ទាក់ទង Admin'],
])
  .resize() // បង្រួមទំហំប៊ូតុងឱ្យស្អាតសមល្មមនឹងទូរស័ព្ទ
  .persistent(); // ឱ្យប៊ូតុងនៅជាប់ខាងក្រោមរហូត ទោះបី User បិទ ឬវាយអក្សរក៏ដោយ

/**
 * ឈ្មោះប៊ូតុងសម្រាប់ប្រើជាមួយ bot.hears()
 */
export const KEYBOARD_BUTTONS = {
  MY_CHANNEL: '📢 ចូល VIP Channel',
  PAYMENT: '💳 ជាវកញ្ចប់ ($1 / $5)',
  PROFILE: '👤 គណនីរបស់ខ្ញុំ',
  VIDEO_THUMBNAIL: '🖼️ Video Thumbnail',
  HELP: '📖 ការណែនាំ (Help)',
  SUPPORT: '📞 ទាក់ទង Admin',
};
