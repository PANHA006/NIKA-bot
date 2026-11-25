import express from 'express';
import cors from 'cors';
import usersRouter from './routes/users.js';
import thumbnailsRouter from './routes/thumbnails.js';
import statsRouter from './routes/stats.js';
import paymentRouter from './routes/payment.js';
import broadcastRouter from './routes/broadcast.js';

export const createApiApp = () => {
  const app = express();

  // Middlewares
  app.use(cors());
  app.use(express.json());

  // Health check
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', service: 'Telegram Bot & Admin API' });
  });

  // Mount API Routes
  app.use('/api/users', usersRouter);
  app.use('/api/thumbnails', thumbnailsRouter);
  app.use('/api/stats', statsRouter);
  app.use('/api/payment', paymentRouter);
  app.use('/api/broadcast', broadcastRouter);

  return app;
};

export const startApiServer = (port = process.env.PORT || 5000) => {
  const app = createApiApp();
  return app.listen(port, () => {
    console.log(`🌐 Admin REST API Server កំពុងដំណើរការលើ http://localhost:${port}`);
  });
};
