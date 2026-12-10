import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { config } from '../../config.js';
import type { Storage, StoredObject } from './storage.types.js';

// Cloudflare R2 is S3-compatible. The bucket is private: uploads go through the
// API and reads come back through GET /api/media/*.
const IMAGE_EXTENSIONS: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
};

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export function imageExtension(contentType: string): string | null {
  const type = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
  return IMAGE_EXTENSIONS[type] ?? null;
}

function endpoint(): string | null {
  if (config.R2_API_ENDPOINT_URL) return config.R2_API_ENDPOINT_URL.replace(/\/+$/, '');
  if (config.R2_ACCOUNT_ID) return `https://${config.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`;
  return null;
}

export function storageConfigured(): boolean {
  return Boolean(
    config.R2_ACCESS_KEY_ID && config.R2_SECRET_ACCESS_KEY && config.R2_BUCKET && endpoint(),
  );
}

// Boot-time sanity note. Returns null when storage is off on purpose or looks
// healthy. R2 access key IDs are 32 characters; pasting the 64-character secret
// key in both fields is the usual mistake.
export function storageSetupNote(): string | null {
  const required: Array<[string, string | undefined]> = [
    ['R2_ACCOUNT_ID', config.R2_ACCOUNT_ID],
    ['R2_ACCESS_KEY_ID', config.R2_ACCESS_KEY_ID],
    ['R2_SECRET_ACCESS_KEY', config.R2_SECRET_ACCESS_KEY],
    ['R2_BUCKET', config.R2_BUCKET],
  ];
  const set = required.filter(([, value]) => Boolean(value));
  if (set.length === 0) return null;
  const missing = required.filter(([, value]) => !value).map(([name]) => name);
  if (missing.length > 0) {
    return `R2 storage is partly configured (missing ${missing.join(', ')}). Photo uploads stay off.`;
  }
  if (config.R2_ACCESS_KEY_ID && config.R2_ACCESS_KEY_ID.length !== 32) {
    return 'R2_ACCESS_KEY_ID is not 32 characters. It is the access key ID, not the secret key. Photo uploads will fail.';
  }
  return null;
}

// A photo entry is either a full URL (legacy or external) or an object key.
export function isStorageKey(ref: string): boolean {
  return !/^(https?:)?\/\//i.test(ref) && !ref.startsWith('/') && !ref.startsWith('data:');
}

export function editionPhotoKey(editionId: string, contentType: string): string {
  const ext = imageExtension(contentType);
  if (!ext) throw new Error(`Unsupported image type: ${contentType}`);
  return `editions/${editionId}/${randomUUID()}.${ext}`;
}

export function editionFlyerKey(editionId: string, contentType: string): string {
  const ext = imageExtension(contentType);
  if (!ext) throw new Error(`Unsupported image type: ${contentType}`);
  return `editions/${editionId}/flyer-${randomUUID()}.${ext}`;
}

// Album covers for edition song picks. Covers are uploaded before the pick is
// saved, so the key is not tied to an edition or pick id yet.
export function editionPickCoverKey(contentType: string): string {
  const ext = imageExtension(contentType);
  if (!ext) throw new Error(`Unsupported image type: ${contentType}`);
  return `edition-picks/${randomUUID()}.${ext}`;
}

const MISSING_CODES = new Set(['NoSuchKey', 'NotFound', 'NoSuchBucket']);

function isMissing(error: unknown): boolean {
  const name = (error as { name?: string } | null)?.name;
  return typeof name === 'string' && MISSING_CODES.has(name);
}

let client: S3Client | null = null;

function s3(): S3Client {
  if (!client) {
    const url = endpoint();
    if (!url || !config.R2_ACCESS_KEY_ID || !config.R2_SECRET_ACCESS_KEY) {
      throw new Error('R2 storage is not configured');
    }
    client = new S3Client({
      region: 'auto',
      endpoint: url,
      credentials: {
        accessKeyId: config.R2_ACCESS_KEY_ID,
        secretAccessKey: config.R2_SECRET_ACCESS_KEY,
      },
    });
  }
  return client;
}

function bucket(): string {
  if (!config.R2_BUCKET) throw new Error('R2 storage is not configured');
  return config.R2_BUCKET;
}

export const r2Storage: Storage = {
  async put(key, body, contentType) {
    await s3().send(
      new PutObjectCommand({
        Bucket: bucket(),
        Key: key,
        Body: body,
        ContentType: contentType,
        CacheControl: 'public, max-age=31536000, immutable',
      }),
    );
  },

  async get(key): Promise<StoredObject | null> {
    try {
      const res = await s3().send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
      if (!res.Body) return null;
      return {
        body: res.Body as Readable,
        contentType: res.ContentType ?? 'application/octet-stream',
        contentLength: res.ContentLength,
      };
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
  },

  async remove(key) {
    try {
      await s3().send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  },
};
