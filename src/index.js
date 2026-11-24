import { bot } from './config/bot.js';
import { prisma, connectDatabase } from './database/prisma.js';
import { registerBotMenuCommands } from './config/commands.js';
import { loggerMiddleware } from './middlewares/logger.js';

// Import Handlers
import {
  startCommandHandler,
  welcomeButtonHandler,
  infoButtonHandler,
} from './handlers/commands/start.js';
import {
  helpCommandHandler,
  helpThumbHandler,
  helpPayHandler,
  helpProfileHandler,
  helpSupportHandler,
  helpBackHandler,
} from './handlers/commands/help.js';
import { profileCommandHandler } from './handlers/commands/profile.js';
import {
  videoThumbnailCommandHandler,
  videoThumbnailButtonHandler,
} from './handlers/commands/videoThumbnail.js';
import {
  paymentCommandHandler,
  paymentKhqrHandler,
  paymentAdminHandler,
} from './handlers/commands/payment.js';
import { textMessageHandler } from './handlers/messages/welcome.js';

// ១. ចុះឈ្មោះ Middlewares
bot.use(loggerMiddleware);

// ២. ចុះឈ្មោះ Commands ទាំង ៥
bot.start(startCommandHandler);
bot.help(helpCommandHandler);
bot.command('profile', profileCommandHandler);
bot.command('video_thumbnail', videoThumbnailCommandHandler);
bot.command('video-thumbnail', videoThumbnailCommandHandler); // Alias សម្រាប់គាំទ្រសញ្ញា hyphen
bot.command('payment', paymentCommandHandler);

// ៣. ចុះឈ្មោះ Button Callback Handlers (Inline Buttons)
bot.action('btn_welcome', welcomeButtonHandler);
bot.action('btn_info', infoButtonHandler);
bot.action('btn_thumb_yt', videoThumbnailButtonHandler);
bot.action('btn_thumb_help', videoThumbnailButtonHandler);
bot.action('btn_pay_khqr', paymentKhqrHandler);
bot.action('btn_pay_admin', paymentAdminHandler);

// Help Buttons Callback Handlers
bot.action('help_thumb', helpThumbHandler);
bot.action('help_pay', helpPayHandler);
bot.action('help_profile', helpProfileHandler);
bot.action('help_support', helpSupportHandler);
bot.action('help_back', helpBackHandler);

// ៤. ចុះឈ្មោះ Message Handlers
bot.on('text', textMessageHandler);

// ៥. គ្រប់គ្រង Errors ទូទៅ (Error Handling)
bot.catch((err, ctx) => {
  console.error(`❌ មានបញ្ហា Error កើតឡើងចំពោះ Update ${ctx.updateType}:`, err);
});

// ៦. ចាប់ផ្ដើមដំណើរការ Bot
const launchBot = async () => {
  try {
    console.log('🔄 កំពុងពិនិត្យការតភ្ជាប់ Database...');
    await connectDatabase();

    console.log('📋 កំពុងចុះឈ្មោះ Telegram Commands Menu...');
    await registerBotMenuCommands(bot);

    console.log('🚀 កំពុងដំណើរការ Telegram Bot...');
    await bot.launch();
    console.log('✅ Bot បានដំណើរការជោគជ័យ និងកំពុងរង់ចាំទទួលសារ (Listening)...');
  } catch (error) {
    if (error.response?.error_code === 401) {
      console.error('\x1b[31m%s\x1b[0m', '❌ BOT TOKEN មិនត្រឹមត្រូវ! សូមពិនិត្យមើល Token ក្នុងឯកសារ .env ម្តងទៀត។');
    } else {
      console.error('❌ បរាជ័យក្នុងការ Launch Bot:', error.message);
    }
  }
};

launchBot();

// Graceful Stop ពេលបិទកម្មវិធី (Ctrl+C ឬ Kill Process)
const gracefulShutdown = async (signal) => {
  console.log(`\n🛑 ទទួលបានសញ្ញា ${signal}។ កំពុងបិទ Bot និងផ្ដាច់ Database...`);
  bot.stop(signal);
  await prisma.$disconnect();
  console.log('👋 បានបិទប្រព័ន្ធដោយសុវត្ថិភាព។');
  process.exit(0);
};

process.once('SIGINT', () => gracefulShutdown('SIGINT'));
process.once('SIGTERM', () => gracefulShutdown('SIGTERM'));
