-- Title, Setting (environment) and Style (category) for Background 365..533, from their analysis.
--
-- These backgrounds came with the analysis JSON only, not the display JSON of 1..364, so they had no title, environment or
-- category: the picker's search (it searches titles) and its Setting / Style filters never showed them. Filled here:
--
--   title        the analysis name, in title case ("Minimalist Cream Arch Studio with Lattice Shadow Wall ...")
--   environment  the analysis environment: indoor / outdoor / studio  ->  Indoor / Outdoor / Studio
--   category     the analysis kind of place, mapped to the Style the 345 older backgrounds most often have for that kind
--                (e.g. "plain studio" was Studio 66 times, "heritage interior" Royal Heritage 27, "minimal arch"
--                Minimalist Architectural 15); "beach" never occurs among them and is mapped to Tropical Outdoor.
--
-- Only rows that have no title yet are touched, so a background given its own display details is never overwritten.

update public.backgrounds b
set
  title = (
    select string_agg(
             case when w.n > 1 and lower(w.word) in ('a', 'an', 'and', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'or', 'the', 'to', 'with')
                  then lower(w.word)
                  else upper(left(w.word, 1)) || substr(w.word, 2)
             end, ' ' order by w.n)
    from regexp_split_to_table(trim(a.analysis->>'name'), '\s+') with ordinality as w(word, n)
  ),
  environment = case a.analysis->>'environment'
                  when 'indoor' then 'Indoor'
                  when 'outdoor' then 'Outdoor'
                  when 'studio' then 'Studio'
                end,
  category = case a.analysis->>'type'
               when 'plain studio' then 'Studio'
               when 'abstract' then 'Studio'
               when 'heritage interior' then 'Royal Heritage'
               when 'temple or monument' then 'Royal Heritage'
               when 'luxury interior' then 'Luxury Interior'
               when 'minimal arch' then 'Minimalist Architectural'
               when 'garden' then 'Garden'
               when 'modern home' then 'Contemporary'
               when 'cafe or shop' then 'Contemporary'
               when 'street' then 'Decorative Architectural'
               when 'beach' then 'Tropical Outdoor'
             end
from public.catalogue_analysis a
where a.background_id = b.id
  and b.title is null
  and b.sort_order between 365 and 533
  and coalesce(a.analysis->>'name', '') <> '';

do $$
declare left_out int;
begin
  select count(*) into left_out from public.backgrounds where sort_order between 365 and 533 and (title is null or environment is null or category is null);
  if left_out > 0 then
    raise exception '% backgrounds in 365..533 still have no title, environment or category', left_out;
  end if;
end
$$;
