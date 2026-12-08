-- =====================================================================
-- 088(장인 프로필 사진 썸네일) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번이 「7 / 7」, 2번이 「0」, 3번이 「107 / 32 / 75 · 74」, 7번이 정상 값과 같으면 실행해도 된다.
--     1번이 7보다 작으면 운영 DB의 함수 본문이 저장소(087까지)와 다르다 → 088은 실행 전 확인에서 멈춘다. 실행하지 말고 알려 주기.
--   - 4~6번, 8~11번은 적어 둔다(088 뒤 check_profile_thumb_after.sql과 비교).
--   - 닉네임·이메일·파일 경로는 출력하지 않는다(개수·지문만).
-- =====================================================================
with
fns(sig, old_md5) as (values
  ('profile_photo_visible(text)', '30a0e92a5a419d1d91e7bb3be4fd7a6e'),
  ('profile_photo_deletable(text)', 'b0f9a6d2c5ef4dba05a105fe4e484885'),
  ('profile_photo_upload_problem()', 'f337c6e6cfe26032d5ae1f96189ac3e2'),
  ('profile_photo_after_change()', 'c25b4db1e44b6e75e3ebd6afca5e698b'),
  ('profile_photo_on_profile_delete()', '67d6cd20d5999c855d9e8d3f960a319f'),
  ('profile_photo_cleanup_list(integer)', '277ce93618c57164f9d86261d8a9d7ff'),
  ('profile_photo_cleanup_done(text[])', 'fb528b9fc1a92fd710a8f0afe0d23972')
),
cur as (
  select f.sig, f.old_md5, p.oid, md5(replace(p.prosrc, E'\r', '')) as now_md5, p.prosrc
    from fns f left join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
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
     and p.oid not in (select oid from cur where oid is not null)
),
attrs as (
  select md5(string_agg(p.oid::regprocedure::text || ':' || p.prosecdef::text || ':' || p.provolatile::text || ':'
                        || coalesce(array_to_string(p.proacl, ','), '') || ':' || coalesce(array_to_string(p.proconfig, ','), ''),
                        '|' order by p.oid::regprocedure::text)) as fp
    from pg_proc p where p.oid in (select oid from cur where oid is not null)
),
pol as (
  select count(*) as n, md5(string_agg(polname || ':' || polcmd::text || ':' || coalesce(pg_get_expr(polqual, polrelid), '') || ':'
                        || coalesce(pg_get_expr(polwithcheck, polrelid), '') || ':' || array_to_string(polroles::regrole[], ','), '|' order by polname)) as fp
    from pg_policy where polrelid = 'storage.objects'::regclass and polname like 'profile-photos%'
),
ph as (
  select p.photo_path from public.profiles p where p.photo_path is not null and p.influencer is not null
),
obj as (
  select o.name from storage.objects o where o.bucket_id = 'profile-photos'
)
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '바꿀 함수 7개 중 087 본문(저장소)과 같은 수 / 있는 수' as what,
    (select count(*) filter (where now_md5 = old_md5) || ' / ' || count(oid) from cur) as now_value,
    '7 / 7' as ok_value, '7보다 작으면 실행하지 말고 알려 주기 (088이 멈춘다)' as memo
  union all select 2, '088 표시가 이미 있는 함수 수',
    (select count(*)::text from cur where prosrc like '%(088)%'),
    '0', '1 이상이면 이미 실행함'
  union all select 3, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from wf) || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 74', '088 전후 그대로'
  union all select 4, '적어 둘 값: 바꿀 7개를 뺀 public 함수 수 / 지문',
    (select count(*) || ' / ' || md5(string_agg(a.body, '|' order by a.sig)) from allf a),
    '(적어 둠)', 'after 4번과 같아야 함'
  union all select 5, '적어 둘 값: 7개 함수의 보안·권한·설정 지문',
    (select fp from attrs), '(적어 둠)', 'after 5번과 같아야 함'
  union all select 6, '적어 둘 값: profile-photos 정책 수 / 지문 (088은 정책을 바꾸지 않는다)',
    (select n || ' / ' || fp from pol), '(적어 둠)', 'after 6번과 같아야 함'
  union all select 7, '버킷 profile-photos: 비공개 / 1MB / 허용 형식',
    (select (case when public then '공개' else '비공개' end) || ' / ' || file_size_limit || ' / ' || array_to_string(allowed_mime_types, ',')
       from storage.buckets where id = 'profile-photos'),
    '비공개 / 1048576 / image/webp,image/jpeg', '088 전후 그대로'
  union all select 8, '지금 장인 사진 수 (webp / jpg / 그 밖)',
    (select count(*) filter (where photo_path ~ '\.webp$') || ' / ' || count(*) filter (where photo_path ~ '\.jpg$')
            || ' / ' || count(*) filter (where photo_path !~ '\.(webp|jpg)$') from ph),
    '(적어 둠)', '그 밖은 0이어야 함 (썸네일 규칙은 webp·jpg만)'
  union all select 9, '그중 썸네일 파일이 이미 있는 수',
    (select count(*)::text from ph where exists (select 1 from obj where obj.name = regexp_replace(ph.photo_path, '\.(webp|jpg)$', '_thumb.\1'))),
    '(적어 둠)', '088 전에 올라간 썸네일은 0이 보통 (6-172 배포 뒤 사진을 바꾼 장인은 이미 있을 수 있음)'
  union all select 10, '버킷 전체 파일 수 / 그중 썸네일 이름(_thumb) 수',
    (select count(*) || ' / ' || count(*) filter (where name ~ '_thumb\.(webp|jpg)$') from obj),
    '(적어 둠)', 'after 10번과 비교'
  union all select 11, '정리 대기열(profile_photo_trash) 줄 수',
    (select count(*)::text from public.profile_photo_trash), '(적어 둠)', '사진을 바꾸지 않았다면 088 전후 그대로'
) r order by ord;
