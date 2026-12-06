import type { FastifyInstance } from 'fastify';
import { getSiteSettings } from './site.service.js';

export async function siteRoutes(app: FastifyInstance): Promise<void> {
  app.get('/site', async () => getSiteSettings());
}
