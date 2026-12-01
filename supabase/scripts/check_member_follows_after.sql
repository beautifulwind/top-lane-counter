-- =====================================================================
-- 083(member_follows) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행한다. 1~6번·10~11번은 「정상 값」과 같아야 하고, 7~9번·12번은 before 스크립트에 적어 둔 값과 비교한다.
--   - 이메일·닉네임은 출력하지 않는다(개수·지문만).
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
newf(sig) as (values ('follow_member(uuid)'), ('unfollow_member(uuid)'), ('member_follow_state(text)'), ('my_follows_page(integer)'),
                     ('member_page_open(uuid)'), ('member_page_notify(uuid)'), ('user_blocks_unfollow_member()'),
                     ('member_follows_to_influencer()'), ('builds_member_page_notice()'), ('counters_member_page_notice()')),
newt(tg) as (values ('a_restriction@member_follows'), ('user_blocks_unfollow_member@user_blocks'), ('member_follows_to_influencer@profiles'),
                    ('builds_member_page_notice@builds'), ('counters_member_page_notice@counters'))
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: 표 2개 · 함수 10개 · 트리거 5개' as what,
    (case when to_regclass('public.member_follows') is not null and to_regclass('public.member_page_notices') is not null then '표 2' else '표 없음' end)
      || ' · 함수 ' || (select count(*) from allf where sig in (select sig from newf))
      || ' · 트리거 ' || (select count(*) from pg_trigger t where not t.tgisinternal
                                 and t.tgname || '@' || (select relname from pg_class where oid = t.tgrelid) in (select tg from newt)) as now_value,
    '표 2 · 함수 10 · 트리거 5' as ok_value, null as memo
  union all select 2, '권한: follow_member·unfollow_member·my_follows_page(로그인만) · member_follow_state(비로그인·로그인) · 내부 함수(없음)',
    (select string_agg(has_function_privilege('anon', p.oid, 'execute')::text || '/' || has_function_privilege('authenticated', p.oid, 'execute')::text, ' · '
                       order by array_position(array['follow_member', 'unfollow_member', 'my_follows_page', 'member_follow_state', 'member_page_open', 'member_page_notify'], p.proname::text))
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname in ('follow_member', 'unfollow_member', 'my_follows_page', 'member_follow_state', 'member_page_open', 'member_page_notify')),
    'false/true · false/true · false/true · true/true · false/false · false/false', '비로그인/로그인 실행 가능'
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '107 / 32 / 75', 'before 2번 + follow_member(첫 줄 검사) + unfollow_member(허용 목록)'
  union all select 4, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '72', 'before 3번 70 + member_follow_state + my_follows_page'
  union all select 5, '빠뜨림: 첫 줄 검사도 허용 목록도 없는 쓰기 함수',
    coalesce((select string_agg(wf.sig, ', ') from wf
               where not (wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                          or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
                 and not exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)), '없음'),
    '없음', null
  union all select 6, '푸시 판정: push_group(083 줄 뺌) · push_wanted · 새 종류 묶음 · 공지와 같은 판정',
    case md5(replace(replace((select prosrc from pg_proc where oid = 'public.push_group(text)'::regprocedure), E'\r', ''),
                     E'\n    when p_kind in (''member_page_opened'') then ''notice''  -- 083 개인 페이지 열림 (알림 설정 「공지」)', ''))
      when '2be75ed999aa158e20557beda4db0814' then '074 본문' else '다름' end
      || ' · ' || case (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.push_wanted(uuid, text)'::regprocedure)
      when 'fa8eb83cd5786a7155e5f2439917b04e' then '073/074 본문' else '다름' end
      || ' · ' || coalesce(public.push_group('member_page_opened'), '없음')
      || ' · ' || (select count(*) filter (where public.push_wanted(p.id, 'member_page_opened') is distinct from public.push_wanted(p.id, 'notice_posted'))
                     from public.profiles p)::text,
    '074 본문 · 073/074 본문 · notice · 0', '마지막 칸 = 공지 알림과 푸시 판정이 다른 사람 수'
  union all select 7, '비교: 새 함수·push_group을 뺀 public 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a
      where a.sig <> 'push_group(text)' and a.sig not in (select sig from newf)),
    'before 5번과 같음', null
  union all select 8, '비교: 허용 목록(새 줄 뺌) · 트리거(새 5개 뺌) · 정책',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12)
       from public.restriction_exemptions where not (kind = 'function' and name = 'unfollow_member(uuid)'))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger t where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)
        and t.tgname || '@' || (select relname from pg_class where oid = t.tgrelid) not in (select tg from newt))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
    'before 6번과 같음', '새 표 2개는 정책 없음(함수로만)'
  union all select 9, '비교: 알림 종류 검사 지문(새 종류 뺌) · 새 종류 들어 있음',
    left(md5(replace(pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'public.notifications'::regclass)),
                     ', ''member_page_opened''::text', '')), 12)
      || ' · ' || (pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check' and conrelid = 'public.notifications'::regclass))
                   like '%''member_page_opened''%')::text,
    'before 7번 값 · true', null
  union all select 10, '표 잠금: RLS 켬 · 정책 수 · 로그인 사용자 표 권한',
    (select string_agg(c.relname || ' ' || c.relrowsecurity::text || ' · ' ||
                       (select count(*) from pg_policy where polrelid = c.oid) || ' · ' ||
                       has_table_privilege('authenticated', c.oid, 'select,insert,update,delete')::text, ' / ' order by c.relname)
       from pg_class c where c.oid in ('public.member_follows'::regclass, 'public.member_page_notices'::regclass)),
    'member_follows true · 0 · false / member_page_notices true · 0 · false', null
  union all select 11, '데이터: 회원 팔로우 줄 · 보낸 기록 · 새 종류 알림 (실행 직후)',
    (select count(*) from public.member_follows) || ' · ' || (select count(*) from public.member_page_notices) || ' · '
      || (select count(*) from public.notifications where kind = 'member_page_opened'),
    '0 · 0 · 0', '실행 뒤 누가 5개를 넘었으면 둘째·셋째 칸이 같은 수로 늘 수 있음'
  union all select 12, '비교: 장인 팔로우 줄 수 / 알림 줄 수(새 종류 뺌) · 지금 열린 회원 수(일괄 대상)',
    (select count(*) from public.influencer_follows) || ' / ' || (select count(*) from public.notifications where kind <> 'member_page_opened')
      || ' · ' || (select count(*) from public.profiles p where public.member_page_open(p.id)),
    'before 8번 · before 9번', '그 사이 사이트 활동이 있으면 다를 수 있음'
) x
order by ord;
