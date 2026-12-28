-- Arranging notes and folders by dragging. Additive: no existing table or row
-- is changed. The order of notes is kept apart from the notes themselves,
-- because updating a note would mark it as just edited.

-- One row per arranged list: a folder id, or 'all' for All Notes. Ids of notes
-- that are gone are ignored; notes that are missing show first.
create table public.note_orders (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  list text not null,
  note_ids uuid[] not null default '{}',
  primary key (user_id, list)
);

alter table public.note_orders enable row level security;

create policy "note_orders_own"
  on public.note_orders for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

revoke all on public.note_orders from anon;
grant select, insert, update, delete on public.note_orders to authenticated;

-- Put folders inside a parent (null for the top level), in the order given.
-- Runs with the caller's own rights, so it only reaches their folders.
create function public.arrange_folders(parent uuid, folder_ids uuid[])
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.folders f
  set parent_id = parent, position = o.place
  from unnest(folder_ids) with ordinality as o (id, place)
  where f.id = o.id and f.user_id = auth.uid() and not f.is_inbox;
$$;

revoke all on function public.arrange_folders(uuid, uuid[]) from public, anon;
grant execute on function public.arrange_folders(uuid, uuid[]) to authenticated;
