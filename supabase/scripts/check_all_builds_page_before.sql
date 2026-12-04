-- =====================================================================
-- 085(all_builds_page) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「있음 · 없음」, 2번이 「107 / 32 / 75」, 3번이 「73」이면 실행해도 된다. 4~7번은 적어 둔다(085 뒤 after 스크립트와 비교).
--   - 이메일·닉네임·빌드 내용은 출력하지 않는다(개수·지문만).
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
-- 지금 화면(getAllPublicBuilds)이 받는 줄: 공개 빌드 + 상대법 공개 중
pub as (
  select b.id, b.name, b.seq, b.max_skill, b.up_count, b.created_at, b.author_id, b.difficulty,
         a.influencer, a.nickname, a.photo_path, c.target_champion, c.counter_champion, c.status
    from public.builds b join public.counters c on c.id = b.counter_id
    left join public.profiles a on a.id = b.author_id
   where b.status = 'approved' and c.status = 'approved'
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '있음: member_pages_open(084) · all_builds_page' as what,
    case when to_regprocedure('public.member_pages_open(text[])') is null then '없음' else '있음' end
      || ' · ' || case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                                     where n.nspname = 'public' and p.proname = 'all_builds_page') then '있음' else '없음' end as now_value,
    '있음 · 없음' as ok_value, '첫 칸이 「없음」이면 084 먼저, 둘째 칸이 「있음」이면 이미 실행함' as memo
  union all select 2, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록)',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig)),
    '107 / 32 / 75', '085 뒤에도 그대로'
  union all select 3, '일반 사용자가 부를 수 있는 읽기 함수 수',
    (select count(*)::text from uf where provolatile in ('s', 'i')),
    '73', '085 뒤에는 74'
  union all select 4, '적어 둘 값: public의 모든 함수 수 / 지문 (CR 뺌)',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(이 값을 적어 둠)', 'after 6번(새 함수를 뺀 지문)과 같아야 함'
  union all select 5, '적어 둘 값: 허용 목록 줄 수 / 지문 · 트리거 수 / 지문 · 정책 수 / 지문 · 인덱스 수 / 지문',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(indexdef, ',' order by indexname)), 12) from pg_indexes where schemaname = 'public'),
    '(이 값을 적어 둠)', 'after 7번과 같아야 함 (085는 표·정책·인덱스를 바꾸지 않음)'
  union all select 6, '적어 둘 값: 공개 빌드 수 / 그중 장인 빌드 수 / 공개 상대법 수',
    (select count(*) from pub) || ' / ' || (select count(*) from pub where influencer is not null) || ' / '
      || (select count(*) from public.counters where status = 'approved'),
    '(이 값을 적어 둠)', 'after 2번의 total과 같아야 함 (그사이 사이트에서 등록·숨김하면 달라질 수 있음)'
  union all select 7, '참고: 지금 화면이 처음에 받는 양(대략, 압축 전 바이트) · 줄 수',
    (select octet_length(coalesce(jsonb_agg(jsonb_build_object(
              'id', id, 'name', name, 'seq', seq, 'max_skill', max_skill, 'up_count', up_count, 'created_at', created_at,
              'author_id', author_id, 'difficulty', difficulty,
              'author', case when author_id is null then null else jsonb_build_object('influencer', influencer, 'nickname', nickname, 'photo_path', photo_path) end,
              'counter', jsonb_build_object('target_champion', target_champion, 'counter_champion', counter_champion, 'status', status))), '[]'::jsonb)::text)
            || ' · ' || count(*) from pub),
    '(참고)', '비로그인이 받는 것 기준(getAllPublicBuilds, 1000줄씩 전부). after 8번(새 함수 1쪽)과 비교'
) x
order by ord;
