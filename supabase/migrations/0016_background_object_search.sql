-- Search backgrounds by the things in them, not only by their title.
--
-- 1. Background 365..533 came with the analysis JSON only, so their visible_elements and color_palette were empty. They are
--    filled from the analysis: the object names (most important first) and the colours (name + rgb, the shape 1..364 use).
--    Only empty lists are filled; a background that has its own list keeps it.
-- 2. words_search: the title (weight A) and the visible elements (weight B), split the same way as title_search ('simple',
--    no stemming), so search_backgrounds finds "lamp" in a background whose title does not say lamp, while a title match
--    still ranks first.

update public.backgrounds b
set visible_elements = coalesce(
      (select array_agg(o->>'name' order by n)
       from jsonb_array_elements(a.analysis->'objects') with ordinality as x(o, n)
       where coalesce(o->>'name', '') <> ''),
      '{}')
from public.catalogue_analysis a
where a.background_id = b.id
  and coalesce(cardinality(b.visible_elements), 0) = 0
  and jsonb_typeof(a.analysis->'objects') = 'array';

update public.backgrounds b
set color_palette = (
      select coalesce(jsonb_agg(jsonb_build_object('rgb', c->'rgb', 'name', c->>'name') order by n), '[]'::jsonb)
      from jsonb_array_elements(a.analysis->'colors') with ordinality as x(c, n)
      where jsonb_typeof(c->'rgb') = 'array')
from public.catalogue_analysis a
where a.background_id = b.id
  and coalesce(jsonb_array_length(b.color_palette), 0) = 0
  and jsonb_typeof(a.analysis->'colors') = 'array';

alter table public.backgrounds
  add column if not exists words_search tsvector
  generated always as (
    setweight(to_tsvector('simple', coalesce(title, '')), 'A')
    || setweight(to_tsvector('simple', text_array_join(visible_elements)), 'B')
  ) stored;

create index if not exists backgrounds_words_search_idx on public.backgrounds using gin (words_search);

-- Same rule as before (every typed word must begin a word), now over the title and the visible elements.
create or replace function public.search_backgrounds(q text)
returns table (id uuid, rank real)
language sql
stable
parallel safe
as $$
  with words as (
    select string_agg(w || ':*', ' & ') as tsq
    from (
      select w
      from regexp_split_to_table(lower(coalesce(q, '')), '[^a-z0-9]+') as w
      where w <> ''
      limit 8
    ) t
  )
  select b.id, ts_rank(b.words_search, to_tsquery('simple', words.tsq)) as rank
  from public.backgrounds b, words
  where words.tsq is not null
    and b.words_search @@ to_tsquery('simple', words.tsq)
  order by rank desc, b.sort_order
  limit 600;
$$;

grant execute on function public.search_backgrounds(text) to anon, authenticated;

-- A plain backdrop legitimately lists no objects; only one whose analysis has objects must have them here.
do $$
declare missed int;
begin
  select count(*) into missed
  from public.backgrounds b
  join public.catalogue_analysis a on a.background_id = b.id
  where coalesce(cardinality(b.visible_elements), 0) = 0
    and jsonb_typeof(a.analysis->'objects') = 'array'
    and jsonb_array_length(a.analysis->'objects') > 0;
  if missed > 0 then
    raise exception '% backgrounds have objects in their analysis but no visible elements', missed;
  end if;
end
$$;
