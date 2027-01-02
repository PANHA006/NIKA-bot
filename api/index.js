import { bot } from '../backend/src/config/bot.js';
import { registerBotHandlers } from '../backend/src/botHandlers.js';
import { createApiApp, ensureColdStartInit } from '../backend/src/api/server.js';

registerBotHandlers(bot);
const app = createApiApp({ rateLimit: false, httpLogging: false });

export default async function handler(req, res) {
  await ensureColdStartInit();
  return app(req, res);
}
