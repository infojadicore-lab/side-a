import type { Readable } from 'node:stream';

// Object storage contract for uploaded edition photos. The bucket stays private;
// the API streams objects back through GET /api/media/*.
export interface StoredObject {
  body: Readable;
  contentType: string;
  contentLength?: number | undefined;
}

export interface Storage {
  /** Write an object. Overwrites when the key already exists. */
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  /** Read an object. Returns null when the key is missing. */
  get(key: string): Promise<StoredObject | null>;
  /** Delete an object. Missing keys are ignored. */
  remove(key: string): Promise<void>;
}
