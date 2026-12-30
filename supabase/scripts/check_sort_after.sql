-- =====================================================================
-- 091(/builds 「추천순」 = 장인 먼저 + 신뢰도순) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다. 「정상 값」과 모두 같으면 끝. 다르면 그 줄을 알려 주기.
--   - 5번·6번은 before 스크립트의 5번·6번과 같아야 한다(091은 데이터를 바꾸지 않는다).
--   - 7번~9번은 공개 빌드 "전부"를 20개씩 쪽으로 받아 이어 붙여 규칙대로인지 본다(비로그인으로 부른 것과 같음).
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
  select b.id, b.trust_rank, b.created_at, (a.influencer is not null) as inf
    from public.builds b join public.counters c on c.id = b.counter_id left join public.profiles a on a.id = b.author_id
   where b.status = 'approved' and c.status = 'approved'
),
-- 함수가 20개씩 준 모든 쪽 (비로그인 = 차단 없음)
got as (
  select (i ->> 'id')::bigint as id, row_number() over (order by g, k) as pos
    from generate_series(1, (public.all_builds_page('recommended', 1, 20) ->> 'pages')::int) g,
         jsonb_array_elements(public.all_builds_page('recommended', g, 20) -> 'items') with ordinality t(i, k)
),
want as (
  select id, row_number() over (order by inf desc, trust_rank desc nulls last, created_at desc nulls last, id desc) as pos from pub
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, 'all_builds_page 본문이 저장소의 091판과 같음' as what,
    ((select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'))
      = 'f2cef50d183c3b657005da498fd0dc0b')::int::text as now_value, '1' as ok_value, '0이면 알려 주기' as memo
  union all select 2, '같은 이름 함수 수 · 비로그인·로그인 실행 권한',
    (select count(*) from pg_proc where proname = 'all_builds_page') || ' · '
      || (has_function_privilege('anon', 'public.all_builds_page(text, integer, integer)', 'execute')
          and has_function_privilege('authenticated', 'public.all_builds_page(text, integer, integer)', 'execute'))::int,
    '1 · 1', ''
  union all select 3, '함수 수: 쓰기 / 첫 줄 검사 / 허용 목록 · 읽기',
    (select count(*) from wf) || ' / ' || (select count(*) from wf where prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                                                     or prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '108 / 33 / 75 · 75', 'before와 같음'
  union all select 4, '「최신순」은 그대로 (모든 쪽 = 최신 → id 순서)',
    ((select string_agg(i ->> 'id', ',' order by g, k)
        from generate_series(1, (public.all_builds_page('recent', 1, 20) ->> 'pages')::int) g,
             jsonb_array_elements(public.all_builds_page('recent', g, 20) -> 'items') with ordinality t(i, k))
     is not distinct from (select string_agg(id::text, ',' order by created_at desc nulls last, id desc) from pub))::int::text, '1', ''
  union all select 5, '공개 빌드 수 (장인 빌드 / 전체)',
    (select count(*) filter (where inf) || ' / ' || count(*) from pub), '(before 5번)', 'before와 같아야 한다'
  union all select 6, '평가가 있는 공개 빌드 수 (장인 / 일반)',
    (select count(*) filter (where inf and trust_rank is not null) || ' / ' || count(*) filter (where not inf and trust_rank is not null) from pub),
    '(before 6번)', 'before와 같아야 한다'
  union all select 7, '모든 쪽을 이어 붙인 수 = 공개 빌드 수 (중복·누락 없음)',
    ((select count(*) from got) = (select count(*) from pub) and (select count(distinct id) from got) = (select count(*) from pub))::int::text, '1', ''
  union all select 8, '순서가 규칙(장인 먼저 → 정렬 점수 높은 순, 평가 없음 뒤 → 최신 → id)과 다른 줄 수',
    (select count(*) from got g full join want w on w.id = g.id where g.pos is distinct from w.pos)::text, '0', '0이 아니면 알려 주기'
  union all select 9, '장인 빌드 뒤에 오는 일반 빌드 다음에 다시 장인 빌드가 나오는 수',
    (select count(*) from got g join pub p on p.id = g.id
      where p.inf and exists (select 1 from got g2 join pub p2 on p2.id = g2.id where not p2.inf and g2.pos < g.pos))::text, '0', ''
  union all select 10, '지금 /builds 기본 1쪽 첫 5개 빌드 번호 (비로그인)',
    (select string_agg(i ->> 'id', ', ' order by k)
       from jsonb_array_elements(public.all_builds_page('recommended', 1, 20) -> 'items') with ordinality t(i, k) where k <= 5),
    '(참고)', '장인 빌드가 있으면 장인 빌드 번호가 먼저'
) z
order by ord;
