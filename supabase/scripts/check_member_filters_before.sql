-- =====================================================================
-- 087(회원 관리: 운영진·비회원 빼고 보기 + 일반 회원 수) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「2 / 2」, 2번이 「0」, 3번이 「107 / 32 / 75 · 74」(085 전이면 73)이면 실행해도 된다.
--     1번이 2보다 작으면 운영 DB의 함수 본문이 저장소(086까지)와 다르다 → 087은 실행 전 확인에서 멈춘다. 실행하지 말고 알려 주기.
--   - 4~6번은 적어 둔다(087 뒤 after 스크립트와 비교).
--   - 이메일·닉네임은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
two(sig, old_md5) as (values
  ('admin_member_stats()', '809a83faa9ef40d52e19a9477ee966cb'),
  ('admin_member_list_unchecked(text, text, integer, integer)', '74d488df4fde3fca797bb53a07105004')
),
cur as (
  select f.sig, f.old_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5, p.prosrc
    from two f left join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
),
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
     and p.proname not in ('admin_member_stats', 'admin_member_list_unchecked')
),
sec as (
  select left(md5(string_agg(p.oid::regprocedure::text || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':'
                             || coalesce(array_to_string(p.proconfig, ','), '') || ':' || coalesce(array_to_string(p.proacl, ','), ''),
                             '|' order by p.oid::regprocedure::text)), 12) as fp
    from pg_proc p
   where p.oid in (to_regprocedure('public.admin_member_stats()'),
                   to_regprocedure('public.admin_member_list_unchecked(text, text, integer, integer)'),
                   to_regprocedure('public.admin_member_list(text, text, integer, integer)'))
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '바꿀 함수 2개 중 086 본문(저장소)과 같은 수 / 있는 수' as what,
    (select count(*) filter (where now_md5 = old_md5) || ' / ' || count(oid) from cur) as now_value,
    '2 / 2' as ok_value, '2보다 작으면 실행하지 말고 알려 주기 (087이 멈춘다)' as memo
  union all select 2, '087 표시가 이미 있는 함수 수',
    (select count(*)::text from cur where prosrc like '%(087)%'),
    '0', '1 이상이면 이미 실행함'
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from uf where provolatile = 'v') || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 74(085 뒤) 또는 73(085 전)', '087 뒤에도 그대로'
  union all select 4, '적어 둘 값: 바꿀 2개를 뺀 public 함수 수 / 지문',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(이 값을 적어 둠)', 'after 4번과 같아야 함'
  union all select 5, '적어 둘 값: 회원 관리 함수 3개(통계·목록·안쪽 목록)의 보안 설정·실행 권한 지문',
    (select fp from sec),
    '(이 값을 적어 둠)', 'after 5번과 같아야 함 (087은 권한을 바꾸지 않음)'
  union all select 6, '적어 둘 값: 프로필 · 운영자 · 감독관 · 비회원 · 닉네임 없음',
    (select count(*) from public.profiles) || ' · ' || (select count(*) from public.profiles where role = 'admin') || ' · '
      || (select count(*) from public.profiles where role = 'moderator') || ' · ' || (select count(*) from public.profiles where is_guest) || ' · '
      || (select count(*) from public.profiles where nickname is null),
    '(이 값을 적어 둠)', '087은 계정을 바꾸지 않는다(after 6번과 같아야 함. 그 사이 가입·탈퇴가 있으면 조금 다를 수 있음)'
) x
order by ord;
