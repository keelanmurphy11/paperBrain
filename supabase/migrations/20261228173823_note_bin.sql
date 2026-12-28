-- The bin: deleted notes stay here for 30 days and can be put back.
-- Additive: no existing table, row or policy is changed. A note in the bin keeps
-- its row, tags, sources and "last edited" time; a policy hides it from the app,
-- so lists, search, links and reviews leave it out without knowing about the bin.

create table public.note_bin (
  note_id uuid primary key references public.notes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  deleted_at timestamptz not null default now()
);

create index note_bin_user_id_idx on public.note_bin (user_id, deleted_at);

alter table public.note_bin enable row level security;

create policy "note_bin_select_own"
  on public.note_bin for select to authenticated
  using ((select auth.uid()) = user_id);

-- Changes only go through the functions below.
revoke all on public.note_bin from anon, authenticated;
grant select on public.note_bin to authenticated;

create policy "notes_not_in_bin"
  on public.notes as restrictive for all to authenticated
  using (id not in (select b.note_id from public.note_bin b));

-- ---------------------------------------------------------------------------
-- These run with the owner's rights, because the app can't see notes in the
-- bin. Each one checks that the notes belong to whoever is signed in.
-- ---------------------------------------------------------------------------

create function public.move_to_bin(
  note_ids uuid[] default '{}',
  folder_ids uuid[] default '{}'
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.note_bin (note_id, user_id)
  select n.id, n.user_id
  from public.notes n
  where n.user_id = (select auth.uid())
    and (n.id = any (note_ids) or n.folder_id = any (folder_ids))
  on conflict (note_id) do nothing;
$$;

create function public.binned_notes()
returns table (id uuid, title text, preview text, deleted_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select n.id, n.title, public.note_preview(n), b.deleted_at
  from public.note_bin b
  join public.notes n on n.id = b.note_id
  where b.user_id = (select auth.uid())
    and b.deleted_at > now() - interval '30 days'
  order by b.deleted_at desc, n.id;
$$;

-- Returns the note, or nothing when it isn't in the bin.
create function public.restore_from_bin(note_id uuid)
returns setof public.notes
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.note_bin b
  where b.note_id = restore_from_bin.note_id and b.user_id = (select auth.uid());
  if not found then
    return;
  end if;

  -- Its folder may have been deleted in the meantime
  update public.notes n
  set folder_id = (
    select f.id from public.folders f where f.user_id = n.user_id and f.is_inbox
  )
  where n.id = restore_from_bin.note_id and n.folder_id is null;

  return query select n.* from public.notes n where n.id = restore_from_bin.note_id;
end;
$$;

-- For good. Only touches notes that are in the bin.
create function public.delete_from_bin(note_ids uuid[])
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.notes n
  using public.note_bin b
  where b.note_id = n.id
    and b.user_id = (select auth.uid())
    and n.id = any (note_ids);
$$;

-- The app calls this when it opens.
create function public.clear_old_bin()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.notes n
  using public.note_bin b
  where b.note_id = n.id
    and b.user_id = (select auth.uid())
    and b.deleted_at <= now() - interval '30 days';
$$;

revoke all on function
  public.move_to_bin(uuid[], uuid[]), public.binned_notes(), public.restore_from_bin(uuid),
  public.delete_from_bin(uuid[]), public.clear_old_bin()
  from public, anon;
grant execute on function
  public.move_to_bin(uuid[], uuid[]), public.binned_notes(), public.restore_from_bin(uuid),
  public.delete_from_bin(uuid[]), public.clear_old_bin()
  to authenticated;
