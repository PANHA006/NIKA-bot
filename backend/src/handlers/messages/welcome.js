/**
 * Handle incoming text messages
 * ឆ្លើយតបសារស្វាគមន៍នៅពេល User ផ្ញើសារអក្សរធម្មតា (ឧ. hello, hi, សួស្តី)
 */
export const textMessageHandler = async (ctx) => {
  const text = ctx.message?.text?.toLowerCase() || '';
  const firstName = ctx.from?.first_name || 'អ្នកទាំងអស់គ្នា';

  // បើ User ផ្ញើសារពាក្យស្វាគមន៍
  if (text.includes('hello') || text.includes('hi') || text.includes('សួស្តី') || text.includes('សួស្ដី')) {
    await ctx.reply(`👋 សួស្ដី ${firstName}! រីករាយដែលបានស្គាល់។ សូមចុច /start ដើម្បីបើកម៉ឺនុយពេញលេញ។`);
    return;
  }

  // សារទូទៅ
  await ctx.reply(`🤖 ខ្ញុំបានទទួលសាររបស់អ្នកហើយ៖ "${ctx.message.text}"\nសូមចុច /start ដើម្បីមើលជម្រើសផ្សេងៗ។`);
};
