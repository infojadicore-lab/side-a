-- 010: public site settings + artwork fields.
-- site_settings holds values the public front reads but no domain table owns:
-- the FAQ list and the board voting close time. Everything else (editions,
-- songs, merch, updates) keeps its own table.

create table if not exists site_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);

-- Optional artwork. Empty means the UI renders its own neutral fallback.
alter table songs add column if not exists image_url text;
alter table merch_items add column if not exists image_url text;
