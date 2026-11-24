import { bot } from './config/bot.js';
import { prisma, connectDatabase } from './database/prisma.js';
import { loggerMiddleware } from './middlewares/logger.js';
import {
  startCommandHandler,
  welcomeButtonHandler,
  infoButtonHandler,
} from './handlers/commands/start.js';
import { textMessageHandler } from './handlers/messages/welcome.js';

// ១. ចុះឈ្មោះ Middlewares
bot.use(loggerMiddleware);

// ២. ចុះឈ្មោះ Commands (/start)
bot.start(startCommandHandler);

// ៣. ចុះឈ្មោះ Button Callback Handlers
bot.action('btn_welcome', welcomeButtonHandler);
bot.action('btn_info', infoButtonHandler);

// ៤. ចុះឈ្មោះ Message Handlers
bot.on('text', textMessageHandler);

// ៥. គ្រប់គ្រង Errors ទូទៅ (Error Handling)
bot.catch((err, ctx) => {
  console.error(`❌ មានបញ្ហា Error កើតឡើងចំពោះ Update ${ctx.updateType}:`, err);
});

// ៦. ចាប់ផ្ដើមដំណើរការ Bot និង Database
const launchBot = async () => {
  try {
    console.log('🔄 កំពុងពិនិត្យការតភ្ជាប់ Database...');
    await connectDatabase();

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
