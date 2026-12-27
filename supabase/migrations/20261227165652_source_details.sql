-- Details about the resource behind a source, so notes can be found by show,
-- guest or episode. Written by the podcast agent, read by search.
-- Additive and safe to run more than once. Existing rows keep their values and
-- notes.updated_at is not touched.

alter table public.sources
  add column if not exists source_type text,
  add column if not exists show_name text,
  add column if not exists episode_title text,
  add column if not exists guests text[] not null default '{}',
  add column if not exists published_on date;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'sources_source_type_check'
      and conrelid = 'public.sources'::regclass
  ) then
    alter table public.sources
      add constraint sources_source_type_check
      check (source_type in ('podcast', 'video', 'article', 'book', 'other'));
  end if;
end;
$$;

comment on column public.sources.source_type is
  'podcast, video, article, book or other. Null when unknown (all older sources).';
comment on column public.sources.show_name is 'Podcast show or channel name.';
comment on column public.sources.episode_title is
  'Episode title as published. sources.title stays the display title.';
comment on column public.sources.guests is 'People on the episode, one name per entry.';
comment on column public.sources.published_on is 'Date the episode or resource was published.';
