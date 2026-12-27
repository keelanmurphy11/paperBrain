-- "Might be related" also lists notes that use another word for the subject,
-- such as "died" for "death". The only changes to find_notes are in
-- is_possible and in the order of those notes.

create or replace function public.find_notes(
  search_query text,
  query_embedding real[] default null,
  result_limit int default 25,
  folder_filter uuid default null
)
returns table (
  note_id uuid,
  title text,
  updated_at timestamptz,
  rank real,
  snippet text,
  matched_via text[],
  sources jsonb,
  tags jsonb,
  folder_id uuid,
  folder_name text,
  folder_path text
)
language plpgsql
volatile
security invoker
set search_path = public, extensions
as $$
declare
  me uuid := auth.uid();
  -- A pasted page is cut to something searchable.
  q text := search_normalize(left(search_query, 200));
  -- Text inside "double quotes" has to appear as written.
  phrases text[] := array(
    select search_normalize(m[1])
    from regexp_matches(coalesce(left(search_query, 200), ''), '["“]([^"“”]+)["”]', 'g') m
    where search_normalize(m[1]) <> ''
  );
  -- Words that describe the search rather than the subject.
  filler constant text[] := array['note', 'notes', 'podcast', 'podcasts', 'episode', 'episodes',
    'say', 'says', 'said', 'talk', 'talks', 'talked', 'talking', 'mention', 'mentioned',
    'find', 'show', 'tell', 'thing', 'things', 'stuff'];
  -- Real words, but the other words in the search carry the subject.
  light constant text[] := array['build', 'building', 'raise', 'raising', 'get', 'getting',
    'make', 'making', 'do', 'doing', 'use', 'using', 'improve', 'improving', 'learn', 'learning',
    'buy', 'buying', 'good', 'better', 'best', 'new', 'tips', 'advice', 'ideas', 'ways', 'help'];
  terms text[];
  term text;
  term_count int;
  note_count int;
  -- One entry per term: how to look for it in `words` and in `stems`.
  raw_queries tsquery[] := '{}';
  stem_queries tsquery[] := '{}';
  joined_terms text[] := '{}';
  synonym_queries tsquery[] := '{}';
  term_weights real[] := '{}';
  name_flags boolean[] := '{}';
  raw_query tsquery;
  stem_query tsquery;
  joined text;
  -- True when a word is unfinished or misspelled, so its meaning is unknown.
  inexact boolean := false;
  hits int;
  close_words text[];
  highlight tsquery := ''::tsquery;
  meaning vector(384) := query_embedding::vector(384);
begin
  if me is null or q = '' then
    return;
  end if;
  perform sync_search_index();
  -- "90/90" and dates are only useful as written.
  if q ~ '^\d+( \d+)+$' then
    phrases := phrases || q;
  end if;
  select count(*) into note_count from public.note_search_index i where i.user_id = me;

  select array_agg(w order by n) into terms
  from (
    select w, min(n) as n from unnest(string_to_array(q, ' ')) with ordinality u(w, n)
    where numnode(plainto_tsquery('english', w)) > 0 and w <> all (filler)
    group by w
  ) kept;
  -- "The Podcast" is made of nothing else, so look for it as typed.
  terms := coalesce(terms, array(select distinct unnest(string_to_array(q, ' '))));
  term_count := cardinality(terms);

  foreach term in array terms loop
    joined := null;
    raw_query := quote_literal(term)::tsquery;
    stem_query := plainto_tsquery('english', term);
    select count(*) into hits from public.note_search_index i
    where i.user_id = me and (i.words @@ raw_query or i.stems @@ stem_query);

    if hits = 0 and length(term) >= 2 then
      -- The start of a word, as when still typing.
      raw_query := (quote_literal(term) || ':*')::tsquery;
      stem_query := ''::tsquery;
      select count(*) into hits from public.note_search_index i
      where i.user_id = me and i.words @@ raw_query;
      inexact := inexact or hits > 0;
    end if;

    if hits = 0 and length(term) >= 6 then
      -- Written as one word here and two in the note: "hubermanlab".
      select count(*) into hits from public.note_search_index i
      where i.user_id = me and strpos(replace(i.body, ' ', ''), term) > 0;
      if hits > 0 then joined := term; end if;
    end if;

    if hits = 0 and length(term) >= 4 then
      -- The closest spelling used in any note. One slip in a short word, two
      -- in a long one; swapped neighbours count as one.
      with vocabulary as (
        select s.word from ts_stat(format(
          'select words from public.note_search_index where user_id = %L', me)) s
        where length(s.word) between length(term) - 2 and length(term) + 2
          and left(s.word, 1) = left(term, 1) and s.word !~ '\d'
      ),
      scored as (
        select v.word, case
            when exists (
              select 1 from generate_series(1, length(term) - 1) k
              where v.word = overlay(term placing
                substr(term, k + 1, 1) || substr(term, k, 1) from k for 2)
            ) then 1
            else levenshtein(v.word, term)
          end as distance
        from vocabulary v
      )
      select array_agg(s.word) into close_words from scored s
      where s.distance <= case when length(term) >= 8 then 2 else 1 end
        and s.distance = (select min(distance) from scored);

      if close_words is not null then
        inexact := true;
        select string_agg(quote_literal(w), ' | ')::tsquery into raw_query from unnest(close_words) w;
        select to_tsquery('english', string_agg(quote_literal(w), ' | ')) into stem_query
        from unnest(close_words) w;
        select count(*) into hits from public.note_search_index i
        where i.user_id = me and (i.words @@ raw_query or i.stems @@ stem_query);
      end if;
    end if;

    raw_queries := raw_queries || raw_query;
    stem_queries := stem_queries || stem_query;
    joined_terms := joined_terms || joined;
    synonym_queries := synonym_queries || search_synonyms(term);
    term_weights := term_weights || (ln(1 + note_count::real / greatest(hits, 1))
      * case when term = any (light) then 0.35 else 1 end)::real;
    name_flags := name_flags || (hits > 0 and joined is null and numnode(search_synonyms(term)) = 0
      and exists (
        select 1 from public.note_search_index i
        where i.user_id = me and i.capitalised @@ raw_query)
      and not exists (
        select 1 from public.note_search_index i
        where i.user_id = me and (i.ordinary @@ raw_query or i.ordinary @@ stem_query)));
    highlight := highlight || raw_query || stem_query;
  end loop;

  return query
  with scope as (
    select i.* from public.note_search_index i
    join public.notes n on n.id = i.note_id
    where i.user_id = me
      and (folder_filter is null or n.folder_id = folder_filter or n.folder_id in (
        select f.id from public.folders f where f.parent_id = folder_filter))
      and not exists (
        select 1 from unnest(phrases) p where strpos(' ' || i.body || ' ', ' ' || p || ' ') = 0)
  ),
  term_hits as (
    select i.note_id, t.n,
      -- A word in the title, source or tags says more than one in the text.
      case
        when i.words @@ t.raw_ab or i.stems @@ t.stem_ab then 1.0
        when i.words @@ t.raw or i.stems @@ t.stem or strpos(replace(i.body, ' ', ''), t.joined) > 0 then 0.7
        when i.stems @@ t.synonyms_ac then 0.6
      end as strength,
      i.stems @@ t.synonyms as is_related,
      -- Only another form of the word, in the text: "run" for "running".
      not (i.words @@ t.raw or i.stems @@ t.stem_ab) as is_loose,
      i.words @@ t.raw_b as in_source,
      i.words @@ t.raw_c as in_label,
      t.weight, t.is_name
    from scope i
    cross join lateral (
      select n, raw_queries[n] as raw, stem_queries[n] as stem, joined_terms[n] as joined,
        synonym_queries[n] as synonyms,
        search_in_fields(synonym_queries[n], 'AC') as synonyms_ac,
        term_weights[n] as weight, name_flags[n] as is_name,
        search_in_fields(raw_queries[n], 'ABC') as raw_ab,
        search_in_fields(stem_queries[n], 'ABC') as stem_ab,
        search_in_fields(raw_queries[n], 'B') as raw_b,
        search_in_fields(stem_queries[n], 'C') || search_in_fields(raw_queries[n], 'C') as raw_c
      from generate_series(1, term_count) n
    ) t
  ),
  word_match as (
    select h.note_id,
      (sum(h.weight) / (select sum(w) from unnest(term_weights) w))::real as related,
      (coalesce(sum(h.weight) filter (where h.strength is not null), 0)
        / (select sum(w) from unnest(term_weights) w))::real as coverage,
      (coalesce(sum(h.weight * h.strength), 0)
        / (select sum(w) from unnest(term_weights) w))::real as strength,
      count(h.strength) = term_count as complete,
      bool_and(h.is_loose) as is_loose,
      bool_or(h.is_name and h.strength is not null) as has_name,
      bool_or(h.in_source) as in_source,
      bool_or(h.in_label) as in_label
    from term_hits h where h.strength is not null or h.is_related
    group by h.note_id
  ),
  passage_scores as (
    select p.note_id, p.content, p.position,
      (1 - (p.embedding <=> meaning))::real as similarity,
      ts_rank(to_tsvector('english', p.content), highlight) as word_rank
    from public.note_passages p
    join scope i on i.note_id = p.note_id
  ),
  meaning_match as (
    select s.note_id, max(s.similarity) as similarity from passage_scores s group by s.note_id
  ),
  facts as (
    select i.note_id, coalesce(w.coverage, 0) as coverage, coalesce(w.related, 0) as related,
      coalesce(w.strength, 0) as strength,
      coalesce(w.complete, false) as complete, coalesce(w.is_loose, false) as is_loose, coalesce(w.has_name, false) as has_name,
      coalesce(w.in_source, false) as in_source, coalesce(w.in_label, false) as in_label,
      m.similarity,
      strpos(' ' || i.body || ' ', ' ' || q || ' ') > 0 as has_phrase
    from scope i
    left join word_match w on w.note_id = i.note_id
    left join meaning_match m on m.note_id = i.note_id
  ),
  overall as (
    select coalesce(bool_or(f.complete), false) as any_complete,
      coalesce(max(f.similarity), 0) as best_similarity,
      -- Only names, all found: "peter attia" wants those notes and no others.
      (select bool_and(x) from unnest(name_flags) x) and coalesce(bool_or(f.complete), false) as names_only,
      (select bool_or(x) from unnest(name_flags) x) as some_names
    from facts f
  ),
  judged as (
    select f.*,
      (f.strength + case when f.has_phrase then 0.5 else 0 end
        + 1.2 * greatest(coalesce(f.similarity, 0), 0))::real as score,
      case
      when f.has_phrase or cardinality(phrases) > 0 then true
      when f.complete then
        (term_count = 1 and not f.is_loose) or f.has_name or inexact or f.similarity is null or f.similarity >= 0.12
      when o.names_only then false
      when f.coverage > 0 and f.similarity is null then
        -- No meaning to judge by: keep near misses only when nothing fits fully.
        not o.any_complete and (f.coverage >= 0.5 or f.has_name)
      when f.has_name and not o.any_complete then true
      -- Close enough in meaning, both in itself and next to the best match. A
      -- note that also has half of the words gets a little leeway.
      else f.similarity >= greatest(
          case when o.any_complete then 0.28 else 0.24 end, least(0.78 * o.best_similarity, 0.33))
        - case when f.related >= 0.5 then 0.035 else 0 end
        + case when o.some_names then 0.08 else 0 end
    end as is_match,
      -- Weaker links in meaning, offered as "might be related".
      not o.names_only and cardinality(phrases) = 0
        and (
          f.similarity >= greatest(0.17, 0.6 * o.best_similarity)
          -- Another word for the same subject: "died" for "death".
          or (f.related >= 0.5 and f.similarity >= 0.05)
        ) as is_possible
    from facts f cross join overall o
  ),
  chosen as (
    select j.*, false as possible from judged j where j.is_match
    union all
    (
      select j.*, true from judged j
      where j.is_possible and j.is_match is not true
        and (select count(*) from judged where is_match) < 3
      order by j.related >= 0.5 desc, j.similarity desc
      limit 3
    )
  )
  select n.id, n.title, n.updated_at, c.score,
    coalesce(best.snippet, ''),
    array_remove(array[
      case when to_tsvector('english', n.title) @@ highlight then 'title' end,
      case when best.word_rank > 0 then 'content' end,
      case when c.in_label then 'tag' end,
      case when c.in_source then 'source' end,
      case when c.coverage = 0 then 'meaning' end,
      case when c.possible then 'possible' end
    ], null),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'title', x.title, 'url', x.url, 'matched', x.matched)
        order by x.matched desc, x.created_at)
      from (
        select s.id, s.title, s.url, s.created_at,
          to_tsvector('simple', search_normalize(concat_ws(' ', s.title, s.show_name, s.episode_title,
            array_to_string(s.guests, ' '), split_part(s.url, '?', 1)))) @@ highlight as matched
        from public.sources s where s.note_id = n.id
      ) x
    ), '[]'::jsonb),
    coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'matched', x.matched)
        order by x.matched desc, x.name)
      from (
        select t.id, t.name,
          to_tsvector('english', search_normalize(t.name)) || to_tsvector('simple', search_normalize(t.name))
            @@ highlight as matched
        from public.note_tags nt join public.tags t on t.id = nt.tag_id where nt.note_id = n.id
      ) x
    ), '[]'::jsonb),
    n.folder_id, f.name,
    case when parent.id is not null then parent.name || ' / ' || f.name else f.name end
  from chosen c
  join public.notes n on n.id = c.note_id
  left join public.folders f on f.id = n.folder_id
  left join public.folders parent on parent.id = f.parent_id
  left join lateral (
    -- Show the passage that matched, by words first and then by meaning.
    select s.word_rank, ts_headline('english', regexp_replace(s.content, '\s+', ' ', 'g'), highlight,
      'StartSel=<mark>, StopSel=</mark>, MaxWords=32, MinWords=16') as snippet
    from passage_scores s where s.note_id = c.note_id
    order by s.word_rank * 2 + coalesce(s.similarity, 0) desc, s.position
    limit 1
  ) best on true
  order by c.possible, c.score desc, n.updated_at desc
  limit least(greatest(coalesce(result_limit, 25), 1), 50);
end;
$$;
