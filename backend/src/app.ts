import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import morgan from 'morgan';
import path from 'path';
import { config } from './config';
import { errorHandler } from './middleware/error.middleware';
import { apiRouter } from './routes';
import { prisma } from './lib/prisma';
import { seedMasterAdmin } from './seed';
import { startCronJobs } from './jobs/subscription.job';

const app = express();

// Trust nginx reverse proxy (required for rate-limiting and X-Forwarded-For)
app.set('trust proxy', 1);

// Security & utilities
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  hsts: { maxAge: 31536000, includeSubDomains: true },
}));
app.use(cors({ origin: config.corsOrigin, credentials: true }));
app.use(compression());
app.use(morgan(config.nodeEnv === 'development' ? 'dev' : 'combined'));
// Keep the raw bytes too: payment webhooks are signed over the exact body
app.use(express.json({ limit: '10mb', verify: (req, _res, buf) => { (req as express.Request & { rawBody?: Buffer }).rawBody = buf; } }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// Static uploads
// Uploaded files are inert: no script can run from them even if one slips through
app.use('/uploads', express.static(path.join(process.cwd(), config.upload.dir), {
  setHeaders: (res) => {
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox");
    res.setHeader('X-Content-Type-Options', 'nosniff');
  },
}));

// API routes
app.use('/api', apiRouter);

// Health check
app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Error handler (must be last)
app.use(errorHandler);

const start = async () => {
  try {
    await prisma.$connect();
    console.log('✅ PostgreSQL connected via Prisma');

    await seedMasterAdmin();

    // Start background cron jobs
    startCronJobs();

    app.listen(config.port, () => {
      console.log(`🚀 Server running on http://localhost:${config.port}`);
      console.log(`📦 Environment: ${config.nodeEnv}`);
    });
  } catch (err) {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
  }
};

start();

export default app;
