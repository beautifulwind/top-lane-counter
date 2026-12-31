-- =====================================================================
-- 092(상대법 요청) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다. 「정상 값」과 모두 같으면 끝. 다르면 그 줄을 알려 주기.
--   - 12번·13번은 before 스크립트의 7번·8번과 같아야 한다(092는 기존 데이터를 바꾸지 않는다. 그사이 새 알림이 생기면 알림 수만 늘 수 있음).
--   - 닉네임·내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
uf as (
  select p.oid, p.provolatile, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
),
wf as (select * from uf where provolatile = 'v'),
fp as (
  select x.name, (select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure('public.' || x.name)) = x.want as same
    from (values ('push_group(text)', '5ba43d22e7703f1a3e80bd29cdd3de15'),
                 ('push_wanted(uuid, text)', 'd52cce9f3dee4029c5527abee46a5d0d'),
                 ('xp_should_have(uuid)', '5dcaf9dff722bb9f5f3e19f5eb6bc732'),
                 ('xp_reason(text, text, integer, integer, boolean)', '38fa6d31e42cc84b63a9419510794b85')) x(name, want)
),
pubfn as (
  select x.sig, x.anon_ok, to_regprocedure('public.' || x.sig) as oid
    from (values ('request_build(text, text)', false), ('cancel_build_request(bigint)', false), ('report_build_request(bigint, text, text)', false),
                 ('hide_build_request(bigint, text)', false), ('restore_build_request(bigint)', false), ('delete_build_request(bigint, text)', false),
                 ('build_requests_page(integer, integer, text)', true), ('build_request_for(text, text)', true),
                 ('admin_build_requests(text, integer, integer)', false)) x(sig, anon_ok)
),
inner_fn as (
  select to_regprocedure('public.' || x) as oid
    from unnest(array['build_request_public_builds(text, text)', 'build_request_lock(text, text)', 'build_request_notify_join(bigint, uuid)',
                      'build_request_solve(text, text, bigint)', 'build_requests_on_build()', 'build_requests_on_counter()',
                      'build_request_members_cleanup()']) x
),
kinds as (select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'notifications_kind_check'),
tkinds as (select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'moderation_log_target_kind_check')
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '새 표 3개 · RLS 켬' as what,
    (select count(*) from pg_class where oid in (to_regclass('public.build_requests'), to_regclass('public.build_request_members'), to_regclass('public.build_request_reports')))
      || ' · ' || (select count(*) from pg_class where relrowsecurity and oid in (to_regclass('public.build_requests'), to_regclass('public.build_request_members'), to_regclass('public.build_request_reports'))) as now_value,
    '3 · 3' as ok_value, '' as memo
  union all select 2, '바꾼 함수 4개 본문이 저장소의 092판과 같음',
    (select count(*) filter (where same) || ' / 4' from fp), '4 / 4',
    coalesce('다른 함수: ' || (select string_agg(name, ', ') from fp where not same or same is null), '')
  union all select 3, '새 함수 9개 있음 · 비로그인 실행은 목록·쌍 상태 2개만 · 로그인 실행 9개',
    (select count(oid) from pubfn) || ' · ' || (select count(*) from pubfn where oid is not null and has_function_privilege('anon', oid, 'execute'))
      || ' · ' || (select count(*) from pubfn where oid is not null and has_function_privilege('authenticated', oid, 'execute'))
      || case when exists (select 1 from pubfn where oid is not null and has_function_privilege('anon', oid, 'execute') <> anon_ok) then ' (비로그인 권한 다름)' else '' end,
    '9 · 2 · 9', ''
  union all select 4, '내부·트리거 함수 7개 있음 · 회원 실행 권한 없음',
    (select count(oid) from inner_fn) || ' · ' || (select count(*) from inner_fn where oid is not null
       and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))),
    '7 · 0', ''
  union all select 5, '함수 수: 쓰기 / 첫 줄 검사 / 허용 목록 · 읽기',
    (select count(*) from wf) || ' / ' || (select count(*) from wf where prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                                                     or prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '114 / 35 / 79 · 78', ''
  union all select 6, '트리거 3개 (빌드 공개 → 완료 · 상대법 다시 공개 → 완료 · 0명이면 요청 지움)',
    (select count(*) from pg_trigger where not tgisinternal and tgname in ('builds_request_solve', 'counters_request_solve', 'build_request_members_cleanup'))::text, '3', ''
  union all select 7, '알림 종류 2개 추가 · 휴대폰 알림 묶음 (완료 = requests, 합류 = 없음)',
    ((position('request_solved' in (select def from kinds)) > 0 and position('request_joined' in (select def from kinds)) > 0
      and position('member_followed' in (select def from kinds)) > 0)::int)::text
      || ' · ' || coalesce(public.push_group('request_solved'), '-') || ' · ' || coalesce(public.push_group('request_joined'), '-'),
    '1 · requests · -', ''
  union all select 8, '기존 알림 묶음 그대로 (댓글 · 공지 · 빌드 수정 · 추천 없음)',
    coalesce(public.push_group('comment_reply'), '-') || ' · ' || coalesce(public.push_group('member_page_opened'), '-') || ' · '
      || coalesce(public.push_group('build_edited'), '-') || ' · ' || coalesce(public.push_group('build_voted'), '-'),
    'comments · notice · build_edits · -', ''
  union all select 9, '알림 설정 칸 requests (기본 켜짐) · 꺼진 줄 수',
    coalesce((select column_default from information_schema.columns where table_schema = 'public' and table_name = 'push_settings' and column_name = 'requests'), '(없음)')
      || ' · ' || (select count(*) from public.push_settings where not requests),
    'true · 0', '기존 설정 줄도 모두 켜짐으로 시작'
  union all select 10, '설정 값 (요청 해결 경험치 · 하루 상한 · 신고 접힘)',
    (select string_agg(key || '=' || value, ' ' order by key) from public.xp_rules where key in ('request_solve', 'request_solve_daily_cap', 'request_report_fold')),
    'request_report_fold=3 request_solve=20 request_solve_daily_cap=60', ''
  union all select 11, '요청 / 요청한 사람 / 신고 / 요청 알림 줄 수',
    (select count(*) from public.build_requests) || ' / ' || (select count(*) from public.build_request_members) || ' / '
      || (select count(*) from public.build_request_reports) || ' / ' || (select count(*) from public.notifications where kind in ('request_solved', 'request_joined')),
    '0 / 0 / 0 / 0', '실행 직후 (그사이 누가 요청했으면 늘 수 있음)'
  union all select 12, '알림 수 / 알림 설정 줄 수',
    (select count(*) from public.notifications) || ' / ' || (select count(*) from public.push_settings), '(before 7번)', 'before와 같아야 한다'
  union all select 13, '경험치 합계 / 경험치 기록 줄 수',
    (select coalesce(sum(xp), 0) from public.profiles) || ' / ' || (select count(*) from public.xp_events), '(before 8번)', 'before와 같아야 한다'
  union all select 14, '운영 처리 기록 종류 build_request · 허용 목록 4줄',
    ((position('build_request' in (select def from tkinds)) > 0)::int)::text || ' · '
      || (select count(*) from public.restriction_exemptions where kind = 'function' and name in
           ('cancel_build_request(bigint)', 'hide_build_request(bigint, text)', 'restore_build_request(bigint)', 'delete_build_request(bigint, text)')),
    '1 · 4', ''
  union all select 15, '목록 함수가 돈다 (기다리는 요청 수 · 더보기)',
    (public.build_requests_page(0, 5) ->> 'total') || ' · ' || (public.build_requests_page(0, 5) ->> 'has_more'), '0 · false', '실행 직후'
) z
order by ord;
