import { sql } from '../../db/index.js';
import { removePickCover } from './editionSongs.upload.js';

export type EditionSongRow = {
  id: string;
  edition_id: string;
  board: 'admin' | 'public';
  title: string;
  artist: string;
  note: string | null;
  link: string | null;
  cover_url: string | null;
  author_name: string;
  author_google_id: string | null;
  status: string;
  upvotes: number;
  downvotes: number;
  score: number;
  created_at: string;
};

type EditionCapsRow = {
  id: string;
  idx: number;
  name: string | null;
  admin_song_cap: number;
  public_song_cap: number;
};

export type EditionSongsPayload = {
  edition: { id: string; idx: number; name: string | null };
  caps: { admin: number; public: number };
  admin: EditionSongRow[];
  public: EditionSongRow[];
};

function appError(statusCode: number, message: string): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

const SONG_COLUMNS = sql`
  id, edition_id, board, title, artist, note, link, cover_url, author_name, author_google_id,
  status, upvotes, downvotes, score, created_at
`;

async function editionCaps(editionId: string): Promise<EditionCapsRow> {
  const rows = await sql<EditionCapsRow[]>`
    select id, idx, name, admin_song_cap, public_song_cap
    from editions
    where id = ${editionId}
  `;
  if (rows.length === 0) throw appError(404, 'Edition not found');
  return rows[0] as EditionCapsRow;
}

export async function listEditionSongs(
  editionId: string,
  opts: { includeHidden?: boolean } = {},
): Promise<EditionSongsPayload> {
  const edition = await editionCaps(editionId);
  const visibleGate = opts.includeHidden ? sql`and true` : sql`and status = 'published'`;
  const songs = await sql<EditionSongRow[]>`
    select ${SONG_COLUMNS}
    from edition_songs
    where edition_id = ${editionId} ${visibleGate}
    order by score desc, created_at asc
  `;
  return {
    edition: { id: edition.id, idx: edition.idx, name: edition.name },
    caps: { admin: edition.admin_song_cap, public: edition.public_song_cap },
    admin: songs.filter((song) => song.board === 'admin'),
    public: songs.filter((song) => song.board === 'public'),
  };
}

export async function createEditionSong(input: {
  editionId: string;
  board: 'admin' | 'public';
  title: string;
  artist: string;
  note?: string | null;
  link?: string | null;
  coverUrl?: string | null;
  authorName: string;
  authorGoogleId?: string | null;
}): Promise<EditionSongRow> {
  return sql.begin(async (tx) => {
    // Lock the edition row so two submissions cannot both take the last slot.
    const editions = await tx<EditionCapsRow[]>`
      select id, idx, name, admin_song_cap, public_song_cap
      from editions
      where id = ${input.editionId}
      for update
    `;
    if (editions.length === 0) throw appError(404, 'Edition not found');
    const edition = editions[0] as EditionCapsRow;
    const cap = input.board === 'admin' ? edition.admin_song_cap : edition.public_song_cap;
    const counts = await tx<{ count: number | string }[]>`
      select count(*) as count
      from edition_songs
      where edition_id = ${input.editionId} and board = ${input.board} and status = 'published'
    `;
    const used = Number((counts[0] as { count: number | string }).count);
    if (used >= cap) {
      throw appError(
        409,
        input.board === 'admin'
          ? `This edition already has ${cap} Side A pick${cap === 1 ? '' : 's'}. Raise the cap or remove one.`
          : `The room board is full at ${cap} pick${cap === 1 ? '' : 's'}. You can still vote on the picks.`,
      );
    }
    const rows = await tx<EditionSongRow[]>`
      insert into edition_songs (
        edition_id, board, title, artist, note, link, cover_url, author_name, author_google_id
      )
      values (
        ${input.editionId}, ${input.board}, ${input.title}, ${input.artist},
        ${input.note ?? null}, ${input.link ?? null}, ${input.coverUrl ?? null},
        ${input.authorName}, ${input.authorGoogleId ?? null}
      )
      returning ${SONG_COLUMNS}
    `;
    return rows[0] as EditionSongRow;
  });
}

export async function voteEditionSong(
  songId: string,
  googleUserId: string,
  direction: 'up' | 'down',
): Promise<EditionSongRow> {
  return sql.begin(async (tx) => {
    const songs = await tx<{ id: string; status: string }[]>`
      select id, status from edition_songs where id = ${songId} for update
    `;
    if (songs.length === 0) throw appError(404, 'Song not found');
    if ((songs[0] as { status: string }).status !== 'published') throw appError(400, 'This pick is not open for votes');

    const existing = await tx<{ direction: string }[]>`
      select direction from edition_song_votes
      where song_id = ${songId} and google_user_id = ${googleUserId}
    `;
    if (existing.length > 0 && (existing[0] as { direction: string }).direction === direction) {
      // Same vote again = take it back, matching the main board behaviour.
      await tx`delete from edition_song_votes where song_id = ${songId} and google_user_id = ${googleUserId}`;
    } else {
      await tx`
        insert into edition_song_votes (song_id, google_user_id, direction)
        values (${songId}, ${googleUserId}, ${direction})
        on conflict (song_id, google_user_id)
        do update set direction = excluded.direction, created_at = now()
      `;
    }

    const rows = await tx<EditionSongRow[]>`
      update edition_songs
      set upvotes = (select count(*)::int from edition_song_votes where song_id = ${songId} and direction = 'up'),
          downvotes = (select count(*)::int from edition_song_votes where song_id = ${songId} and direction = 'down')
      where id = ${songId}
      returning ${SONG_COLUMNS}
    `;
    return rows[0] as EditionSongRow;
  });
}

export async function updateEditionSong(
  songId: string,
  fields: {
    title?: string | undefined;
    artist?: string | undefined;
    note?: string | null | undefined;
    link?: string | null | undefined;
    cover_url?: string | null | undefined;
    status?: 'published' | 'hidden' | undefined;
  },
): Promise<EditionSongRow> {
  const rows = await sql<EditionSongRow[]>`
    update edition_songs
    set title = coalesce(${fields.title ?? null}, title),
        artist = coalesce(${fields.artist ?? null}, artist),
        note = case when ${fields.note === undefined} then note else ${fields.note ?? null} end,
        link = case when ${fields.link === undefined} then link else ${fields.link ?? null} end,
        cover_url = case when ${fields.cover_url === undefined} then cover_url else ${fields.cover_url ?? null} end,
        status = coalesce(${fields.status ?? null}, status)
    where id = ${songId}
    returning ${SONG_COLUMNS}
  `;
  if (rows.length === 0) throw appError(404, 'Song not found');
  return rows[0] as EditionSongRow;
}

export async function deleteEditionSong(songId: string): Promise<void> {
  const rows = await sql<{ cover_url: string | null }[]>`
    delete from edition_songs where id = ${songId} returning cover_url
  `;
  if (rows.length === 0) throw appError(404, 'Song not found');
  await removePickCover((rows[0] as { cover_url: string | null }).cover_url);
}
