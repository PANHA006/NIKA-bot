import https from 'node:https';
import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';
import { logger } from '../utils/logger.js';


dotenv.config();

const botToken = process.env.BOT_TOKEN;
const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.NODE_TEST_CONTEXT);

// F24 — បើគ្មាន BOT_TOKEN ក្នុង production ត្រូវឈប់ភ្លាម ជំនួសការរត់ដោយ Token ក្លែងក្លាយ
// (Token ក្លែងក្លាយធ្វើឱ្យ Bot មិនដំណើរការ ប៉ុន្តែ API នៅ accept request — ពិបាករកមូលហេតុ)
if (!botToken || botToken === 'your_telegram_bot_token_here') {
  logger.fatal('BOT_TOKEN is not set in .env');
  logger.error('Please set BOT_TOKEN in .env from @BotFather.');

  if (!isTestEnv) {
    process.exit(1);
  }
}

// ក្នុង test អនុញ្ញាត Token ក្លែងក្លាយ ដើម្បីកុំឱ្យ import module បរាជ័យ
// ប្រើ IPv4 (family: 4) ដើម្បីការពារ ETIMEDOUT លើ Docker/AWS ដែលគ្មាន IPv6 routing
// លើ Vercel (VERCEL=1) ប្រើ default agent ដើម្បីជៀសវាង multipart upload (sendPhoto) hang លើ Node 26
const isServerless = Boolean(process.env.VERCEL);
const telegramAgent = new https.Agent({ keepAlive: true, family: 4 });
export const bot = new Telegraf(botToken || 'DUMMY_TOKEN', {
  telegram: isServerless ? {} : { agent: telegramAgent },
});
