-- Short fields for the note list, so the app doesn't have to download every
-- note in full. PostgREST exposes them as columns: select=id,note_preview.
-- Additive and safe to run more than once. No table or row is changed.

create or replace function public.note_preview(note public.notes)
returns text
language sql
stable
set search_path = ''
as $$
  select left(ltrim(note.content_text, E' \t\r\n'), 300)
$$;

create or replace function public.note_thumbnail(note public.notes)
returns text
language sql
stable
set search_path = ''
as $$
  select jsonb_path_query_first(
    note.content,
    'strict $.** ? (@.type == "image" && @.attrs.src != "" && !(@.attrs.src starts with "blob:")).attrs.src'
  ) #>> '{}'
$$;

comment on function public.note_preview(public.notes) is
  'Start of the note text, for the note list.';
comment on function public.note_thumbnail(public.notes) is
  'First uploaded image in the note, for the note list.';
