-- =====================================================================
-- 083(member_follows, 회원 팔로우 + 「개인 페이지가 열렸다」 알림) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「있음 · 없음」, 2번이 「105 / 31 / 74」, 3번이 「70」, 4번이 「074 본문 · 073/074 본문」이면 실행해도 된다.
--   - 5~9번은 적어 둔다(083 뒤 check_member_follows_after.sql과 비교).
--   - 이메일·닉네임은 출력하지 않는다(개수·지문만). 함수 본문 지문은 줄바꿈 CR을 뺀 값.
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
),
pubb as (
  select b.author_id, count(*) as n
    from public.builds b join public.counters c on c.id = b.counter_id
   where b.status = 'approved' and c.status = 'approved' and b.author_id is not null
   group by b.author_id
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: champion_counters_page(082) · member_follows 표' as what,
    case when to_regprocedure('public.champion_counters_page(text, text[], integer, integer)') is null then '없음' else '있음' end
      || ' · ' || case when to_regclass('public.member_follows') is null then '없음' else '있음' end as now_value,
    '있음 · 없음' as ok_value, '첫 칸이 「없음」이면 082 먼저, 둘째 칸이 「있음」이면 이미 실행함' as memo
  union all select 2, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '105 / 31 / 74', '083 뒤에는 107 / 32 / 75'
  union all select 3, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '70', '083 뒤에는 72'
  union all select 4, '푸시 판정 본문: push_group · push_wanted',
    case (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.push_group(text)'::regprocedure)
      when '2be75ed999aa158e20557beda4db0814' then '074 본문' else '다름' end
      || ' · ' || case (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.push_wanted(uuid, text)'::regprocedure)
      when 'fa8eb83cd5786a7155e5f2439917b04e' then '073/074 본문' else '다름' end,
    '074 본문 · 073/074 본문', '「다름」이면 실행하지 말고 알려 주세요(083은 push_group에 줄 하나를 더함)'
  union all select 5, '적어 둘 값: public 함수 수 / 지문 (push_group 뺌, CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a where a.sig <> 'push_group(text)'),
    '(이 값을 적어 둠)', 'after 7번과 같아야 함'
  union all select 6, '적어 둘 값: 허용 목록 줄 수 / 지문 · 트리거 수 / 지문 · 정책 수 / 지문',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
    '(이 값을 적어 둠)', 'after 8번과 같아야 함'
  union all select 7, '적어 둘 값: 알림 종류 검사(notifications_kind_check) 지문',
    left(md5(pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'public.notifications'::regclass))), 12),
    '(이 값을 적어 둠)', 'after 9번과 같아야 함(새 종류를 뺀 값)'
  union all select 8, '적어 둘 값: 장인 팔로우 줄 수 / 알림 줄 수',
    (select count(*) from public.influencer_follows) || ' / ' || (select count(*) from public.notifications),
    '(이 값을 적어 둠)', '083은 장인 팔로우·기존 알림을 바꾸지 않음(그 사이 사이트 활동이 있으면 다를 수 있음)'
  union all select 9, '참고: 지금 개인 페이지가 열린 회원 수 (= 나중 일괄 알림 대상)',
    (select count(*)::text from public.profiles p join pubb on pubb.author_id = p.id
      where p.nickname is not null and not p.is_guest and p.role <> 'admin' and p.influencer is null
        and public.active_restriction_id(p.id) is null
        and pubb.n >= coalesce(public.xp_rule('member_page_min_builds'), 5)),
    '(참고)', '083을 실행해도 이 사람들에게 자동 알림은 안 감 - 일괄 스크립트로 보냄. after 12번과 비교'
) x
order by ord;
