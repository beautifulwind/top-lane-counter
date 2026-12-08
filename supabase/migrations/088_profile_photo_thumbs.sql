-- =====================================================================
-- 088: 장인 프로필 사진 썸네일 (2026-12-08, SPEC 6-172, 6-167 조사의 개선안 ④)
--      기존 함수 7개의 본문만 바꾼다. 새 함수·표·칸·정책·권한·인덱스·트리거·버킷 설정 없음, 데이터 변경 없음.
--      함수 이름·인자·반환 형식·보안 속성 그대로 → 함수 수(쓰기 107 / 첫 줄 검사 32 / 허용 목록 75, 읽기 74)도 그대로.
--
-- 썸네일 규칙: 원본 경로 「사용자id/이름.webp」(또는 .jpg)의 썸네일 = 「사용자id/이름_thumb.webp」(확장자는 원본과 같음).
--   같은 버킷(profile-photos, 비공개)·같은 폴더. 화면이 원본과 함께 올리고(장인 사진만, 신청 사진은 만들지 않음), 작은 표시(56px 이하)에서만 쓴다.
--
-- 왜: 지금 규칙은 「지금 장인 사진 경로와 정확히 같은 파일」만 누구나 볼 수 있고, 매일 정리(media-cleanup)는 어디에도 쓰이지 않는 파일을 지운다.
--   그대로 두면 썸네일은 본인만 보이고 하루 뒤 지워진다. 그래서 아래 7개가 「지금 장인 사진의 썸네일」을 그 사진과 같이 다루게 한다.
--   1. profile_photo_visible(경로) - 지금 장인 사진이거나, 「_thumb」 이름이고 그 원본이 지금 장인 사진이면 누구나 볼 수 있음.
--      (원본을 볼 수 있는 사람 범위와 같다. 신청 사진·옛 사진·장인이 아닌 사람의 썸네일은 그대로 본인만)
--   2. profile_photo_deletable(경로) - 지금 사진처럼 지금 사진의 썸네일도 본인이 지울 수 없다(바꾸거나 지우면 함께 정리).
--   3. profile_photo_upload_problem() - 「폴더에 5개」 제한을 원본과 썸네일 따로 센다(썸네일 때문에 원본을 덜 올리게 되지 않게).
--   4. profile_photo_after_change() (트리거) - 사진이 바뀌거나 비워지면(장인 해제·운영자 삭제 포함) 옛 사진과 그 썸네일을 정리 대기열에.
--   5. profile_photo_on_profile_delete() (트리거) - 탈퇴 때도 사진과 썸네일을 대기열에.
--   6. profile_photo_cleanup_list(개수) - 지금 장인 사진의 썸네일은 지울 목록에 넣지 않는다(대기열·안 쓴 파일 둘 다).
--   7. profile_photo_cleanup_done(경로들) - 같은 조건으로 대기열 줄을 뺀다.
--
-- 바꾸지 않는 것: 버킷(비공개·1MB·webp·jpeg), Storage 정책 3개(본문이 부르는 함수만 바뀜), 하루 바꾸기 횟수, 신청 사진·운영자 심사 규칙,
--   정하기·신고·운영자 삭제 함수, 알림, GA. 썸네일이 없거나 이 088 전 DB여도 화면은 원본으로 보여 준다(6-172).
--
-- 실행 전 supabase/scripts/check_profile_thumb_before.sql, 실행 뒤 check_profile_thumb_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 운영 본문이 저장소와 달라도 멈춘다).
-- pg_cron 없음. 기존 장인 사진의 썸네일은 scripts/make-profile-thumbs.mjs(점검 모드 기본)로 따로 만든다 - 088 뒤에 실행.
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 087 상태(7개 함수의 변경 전 본문)로 돌아간다.
--    데이터 변화가 없으므로 되돌릴 데이터도 없다(이미 올라간 썸네일은 그 뒤 본인만 보이고 매일 정리가 지운다). 권한은 create or replace라 그대로 남는다.
--    되돌린 뒤 check_profile_thumb_before.sql 1번이 「7 / 7」이면 정상.
--     begin;
--     CREATE OR REPLACE FUNCTION public.profile_photo_after_change()
--      RETURNS trigger
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     begin
--       insert into public.profile_photo_trash (path, reason)
--       values (old.photo_path, case when new.photo_path is null then 'cleared' else 'replaced' end)
--       on conflict (path) do nothing;
--       update public.profile_photo_reports
--          set status = 'dismissed', handled_at = now(), handled_note = '사진이 바뀌거나 지워져 저절로 닫힘'
--        where photo_path = old.photo_path and status = 'open';
--       return null;
--     end;
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.profile_photo_cleanup_done(p_paths text[])
--      RETURNS integer
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       n integer;
--     begin
--       delete from public.profile_photo_trash t
--        where t.path = any(coalesce(p_paths, '{}'))
--          and not exists (select 1 from public.profiles p where p.photo_path = t.path)
--          and not exists (select 1 from public.influencer_applications a where a.photo_path = t.path);
--       get diagnostics n = row_count;
--       return n;
--     end;
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.profile_photo_cleanup_list(p_limit integer DEFAULT 100)
--      RETURNS text[]
--      LANGUAGE sql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--       select coalesce(array_agg(x.path), '{}') from (
--         select t.path from public.profile_photo_trash t
--         where not exists (select 1 from public.profiles p where p.photo_path = t.path)
--           and not exists (select 1 from public.influencer_applications a where a.photo_path = t.path)
--         union
--         select ob.name from storage.objects ob
--         where ob.bucket_id = 'profile-photos'
--           and ob.created_at < now() - make_interval(hours => public.xp_rule('media_orphan_hours'))
--           and not exists (select 1 from public.profiles p where p.photo_path = ob.name)
--           and not exists (select 1 from public.influencer_applications a where a.photo_path = ob.name)
--         limit greatest(least(coalesce(p_limit, 100), 1000), 1)
--       ) x;
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.profile_photo_deletable(p_path text)
--      RETURNS boolean
--      LANGUAGE sql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--       select (select auth.uid()) is not null
--          and (storage.foldername(p_path))[1] = (select auth.uid())::text
--          and p_path is distinct from (select photo_path from public.profiles where id = (select auth.uid()))
--          and not exists (select 1 from public.influencer_applications a where a.photo_path = p_path);
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.profile_photo_on_profile_delete()
--      RETURNS trigger
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     begin
--       insert into public.profile_photo_trash (path, reason) values (old.photo_path, 'withdrawn')
--       on conflict (path) do nothing;
--       return old;
--     end;
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.profile_photo_upload_problem()
--      RETURNS text
--      LANGUAGE plpgsql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       me uuid := (select auth.uid());
--       daily integer := public.xp_rule('profile_photo_daily_max');
--     begin
--       if me is null then
--         return '로그인해야 프로필 사진을 올릴 수 있습니다.';
--       end if;
--       if public.restriction_message(me) is not null then  -- 068 활동 제한: 제한 중이면 그 문장 (옛 앱도 올리기 실패 때 이 문장을 보여 준다)
--         return public.restriction_message(me);
--       end if;
--       if not exists (select 1 from public.profiles p where p.id = me and p.nickname is not null and not p.is_guest
--                        and (p.influencer is not null
--                             or exists (select 1 from public.influencer_applications a where a.user_id = me and a.status = 'pending'))) then
--         return '인증된 장인이나 장인 인증을 신청한 회원만 프로필 사진을 올릴 수 있습니다.';
--       end if;
--       if (select count(*) from storage.objects o where o.bucket_id = 'profile-photos' and o.owner_id = me::text) >= 5 then
--         return '올려 두고 쓰지 않은 사진이 많습니다. 하루 뒤 다시 시도해 주세요.';
--       end if;
--       if (select count(*) from public.profile_photo_changes c where c.user_id = me and c.created_at > now() - interval '24 hours') >= daily then
--         return format('프로필 사진은 하루에 %s번까지 바꿀 수 있습니다. 내일 다시 해 주세요.', daily);
--       end if;
--       return null;
--     end;
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.profile_photo_visible(p_path text)
--      RETURNS boolean
--      LANGUAGE sql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--       select exists (select 1 from public.profiles where photo_path = p_path and influencer is not null);
--     $function$
--     ;
--     commit;
-- =====================================================================

begin;

do $guard$
begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname like 'profile_photo%' and p.prosrc like '%(088)%') then
    raise exception '088을 이미 실행했습니다(함수 본문에 088 표시가 있음). 다시 실행하지 마세요. 아무것도 바뀌지 않았습니다.' using errcode = 'P0001';
  end if;
  if md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_visible(text)')), ''), E'\r', '')) <> '30a0e92a5a419d1d91e7bb3be4fd7a6e'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_deletable(text)')), ''), E'\r', '')) <> 'b0f9a6d2c5ef4dba05a105fe4e484885'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_upload_problem()')), ''), E'\r', '')) <> 'f337c6e6cfe26032d5ae1f96189ac3e2'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_after_change()')), ''), E'\r', '')) <> 'c25b4db1e44b6e75e3ebd6afca5e698b'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_on_profile_delete()')), ''), E'\r', '')) <> '67d6cd20d5999c855d9e8d3f960a319f'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_cleanup_list(integer)')), ''), E'\r', '')) <> '277ce93618c57164f9d86261d8a9d7ff'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.profile_photo_cleanup_done(text[])')), ''), E'\r', '')) <> 'fb528b9fc1a92fd710a8f0afe0d23972' then
    raise exception '088이 바꿀 함수 7개 중 본문이 087 상태와 다른 것이 있습니다(운영 본문이 저장소와 다름). 실행을 멈춥니다. check_profile_thumb_before.sql 1번을 확인해 주세요.' using errcode = 'P0001';
  end if;
end
$guard$;

-- 1. 보기: 지금 장인 사진 + 그 사진의 썸네일 (088)
create or replace function public.profile_photo_visible(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  -- (088) 썸네일(이름_thumb.webp|jpg)은 원본(이름.webp|jpg)이 지금 장인 사진일 때만 누구나
  select exists (select 1 from public.profiles where photo_path = p_path and influencer is not null)
      or (p_path ~ '_thumb\.(webp|jpg)$'
          and exists (select 1 from public.profiles
                       where photo_path = regexp_replace(p_path, '_thumb\.(webp|jpg)$', '.\1') and influencer is not null));
$$;

-- 2. 지우기: 내 폴더 + 지금 내 사진·그 썸네일이 아님 + 심사 중 신청 사진이 아님 (088)
create or replace function public.profile_photo_deletable(p_path text)
returns boolean language sql stable security definer set search_path = ''
as $$
  -- (088) 지금 사진의 썸네일도 지금 사진처럼 못 지움
  select (select auth.uid()) is not null
     and (storage.foldername(p_path))[1] = (select auth.uid())::text
     and p_path is distinct from (select photo_path from public.profiles where id = (select auth.uid()))
     and p_path is distinct from (select regexp_replace(photo_path, '\.(webp|jpg)$', '_thumb.\1') from public.profiles where id = (select auth.uid()))
     and not exists (select 1 from public.influencer_applications a where a.photo_path = p_path);
$$;

-- 3. 올릴 수 없는 이유: 「폴더에 5개」를 원본·썸네일 따로 센다 (088, 나머지는 068 그대로)
create or replace function public.profile_photo_upload_problem()
returns text language plpgsql stable security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  daily integer := public.xp_rule('profile_photo_daily_max');
begin
  if me is null then
    return '로그인해야 프로필 사진을 올릴 수 있습니다.';
  end if;
  if public.restriction_message(me) is not null then  -- 068 활동 제한: 제한 중이면 그 문장 (옛 앱도 올리기 실패 때 이 문장을 보여 준다)
    return public.restriction_message(me);
  end if;
  if not exists (select 1 from public.profiles p where p.id = me and p.nickname is not null and not p.is_guest
                   and (p.influencer is not null
                        or exists (select 1 from public.influencer_applications a where a.user_id = me and a.status = 'pending'))) then
    return '인증된 장인이나 장인 인증을 신청한 회원만 프로필 사진을 올릴 수 있습니다.';
  end if;
  -- (088) 원본과 썸네일을 따로 센다 (각각 5개까지)
  if (select count(*) from storage.objects o where o.bucket_id = 'profile-photos' and o.owner_id = me::text and o.name !~ '_thumb\.(webp|jpg)$') >= 5
     or (select count(*) from storage.objects o where o.bucket_id = 'profile-photos' and o.owner_id = me::text and o.name ~ '_thumb\.(webp|jpg)$') >= 5 then
    return '올려 두고 쓰지 않은 사진이 많습니다. 하루 뒤 다시 시도해 주세요.';
  end if;
  if (select count(*) from public.profile_photo_changes c where c.user_id = me and c.created_at > now() - interval '24 hours') >= daily then
    return format('프로필 사진은 하루에 %s번까지 바꿀 수 있습니다. 내일 다시 해 주세요.', daily);
  end if;
  return null;
end;
$$;

-- 4. 사진이 바뀌거나 비워지면(장인 해제·운영자 삭제 포함): 옛 사진과 그 썸네일을 정리 대기열에 (088)
create or replace function public.profile_photo_after_change()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- (088) 썸네일 경로도 함께 (파일이 없어도 정리가 그냥 지나간다)
  insert into public.profile_photo_trash (path, reason)
  select distinct x.path, case when new.photo_path is null then 'cleared' else 'replaced' end
    from unnest(array[old.photo_path, regexp_replace(old.photo_path, '\.(webp|jpg)$', '_thumb.\1')]) as x(path)
  on conflict (path) do nothing;
  update public.profile_photo_reports
     set status = 'dismissed', handled_at = now(), handled_note = '사진이 바뀌거나 지워져 저절로 닫힘'
   where photo_path = old.photo_path and status = 'open';
  return null;
end;
$$;

-- 5. 탈퇴: 사진과 썸네일을 대기열에 (088)
create or replace function public.profile_photo_on_profile_delete()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- (088) 썸네일 경로도 함께
  insert into public.profile_photo_trash (path, reason)
  select distinct x.path, 'withdrawn' from unnest(array[old.photo_path, regexp_replace(old.photo_path, '\.(webp|jpg)$', '_thumb.\1')]) as x(path)
  on conflict (path) do nothing;
  return old;
end;
$$;

-- 6. 정리 목록: 지금 장인 사진의 썸네일은 넣지 않는다 (088)
create or replace function public.profile_photo_cleanup_list(p_limit integer default 100)
returns text[] language sql stable security definer set search_path = ''
as $$
  -- (088) 「지금 사진」 비교에 썸네일의 원본 경로도 넣는다 (썸네일이 아닌 경로는 그대로)
  select coalesce(array_agg(x.path), '{}') from (
    select t.path from public.profile_photo_trash t
    where not exists (select 1 from public.profiles p where p.photo_path in (t.path, regexp_replace(t.path, '_thumb\.(webp|jpg)$', '.\1')))
      and not exists (select 1 from public.influencer_applications a where a.photo_path = t.path)
    union
    select ob.name from storage.objects ob
    where ob.bucket_id = 'profile-photos'
      and ob.created_at < now() - make_interval(hours => public.xp_rule('media_orphan_hours'))
      and not exists (select 1 from public.profiles p where p.photo_path in (ob.name, regexp_replace(ob.name, '_thumb\.(webp|jpg)$', '.\1')))
      and not exists (select 1 from public.influencer_applications a where a.photo_path = ob.name)
    limit greatest(least(coalesce(p_limit, 100), 1000), 1)
  ) x;
$$;

-- 7. 정리 끝: 같은 조건으로 대기열 줄을 뺀다 (088)
create or replace function public.profile_photo_cleanup_done(p_paths text[])
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  -- (088) 지금 사진의 썸네일 줄은 남긴다
  delete from public.profile_photo_trash t
   where t.path = any(coalesce(p_paths, '{}'))
     and not exists (select 1 from public.profiles p where p.photo_path in (t.path, regexp_replace(t.path, '_thumb\.(webp|jpg)$', '.\1')))
     and not exists (select 1 from public.influencer_applications a where a.photo_path = t.path);
  get diagnostics n = row_count;
  return n;
end;
$$;

commit;
