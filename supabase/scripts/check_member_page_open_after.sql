-- =====================================================================
-- 084(member_pages_open) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행한다. 1~6번·9번·11~12번은 「정상 값」과 같아야 하고, 7~8번·10번은 before 스크립트에 적어 둔 값과 비교한다.
--   - 이메일·닉네임·id는 출력하지 않는다(개수·지문만).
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
fn as (select * from pg_proc where oid = to_regprocedure('public.member_pages_open(text[])')),
-- 회원을 100명씩 묶어 한 번에 물은 결과 (화면이 부르는 방식 그대로)
grp as (select id, (row_number() over (order by id) - 1) / 100 as g from public.profiles),
raw as (
  select e
    from (select g, array_agg(id::text) as ids from grp group by g) b,
         lateral jsonb_array_elements(public.member_pages_open(b.ids)) e
),
batch as (select e #>> '{}' as id from raw)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: member_pages_open(text[])' as what,
    case when exists (select 1 from fn) then '있음' else '없음' end as now_value, '있음' as ok_value, null as memo
  union all select 2, '권한: 비로그인/로그인 · public 회수 · 내부 member_page_open(비로그인/로그인)',
    (select has_function_privilege('anon', oid, 'execute')::text || '/' || has_function_privilege('authenticated', oid, 'execute')::text
              || ' · ' || (not exists (select 1 from unnest(proacl) a where a::text like '=%'))::text from fn)
      || ' · ' || has_function_privilege('anon', 'public.member_page_open(uuid)', 'execute')::text
      || '/' || has_function_privilege('authenticated', 'public.member_page_open(uuid)', 'execute')::text,
    'true/true · true · false/false', 'member_page(075)와 같은 권한 방식, 내부 함수 권한은 그대로 없음'
  union all select 3, '설정: stable · security definer · search_path · 돌려주는 형 · 본문 지문',
    (select (provolatile = 's')::text || ' · ' || prosecdef::text || ' · ' || coalesce(array_to_string(proconfig, ','), '없음')
              || ' · ' || prorettype::regtype::text || ' · '
              || case md5(replace(prosrc, E'\r', '')) when '3c7b11ca5abe9eec677adcbbc4160e40' then '084 본문' else '다름' end from fn),
    'true · true · search_path="" · jsonb · 084 본문', null
  union all select 4, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '107 / 32 / 75', 'before 2번과 같음(새 함수는 읽기 함수)'
  union all select 5, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '73', 'before 3번 72 + member_pages_open'
  union all select 6, '빠뜨림: 첫 줄 검사도 허용 목록도 없는 쓰기 함수',
    coalesce((select string_agg(wf.sig, ', ') from wf
               where not (wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                          or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
                 and not exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)), '없음'),
    '없음', null
  union all select 7, '비교: 새 함수를 뺀 public 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a where a.sig <> 'member_pages_open(text[])'),
    'before 6번과 같음', 'member_page·member_page_open 포함 기존 함수는 하나도 바뀌지 않음'
  union all select 8, '비교: 허용 목록 · 트리거 · 정책',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace)),
    'before 7번과 같음', null
  union all select 9, '같은 결과: member_page(075)와 다른 회원 수 (하나씩 물음 · 100명씩 한 번에 물음)',
    (select count(*) from public.profiles p
      where (public.member_pages_open(array[p.id::text]) ? p.id::text) is distinct from (public.member_page(p.id::text, 1) is not null))
      || ' · ' || (select count(*) from public.profiles p
      where (p.id::text in (select id from batch)) is distinct from (public.member_page(p.id::text, 1) is not null)),
    '0 · 0', '0이 아니면 알려 주세요 - 링크는 걸렸는데 페이지 없음이 생길 수 있음'
  union all select 10, '비교: 열린 회원 수 · 그중 장인 수',
    (select count(*) from batch) || ' · ' || (select count(*) from batch b join public.profiles p on p.id::text = b.id where p.influencer is not null),
    'before 8번과 같음 · 0', '장인은 빠짐(장인 링크와 겹치지 않음). 그 사이 사이트 활동이 있으면 첫 칸은 다를 수 있음'
  union all select 11, '입력: null · 빈 배열 · 모양 틀린 id · 없는 id',
    public.member_pages_open(null)::text || ' · ' || public.member_pages_open('{}'::text[])::text || ' · '
      || public.member_pages_open(array['nobody', '', null])::text || ' · '
      || public.member_pages_open(array['00000000-0000-0000-0000-000000000000'])::text,
    '[] · [] · [] · []', '101개 이상은 오류(22023) - 이 조회에서는 확인하지 않음(로컬 테스트에서 확인)'
  union all select 12, '돌려주는 값: 모두 문자열(id)인가 · 문자열이 아닌 칸 수',
    (select (count(*) filter (where jsonb_typeof(e) <> 'string') = 0)::text || ' · '
            || count(*) filter (where jsonb_typeof(e) <> 'string') from raw),
    'true · 0', 'id 말고 다른 정보(닉네임·빌드 수 등)는 돌려주지 않음'
) x
order by ord;
