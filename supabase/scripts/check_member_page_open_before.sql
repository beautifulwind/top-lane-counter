-- =====================================================================
-- 084(member_pages_open, 개인 페이지가 열린 회원 id만 골라 주는 읽기 함수) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「있음 · 없음」, 2번이 「107 / 32 / 75」, 3번이 「72」, 4번이 「075 본문 · 083 본문」, 5번이 「0」이면 실행해도 된다.
--   - 6~7번은 적어 둔다(084 뒤 check_member_page_open_after.sql과 비교). 8번은 참고.
--   - 이메일·닉네임·id는 출력하지 않는다(개수·지문만). 함수 본문 지문은 줄바꿈 CR을 뺀 값.
-- =====================================================================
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
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: member_page_open(083) · member_pages_open(084)' as what,
    case when to_regprocedure('public.member_page_open(uuid)') is null then '없음' else '있음' end
      || ' · ' || case when to_regprocedure('public.member_pages_open(text[])') is null then '없음' else '있음' end as now_value,
    '있음 · 없음' as ok_value, '첫 칸이 「없음」이면 083 먼저, 둘째 칸이 「있음」이면 이미 실행함' as memo
  union all select 2, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '107 / 32 / 75', '084 뒤에도 그대로 107 / 32 / 75'
  union all select 3, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '72', '084 뒤에는 73'
  union all select 4, '열림 기준 본문: member_page · member_page_open',
    case (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = to_regprocedure('public.member_page(text, integer)'))
      when 'b5b1b471d10551e2ae5a08967e89a309' then '075 본문' else '다름' end
      || ' · ' || case (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = to_regprocedure('public.member_page_open(uuid)'))
      when 'd93598d83b9a36028878e993ba18969f' then '083 본문' else '다름' end,
    '075 본문 · 083 본문', '「다름」이면 실행하지 말고 알려 주세요(084는 member_page_open을 그대로 부름)'
  union all select 5, '열림 판단이 다른 회원 수: member_page(075) ↔ member_page_open(083)',
    (select count(*)::text from public.profiles p
      where (public.member_page(p.id::text, 1) is not null) is distinct from public.member_page_open(p.id)),
    '0', '0이 아니면 실행하지 말고 알려 주세요(두 함수의 조건이 어긋남 - 링크는 걸렸는데 페이지 없음이 생김)'
  union all select 6, '적어 둘 값: public 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(이 값을 적어 둠)', 'after 7번과 같아야 함'
  union all select 7, '적어 둘 값: 허용 목록 줄 수 / 지문 · 트리거 수 / 지문 · 정책 수 / 지문',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
    '(이 값을 적어 둠)', 'after 8번과 같아야 함'
  union all select 8, '참고: 지금 개인 페이지가 열린 회원 수 · 그중 장인 수',
    (select count(*) from public.profiles p where public.member_page_open(p.id)) || ' · '
      || (select count(*) from public.profiles p where p.influencer is not null and public.member_page_open(p.id)),
    '(참고) · 0', 'after 10번과 비교'
) x
order by ord;
