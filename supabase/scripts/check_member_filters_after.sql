-- =====================================================================
-- 087(회원 관리: 운영진·비회원 빼고 보기 + 일반 회원 수) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1~3번은 「정상 값」과 같아야 하고, 4~6번은 before 스크립트에 적어 둔 값과 같아야 한다.
--   - 7번은 운영자 화면(/admin/members) 맨 위 「일반 회원」 숫자와 같아야 한다(SQL Editor에서는 운영자 검사 때문에 통계 함수를 직접 못 부르므로 같은 조건으로 센다).
--   - 이메일·닉네임은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
two(sig, new_md5) as (values
  ('admin_member_stats()', '033a39fe56bcc44d866e434e539850c5'),
  ('admin_member_list_unchecked(text, text, integer, integer)', 'a598e20c76f0beda08ae89ff5970a334')
),
cur as (
  select f.sig, f.new_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5, p.prosrc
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
  select 1 as ord, '바꾼 함수 2개 중 087 본문(저장소)과 같은 수 / 있는 수' as what,
    (select count(*) filter (where now_md5 = new_md5) || ' / ' || count(oid) from cur) as now_value,
    '2 / 2' as ok_value, '2보다 작으면 알려 주기' as memo
  union all select 2, '087 표시가 있는 함수 수',
    (select count(*)::text from cur where prosrc like '%(087)%'),
    '2', ''
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from uf where provolatile = 'v') || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 74(085 뒤) 또는 73(085 전)', 'before 3번과 같아야 함'
  union all select 4, '바꾼 2개를 뺀 public 함수 수 / 지문',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(before 4번 값)', '다르면 087 말고 다른 함수가 바뀐 것'
  union all select 5, '회원 관리 함수 3개(통계·목록·안쪽 목록)의 보안 설정·실행 권한 지문',
    (select fp from sec),
    '(before 5번 값)', ''
  union all select 6, '프로필 · 운영자 · 감독관 · 비회원 · 닉네임 없음',
    (select count(*) from public.profiles) || ' · ' || (select count(*) from public.profiles where role = 'admin') || ' · '
      || (select count(*) from public.profiles where role = 'moderator') || ' · ' || (select count(*) from public.profiles where is_guest) || ' · '
      || (select count(*) from public.profiles where nickname is null),
    '(before 6번 값)', '그 사이 가입·탈퇴가 있으면 조금 다를 수 있음'
  union all select 7, '화면과 맞춰 볼 값: 일반 회원(정식·역할 user) · 운영진 · 닉네임 없음(그중 정식) · 최근 7일 일반 회원',
    (select count(*) from public.profiles where not is_guest and role = 'user') || ' · '
      || (select count(*) from public.profiles where role in ('admin', 'moderator')) || ' · '
      || (select count(*) from public.profiles where nickname is null) || '(' || (select count(*) from public.profiles where nickname is null and not is_guest) || ') · '
      || (select count(*) from public.profiles where not is_guest and role = 'user' and created_at >= now() - interval '7 days'),
    '(화면 숫자와 같음)', '/admin/members 맨 위 줄과 비교'
) x
order by ord;
