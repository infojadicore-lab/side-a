import { sql } from '../../db/index.js';

export type EditionRow = {
  id: string;
  idx: number;
  album: string | null;
  artist: string | null;
  date: string | null;
  venue: string | null;
  price: number | null;
  capacity: number | null;
  spots_sold: number;
  status: string;
  attendance: number | null;
  tix_africa_url: string | null;
  tix_africa_event_id: string | null;
  name: string | null;
  kind: string;
  admin_song_cap: number;
  public_song_cap: number;
  meta: Record<string, unknown> | null;
};

// Capacity and date are optional. Seats left only makes sense once a capacity
// is set, so it stays null until then instead of turning into NaN.
function withSpotsLeft(row: EditionRow): EditionRow & { spotsLeft: number | null } {
  return {
    ...row,
    spotsLeft: row.capacity === null ? null : row.capacity - row.spots_sold,
  };
}

export async function listEditions(opts: {
  kind?: string | undefined;
  status?: string | undefined;
  page: number;
  limit: number;
  /** Admin lists include drafts; public lists default to published rows only. */
  includeDrafts?: boolean;
}): Promise<{
  editions: (EditionRow & { spotsLeft: number | null })[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}> {
  const where: string[] = [];
  const params: unknown[] = [];
  // Build dynamic where for sql template — use conditional branches for postgres.js typing
  const kind = opts.kind;
  const status = opts.status;
  const limit = opts.limit;
  const offset = (opts.page - 1) * limit;

  // Upcoming means still in the future. An edition keeps status 'upcoming'
  // until someone marks it past, so the date has to do the real work here:
  // once its date passes it drops off the public list even if unmarked.
  const upcomingGate = status === 'upcoming' ? sql`and date > now()` : sql`and true`;
  // Drafts never surface on the public site. Only the admin list opts in.
  const draftGate = opts.includeDrafts ? sql`and true` : sql`and status <> 'draft'`;

  let totalRows: { count: string | number }[];
  let rows: EditionRow[];

  if (kind && status) {
    totalRows = await sql<{ count: string | number }[]>`select count(*) as count from editions where kind = ${kind} and status = ${status} ${upcomingGate}`;
    rows = await sql<EditionRow[]>`select id, idx, album, artist, date, venue, price, capacity, spots_sold, status, attendance, tix_africa_url, tix_africa_event_id, name, kind, admin_song_cap, public_song_cap, meta from editions where kind = ${kind} and status = ${status} ${upcomingGate} order by idx ${status === 'past' ? sql`desc` : sql`asc`} limit ${limit} offset ${offset}`;
  } else if (kind) {
    totalRows = await sql<{ count: string | number }[]>`select count(*) as count from editions where kind = ${kind} ${draftGate}`;
    rows = await sql<EditionRow[]>`select id, idx, album, artist, date, venue, price, capacity, spots_sold, status, attendance, tix_africa_url, tix_africa_event_id, name, kind, admin_song_cap, public_song_cap, meta from editions where kind = ${kind} ${draftGate} order by idx asc limit ${limit} offset ${offset}`;
  } else if (status) {
    totalRows = await sql<{ count: string | number }[]>`select count(*) as count from editions where status = ${status} ${upcomingGate}`;
    rows = await sql<EditionRow[]>`select id, idx, album, artist, date, venue, price, capacity, spots_sold, status, attendance, tix_africa_url, tix_africa_event_id, name, kind, admin_song_cap, public_song_cap, meta from editions where status = ${status} ${upcomingGate} order by idx ${status === 'past' ? sql`desc` : sql`asc`} limit ${limit} offset ${offset}`;
  } else {
    totalRows = await sql<{ count: string | number }[]>`select count(*) as count from editions where true ${draftGate}`;
    rows = await sql<EditionRow[]>`select id, idx, album, artist, date, venue, price, capacity, spots_sold, status, attendance, tix_africa_url, tix_africa_event_id, name, kind, admin_song_cap, public_song_cap, meta from editions where true ${draftGate} order by idx asc limit ${limit} offset ${offset}`;
  }

  const total = Number((totalRows[0] as { count: string | number }).count);
  const editions = rows.map(withSpotsLeft);
  return { editions, total, page: opts.page, limit, totalPages: Math.ceil(total / limit) || 1 };
}

export async function syncEditionSpotsSold(id: string, spotsSold: number): Promise<EditionRow & { spotsLeft: number | null }> {
  const rows = await sql<EditionRow[]>`
    update editions
    set spots_sold = case
      when capacity is null then ${spotsSold}
      else least(capacity, ${spotsSold})
    end
    where id = ${id}
    returning id, idx, album, artist, date, venue, price, capacity, spots_sold, status, attendance, tix_africa_url, tix_africa_event_id, name, kind, admin_song_cap, public_song_cap, meta
  `;
  if (rows.length === 0) throw new Error('Edition not found');
  return withSpotsLeft(rows[0] as EditionRow);
}

export async function incrementEditionSoldByEventId(eventId: string, qty: number): Promise<void> {
  await sql`
    update editions
    set spots_sold = case
      when capacity is null then spots_sold + ${qty}
      else least(capacity, spots_sold + ${qty})
    end
    where tix_africa_event_id = ${eventId}
  `;
}
