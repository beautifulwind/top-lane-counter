-- =====================================================================
-- 089(운영자 회원 활동 목록 + 추천·팔로우 알림 + 댓글 알림 하나씩) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「3 / 3」, 2번이 「0」, 3번이 「107 / 32 / 75 · 74」이면 실행해도 된다.
--     1번이 3보다 작으면 운영 DB의 함수 본문이 저장소(088까지)와 다르다 → 089는 실행 전 확인에서 멈춘다. 실행하지 말고 알려 주기.
--   - 4~5번은 적어 둔다(089 뒤 after 스크립트와 비교).
--   - 이메일·닉네임·글 내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
three(sig, old_md5) as (values
  ('notify_new_comment(text, bigint, uuid, uuid, boolean)', 'ac2f72338a0adb6c5fb8126f5b4a0079'),
  ('create_comment(bigint, text, text[], bigint)', '158cb89dd19c6c8aa806ac64e52c23d4'),
  ('create_doc_comment(bigint, text, bigint)', '7573369a585c85508c587f2329229165')
),
cur as (
  select f.sig, f.old_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5
    from three f left join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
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
  select 1 as ord, '바꿀 함수 3개 중 088 본문(저장소)과 같은 수 / 있는 수' as what,
    (select count(*) filter (where now_md5 = old_md5) || ' / ' || count(oid) from cur) as now_value,
    '3 / 3' as ok_value, '3보다 작으면 실행하지 말고 알려 주기 (089가 멈춘다)' as memo
  union all select 2, '089가 만드는 것이 이미 있는 수 (함수·표·칸·트리거)',
    ((to_regprocedure('public.admin_member_activity(uuid, text, integer, integer)') is not null)::int
     + (to_regclass('public.reaction_notices') is not null)::int
     + (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'notifications' and column_name = 'comment_id')
     + (select count(*) from pg_trigger where tgname in ('post_votes_notify', 'build_votes_notify', 'member_follows_notify')))::text,
    '0', '1 이상이면 이미 실행함'
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from uf where provolatile = 'v') || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 74', '089 뒤에는 읽기만 75'
  union all select 4, '적어 둘 값: 알림 전체 · 댓글 3종(post_comment·doc_comment·comment_reply) · 안 읽은 알림',
    (select count(*) from public.notifications) || ' · '
      || (select count(*) from public.notifications where kind in ('post_comment', 'doc_comment', 'comment_reply')) || ' · '
      || (select count(*) from public.notifications where read_at is null),
    '(이 값을 적어 둠)', '089는 있던 알림을 바꾸지 않는다 (after 4번과 같아야 함. 그 사이 새 알림이 생기면 늘 수 있음)'
  union all select 5, '적어 둘 값: 글 추천 · 빌드 추천(1) · 회원 팔로우 줄 수',
    (select count(*) from public.post_votes) || ' · ' || (select count(*) from public.build_votes where value = 1) || ' · '
      || (select count(*) from public.member_follows),
    '(이 값을 적어 둠)', '089는 이미 있는 추천·팔로우로 알림을 만들지 않는다 (소급 없음)'
) x
order by ord;
