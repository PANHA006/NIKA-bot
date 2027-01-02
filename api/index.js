let cachedApp = null;
let cachedEnsureInit = null;

async function getApp() {
  if (!cachedApp) {
    const [{ bot }, { registerBotHandlers }, { createApiApp, ensureColdStartInit }] =
      await Promise.all([
        import('../backend/src/config/bot.js'),
        import('../backend/src/botHandlers.js'),
        import('../backend/src/api/server.js'),
      ]);
    registerBotHandlers(bot);
    cachedApp = createApiApp({ rateLimit: false, httpLogging: false });
    cachedEnsureInit = ensureColdStartInit;
  }
  return { app: cachedApp, ensureColdStartInit: cachedEnsureInit };
}

export default async function handler(req, res) {
  const { app, ensureColdStartInit } = await getApp();
  await ensureColdStartInit();
  return app(req, res);
}
