-- =====================================================================
-- 086(탈퇴 알림 닉네임·껍데기 글·사진 시각·제한 중 신청 취소) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 2번이 「5 / 5」, 3번이 「0」, 4번이 「107 / 32 / 75」이면 실행해도 된다.
--     2번이 5보다 작으면 운영 DB의 함수 본문이 저장소(085까지)와 다르다 → 086은 실행 전 확인에서 멈춘다. 실행하지 말고 알려 주기.
--   - 5~8번은 적어 둔다(086 뒤 after 스크립트와 비교). 9번은 086이 고칠 대상의 지금 규모(참고).
--   - 이메일·닉네임·글 내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
five(sig, old_md5) as (values
  ('withdraw_cleanup(uuid)', '0edeaa12f8d7d12834491c05d99c2890'),
  ('board_on_profile_delete()', 'dd27d6c8f4d3d827c7984c907bff1eda'),
  ('influencer_daily()', 'aa5931ee527089d4c910dd132324e505'),
  ('restriction_guard()', '067e8916e43e9a5219b731c814ad5144'),
  ('cancel_influencer_application(bigint)', 'e211f8e13016e63e109efe8f65886b70')
),
cur as (
  select f.sig, f.old_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5, p.prosrc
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
  select 1 as ord, '참고: all_builds_page(085) 실행 여부' as what,
    case when exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                       where n.nspname = 'public' and p.proname = 'all_builds_page') then '있음' else '없음' end as now_value,
    '있음 또는 없음' as ok_value, '086은 085와 상관없다(어느 쪽이어도 실행 가능). 4번 읽기 함수 수만 달라진다' as memo
  union all select 2, '바꿀 함수 5개 중 085 본문(저장소)과 같은 수 / 있는 수',
    (select count(*) filter (where now_md5 = old_md5) || ' / ' || count(oid) from cur),
    '5 / 5', '5보다 작으면 실행하지 말고 알려 주기 (086이 멈춘다)'
  union all select 3, '086 표시가 이미 있는 함수 수',
    (select count(*)::text from cur where prosrc like '%(086)%'),
    '0', '1 이상이면 이미 실행함'
  union all select 4, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 74(085 뒤) 또는 73(085 전)', '086 뒤에도 그대로'
  union all select 5, '적어 둘 값: 바꿀 5개를 뺀 public 함수 수 / 지문',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(이 값을 적어 둠)', 'after 5번과 같아야 함'
  union all select 6, '적어 둘 값: 5개 함수의 보안 설정·실행 권한 지문',
    (select left(md5(string_agg(sig || ':' || p.prosecdef::text || ':' || coalesce(array_to_string(p.proconfig, ','), '') || ':'
                                || coalesce(array_to_string(p.proacl, ','), ''), '|' order by sig)), 12)
       from cur join pg_proc p on p.oid = cur.oid),
    '(이 값을 적어 둠)', 'after 6번과 같아야 함'
  union all select 7, '적어 둘 값: 허용 목록 · 트리거 · 정책 · 인덱스 (수 / 지문)',
    (select count(*) || ' / ' || left(md5(string_agg(kind || ':' || name || ':' || reason, ',' order by kind, name)), 12) from public.restriction_exemptions)
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(tgrelid::regclass::text || pg_get_triggerdef(oid) || tgenabled::text, ',' order by tgrelid::regclass::text, tgname)), 12)
       from pg_trigger where not tgisinternal and tgrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(polrelid::regclass::text || polname || polcmd::text || coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''), ',' order by polrelid::regclass::text, polname)), 12)
       from pg_policy where polrelid in (select oid from pg_class where relnamespace = 'public'::regnamespace))
      || ' · ' || (select count(*) || ' / ' || left(md5(string_agg(indexdef, ',' order by indexname)), 12) from pg_indexes where schemaname = 'public'),
    '(이 값을 적어 둠)', 'after 7번과 같아야 함 (086은 표·정책·인덱스·트리거를 바꾸지 않음)'
  union all select 8, '적어 둘 값: 알림 수 · 신고 수 · 글 수 · 사진 바꾼 시각 줄 수',
    (select count(*) from public.notifications) || ' · ' || (select count(*) from public.reports) || ' · '
      || (select count(*) from public.posts) || ' · ' || (select count(*) from public.profile_photo_changes),
    '(이 값을 적어 둠)', '086 실행만으로는 바뀌지 않는다(after 8번과 같아야 함. 그 사이 이용자 활동이 있으면 조금 다를 수 있음)'
  union all select 9, '참고(지금 규모): 이틀 지난 사진 시각 줄 · 작성자 없는 껍데기 글에 남은 숨김 사유 · 그 글 대상 신고',
    (select count(*) from public.profile_photo_changes where created_at < now() - interval '2 days') || ' · '
      || (select count(*) from public.posts where author_id is null and title = '' and hidden_note is not null) || ' · '
      || (select count(*) from public.reports r join public.posts p on p.id = r.post_id where p.author_id is null and p.title = ''),
    '(참고)', '086은 이미 있는 줄을 일괄로 고치지 않는다. 사진 시각은 다음 매일 작업(UTC 03:00)에 정리된다'
) x
order by ord;
