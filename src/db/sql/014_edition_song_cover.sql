-- Optional album cover for edition song picks. Stored as either a full image
-- URL or an R2 object key; the web app resolves keys through /api/media/*.
alter table edition_songs add column if not exists cover_url text;
