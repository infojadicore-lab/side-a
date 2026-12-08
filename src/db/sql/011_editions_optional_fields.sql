-- 011_editions_optional_fields.sql — every edition field is optional except idx.
-- Admins can save a row with only the details they have; blanks are stored as
-- null and the public site renders a neutral placeholder. idx stays required
-- because the server assigns it as the display number.

alter table editions
  alter column name drop not null,
  alter column name drop default,
  alter column album drop not null,
  alter column artist drop not null,
  alter column date drop not null,
  alter column venue drop not null,
  alter column price drop not null,
  alter column capacity drop not null;
