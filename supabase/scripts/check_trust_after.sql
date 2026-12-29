-- =====================================================================
-- 090(빌드 신뢰도 평가) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다. "지금 값"이 "정상 값"과 같으면 된다(7번은 before 5번과 비교).
-- 이메일·닉네임·점수 내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
fp(sig, want) as (values
  ('rate_build(bigint, integer)', '382461780a2d405f14e5447a4a23b061'),
  ('apply_build_rating()', 'c8d1917c58245ae65eb7b59bf59b87b9'),
  ('all_builds_page(text, integer, integer)', 'c28a037ba243a5a494601ccefc65e4a5')
),
uf as (
  select p.oid, p.provolatile, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
),
wf as (select * from uf where provolatile = 'v')
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '새·바뀐 함수 3개 본문 지문이 저장소와 같은 수' as what,
    (select count(*) from fp join pg_proc p on p.oid = to_regprocedure('public.' || fp.sig) where md5(replace(p.prosrc, E'\r', '')) = fp.want)::text as now_value,
    '3' as ok_value, 'rate_build · apply_build_rating · all_builds_page' as memo
  union all select 2, 'builds 새 칸 4개 (trust_count · trust_sum · trust_score 자동 · trust_rank 자동)',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'builds'
      and column_name in ('trust_count', 'trust_sum', 'trust_score', 'trust_rank'))
      || ' · 자동 ' || (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'builds'
      and column_name in ('trust_score', 'trust_rank') and is_generated = 'ALWAYS'),
    '4 · 자동 2', ''
  union all select 3, 'build_ratings: RLS · 정책 수 · 집계 트리거',
    (select relrowsecurity::text from pg_class where oid = to_regclass('public.build_ratings')) || ' · '
      || (select count(*) from pg_policies where schemaname = 'public' and tablename = 'build_ratings') || ' · '
      || (select count(*) from pg_trigger where tgname = 'build_ratings_count' and not tgisinternal),
    'true · 1 · 1', '정책은 「내 평가 읽기」 하나 (쓰기는 rate_build로만)'
  union all select 4, '권한: 비로그인 표 읽기 · 로그인 표 쓰기 · 비로그인 rate_build · 로그인 rate_build',
    has_table_privilege('anon', 'public.build_ratings', 'select') || ' · '
      || (has_table_privilege('authenticated', 'public.build_ratings', 'insert') or has_table_privilege('authenticated', 'public.build_ratings', 'update')
          or has_table_privilege('authenticated', 'public.build_ratings', 'delete')) || ' · '
      || has_function_privilege('anon', 'public.rate_build(bigint, integer)', 'execute') || ' · '
      || has_function_privilege('authenticated', 'public.rate_build(bigint, integer)', 'execute'),
    'false · false · false · true', ''
  union all select 5, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from uf where provolatile = 'v') || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '108 / 33 / 75 · 75', 'rate_build가 첫 줄 검사 쪽'
  union all select 6, '기존 빌드는 평가 0명: 평가 줄 · 집계가 0이 아닌 빌드 · 집계와 평가 줄이 안 맞는 빌드',
    (select count(*) from public.build_ratings) || ' · '
      || (select count(*) from public.builds where trust_count <> 0 or trust_sum <> 0) || ' · '
      || (select count(*) from public.builds b where b.trust_count <> (select count(*) from public.build_ratings r where r.build_id = b.id)
            or b.trust_sum <> (select coalesce(sum(score), 0) from public.build_ratings r where r.build_id = b.id)),
    '0 · 0 · 0', '바로 뒤에는 모두 0. 평가가 시작된 뒤에는 앞의 두 값은 늘고 세 번째는 늘 0이어야 함'
  union all select 7, '추천 데이터 그대로: 공개 빌드 · 추천 합 · 비추천 합 · build_votes 줄',
    (select count(*) from public.builds b join public.counters c on c.id = b.counter_id where b.status = 'approved' and c.status = 'approved') || ' · '
      || (select coalesce(sum(up_count), 0) from public.builds) || ' · ' || (select coalesce(sum(down_count), 0) from public.builds) || ' · '
      || (select count(*) from public.build_votes),
    '(before 5번과 같음)', ''
  union all select 8, '/builds 1쪽 줄 수 · trust 칸이 있는 줄 수 (비로그인과 같은 결과)',
    (select jsonb_array_length(public.all_builds_page() -> 'items') || ' · '
       || (select count(*) from jsonb_array_elements(public.all_builds_page() -> 'items') i where i ? 'trust'))::text,
    '(두 숫자가 같음, 최대 20)', ''
) x
order by ord;
