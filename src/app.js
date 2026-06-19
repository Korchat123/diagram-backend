import cors from 'cors';
import express from 'express';
import { diagramRouter } from './routes/diagramRoutes.js';
import { healthRouter } from './routes/healthRoutes.js';
import repositoryRoutes from './routes/repositoryRoutes.js';
import { errorHandler, notFoundHandler } from './utils/errorMiddleware.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use('/health', healthRouter);
  app.use('/api/repositories', repositoryRoutes);
  app.use('/api/diagrams', diagramRouter);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
