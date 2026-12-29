-- =====================================================================
-- 089(운영자 회원 활동 목록 + 추천·팔로우 알림 + 댓글 알림 하나씩) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1~8번은 「정상 값」과 같아야 하고, 9번은 before 스크립트 4번과 같아야 한다(그 사이 새 알림이 생기면 늘 수 있음).
--   - 이메일·닉네임·글 내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
fns(sig, new_md5) as (values
  ('admin_member_activity(uuid, text, integer, integer)', '06003f74810cc628d53db920b2915689'),
  ('notify_new_comment(text, bigint, uuid, uuid, boolean, bigint)', '66d3a2bee020076883e272f505cac931'),
  ('create_comment(bigint, text, text[], bigint)', '792f8d3e7c78ad24e8cbff83153645ad'),
  ('create_doc_comment(bigint, text, bigint)', '66f59dcaf3fd0b79c2d95e2611cf5d6e'),
  ('notify_reaction(uuid, uuid, text, bigint, bigint)', '338b74dea213b9a5c09002fbc52b3b4c'),
  ('post_votes_notify()', '144dbd2209a293b55c9d66511598f205'),
  ('build_votes_notify()', '064884d2df226128f5b3b2d1d1a7035f'),
  ('member_follows_notify()', '1235b0ae17215d3c9abec7d4776fa13d')
),
cur as (
  select f.sig, f.new_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5
    from fns f left join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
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
  select 1 as ord, '089 함수 8개 중 저장소 본문과 같은 수 / 있는 수' as what,
    (select count(*) filter (where now_md5 = new_md5) || ' / ' || count(oid) from cur) as now_value,
    '8 / 8' as ok_value, '' as memo
  union all select 2, '옛 notify_new_comment(인자 5개)가 남아 있는가',
    (to_regprocedure('public.notify_new_comment(text, bigint, uuid, uuid, boolean)') is not null)::text, 'false', ''
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from uf where provolatile = 'v') || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 75', '읽기 +1 = admin_member_activity'
  union all select 4, '실행 권한: admin_member_activity 비로그인 · 로그인 / notify_reaction 로그인',
    has_function_privilege('anon', 'public.admin_member_activity(uuid, text, integer, integer)', 'execute') || ' · '
      || has_function_privilege('authenticated', 'public.admin_member_activity(uuid, text, integer, integer)', 'execute') || ' / '
      || has_function_privilege('authenticated', 'public.notify_reaction(uuid, uuid, text, bigint, bigint)', 'execute'),
    'false · true / false', '로그인은 실행만 되고 안에서 운영자 검사(require_operator)'
  union all select 5, 'reaction_notices: RLS 켜짐 · 로그인 읽기 권한',
    (select relrowsecurity::text from pg_class where oid = 'public.reaction_notices'::regclass) || ' · '
      || has_table_privilege('authenticated', 'public.reaction_notices', 'select'),
    'true · false', ''
  union all select 6, '트리거 3개 (글 추천 · 빌드 추천 · 회원 팔로우)',
    (select count(*)::text from pg_trigger where tgname in ('post_votes_notify', 'build_votes_notify', 'member_follows_notify') and tgenabled = 'O'),
    '3', ''
  union all select 7, '알림 종류 검사에 새 종류 3개가 들어 있는가 · notifications.comment_id 칸',
    (select (pg_get_constraintdef(oid) like '%post_voted%' and pg_get_constraintdef(oid) like '%build_voted%' and pg_get_constraintdef(oid) like '%member_followed%')::text
       from pg_constraint where conname = 'notifications_kind_check') || ' · '
      || (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'comment_id'),
    'true · 1', ''
  union all select 8, '새 종류의 휴대폰 알림 묶음 (push_group) · 댓글은 그대로',
    coalesce(public.push_group('post_voted'), 'null') || ' ' || coalesce(public.push_group('build_voted'), 'null') || ' '
      || coalesce(public.push_group('member_followed'), 'null') || ' · ' || public.push_group('post_comment'),
    'null null null · comments', '새 종류는 휴대폰 알림 없음'
  union all select 9, '알림 전체 · 댓글 3종 · 안 읽은 알림 (before 4번과 비교)',
    (select count(*) from public.notifications) || ' · '
      || (select count(*) from public.notifications where kind in ('post_comment', 'doc_comment', 'comment_reply')) || ' · '
      || (select count(*) from public.notifications where read_at is null),
    '(before 4번과 같음)', '있던 알림은 그대로, 소급 알림 없음'
) x
order by ord;
