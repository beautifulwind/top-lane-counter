-- =====================================================================
-- 082(champion_counters_page) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행한다. 1~5번·9번은 「정상 값」과 같아야 하고, 6~8번은 before 스크립트에 적어 둔 값과 비교한다.
--   - SQL Editor는 로그인한 사용자가 없으므로 9·10번은 「비로그인」으로 부른 결과다(차단 없음).
--   - 이메일·닉네임·요약 글은 출력하지 않는다(개수·지문·챔피언 id만).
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
fn as (select oid from pg_proc where oid = to_regprocedure('public.champion_counters_page(text, text[], integer, integer)')),
pubc as (select c.id, c.target_champion, c.counter_champion, c.sort_order from public.counters c where c.status = 'approved'),
most as (select target_champion, count(*) as n from pubc group by target_champion order by count(*) desc, target_champion limit 1),
-- 9번: 지금 화면 규칙(비로그인)으로 직접 고른 결과 - 함수와 다른 방식(distinct on)으로 적는다
top as (
  select distinct on (b.counter_id) b.counter_id, b.id, b.summary, p.influencer
    from public.builds b join pubc on pubc.id = b.counter_id left join public.profiles p on p.id = b.author_id
   where b.status = 'approved'
   order by b.counter_id, (p.influencer is not null) desc, b.up_count desc, b.up_count - b.down_count desc, b.created_at desc, b.id desc
),
expect as (
  select c.target_champion as tgt,
         string_agg(c.counter_champion || ':' || coalesce(top.id::text, '-') || ':' || md5(coalesce(nullif(top.summary, ''), nullif(d.summary, ''), ''))
                    || ':' || (top.influencer is not null)::text, '|' order by c.sort_order, c.id) as v,
         count(*) as n
    from pubc c left join top on top.counter_id = c.id left join public.matchup_docs d on d.counter_id = c.id
   group by c.target_champion
),
got as (
  select e.tgt,
         (select string_agg((i ->> 'counter_champion') || ':' || coalesce(i ->> 'top_build_id', '-') || ':' || md5(i ->> 'summary') || ':' || (i ->> 'top_influencer'),
                            '|' order by (i ->> 'rank')::int)
            from generate_series(1, 3) g, jsonb_array_elements(public.champion_counters_page(e.tgt, null, g, 100) -> 'items') i) as v,
         (public.champion_counters_page(e.tgt, null, 1, 1) ->> 'total')::int as total
    from expect e
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: champion_counters_page(text, text[], integer, integer) · stable · security definer · search_path' as what,
    coalesce((select '있음 · ' || (p.provolatile = 's')::text || ' · ' || p.prosecdef::text || ' · ' || coalesce(array_to_string(p.proconfig, ','), '-')
                from pg_proc p where p.oid = (select oid from fn)), '없음') as now_value,
    '있음 · true · true · search_path=""' as ok_value, null as memo
  union all select 2, '권한: 비로그인 실행 · 로그인 실행 · public 실행',
    (select has_function_privilege('anon', p.oid, 'execute')::text || ' · ' || has_function_privilege('authenticated', p.oid, 'execute')::text
            || ' · ' || exists (select 1 from unnest(p.proacl) a where a::text like '=%')::text
       from pg_proc p where p.oid = (select oid from fn)),
    'true · true · false', '챔피언 화면은 로그인 없이 보이므로 비로그인도 실행'
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '105 / 31 / 74', '082 전과 같음'
  union all select 4, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '70', 'before 3번 69 + 1'
  union all select 5, '빠뜨림: 첫 줄 검사도 허용 목록도 없는 쓰기 함수',
    coalesce((select string_agg(wf.sig, ', ') from wf
               where not (wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                          or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
                 and not exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)), '없음'),
    '없음', null
  union all select 6, '비교: 새 함수를 뺀 public 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a
      where a.sig <> 'champion_counters_page(text, text[], integer, integer)'),
    'before 4번과 같음', null
  union all select 7, '비교: 허용 목록 · 트리거 · 정책',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
    'before 5번과 같음', null
  union all select 8, '비교: 공개 상대법 수 / 공개 빌드 수 / 상대법이 있는 챔피언 수',
    (select count(*) from pubc) || ' / '
      || (select count(*) from public.builds b join pubc on pubc.id = b.counter_id where b.status = 'approved') || ' / '
      || (select count(distinct target_champion) from pubc),
    'before 6번과 같음', '그 사이 사이트에서 등록·승인했으면 다를 수 있음'
  union all select 9, '동작: 상대법이 있는 모든 챔피언에서 새 함수(비로그인) = 지금 화면 규칙 · 다른 챔피언 수 / 비교한 챔피언 수',
    (select count(*) filter (where g.v is distinct from e.v or g.total <> e.n) || ' / ' || count(*)
       from expect e join got g on g.tgt = e.tgt),
    '0 / (before 6번 셋째 값)', '다른 챔피언이 있으면 알려 주세요(되돌리기 가능, 화면은 아직 이 함수를 쓰지 않음)'
  union all select 10, '참고: 상대법이 가장 많은 챔피언 · 상대법 수 · 새 함수 1쪽(20개) 응답 크기(바이트)',
    (select m.target_champion || ' · ' || m.n || ' · ' || octet_length(public.champion_counters_page(m.target_champion)::text) from most m),
    '(참고)', 'before 7번(지금 화면이 받는 양)과 비교'
) x
order by ord;
