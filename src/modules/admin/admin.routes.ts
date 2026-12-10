import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { syncEditionSchema } from '../editions/editions.schema.js';
import { syncEditionSpotsSold, listEditions } from '../editions/editions.service.js';
import {
  createEditionSong,
  deleteEditionSong,
  listEditionSongs,
  updateEditionSong,
} from '../editions/editionSongs.service.js';
import {
  createEditionSongSchema,
  updateEditionSongSchema,
} from '../editions/editionSongs.schema.js';
import { savePickCover } from '../editions/editionSongs.upload.js';
import { syncMerchSold } from '../merch/merch.service.js';
import { syncMerchSchema } from '../merch/merch.schema.js';
import { pickBoardEntry } from '../recommendations/board.service.js';
import { sql } from '../../db/index.js';
import { requireAdmin } from '../../plugins/googleAuth.js';
import {
  createMerch,
  updateMerch,
  toggleMerchPublish,
  deleteMerch,
  listMerch,
} from '../merch/merch.service.js';
import { createMerchSchema } from '../merch/merch.schema.js';
import { getSiteSettings, saveSiteSettings } from '../site/site.service.js';
import { updateSongArtwork } from '../songs/songs.service.js';
import {
  editionFlyerKey,
  editionPhotoKey,
  imageExtension,
  isStorageKey,
  r2Storage,
  storageConfigured,
} from '../../integrations/storage/r2.storage.js';

const MAX_PHOTOS_PER_EDITION = 24;

class PhotoError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function photosFromMeta(meta: unknown): string[] {
  const value = (meta as { photos?: unknown } | null)?.photos;
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is string => typeof row === 'string' && row.trim().length > 0);
}

function withPhotos(meta: Record<string, unknown>, photos: string[]): Record<string, unknown> {
  const next = { ...meta };
  if (photos.length > 0) next.photos = photos;
  else delete next.photos;
  return next;
}

function withFlyer(meta: Record<string, unknown>, flyer: string | null): Record<string, unknown> {
  const next = { ...meta };
  if (flyer) next.flyer = flyer;
  else delete next.flyer;
  return next;
}

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  // Every /api/admin/* route requires an allowlisted Google identity.
  app.addHook('preHandler', requireAdmin);

  app.post('/admin/sync/editions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = syncEditionSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    try {
      const edition = await syncEditionSpotsSold(id, parsed.data.spotsSold);
      return { edition };
    } catch (e) {
      return reply.status(404).send({ error: 'NotFound', message: (e as Error).message });
    }
  });

  app.post('/admin/sync/merch', async (request, reply) => {
    const parsed = syncMerchSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    try {
      const item = await syncMerchSold(parsed.data.sku, parsed.data.sold, parsed.data.delta);
      return { item };
    } catch (e) {
      return reply.status(404).send({ error: 'NotFound', message: (e as Error).message });
    }
  });

  // Board: stakeholder picks any entry — closes the week (picked + all other queued -> archived)
  app.post('/admin/board/pick', async (request, reply) => {
    const { id } = (request.body as { id?: string }) ?? {};
    if (!id) return reply.status(400).send({ error: 'ValidationError', message: 'id required' });
    try {
      const res = await pickBoardEntry(id);
      return res;
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      return reply.status(err.statusCode ?? 500).send({ error: err.message });
    }
  });

  app.get('/admin/board', async () => {
    const board = await sql`select id, name, track, why, link, upvotes, downvotes, score, status, created_at from recommendations where status = 'queued' order by score desc, created_at asc limit 12`;
    return { board };
  });

  // Site settings — FAQ and the board voting close time.
  const siteSettingsSchema = z.object({
    voteClosesAt: z.string().nullable().optional(),
    faq: z
      .array(z.object({ question: z.string().min(1), answer: z.string().min(1) }))
      .optional(),
  });

  app.get('/admin/site', async () => getSiteSettings());

  app.patch('/admin/site', async (request, reply) => {
    const parsed = siteSettingsSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    return saveSiteSettings(parsed.data);
  });

  // Song artwork, edited from the admin board archive.
  app.patch('/admin/songs/:id/artwork', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = z.object({ imageUrl: z.string().nullable() }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    try {
      const song = await updateSongArtwork(id, parsed.data.imageUrl?.trim() || null);
      return { song };
    } catch (e) {
      return reply.status(404).send({ error: (e as Error).message });
    }
  });

  // Editions CRUD — every field is optional except the server-assigned idx.
  // Blank strings from the admin form become null so the public site can tell
  // "not set yet" apart from a real empty value.
  const blankToNull = (value: unknown): unknown => {
    if (typeof value !== 'string') return value;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  };

  const optionalText = (max: number) =>
    z.preprocess(blankToNull, z.string().max(max).nullable()).optional();

  const optionalDate = z
    .preprocess(
      blankToNull,
      z
        .string()
        .refine((value) => !Number.isNaN(Date.parse(value)), 'Enter a valid date and time')
        .nullable(),
    )
    .optional();

  const optionalUrl = z
    .preprocess(blankToNull, z.string().url('Enter a valid URL').nullable())
    .optional();

  const editionFields = {
    name: optionalText(200),
    kind: z.enum(['physical', 'virtual']).optional(),
    album: optionalText(300),
    artist: optionalText(300),
    date: optionalDate,
    venue: optionalText(300),
    price: z.number().int().min(0).nullable().optional(),
    capacity: z.number().int().positive().nullable().optional(),
    status: z.enum(['draft', 'upcoming', 'past']).optional(),
    tix_africa_url: optionalUrl,
    tix_africa_event_id: optionalText(200),
    admin_song_cap: z.number().int().min(0).max(10).optional(),
    public_song_cap: z.number().int().min(0).max(10).optional(),
    meta: z.record(z.string(), z.unknown()).nullable().optional(),
  };

  // Separate schemas: .partial() would re-apply create defaults on PATCH and
  // silently overwrite kind/status.
  const editionCreateSchema = z.object({
    ...editionFields,
    kind: z.enum(['physical', 'virtual']).default('physical'),
    status: z.enum(['draft', 'upcoming', 'past']).default('upcoming'),
  });
  const editionPatchSchema = z.object(editionFields);

  // An upcoming edition without a date is a draft. It stays out of every
  // public query until it has a date and is switched to upcoming.
  const publishStatus = (status: string, date: string | null | undefined): string =>
    status === 'upcoming' && !date ? 'draft' : status;

  // Admin list: same shape as the public list, but drafts are included.
  app.get('/admin/editions', async (request, reply) => {
    const parsed = z
      .object({
        page: z.coerce.number().int().min(1).default(1),
        limit: z.coerce.number().int().min(1).max(50).default(5),
      })
      .safeParse(request.query);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    return listEditions({ ...parsed.data, includeDrafts: true });
  });

  app.post('/admin/editions', async (request, reply) => {
    const parsed = editionCreateSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    const d = parsed.data;
    const adminCap = d.admin_song_cap ?? 5;
    const publicCap = d.public_song_cap ?? 5;
    if (adminCap + publicCap > 10) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: 'Side A picks and room picks cannot add up to more than 10.',
      });
    }
    try {
      // Advisory lock to serialize idx assignment (display sequential, linked by uuid)
      await sql`select pg_advisory_xact_lock(hashtext('editions_idx'))`;
      const maxRow = await sql<{ max: number | null }[]>`select max(idx) as max from editions`;
      const nextIdx = ((maxRow[0] as { max: number | null }).max ?? 0) + 1;
      const status = publishStatus(d.status, d.date);
      const rows = await sql<{ id: string }[]>`
        insert into editions (idx, name, kind, album, artist, date, venue, price, capacity, status, tix_africa_url, tix_africa_event_id, admin_song_cap, public_song_cap, meta)
        values (${nextIdx}, ${d.name ?? null}, ${d.kind}, ${d.album ?? null}, ${d.artist ?? null}, ${d.date ?? null}, ${d.venue ?? null}, ${d.price ?? null}, ${d.capacity ?? null}, ${status}, ${d.tix_africa_url ?? null}, ${d.tix_africa_event_id ?? null}, ${adminCap}, ${publicCap}, ${d.meta ? sql.json(d.meta as never) : null})
        returning id
      `;
      const id = (rows[0] as { id: string }).id;
      const edition = await sql`select id, idx, name, kind, album, artist, date, venue, price, capacity, spots_sold, status, tix_africa_url, tix_africa_event_id, admin_song_cap, public_song_cap, meta from editions where id = ${id}`;
      return reply.status(201).send({ edition: edition[0] });
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('duplicate') || msg.includes('unique')) return reply.status(409).send({ error: 'Conflict', message: msg });
      return reply.status(500).send({ error: msg });
    }
  });

  app.patch('/admin/editions/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = editionPatchSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    const d = parsed.data;
    // Build dynamic update via sql helper
    const existingRows = await sql<{
      status: string;
      date: string | null;
      admin_song_cap: number;
      public_song_cap: number;
    }[]>`select status, date, admin_song_cap, public_song_cap from editions where id = ${id}`;
    if (existingRows.length === 0) return reply.status(404).send({ error: 'NotFound' });
    const existing = existingRows[0] as {
      status: string;
      date: string | null;
      admin_song_cap: number;
      public_song_cap: number;
    };
    const nextDate = d.date !== undefined ? d.date : existing.date;
    const nextStatus = publishStatus(d.status ?? existing.status, nextDate);
    const nextAdminCap = d.admin_song_cap ?? existing.admin_song_cap;
    const nextPublicCap = d.public_song_cap ?? existing.public_song_cap;
    if (nextAdminCap + nextPublicCap > 10) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: 'Side A picks and room picks cannot add up to more than 10.',
      });
    }
    // Use json_build approach: update only provided fields
    if (d.name !== undefined) await sql`update editions set name = ${d.name} where id = ${id}`;
    if (d.kind !== undefined) await sql`update editions set kind = ${d.kind} where id = ${id}`;
    if (d.album !== undefined) await sql`update editions set album = ${d.album} where id = ${id}`;
    if (d.artist !== undefined) await sql`update editions set artist = ${d.artist} where id = ${id}`;
    if (d.date !== undefined) await sql`update editions set date = ${d.date} where id = ${id}`;
    if (d.venue !== undefined) await sql`update editions set venue = ${d.venue} where id = ${id}`;
    if (d.price !== undefined) await sql`update editions set price = ${d.price} where id = ${id}`;
    if (d.capacity !== undefined) await sql`update editions set capacity = ${d.capacity} where id = ${id}`;
    if (d.status !== undefined || nextStatus !== existing.status) {
      await sql`update editions set status = ${nextStatus} where id = ${id}`;
    }
    if (d.tix_africa_url !== undefined) await sql`update editions set tix_africa_url = ${d.tix_africa_url} where id = ${id}`;
    if (d.tix_africa_event_id !== undefined) await sql`update editions set tix_africa_event_id = ${d.tix_africa_event_id} where id = ${id}`;
    if (d.admin_song_cap !== undefined) await sql`update editions set admin_song_cap = ${d.admin_song_cap} where id = ${id}`;
    if (d.public_song_cap !== undefined) await sql`update editions set public_song_cap = ${d.public_song_cap} where id = ${id}`;
    if (d.meta !== undefined) await sql`update editions set meta = ${d.meta ? sql.json(d.meta as never) : null} where id = ${id}`;
    const rows = await sql`select id, idx, name, kind, album, artist, date, venue, price, capacity, spots_sold, status, tix_africa_url, tix_africa_event_id, admin_song_cap, public_song_cap, meta from editions where id = ${id}`;
    return { edition: rows[0] };
  });

  // Edition song boards. Side A picks are added here, in the same edition
  // workflow, so admins do not have to create an edition and then hunt for a
  // separate upload screen.
  app.get('/admin/editions/:id/songs', async (request, reply) => {
    const parsedId = z.string().uuid().safeParse((request.params as { id?: string }).id);
    if (!parsedId.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid edition id' });
    try {
      return await listEditionSongs(parsedId.data, { includeHidden: true });
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      return reply.status(err.statusCode ?? 500).send({ error: err.message });
    }
  });

  app.post('/admin/editions/:id/songs', async (request, reply) => {
    const parsedId = z.string().uuid().safeParse((request.params as { id?: string }).id);
    if (!parsedId.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid edition id' });
    const parsed = createEditionSongSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    try {
      const song = await createEditionSong({
        editionId: parsedId.data,
        board: 'admin',
        title: parsed.data.title,
        artist: parsed.data.artist,
        note: parsed.data.note ?? null,
        link: parsed.data.link ?? null,
        coverUrl: parsed.data.cover_url ?? null,
        authorName: 'Side A',
      });
      return reply.status(201).send({ song });
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      return reply.status(err.statusCode ?? 500).send({ error: err.message });
    }
  });

  app.patch('/admin/edition-songs/:id', async (request, reply) => {
    const parsedId = z.string().uuid().safeParse((request.params as { id?: string }).id);
    if (!parsedId.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid song id' });
    const parsed = updateEditionSongSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    try {
      const song = await updateEditionSong(parsedId.data, parsed.data);
      return { song };
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      return reply.status(err.statusCode ?? 500).send({ error: err.message });
    }
  });

  app.delete('/admin/edition-songs/:id', async (request, reply) => {
    const parsedId = z.string().uuid().safeParse((request.params as { id?: string }).id);
    if (!parsedId.success) return reply.status(400).send({ error: 'ValidationError', message: 'Invalid song id' });
    try {
      await deleteEditionSong(parsedId.data);
      return { ok: true };
    } catch (e) {
      const err = e as Error & { statusCode?: number };
      return reply.status(err.statusCode ?? 500).send({ error: err.message });
    }
  });

  // Event flyer. When an edition has one, the public hero shows the flyer
  // instead of the recap video placeholder. The key lives in meta.flyer.
  app.post('/admin/editions/:id/flyer', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!storageConfigured()) {
      return reply.status(503).send({
        error: 'StorageNotConfigured',
        message: 'Set the R2 settings to upload a flyer, or paste a flyer image link.',
      });
    }
    if (!request.isMultipart()) {
      return reply.status(400).send({ error: 'ValidationError', message: 'Send multipart/form-data with one image.' });
    }
    const rows = await sql<{ meta: Record<string, unknown> | null }[]>`select meta from editions where id = ${id}`;
    if (rows.length === 0) return reply.status(404).send({ error: 'NotFound' });
    const meta = { ...((rows[0] as { meta: Record<string, unknown> | null }).meta ?? {}) };
    const previous = typeof meta.flyer === 'string' ? meta.flyer : null;

    try {
      for await (const part of request.parts()) {
        if (part.type !== 'file') continue;
        if (!imageExtension(part.mimetype)) {
          return reply
            .status(400)
            .send({ error: 'ValidationError', message: `Unsupported image type: ${part.mimetype}.` });
        }
        const buffer = await part.toBuffer();
        if (buffer.byteLength === 0) {
          return reply.status(400).send({ error: 'ValidationError', message: 'That image is empty.' });
        }
        const key = editionFlyerKey(id, part.mimetype);
        await r2Storage.put(key, buffer, part.mimetype);
        await sql`update editions set meta = ${sql.json(withFlyer(meta, key) as never)} where id = ${id}`;
        // Replacing a flyer should not leave the old object behind.
        if (previous && previous !== key && isStorageKey(previous)) {
          await r2Storage.remove(previous).catch(() => undefined);
        }
        return { flyer: key };
      }
    } catch (error) {
      const code = (error as { code?: string }).code ?? '';
      if (code === 'FST_REQ_FILE_TOO_LARGE') {
        return reply.status(413).send({ error: 'FileTooLarge', message: 'The flyer must be 10 MB or smaller.' });
      }
      request.log.error({ err: error }, 'flyer upload failed');
      return reply.status(502).send({ error: 'StorageError', message: 'Could not save the flyer. Try again.' });
    }
    return reply.status(400).send({ error: 'ValidationError', message: 'No image found in the upload.' });
  });

  app.delete('/admin/editions/:id/flyer', async (request, reply) => {
    const { id } = request.params as { id: string };
    const rows = await sql<{ meta: Record<string, unknown> | null }[]>`select meta from editions where id = ${id}`;
    if (rows.length === 0) return reply.status(404).send({ error: 'NotFound' });
    const meta = { ...((rows[0] as { meta: Record<string, unknown> | null }).meta ?? {}) };
    const current = typeof meta.flyer === 'string' ? meta.flyer : null;
    await sql`update editions set meta = ${sql.json(withFlyer(meta, null) as never)} where id = ${id}`;
    if (current && isStorageKey(current)) await r2Storage.remove(current).catch(() => undefined);
    return { flyer: null };
  });

  // Album cover upload for admin-added Side A picks. The returned key is saved
  // on the pick when the edition form submits.
  app.post('/admin/edition-picks/cover', async (request, reply) => {
    const result = await savePickCover(request);
    if ('statusCode' in result) {
      return reply.status(result.statusCode).send({ error: 'ValidationError', message: result.message });
    }
    return { key: result.key };
  });

  // Edition photos. Files land in R2 and only the object key is stored in
  // editions.meta.photos; the public site reads them back via /api/media/*.
  app.post('/admin/editions/:id/photos', async (request, reply) => {
    const { id } = request.params as { id: string };
    if (!storageConfigured()) {
      return reply.status(503).send({
        error: 'StorageNotConfigured',
        message: 'Set R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET and R2_ACCOUNT_ID (or R2_API_ENDPOINT_URL) to upload photos.',
      });
    }
    if (!request.isMultipart()) {
      return reply.status(400).send({ error: 'ValidationError', message: 'Send multipart/form-data with image files.' });
    }
    const rows = await sql<{ meta: Record<string, unknown> | null }[]>`select meta from editions where id = ${id}`;
    if (rows.length === 0) return reply.status(404).send({ error: 'NotFound' });

    const meta = { ...((rows[0] as { meta: Record<string, unknown> | null }).meta ?? {}) };
    const existing = photosFromMeta(meta);
    const added: string[] = [];
    try {
      for await (const part of request.parts()) {
        if (part.type !== 'file') continue;
        if (!imageExtension(part.mimetype)) {
          throw new PhotoError(400, `Unsupported image type: ${part.mimetype}. Use JPEG, PNG, WebP, AVIF or GIF.`);
        }
        const buffer = await part.toBuffer();
        if (buffer.byteLength === 0) throw new PhotoError(400, 'One of the files is empty.');
        const key = editionPhotoKey(id, part.mimetype);
        try {
          await r2Storage.put(key, buffer, part.mimetype);
        } catch (error) {
          request.log.error({ err: error }, 'r2 upload failed');
          throw new PhotoError(502, 'Could not save the photo. Check the R2 settings.');
        }
        added.push(key);
      }
    } catch (error) {
      // A rejected batch must not leave orphan objects behind.
      await Promise.all(added.map((key) => r2Storage.remove(key).catch(() => undefined)));
      const code = (error as { code?: string }).code ?? '';
      if (code === 'FST_REQ_FILE_TOO_LARGE' || (error as Error).name === 'RequestFileTooLargeError') {
        return reply.status(413).send({ error: 'FileTooLarge', message: 'Each photo must be 10 MB or smaller.' });
      }
      if (code === 'FST_FILES_LIMIT') {
        return reply
          .status(400)
          .send({ error: 'ValidationError', message: 'Upload 10 photos at a time or fewer.' });
      }
      if (error instanceof PhotoError) {
        return reply.status(error.statusCode).send({
          error: error.statusCode === 502 ? 'StorageError' : 'ValidationError',
          message: error.message,
        });
      }
      throw error;
    }

    if (added.length === 0) {
      return reply.status(400).send({ error: 'ValidationError', message: 'No image files found.' });
    }
    if (existing.length + added.length > MAX_PHOTOS_PER_EDITION) {
      await Promise.all(added.map((key) => r2Storage.remove(key).catch(() => undefined)));
      return reply.status(400).send({
        error: 'ValidationError',
        message: `An edition can hold ${MAX_PHOTOS_PER_EDITION} photos. Remove one before adding more.`,
      });
    }

    const photos = [...existing, ...added];
    await sql`update editions set meta = ${sql.json(withPhotos(meta, photos) as never)} where id = ${id}`;
    return { photos, added };
  });

  app.delete('/admin/editions/:id/photos', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { photo?: unknown };
    const photo = typeof body.photo === 'string' ? body.photo.trim() : '';
    if (!photo) return reply.status(400).send({ error: 'ValidationError', message: 'photo is required' });

    const rows = await sql<{ meta: Record<string, unknown> | null }[]>`select meta from editions where id = ${id}`;
    if (rows.length === 0) return reply.status(404).send({ error: 'NotFound' });
    const meta = { ...((rows[0] as { meta: Record<string, unknown> | null }).meta ?? {}) };
    const photos = photosFromMeta(meta).filter((row) => row !== photo);
    await sql`update editions set meta = ${sql.json(withPhotos(meta, photos) as never)} where id = ${id}`;

    // Only object keys are ours to delete; external or legacy URLs stay put.
    if (isStorageKey(photo) && storageConfigured()) {
      try {
        await r2Storage.remove(photo);
      } catch (error) {
        request.log.error({ err: error, photo }, 'photo delete from storage failed');
      }
    }
    return { photos };
  });

  // Keeps the existing "paste an image URL" path alongside uploads.
  app.post('/admin/editions/:id/photos/link', async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = (request.body ?? {}) as { url?: unknown };
    const url = typeof body.url === 'string' ? body.url.trim() : '';
    if (!/^https?:\/\/\S+$/i.test(url)) {
      return reply.status(400).send({ error: 'ValidationError', message: 'Use a full http or https image URL.' });
    }
    const rows = await sql<{ meta: Record<string, unknown> | null }[]>`select meta from editions where id = ${id}`;
    if (rows.length === 0) return reply.status(404).send({ error: 'NotFound' });
    const meta = { ...((rows[0] as { meta: Record<string, unknown> | null }).meta ?? {}) };
    const existing = photosFromMeta(meta);
    if (existing.includes(url)) return { photos: existing };
    if (existing.length >= MAX_PHOTOS_PER_EDITION) {
      return reply.status(400).send({
        error: 'ValidationError',
        message: `An edition can hold ${MAX_PHOTOS_PER_EDITION} photos. Remove one before adding more.`,
      });
    }
    const photos = [...existing, url];
    await sql`update editions set meta = ${sql.json(withPhotos(meta, photos) as never)} where id = ${id}`;
    return { photos };
  });

  // Merch orders list (admin)
  app.get('/admin/merch/orders', async () => {
    const orders = await sql`select id, items, total, monnify_link, payment_ref, status, created_at from merch_orders order by created_at desc limit 50`;
    return { orders };
  });

  // Merch CRUD — new items are drafts (is_published=false); public hides drafts.
  app.get('/admin/merch', async () => {
    const items = await listMerch();
    return { items };
  });

  app.post('/admin/merch', async (request, reply) => {
    const parsed = createMerchSchema.safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    const d = parsed.data;
    try {
      const item = await createMerch({
        sku: d.sku,
        name: d.name,
        description: d.description,
        price: d.price,
        stock: d.stock ?? null,
        status: d.status,
        note: d.note,
        size_options: d.size_options ?? null,
        monnify_base_url: d.monnify_base_url ? String(d.monnify_base_url) : null,
        image_url: d.image_url ? String(d.image_url) : null,
      });
      return reply.status(201).send({ item });
    } catch (e) {
      const msg = (e as Error).message;
      if (msg.includes('duplicate') || msg.includes('unique'))
        return reply.status(409).send({ error: 'Conflict', message: msg });
      return reply.status(500).send({ error: msg });
    }
  });

  app.patch('/admin/merch/:id', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = createMerchSchema.partial().safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    const d = parsed.data as Record<string, unknown>;
    try {
      const item = await updateMerch(id, {
        sku: d.sku as string | undefined,
        name: d.name as string | undefined,
        description: d.description as string | undefined,
        price: d.price as number | undefined,
        stock: d.stock as number | null | undefined,
        status: d.status as string | undefined,
        note: d.note as string | undefined,
        size_options: d.size_options as string[] | null | undefined,
        monnify_base_url: d.monnify_base_url
          ? String(d.monnify_base_url as string)
          : (null as unknown as string | null | undefined),
        image_url:
          d.image_url === undefined
            ? undefined
            : d.image_url
              ? String(d.image_url as string)
              : (null as unknown as string | null | undefined),
      });
      return { item };
    } catch (e) {
      return reply.status(404).send({ error: (e as Error).message });
    }
  });

  app.patch('/admin/merch/:id/publish', async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = z.object({ is_published: z.boolean() }).safeParse(request.body);
    if (!parsed.success) return reply.status(400).send({ error: 'ValidationError', issues: parsed.error.issues });
    try {
      const item = await toggleMerchPublish(id, parsed.data.is_published);
      return { item };
    } catch (e) {
      return reply.status(404).send({ error: (e as Error).message });
    }
  });

  app.delete('/admin/merch/:id', async (request) => {
    const { id } = request.params as { id: string };
    await deleteMerch(id);
    return { ok: true };
  });
}
