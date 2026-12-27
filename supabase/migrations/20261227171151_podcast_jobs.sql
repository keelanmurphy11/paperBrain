-- Podcast agent: one row per episode being turned into a note, plus the function
-- that saves the finished note in one go. Needs 20261227165652_source_details.sql.
-- Additive: no existing table or row is changed.

-- The agent spends a shared Gemini allowance, so only the app's owner may use it:
-- whoever wrote the oldest note. With no notes yet, any signed-in user counts.
create function public.is_app_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and auth.uid() = coalesce(
    (select n.user_id from public.notes n order by n.created_at, n.id limit 1),
    auth.uid()
  );
$$;

revoke all on function public.is_app_owner() from public, anon;
grant execute on function public.is_app_owner() to authenticated;

create table public.podcast_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  status text not null default 'queued'
    check (status in ('queued', 'working', 'waiting', 'done', 'failed')),
  -- What was asked for.
  episode jsonb not null,
  focus text not null default '',
  detail text not null default 'medium' check (detail in ('short', 'medium', 'detailed')),
  folder_id uuid references public.folders (id) on delete set null,
  -- Where the work has got to, so any request can pick it up after a failure.
  state jsonb not null default '{}'::jsonb,
  progress text not null default '',
  error text,
  resume_at timestamptz,
  lease_id uuid,
  lease_until timestamptz,
  -- The result.
  note_id uuid references public.notes (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index podcast_jobs_user_id_idx
  on public.podcast_jobs (user_id, created_at desc);

create trigger podcast_jobs_set_updated_at
  before update on public.podcast_jobs
  for each row execute function public.set_updated_at();

alter table public.podcast_jobs enable row level security;

create policy "podcast_jobs_select_own"
  on public.podcast_jobs for select
  using (auth.uid() = user_id);

create policy "podcast_jobs_insert_owner"
  on public.podcast_jobs for insert
  with check (auth.uid() = user_id and public.is_app_owner());

create policy "podcast_jobs_update_own"
  on public.podcast_jobs for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "podcast_jobs_delete_own"
  on public.podcast_jobs for delete
  using (auth.uid() = user_id);

-- Saves the note, its source and its tags together and marks the job done.
-- Calling it again for the same job returns the note already saved.
create function public.save_podcast_note(
  p_job_id uuid,
  p_title text,
  p_content jsonb,
  p_content_text text,
  p_source jsonb,
  p_tags text[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_job public.podcast_jobs;
  v_folder_id uuid;
  v_note_id uuid;
  v_tag_id uuid;
  v_name text;
begin
  select * into v_job from public.podcast_jobs where id = p_job_id for update;
  if not found then
    raise exception 'Podcast job not found';
  end if;
  if v_job.status = 'done' then
    return v_job.note_id;
  end if;

  v_folder_id := coalesce(
    v_job.folder_id,
    (select f.id from public.folders f
      where f.user_id = v_job.user_id and f.is_inbox limit 1)
  );

  insert into public.notes (title, content, content_text, user_id, folder_id)
  values (p_title, p_content, p_content_text, v_job.user_id, v_folder_id)
  returning id into v_note_id;

  insert into public.sources (
    id, note_id, url, title, source_type, show_name, episode_title, guests, published_on
  )
  values (
    (p_source ->> 'id')::uuid,
    v_note_id,
    p_source ->> 'url',
    p_source ->> 'title',
    'podcast',
    p_source ->> 'show_name',
    p_source ->> 'episode_title',
    array(select jsonb_array_elements_text(coalesce(p_source -> 'guests', '[]'::jsonb))),
    (p_source ->> 'published_on')::date
  );

  foreach v_name in array coalesce(p_tags, '{}') loop
    v_name := btrim(v_name);
    continue when v_name = '';
    select t.id into v_tag_id from public.tags t
      where t.user_id = v_job.user_id and lower(t.name) = lower(v_name) limit 1;
    if v_tag_id is null then
      insert into public.tags (name, user_id) values (v_name, v_job.user_id)
      returning id into v_tag_id;
    end if;
    insert into public.note_tags (note_id, tag_id) values (v_note_id, v_tag_id)
    on conflict do nothing;
  end loop;

  update public.podcast_jobs
  set status = 'done', note_id = v_note_id, progress = '', error = null,
      resume_at = null, lease_id = null, lease_until = null, state = '{}'::jsonb
  where id = p_job_id;

  return v_note_id;
end;
$$;

revoke all on function public.save_podcast_note(uuid, text, jsonb, text, jsonb, text[])
  from public, anon;
grant execute on function public.save_podcast_note(uuid, text, jsonb, text, jsonb, text[])
  to authenticated;
