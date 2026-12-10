import type { FastifyRequest } from 'fastify';
import {
  editionPickCoverKey,
  imageExtension,
  isStorageKey,
  r2Storage,
  storageConfigured,
} from '../../integrations/storage/r2.storage.js';

export type CoverUpload = { key: string } | { statusCode: number; message: string };

// Shared upload path for album covers. Both signed-in attendees and admins can
// send one image as multipart/form-data; the key is then stored on the pick.
export async function savePickCover(request: FastifyRequest): Promise<CoverUpload> {
  if (!storageConfigured()) {
    return {
      statusCode: 503,
      message: 'Image uploads are off. Set the R2 settings or paste an image link.',
    };
  }
  if (!request.isMultipart()) {
    return { statusCode: 400, message: 'Send the cover as multipart/form-data.' };
  }
  try {
    for await (const part of request.parts()) {
      if (part.type !== 'file') continue;
      if (!imageExtension(part.mimetype)) {
        return { statusCode: 400, message: 'Use a JPEG, PNG, WebP, AVIF or GIF image.' };
      }
      const buffer = await part.toBuffer();
      if (buffer.byteLength === 0) return { statusCode: 400, message: 'That image is empty.' };
      const key = editionPickCoverKey(part.mimetype);
      await r2Storage.put(key, buffer, part.mimetype);
      return { key };
    }
    return { statusCode: 400, message: 'No image found in the upload.' };
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    if (code === 'FST_REQ_FILE_TOO_LARGE') {
      return { statusCode: 413, message: 'Cover art must be 10 MB or smaller.' };
    }
    request.log.error({ err: error }, 'cover upload failed');
    return { statusCode: 502, message: 'Could not save the cover. Try again.' };
  }
}

// Removing a pick should not leave its cover behind in R2.
export async function removePickCover(ref: string | null | undefined): Promise<void> {
  if (!ref || !isStorageKey(ref) || !storageConfigured()) return;
  await r2Storage.remove(ref).catch(() => undefined);
}
