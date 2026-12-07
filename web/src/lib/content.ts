// Helpers for optional edition metadata. The DB stores these in editions.meta
// as JSON, so the UI must treat every key as possibly missing.

export function metaText(meta: Record<string, unknown> | null | undefined, key: string): string | null {
  const value = meta?.[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

export function metaPhotos(meta: Record<string, unknown> | null | undefined): string[] {
  const value = meta?.photos;
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is string => typeof row === 'string' && row.trim().length > 0);
}

// Uploaded photos are stored as object keys (editions/<id>/<uuid>.jpg); older
// entries are full URLs or local paths. Keys resolve through the media route,
// which streams them from R2.
export function photoSrc(ref: string): string {
  if (/^(https?:)?\/\//i.test(ref) || ref.startsWith('/') || ref.startsWith('data:')) return ref;
  return `/api/media/${ref.split('/').map(encodeURIComponent).join('/')}`;
}

export function shortMonthDay(value: string): string {
  try {
    return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  } catch {
    return value;
  }
}
