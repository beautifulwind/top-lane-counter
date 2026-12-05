-- =====================================================================
-- 086(탈퇴 알림 닉네임·껍데기 글·사진 시각·제한 중 신청 취소) 실행 "뒤" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- [가] 아래 첫 번째 select를 SQL Editor에 붙여넣어 실행하면 표 하나가 나온다(SQL Editor는 마지막 결과만 보여 주므로 [가]만 골라 실행).
--      1~4번은 「정상 값」과 같아야 하고, 5~8번은 before 스크립트에 적어 둔 값과 같아야 한다.
--      이메일·닉네임·글 내용은 출력하지 않는다(개수·지문만).
-- [나] 맨 아래 select는 따로 골라 실행한다: 매일 작업(influencer-daily)이 그대로 등록·동작하는지 (pg_cron).
--      086 다음 날(UTC 03:00 = 한국 12:00 뒤)에 실행하면 last_ok가 086 뒤 시각이어야 하고, 그 뒤 [가] 9번 첫 값이 0이 된다.
-- =====================================================================

-- [가] ----------------------------------------------------------------
with
five(sig, new_md5) as (values
  ('withdraw_cleanup(uuid)', '04e441b1b5f1c17cc61fb7d5a78d8b9c'),
  ('board_on_profile_delete()', '0b70ebbfc3e21028caaaab802eb77a1e'),
  ('influencer_daily()', 'f5b1a15b6d3e5b3fa6ca94f62cac58c8'),
  ('restriction_guard()', '2d0d97f9223dc7e7cf6bd31a75815a98'),
  ('cancel_influencer_application(bigint)', '1f97848ec30754d500ce5113cde2a8ca')
),
cur as (
  select f.sig, f.new_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5, p.prosrc
    from five f left join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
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
     and p.proname not in ('withdraw_cleanup', 'board_on_profile_delete', 'influencer_daily', 'restriction_guard', 'cancel_influencer_application')
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '바꾼 함수 5개 중 086 본문(저장소)과 같은 수 / 있는 수' as what,
    (select count(*) filter (where now_md5 = new_md5) || ' / ' || count(oid) from cur) as now_value,
    '5 / 5' as ok_value, '5보다 작으면 086이 일부만 들어갔거나 본문이 다름 - 알려 주기' as memo
  union all select 2, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · before 4번과 같은 읽기 수', '086 전과 그대로'
  union all select 3, '장인 신청 취소: 허용 목록에 있음 · 첫 줄 검사 없음',
    case when exists (select 1 from public.restriction_exemptions where kind = 'function' and name = 'cancel_influencer_application(bigint)') then '있음' else '없음' end
      || ' · ' || case when (select prosrc from cur where sig = 'cancel_influencer_application(bigint)') like '%assert_can_write%' then '검사 있음' else '검사 없음' end,
    '있음 · 검사 없음', '약관 제7조의2: 제한 중에도 신청 취소 가능'
  union all select 4, '제한 검사(restriction_guard)를 건너뛰는 곳은 장인 신청 취소 한 곳뿐',
    (select count(*)::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosrc like '%app.restriction_bypass%' and p.proname <> 'restriction_guard')
      || ' · ' || coalesce((select string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                             where n.nspname = 'public' and p.prosrc like '%app.restriction_bypass%' and p.proname <> 'restriction_guard'), '-'),
    '1 · cancel_influencer_application', '다른 함수가 나오면 알려 주기'
  union all select 5, '바꾼 5개를 뺀 public 함수 수 / 지문',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    'before 5번과 같음', '다르면 086 말고 다른 함수가 바뀐 것'
  union all select 6, '5개 함수의 보안 설정·실행 권한 지문',
    (select left(md5(string_agg(sig || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ','), '') || ':'
                                || coalesce(array_to_string(p.proacl, ','), ''), '|' order by sig)), 12)
       from cur join pg_proc p on p.oid = cur.oid),
    'before 6번과 같음', 'security definer · search_path · 실행 권한 그대로'
  union all select 7, '허용 목록 · 트리거 · 정책 · 인덱스 (수 / 지문)',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(indexdef, ',' order by indexname)), 12) from pg_indexes where schemaname = 'public'),
    'before 7번과 같음', '086은 표·정책·인덱스·트리거를 바꾸지 않음'
  union all select 8, '알림 수 · 신고 수 · 글 수 · 사진 바꾼 시각 줄 수',
    (select count(*) from public.notifications) || ' · ' || (select count(*) from public.reports) || ' · '
      || (select count(*) from public.posts) || ' · ' || (select count(*) from public.profile_photo_changes),
    'before 8번과 같음', '086 실행만으로는 데이터가 바뀌지 않는다(그 사이 이용자 활동이 있으면 조금 다를 수 있음)'
  union all select 9, '참고: 이틀 지난 사진 시각 줄 · 작성자 없는 껍데기 글에 남은 숨김 사유 · 그 글 대상 신고',
    (select count(*) from public.profile_photo_changes where created_at < now() - interval '2 days') || ' · '
      || (select count(*) from public.posts where author_id is null and title = '' and hidden_note is not null) || ' · '
      || (select count(*) from public.reports r join public.posts p on p.id = r.post_id where p.author_id is null and p.title = ''),
    '(참고) 첫 값은 다음 매일 작업 뒤 0', '둘째·셋째 값은 086 전에 탈퇴한 사람 몫이라 그대로 남는다(지운 글 1년 정리 때 함께 사라짐)'
) x
order by ord;

-- [나] 매일 작업 등록·동작 (pg_cron) -----------------------------------
select j.jobname, j.schedule, j.active,
       (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded') as last_ok,
       (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '7 days' and d.status <> 'succeeded') as fail_7d
  from cron.job j
 where j.jobname = 'influencer-daily';
