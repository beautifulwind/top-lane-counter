-- =====================================================================
-- 092(상대법 요청) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번 「1」, 2번 「4 / 4」, 3번 「0」, 4번 「108 / 33 / 75 · 75」, 5번 「1」, 6번 「1」이면 실행해도 된다.
--     2번이 4가 아니면 운영 DB의 함수 본문이 저장소와 다르다 → 092는 실행 전 확인에서 멈춘다. 실행하지 말고 그 줄의 메모(다른 함수 이름)를 알려 주기.
--   - 10번(champion_catalog 줄 수)은 Q12(챔피언 이름 검사) 판단용 참고 — 알려 주기.
--   - 7번~9번은 적어 둔다(092 뒤 after 스크립트와 비교 — 수는 그대로여야 한다).
--   - 되돌리기(rollback) 뒤에 실행하면 1번~3번이 「1 · 4 / 4 · 0」이어야 정상.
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
    from (values ('push_group(text)', '518954ff1bc7fb8960d82e28ac0c6264'),
                 ('push_wanted(uuid, text)', 'fa8eb83cd5786a7155e5f2439917b04e'),
                 ('xp_should_have(uuid)', '68033a7fa5796e276c9196b208ca6be1'),
                 ('xp_reason(text, text, integer, integer, boolean)', '359598c5ece10f35b5a4e411f9c7498b')) x(name, want)
),
kinds as (select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'notifications_kind_check'),
tkinds as (select pg_get_constraintdef(oid) as def from pg_constraint where conname = 'moderation_log_target_kind_check')
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '091이 실행됨 (all_builds_page 본문이 저장소의 091판)' as what,
    ((select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'))
      = 'f2cef50d183c3b657005da498fd0dc0b')::int::text as now_value, '1' as ok_value, '0이면 091을 먼저 (092가 멈춘다)' as memo
  union all select 2, '092가 바꿀 함수 4개 본문이 저장소(091 상태)와 같음',
    (select count(*) filter (where same) || ' / 4' from fp), '4 / 4',
    coalesce('다른 함수: ' || (select string_agg(name, ', ') from fp where not same or same is null), '')
  union all select 3, '092가 이미 실행됨 (build_requests 표 또는 request_build 함수 있음)',
    ((to_regclass('public.build_requests') is not null or to_regprocedure('public.request_build(text, text)') is not null)::int)::text,
    '0', '1이면 이미 실행한 것 (다시 실행하지 않는다)'
  union all select 4, '함수 수: 쓰기 / 첫 줄 검사 / 허용 목록 · 읽기',
    (select count(*) from wf) || ' / ' || (select count(*) from wf where prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                                                     or prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '108 / 33 / 75 · 75', '092 뒤에는 114 / 35 / 79 · 78'
  union all select 5, '알림 종류 검사식이 091 상태 (member_followed 있음 · request_ 없음)',
    ((position('member_followed' in (select def from kinds)) > 0 and position('request_' in (select def from kinds)) = 0)::int)::text, '1', ''
  union all select 6, '운영 처리 기록 종류 검사식이 091 상태 (link_domain 있음 · build_request 없음)',
    ((position('link_domain' in (select def from tkinds)) > 0 and position('build_request' in (select def from tkinds)) = 0)::int)::text, '1', ''
  union all select 7, '알림 수 / 알림 설정 줄 수',
    (select count(*) from public.notifications) || ' / ' || (select count(*) from public.push_settings), '(적어 두기)', 'after 7번과 같아야 한다 (그사이 새 알림이 생기면 늘 수 있음)'
  union all select 8, '경험치 합계 / 경험치 기록 줄 수',
    (select coalesce(sum(xp), 0) from public.profiles) || ' / ' || (select count(*) from public.xp_events), '(적어 두기)', 'after 8번과 같아야 한다 (092는 경험치를 바꾸지 않는다)'
  union all select 9, '공개 빌드가 0개인 챔피언 쌍 중 상대법이 공개 중인 수 (참고: 지금 요청할 수 있는 「빈 상대법」)',
    (select count(*) from public.counters c where c.status = 'approved'
       and not exists (select 1 from public.builds b where b.counter_id = c.id and b.status = 'approved'))::text, '(참고)', ''
  union all select 10, '챔피언 목록(champion_catalog) 줄 수 (Q12 판단용 참고)',
    (select count(*) from public.champion_catalog)::text, '(참고)', 'Data Dragon 챔피언 수와 같으면 092에 이름 검사를 켤 수 있다 (지금은 형식만 검사)'
) z
order by ord;
