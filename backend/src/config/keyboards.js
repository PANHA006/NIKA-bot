import { Markup } from 'telegraf';

/**
 * ឈ្មោះប៊ូតុងសម្រាប់ប្រើជាមួយ bot.hears() និង mainMenuKeyboard
 */
export const KEYBOARD_BUTTONS = {
  MY_CHANNEL: '📢 VIP Channel',
  PAYMENT: '💳 Buy VIP',
  PROFILE: '👤 Profile',
  VIDEO_THUMBNAIL: '🖼️ Video',
  HELP: '📖 Help',
  SUPPORT: '📞 Admin',
};

/**
 * ប៊ូតុង Keyboard ខាងក្រោមអេក្រង់ (Persistent Reply Keyboard)
 * បង្ហាញនៅខាងក្រោមរហូត ដើម្បីឱ្យ User ងាយស្រួលចុចដោយមិនបាច់វាយ Command
 */
export const mainMenuKeyboard = Markup.keyboard([
  [KEYBOARD_BUTTONS.MY_CHANNEL, KEYBOARD_BUTTONS.PAYMENT],
  [KEYBOARD_BUTTONS.PROFILE, KEYBOARD_BUTTONS.VIDEO_THUMBNAIL],
  [KEYBOARD_BUTTONS.HELP, KEYBOARD_BUTTONS.SUPPORT],
])
  .resize() // បង្រួមទំហំប៊ូតុងឱ្យស្អាតសមល្មមនឹងទូរស័ព្ទ
  .persistent(); // ឱ្យប៊ូតុងនៅជាប់ខាងក្រោមរហូត ទោះបី User បិទ ឬវាយអក្សរក៏ដោយ
