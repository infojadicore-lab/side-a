-- 013_edition_song_boards.sql — per-edition song boards, separated into
-- Side A picks and attendee picks. Caps are per edition and editable.
-- Default split is 5 admin picks + 5 attendee picks = 10 songs per edition.

alter table editions
  add column if not exists admin_song_cap int not null default 5
    check (admin_song_cap >= 0 and admin_song_cap <= 10),
  add column if not exists public_song_cap int not null default 5
    check (public_song_cap >= 0 and public_song_cap <= 10);

create table if not exists edition_songs (
  id uuid primary key default gen_random_uuid(),
  edition_id uuid not null references editions(id) on delete cascade,
  board text not null check (board in ('admin', 'public')),
  title text not null,
  artist text not null,
  note text null,
  link text null,
  author_name text not null default 'Side A',
  author_google_id text null,
  status text not null default 'published' check (status in ('published', 'hidden')),
  upvotes int not null default 0 check (upvotes >= 0),
  downvotes int not null default 0 check (downvotes >= 0),
  score int generated always as (upvotes - downvotes) stored,
  created_at timestamptz not null default now()
);

create index if not exists idx_edition_songs_edition_board
  on edition_songs(edition_id, board, status, score desc, created_at asc);

create table if not exists edition_song_votes (
  id uuid primary key default gen_random_uuid(),
  song_id uuid not null references edition_songs(id) on delete cascade,
  google_user_id text not null,
  direction text not null check (direction in ('up', 'down')),
  created_at timestamptz not null default now(),
  unique (song_id, google_user_id)
);

create index if not exists idx_edition_song_votes_song
  on edition_song_votes(song_id);
