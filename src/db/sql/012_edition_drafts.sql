-- 012_edition_drafts.sql — an upcoming edition with no date is a draft.
-- Drafts are hidden from every public query until a date is added and the
-- status is set to upcoming.

alter table editions drop constraint if exists editions_status_check;
alter table editions
  add constraint editions_status_check check (status in ('draft', 'upcoming', 'past'));

update editions set status = 'draft' where status = 'upcoming' and date is null;
