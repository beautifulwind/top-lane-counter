-- =====================================================================
-- 082(champion_counters_page) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「있음 · 없음」, 2번이 「105 / 31 / 74」, 3번이 「69」이면 실행해도 된다. 4~7번은 적어 둔다(082 뒤 after 스크립트와 비교).
--   - 이메일·닉네임·요약 글은 출력하지 않는다(개수·지문·챔피언 id만). 함수 본문 지문은 줄바꿈 CR을 뺀 값.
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
pubc as (select c.id, c.target_champion from public.counters c where c.status = 'approved'),
most as (select target_champion, count(*) as n from pubc group by target_champion order by count(*) desc, target_champion limit 1)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: unselect_my_champion(081) · champion_counters_page' as what,
    case when to_regprocedure('public.unselect_my_champion(text)') is null then '없음' else '있음' end
      || ' · ' || case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                     where n.nspname = 'public' and p.proname = 'champion_counters_page') then '있음' else '없음' end as now_value,
    '있음 · 없음' as ok_value, '첫 칸이 「없음」이면 081 먼저, 둘째 칸이 「있음」이면 이미 실행함' as memo
  union all select 2, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '105 / 31 / 74', '082 뒤에도 그대로'
  union all select 3, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '69', '082 뒤에는 70'
  union all select 4, '적어 둘 값: public의 모든 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(이 값을 적어 둠)', 'after 6번(새 함수를 뺀 지문)과 같아야 함'
  union all select 5, '적어 둘 값: 허용 목록 줄 수 / 지문 · 트리거 수 / 지문 · 정책 수 / 지문',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
    '(이 값을 적어 둠)', 'after 7번과 같아야 함'
  union all select 6, '적어 둘 값: 공개 상대법 수 / 공개 빌드 수 / 상대법이 있는 챔피언 수',
    (select count(*) from pubc) || ' / '
      || (select count(*) from public.builds b join pubc on pubc.id = b.counter_id where b.status = 'approved') || ' / '
      || (select count(distinct target_champion) from pubc),
    '(이 값을 적어 둠)', '082는 데이터를 바꾸지 않음 (사이트에서 등록·승인하면 달라질 수 있음)'
  union all select 7, '참고: 상대법이 가장 많은 챔피언 · 상대법 수 · 지금 화면이 받는 양(대략, 바이트)',
    (select m.target_champion || ' · ' || m.n || ' · ' || octet_length(coalesce((
       select jsonb_agg(jsonb_build_object('id', c.id, 'target_champion', c.target_champion, 'counter_champion', c.counter_champion, 'sort_order', c.sort_order,
                'matchup_docs', (select jsonb_build_object('summary', d.summary) from public.matchup_docs d where d.counter_id = c.id),
                'builds', (select coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'author_id', b.author_id, 'summary', b.summary, 'status', b.status,
                                   'up_count', b.up_count, 'down_count', b.down_count, 'created_at', b.created_at,
                                   'author', jsonb_build_object('influencer', p.influencer))), '[]'::jsonb)
                             from public.builds b left join public.profiles p on p.id = b.author_id
                            where b.counter_id = c.id and b.status = 'approved')))
         from public.counters c where c.target_champion = m.target_champion and c.status = 'approved'), '[]'::jsonb)::text)
       from most m),
    '(참고)', '비로그인이 받는 것 기준(getCountersFor). after 10번(새 함수 1쪽)과 비교'
) x
order by ord;
