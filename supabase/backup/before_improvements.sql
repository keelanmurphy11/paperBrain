-- Copies every notes table inside the database. Run once, before the first
-- improvement migration (20261227180000_source_details.sql).
--
-- It only reads the live tables. It stops with an error if the copy already
-- exists, so it can never overwrite an earlier backup. The copy is not reachable
-- from the app. Images in Storage are not copied; nothing here changes them.

begin isolation level repeatable read;

create schema backup_before_improvements;
revoke all on schema backup_before_improvements from public, anon, authenticated;

create table backup_before_improvements.folders as table public.folders;
create table backup_before_improvements.notes as table public.notes;
create table backup_before_improvements.sources as table public.sources;
create table backup_before_improvements.tags as table public.tags;
create table backup_before_improvements.note_tags as table public.note_tags;
create table backup_before_improvements.note_links as table public.note_links;

commit;

-- "live" and "copied" must match on every line.
select 'folders' as table_name,
  (select count(*) from public.folders) as live,
  (select count(*) from backup_before_improvements.folders) as copied
union all select 'notes',
  (select count(*) from public.notes),
  (select count(*) from backup_before_improvements.notes)
union all select 'sources',
  (select count(*) from public.sources),
  (select count(*) from backup_before_improvements.sources)
union all select 'tags',
  (select count(*) from public.tags),
  (select count(*) from backup_before_improvements.tags)
union all select 'note_tags',
  (select count(*) from public.note_tags),
  (select count(*) from backup_before_improvements.note_tags)
union all select 'note_links',
  (select count(*) from public.note_links),
  (select count(*) from backup_before_improvements.note_links);
