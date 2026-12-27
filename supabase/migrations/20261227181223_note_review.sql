-- Laptop review: which AI notes have been reviewed, and what a note said
-- before it was simplified. Additive: no existing table or row is changed.

-- When a note was last reviewed. AI notes added after that put it back on the list.
create table public.note_reviews (
  note_id uuid primary key references public.notes (id) on delete cascade,
  reviewed_at timestamptz not null default now()
);

alter table public.note_reviews enable row level security;

create policy "note_reviews_own"
  on public.note_reviews for all
  using (exists (
    select 1 from public.notes n where n.id = note_id and n.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.notes n where n.id = note_id and n.user_id = auth.uid()
  ));

grant select, insert, update, delete on public.note_reviews to authenticated;

-- One row each time a note is simplified, so it can be undone later or on
-- another device. Kept after an undo.
create table public.note_simplifications (
  id uuid primary key default gen_random_uuid(),
  note_id uuid not null references public.notes (id) on delete cascade,
  before jsonb not null,
  after jsonb not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);

create index note_simplifications_note_id_idx
  on public.note_simplifications (note_id, created_at desc);

alter table public.note_simplifications enable row level security;

create policy "note_simplifications_own"
  on public.note_simplifications for all
  using (exists (
    select 1 from public.notes n where n.id = note_id and n.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.notes n where n.id = note_id and n.user_id = auth.uid()
  ));

grant select, insert, update, delete on public.note_simplifications to authenticated;

-- Only the AI sets a source's type, so these are the notes it wrote or added to.
-- Runs with the reader's own rights, so everyone only sees their own notes.
create view public.notes_to_review with (security_invoker = true) as
  select distinct on (n.id)
    n.id as note_id, s.created_at as added_at, s.show_name, s.source_type
  from public.notes n
  join public.sources s on s.note_id = n.id and s.source_type is not null
  left join public.note_reviews r on r.note_id = n.id
  where r.reviewed_at is null or s.created_at > r.reviewed_at
  order by n.id, s.created_at desc;

revoke all on public.note_reviews, public.note_simplifications, public.notes_to_review
  from anon;
grant select on public.notes_to_review to authenticated;
