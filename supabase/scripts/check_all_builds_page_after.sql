-- =====================================================================
-- 085(all_builds_page) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
--
-- [가] 아래 첫 번째 select 하나를 SQL Editor에 붙여넣어 실행하면 표 하나가 나온다(파일을 통째로 붙여도 되지만, SQL Editor는 마지막 결과만
--      보여 주므로 [가]만 골라 실행한다). 1~5번·8~10번은 「정상 값」과 같아야 하고, 6·7번은 before 스크립트에 적어 둔 값과 비교한다.
--      - 2·8번은 「비로그인」(SQL Editor에는 로그인한 사용자가 없음)으로 부른 결과다.
--      - 10번(차단)은 실제 차단 기록 중 하나(공개 빌드가 있는 사람을 차단한 기록)의 차단한 사람으로 이 문장 안에서만 잠깐 불러 본다.
--        그 사람의 id·닉네임·빌드 내용은 출력하지 않는다(개수만). 그런 기록이 없으면 「차단 기록 없음」 - supabase/tests/all_builds_page_test.sql로 확인한다.
--      - 이메일·닉네임·빌드 내용은 출력하지 않는다(개수·지문·참/거짓만).
-- [나] 맨 아래 EXPLAIN 두 개는 각각 따로 골라 실행한다(함수 전체 시간 / 함수 안 목록 쿼리의 실행 계획).
-- =====================================================================

-- [가] ----------------------------------------------------------------
with
uf as (
  select p.oid, p.provolatile, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
),
wf as (select * from uf where provolatile = 'v'),
allf as (
  select p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig,
         p.proname || '(' || oidvectortypes(p.proargtypes) || ')' || pg_get_function_result(p.oid) || p.provolatile::text
           || replace(p.prosrc, E'\r', '') || p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '')
           || coalesce(array_to_string(p.proacl, ','), '') as body
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind in ('f', 'p')
),
fn as (select oid from pg_proc where oid = to_regprocedure('public.all_builds_page(text, integer, integer)')),
-- 지금 화면(getAllPublicBuilds + compareAllBuilds / compareRecentBuilds)의 규칙으로 직접 적은 기대 순서 (함수와 다른 방식: 정렬 키를 그대로 order by)
pub as (
  select b.id, b.author_id, b.up_count, b.created_at, (a.influencer is not null) as inf
    from public.builds b join public.counters c on c.id = b.counter_id
    left join public.profiles a on a.id = b.author_id
   where b.status = 'approved' and c.status = 'approved'
),
exp_rec as (select string_agg(id::text, ',' order by inf desc, up_count desc, created_at desc nulls last, id desc) as v from pub),
exp_new as (select string_agg(id::text, ',' order by created_at desc nulls last, id desc) as v from pub),
-- 함수가 돌려준 순서: 100개씩 모든 쪽을 이어 붙인다
anon1 as (select public.all_builds_page('recommended', 1, 100) as r),
got_rec as (
  select string_agg(i ->> 'id', ',' order by g, k) as v
    from anon1, generate_series(1, (anon1.r ->> 'pages')::int) g,
         jsonb_array_elements(public.all_builds_page('recommended', g, 100) -> 'items') with ordinality as t(i, k)
),
got_new as (
  select string_agg(i ->> 'id', ',' order by g, k) as v
    from anon1, generate_series(1, (anon1.r ->> 'pages')::int) g,
         jsonb_array_elements(public.all_builds_page('recent', g, 100) -> 'items') with ordinality as t(i, k)
),
-- 10번: 공개 빌드가 있는 사람을 차단한 기록 하나 (차단한 사람 기준)
blk as (
  select k.blocker_id from public.user_blocks k
   where exists (select 1 from pub where pub.author_id = k.blocked_id)
   order by k.created_at, k.blocker_id limit 1
),
blk_expect as (
  select count(*) as n from pub, blk
   where exists (select 1 from public.user_blocks k where k.blocker_id = blk.blocker_id and k.blocked_id = pub.author_id)
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: all_builds_page(text, integer, integer) · stable · security definer · search_path' as what,
    coalesce((select '있음 · ' || (p.provolatile = 's')::text || ' · ' || p.prosecdef::text || ' · ' || coalesce(array_to_string(p.proconfig, ','), '-')
                from pg_proc p where p.oid = (select oid from fn)), '없음') as now_value,
    '있음 · true · true · search_path=""' as ok_value, '(a) 함수 존재' as memo
  union all select 2, '비로그인: 함수 total = 기존 쿼리 개수 · hidden · 1쪽 줄 수(20개씩)',
    (select ((public.all_builds_page() ->> 'total')::int = (select count(*) from pub))::text
            || ' · ' || (public.all_builds_page() ->> 'hidden')
            || ' · ' || jsonb_array_length(public.all_builds_page() -> 'items')
            || ' (total ' || (public.all_builds_page() ->> 'total') || ')'),
    'true · 0 · min(20, total) (total N)', '(b) N = before 6번 첫 값'
  union all select 3, '권한: 비로그인 실행 · 로그인 실행 · public 실행',
    (select has_function_privilege('anon', p.oid, 'execute')::text || ' · ' || has_function_privilege('authenticated', p.oid, 'execute')::text
            || ' · ' || exists (select 1 from unnest(p.proacl) a where a::text like '=%')::text
       from pg_proc p where p.oid = (select oid from fn)),
    'true · true · false', '/builds는 로그인 없이 보이므로 비로그인도 실행'
  union all select 4, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 74', 'before 2번과 같음 · before 3번 73 + 1'
  union all select 5, '빠뜨림: 첫 줄 검사도 허용 목록도 없는 쓰기 함수',
    coalesce((select string_agg(wf.sig, ', ') from wf
               where not (wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                          or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
                 and not exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)), '없음'),
    '없음', null
  union all select 6, '비교: 새 함수를 뺀 public 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a
      where a.sig <> 'all_builds_page(text, integer, integer)'),
    'before 4번과 같음', '기존 함수는 하나도 바뀌지 않음'
  union all select 7, '비교: 허용 목록 · 트리거 · 정책 · 인덱스',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(indexdef, ',' order by indexname)), 12) from pg_indexes where schemaname = 'public'),
    'before 5번과 같음', 'RLS·정책·인덱스 그대로'
  union all select 8, '순서: 추천순 전체 = 화면 규칙 · 최신순 전체 = 화면 규칙 · 1쪽 응답 크기(바이트)',
    (select (coalesce((select v from got_rec), '') = coalesce((select v from exp_rec), ''))::text
            || ' · ' || (coalesce((select v from got_new), '') = coalesce((select v from exp_new), ''))::text
            || ' · ' || octet_length(public.all_builds_page()::text)),
    'true · true · (참고)', '(d) 첫 쪽만이 아니라 모든 쪽을 이어 붙여 비교. 크기는 before 7번과 비교'
  union all select 9, '공개 범위: 숨김·대기·거절 빌드, 숨긴 상대법 밑 빌드가 목록에 있음 · 일반 회원 작성자 정보가 나감',
    (select (exists (select 1 from generate_series(1, (anon1.r ->> 'pages')::int) g,
                       jsonb_array_elements(public.all_builds_page('recommended', g, 100) -> 'items') i
                      where not exists (select 1 from pub where pub.id = (i ->> 'id')::bigint)))::text
            || ' · ' || (exists (select 1 from generate_series(1, (anon1.r ->> 'pages')::int) g,
                       jsonb_array_elements(public.all_builds_page('recommended', g, 100) -> 'items') i
                      join pub on pub.id = (i ->> 'id')::bigint
                      where not pub.inf and i -> 'author' <> 'null'::jsonb))::text
       from anon1),
    'false · false', '공개 빌드가 아닌 줄이 없고, 장인이 아닌 작성자의 author는 null'
  union all select 10, '(c) 차단: 차단한 사람으로 부르면 hidden = 차단한 사람들의 공개 빌드 수 · 그 빌드가 목록에 있음',
    coalesce((
      -- 차례: s(그 사람으로 설정) → r(1쪽·숨긴 수) → e(모든 쪽에 차단한 사람 빌드가 있는지) → s2(설정 되돌림). 뒤 단계가 앞 단계 값을 쓰고,
      -- 각 단계 끝의 offset 0은 계산을 맨 끝(설정을 되돌린 뒤)으로 미루지 못하게 막는다
      select ((r.v ->> 'hidden')::int = (select n from blk_expect))::text || ' · ' || e.found::text || ' (숨긴 수 ' || (r.v ->> 'hidden') || ')'
        from blk b
        cross join lateral (select set_config('request.jwt.claims', jsonb_build_object('sub', b.blocker_id, 'role', 'authenticated')::text, true)
                                   || set_config('request.jwt.claim.sub', b.blocker_id::text, true) as x offset 0) s
        cross join lateral (select public.all_builds_page(case when s.x is not null then 'recommended' end, 1, 100) as v offset 0) r
        cross join lateral (
          select exists (
                   select 1 from generate_series(1, (r.v ->> 'pages')::int) g
                    cross join lateral jsonb_array_elements(public.all_builds_page('recommended', g, 100) -> 'items') i
                    join pub on pub.id = (i ->> 'id')::bigint
                   where exists (select 1 from public.user_blocks k where k.blocker_id = b.blocker_id and k.blocked_id = pub.author_id)) as found
           offset 0
        ) e
        cross join lateral (select set_config('request.jwt.claims', '', true) || set_config('request.jwt.claim.sub', '', true) as y where e.found is not null offset 0) s2
    ), '차단 기록 없음'),
    'true · false (숨긴 수 k)', '「차단 기록 없음」이면 supabase/tests/all_builds_page_test.sql로 확인'
) x
order by ord;

-- [나-1] 함수 전체 시간 (Execution Time을 본다. 따로 골라 실행) --------------------------------
-- explain (analyze, buffers) select public.all_builds_page('recommended', 1, 20);

-- [나-2] 함수 안 목록 쿼리의 실행 계획 (비로그인·추천순·1쪽과 같은 쿼리. 따로 골라 실행) -------------
-- explain (analyze, buffers)
-- select b.id, row_number() over (order by (a.influencer is not null) desc, b.up_count desc, b.created_at desc nulls last, b.id desc) as ord
--   from public.builds b
--   join public.counters c on c.id = b.counter_id
--   left join public.profiles a on a.id = b.author_id
--  where b.status = 'approved' and c.status = 'approved'
--    and not exists (select 1 from public.user_blocks k where k.blocker_id = null::uuid and k.blocked_id = b.author_id)
--  order by ord
--  limit 20 offset 0;
