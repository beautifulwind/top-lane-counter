-- =====================================================================
-- 090(빌드 신뢰도 평가) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다. "지금 값"이 "정상 값"과 같으면 된다(7번은 before 5번과 비교).
-- 이메일·닉네임·점수 내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
fp(sig, want) as (values
  ('rate_build(bigint, integer)', '382461780a2d405f14e5447a4a23b061'),
  ('apply_build_rating()', 'c8d1917c58245ae65eb7b59bf59b87b9'),
  ('rewards_on_rating()', 'dbd6070c18fd41cda711ec73b093a34d'),
  ('all_builds_page(text, integer, integer)', '3d08031f3144518a7fbb498d1cabe678'),
  ('champion_counters_page(text, text[], integer, integer)', '71233fe396e38546124797b08760c200'),
  ('my_champion_builds(text, integer)', '6f2a9b7921354898b1212d9ca896ddaa'),
  ('my_saved_builds()', '8559f57d18759f64b8437f02ecad9365'),
  ('follow_build_card(bigint)', '3bc9c2af2389838318ad554291dada55'),
  ('build_votes_notify()', '9017904441246859ec18ce2e1b7ec612'),
  ('stamp_first_up()', 'ce023ffd9bc049e7164fbca39fabe862'),
  ('sync_rewards(uuid, boolean)', '14a3f528ef5126a675b7e97eb0f669ed')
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
  select 1 as ord, '새 함수 3개 + 바뀐 함수 8개 본문 지문이 저장소와 같은 수' as what,
    (select count(*) from fp join pg_proc p on p.oid = to_regprocedure('public.' || fp.sig) where md5(replace(p.prosrc, E'\r', '')) = fp.want)::text as now_value,
    '11' as ok_value, '새: rate_build · apply_build_rating · rewards_on_rating / 바뀜: 순서 3 · 칸 2 · 추천 알림 · 추천 경험치 · 칭호' as memo
  union all select 2, 'builds 새 칸 4개 (trust_count · trust_sum · trust_score 자동 · trust_rank 자동)',
    (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'builds'
      and column_name in ('trust_count', 'trust_sum', 'trust_score', 'trust_rank'))
      || ' · 자동 ' || (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'builds'
      and column_name in ('trust_score', 'trust_rank') and is_generated = 'ALWAYS'),
    '4 · 자동 2', ''
  union all select 3, 'build_ratings: RLS · 정책 수 · 트리거(집계 · 칭호) / 추천 알림 트리거 남아 있음',
    (select relrowsecurity::text from pg_class where oid = to_regclass('public.build_ratings')) || ' · '
      || (select count(*) from pg_policies where schemaname = 'public' and tablename = 'build_ratings') || ' · '
      || (select count(*) from pg_trigger where tgname in ('build_ratings_count', 'build_ratings_rewards') and not tgisinternal) || ' / '
      || (select count(*) from pg_trigger where tgname = 'build_votes_notify'),
    'true · 1 · 2 / 1', '정책은 「내 평가 읽기」 하나 (쓰기는 rate_build로만). 추천 표·vote_build·추천 알림 트리거는 지우지 않음'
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
  union all select 9, '칭호 「장군」: 규칙(사람 수 · 평균) · 설명',
    public.xp_rule('title_general') || ' · ' || public.xp_rule('title_general_avg') || ' · ' || (select how_to from public.title_catalog where key = 'general'),
    '100 · 70 · 평균 신뢰도 70 이상, 평가 {n}명 이상', ''
  union all select 10, '칭호 「장군」 다시 계산: 090 전 보유자(기록 표) · 지금 보유자 · 기준 변경 회수 알림',
    (select count(*) from public.general_title_backup_090) || ' · ' || (select count(*) from public.user_titles where title_key = 'general') || ' · '
      || (select count(*) from public.notifications where kind = 'title_revoked' and message like '%기준이 바뀌어 회수됐습니다.%'),
    '(before 6번 앞 숫자) · 0 · (before 6번 앞 숫자)', '평가가 쌓여 새 기준을 넘는 사람이 생기면 가운데 숫자가 는다'
) x
order by ord;
