import type { FastifyInstance } from 'fastify';
import { r2Storage, storageConfigured } from '../../integrations/storage/r2.storage.js';

// Public read path for uploaded files. The R2 bucket stays private; keys are
// unguessable and every uploaded key is immutable, so the response is cached
// hard. Keys look like editions/<edition id>/<uuid>.jpg.
export async function mediaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/media/*', async (request, reply) => {
    if (!storageConfigured()) {
      return reply.status(503).send({ error: 'StorageNotConfigured' });
    }
    const raw = (request.params as { '*': string })['*'] ?? '';
    let key = raw;
    try {
      key = decodeURIComponent(raw);
    } catch {
      return reply.status(400).send({ error: 'BadKey' });
    }
    if (!key) return reply.status(404).send({ error: 'NotFound' });

    try {
      const object = await r2Storage.get(key);
      if (!object) return reply.status(404).send({ error: 'NotFound' });
      reply.header('Content-Type', object.contentType);
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      if (object.contentLength !== undefined) reply.header('Content-Length', object.contentLength);
      return reply.send(object.body);
    } catch (error) {
      request.log.error({ err: error, key }, 'media read failed');
      return reply.status(502).send({ error: 'StorageError' });
    }
  });
}
