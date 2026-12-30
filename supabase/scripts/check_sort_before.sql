-- =====================================================================
-- 091(/builds 「추천순」 = 장인 먼저 + 신뢰도순) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번 「1」, 2번 「1」, 3번 「0」, 4번 「108 / 33 / 75 · 75」이면 실행해도 된다.
--     2번이 0이면 운영 DB의 all_builds_page 본문이 저장소의 090판과 다르다 → 091은 실행 전 확인에서 멈춘다. 실행하지 말고 알려 주기.
--   - 5번~7번은 적어 둔다(091 뒤 after 스크립트와 비교 — 수는 그대로여야 한다).
--   - 닉네임·내용은 출력하지 않는다(개수·지문·빌드 번호만).
-- =====================================================================
with
uf as (
  select p.oid, p.provolatile, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
),
wf as (select * from uf where provolatile = 'v'),
pub as (
  select b.id, b.trust_rank, (a.influencer is not null) as inf
    from public.builds b join public.counters c on c.id = b.counter_id left join public.profiles a on a.id = b.author_id
   where b.status = 'approved' and c.status = 'approved'
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '090이 실행됨 (build_ratings · rate_build · builds.trust_rank 모두 있음)' as what,
    ((to_regclass('public.build_ratings') is not null and to_regprocedure('public.rate_build(bigint, integer)') is not null
      and exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'builds' and column_name = 'trust_rank'))::int)::text as now_value,
    '1' as ok_value, '0이면 090을 먼저' as memo
  union all select 2, 'all_builds_page 본문이 저장소의 090판과 같음',
    ((select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'))
      = '3d08031f3144518a7fbb498d1cabe678')::int::text, '1', '0이면 실행하지 말고 알려 주기 (091이 멈춘다)'
  union all select 3, '091이 이미 실행됨',
    (coalesce(position('091 추천순' in (select p.prosrc from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'))), 0) > 0)::int::text,
    '0', '1이면 이미 실행한 것 (다시 실행하지 않는다)'
  union all select 4, '함수 수: 쓰기 / 첫 줄 검사 / 허용 목록 · 읽기',
    (select count(*) from wf) || ' / ' || (select count(*) from wf where prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                                                     or prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '108 / 33 / 75 · 75', '091 뒤에도 같아야 한다'
  union all select 5, '공개 빌드 수 (장인 빌드 / 전체)',
    (select count(*) filter (where inf) || ' / ' || count(*) from pub), '(적어 두기)', 'after 5번과 같아야 한다'
  union all select 6, '평가가 있는 공개 빌드 수 (장인 / 일반)',
    (select count(*) filter (where inf and trust_rank is not null) || ' / ' || count(*) filter (where not inf and trust_rank is not null) from pub),
    '(적어 두기)', 'after 6번과 같아야 한다'
  union all select 7, '지금(090) /builds 기본 1쪽 첫 5개 빌드 번호 (비로그인)',
    (select string_agg(i ->> 'id', ', ' order by k)
       from jsonb_array_elements(public.all_builds_page('recommended', 1, 20) -> 'items') with ordinality t(i, k) where k <= 5),
    '(적어 두기)', '091 뒤에는 장인 빌드가 있으면 장인 빌드가 앞으로 온다'
) z
order by ord;
