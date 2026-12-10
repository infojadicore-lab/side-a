import type { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { requireGoogleUser } from '../../plugins/googleAuth.js';
import { createEditionSong, listEditionSongs, voteEditionSong } from './editionSongs.service.js';
import { createEditionSongSchema, editionSongVoteSchema } from './editionSongs.schema.js';
import { savePickCover } from './editionSongs.upload.js';

const idSchema = z.string().uuid();

function replyError(reply: FastifyReply, error: unknown): unknown {
  const err = error as Error & { statusCode?: number };
  return reply.status(err.statusCode ?? 500).send({ error: err.message });
}

export async function editionSongRoutes(app: FastifyInstance): Promise<void> {
  // Both boards for one edition. The public page reads this once and renders
  // Side A picks and room picks separately.
  app.get('/editions/:id/songs', async (request, reply) => {
    const parsed = idSchema.safeParse((request.params as { id?: string }).id);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid edition id' });
    try {
      return await listEditionSongs(parsed.data);
    } catch (e) {
      return replyError(reply, e);
    }
  });

  // Attendee submissions are Google-gated and always land on the room board.
  app.post(
    '/editions/:id/songs',
    { preHandler: [requireGoogleUser] },
    async (request, reply) => {
      const parsedId = idSchema.safeParse((request.params as { id?: string }).id);
      if (!parsedId.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid edition id' });
      const parsed = createEditionSongSchema.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
      const user = request.googleUser!;
      const author = (user.displayName ?? user.email?.split('@')[0] ?? 'Guest').trim().split(/\s+/)[0] || 'Guest';
      try {
        const song = await createEditionSong({
          editionId: parsedId.data,
          board: 'public',
          title: parsed.data.title,
          artist: parsed.data.artist,
          note: parsed.data.note ?? null,
          link: parsed.data.link ?? null,
          coverUrl: parsed.data.cover_url ?? null,
          authorName: author.slice(0, 60),
          authorGoogleId: user.googleId,
        });
        return reply.status(201).send({ song });
      } catch (e) {
        return replyError(reply, e);
      }
    },
  );

  // Cover art upload for attendees. Returns an object key the create call can
  // store as `cover_url`.
  app.post(
    '/edition-picks/cover',
    { preHandler: [requireGoogleUser] },
    async (request, reply) => {
      const result = await savePickCover(request);
      if ('statusCode' in result) {
        return reply.status(result.statusCode).send({ error: 'ValidationError', message: result.message });
      }
      return { key: result.key };
    },
  );

  app.post(
    '/edition-songs/:id/vote',
    { preHandler: [requireGoogleUser] },
    async (request, reply) => {
      const parsedId = idSchema.safeParse((request.params as { id?: string }).id);
      if (!parsedId.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid song id' });
      const parsed = editionSongVoteSchema.safeParse(request.body);
      if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
      try {
        const song = await voteEditionSong(parsedId.data, request.googleUser!.googleId, parsed.data.direction);
        return { song };
      } catch (e) {
        return replyError(reply, e);
      }
    },
  );
}
