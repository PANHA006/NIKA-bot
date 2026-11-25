import { Telegraf } from 'telegraf';
import dotenv from 'dotenv';

dotenv.config();

const botToken = process.env.BOT_TOKEN;

if (!botToken || botToken === 'your_telegram_bot_token_here') {
  console.error('\x1b[31m%s\x1b[0m', '❌ ERROR: BOT_TOKEN មិនទាន់ត្រូវបានកំណត់ក្នុងឯកសារ .env នៅឡើយទេ!');
  console.error('សូមបើកឯកសារ .env រួចដាក់ Token ដែលទទួលបានពី @BotFather។\n');
}

export const bot = new Telegraf(botToken || 'DUMMY_TOKEN');
