-- =====================================================================
-- 087: 운영자 회원 관리 - 운영진·비회원 빼고 보기 + 일반 회원 수 (2026-12-05, SPEC 6-159, 회원 목록 정리 A안)
--      기존 함수 2개의 본문만 바꾼다. 새 함수·표·칸·정책·권한·인덱스·트리거 없음, 데이터 변경 없음.
--      함수 이름·인자·반환 형식 그대로 → 함수 수(쓰기 107 / 첫 줄 검사 32 / 허용 목록 75, 읽기 74)도 그대로.
--
-- 왜: 「총 가입자」에 운영자·감독관·비회원이 섞여 실제 일반 회원 수를 알 수 없고, 회원 검색 결과에도 섞여 나온다(6-158 뒤 현황 조사).
--   1. admin_member_stats() - 돌려주는 값에 다섯 개를 더한다(있던 값은 그대로):
--      general_members(정식 회원 중 역할 user = 운영진·비회원 제외), staff(운영자+감독관), no_nickname(닉네임 없는 계정),
--      no_nickname_members(그중 정식 회원), new_7d_general(최근 7일 일반 회원).
--   2. admin_member_list_unchecked(검색어, 역할, 쪽, 크기) - 역할 값에 'general'(역할 user이고 비회원 아님)을 더한다.
--      다른 역할 값·검색·쪽 나누기·돌려주는 칸은 그대로. 바깥 함수 admin_member_list(운영자 검사)는 그대로 이 함수를 부른다.
--
-- 바꾸지 않는 것: 계정 데이터(삭제·숨김 없음), 운영자 판별(role·operator_mode), require_operator, RLS·권한, GA, 다른 화면.
-- 웹은 087 전 DB에서도 동작한다: 새 값(general_members)이 없으면 「빼고 보기」를 보여 주지 않는다.
--
-- 실행 전 supabase/scripts/check_member_filters_before.sql, 실행 뒤 check_member_filters_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 운영 본문이 저장소와 달라도 멈춘다).
-- pg_cron 없음.
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 086 상태(두 함수의 변경 전 본문)로 돌아간다.
--    데이터 변화가 없으므로 되돌릴 데이터도 없다. 권한은 create or replace라 그대로 남는다.
--    되돌린 뒤 check_member_filters_before.sql 2번이 「2 / 2」이면 정상.
--     begin;
--     CREATE OR REPLACE FUNCTION public.admin_member_stats()
--      RETURNS jsonb
--      LANGUAGE plpgsql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       result jsonb;
--     begin
--       perform public.require_operator();
--       with ids as (
--         select user_id, bool_or(provider = 'google') as g, bool_or(provider = 'kakao') as k
--         from auth.identities group by user_id
--       )
--       select jsonb_build_object(
--         'total', count(*),
--         'members', count(*) filter (where not p.is_guest),
--         'guests', count(*) filter (where p.is_guest),
--         'google', count(*) filter (where not p.is_guest and coalesce(i.g, false)),
--         'kakao', count(*) filter (where not p.is_guest and coalesce(i.k, false)),
--         'both', count(*) filter (where not p.is_guest and coalesce(i.g, false) and coalesce(i.k, false)),
--         'new_7d', count(*) filter (where p.created_at >= now() - interval '7 days'),
--         'new_7d_members', count(*) filter (where p.created_at >= now() - interval '7 days' and not p.is_guest)
--       ) into result
--       from public.profiles p left join ids i on i.user_id = p.id;
--       return result;
--     end;
--     $function$;
--     CREATE OR REPLACE FUNCTION public.admin_member_list_unchecked(p_query text, p_role text, p_page integer, p_size integer)
--      RETURNS jsonb
--      LANGUAGE plpgsql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       q text := btrim(coalesce(p_query, ''));
--       pg integer := greatest(coalesce(p_page, 1), 1);
--       sz integer := least(greatest(coalesce(p_size, 20), 1), 50);
--       pat text;
--       total bigint;
--     begin
--       if char_length(q) > 20 then
--         raise exception '닉네임은 20자까지입니다.' using errcode = '22023';
--       end if;
--       if p_role is not null and p_role not in ('user', 'moderator', 'admin') then
--         raise exception '역할을 다시 골라 주세요.' using errcode = '22023';
--       end if;
--       pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
--       select count(*) into total from public.profiles p
--        where (q = '' or p.nickname ilike pat escape '\') and (p_role is null or p.role = p_role);
--       return jsonb_build_object(
--         'total', total, 'page', pg, 'size', sz,
--         'members', coalesce((
--           select jsonb_agg(jsonb_build_object(
--                    'id', x.id, 'nickname', x.nickname, 'role', x.role, 'level', x.level,
--                    'main_title', x.main_title, 'influencer', x.influencer, 'nickname_state', x.nickname_state, 'is_guest', x.is_guest, 'created_at', x.created_at)
--                  order by x.created_at desc, x.id desc)
--           from (
--             select p.id, p.nickname, p.role, p.level, p.main_title, p.is_guest, p.created_at, p.influencer, p.nickname_state
--               from public.profiles p
--              where (q = '' or p.nickname ilike pat escape '\') and (p_role is null or p.role = p_role)
--              order by p.created_at desc, p.id desc
--              limit sz offset (pg - 1) * sz
--           ) x
--         ), '[]'::jsonb));
--     end;
--     $function$;
--     commit;
-- =====================================================================

begin;

do $chk$
begin
  -- 바꿀 함수 2개가 086까지의 본문과 같을 때만 실행한다(이미 실행했거나, 운영 DB 본문이 저장소와 다르면 멈춤)
  if to_regprocedure('public.admin_member_stats()') is null
    or to_regprocedure('public.admin_member_list_unchecked(text, text, integer, integer)') is null
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.admin_member_stats()')), ''), E'\r', '')) <> '809a83faa9ef40d52e19a9477ee966cb'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.admin_member_list_unchecked(text, text, integer, integer)')), ''), E'\r', '')) <> '74d488df4fde3fca797bb53a07105004' then
    raise exception '087이 바꿀 함수 2개 중 본문이 086 상태와 다른 것이 있습니다(087을 이미 실행했거나 운영 본문이 다름). 실행을 멈춥니다. check_member_filters_before.sql 2번을 확인해 주세요.';
  end if;
end $chk$;

CREATE OR REPLACE FUNCTION public.admin_member_stats()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result jsonb;
begin
  perform public.require_operator();
  with ids as (
    select user_id, bool_or(provider = 'google') as g, bool_or(provider = 'kakao') as k
    from auth.identities group by user_id
  )
  select jsonb_build_object(
    'total', count(*),
    'members', count(*) filter (where not p.is_guest),
    'guests', count(*) filter (where p.is_guest),
    'google', count(*) filter (where not p.is_guest and coalesce(i.g, false)),
    'kakao', count(*) filter (where not p.is_guest and coalesce(i.k, false)),
    'both', count(*) filter (where not p.is_guest and coalesce(i.g, false) and coalesce(i.k, false)),
    'new_7d', count(*) filter (where p.created_at >= now() - interval '7 days'),
    'new_7d_members', count(*) filter (where p.created_at >= now() - interval '7 days' and not p.is_guest),
    -- (087) 운영진(운영자·감독관)과 비회원을 뺀 「일반 회원」, 운영진 수, 닉네임 없는 계정 수
    'general_members', count(*) filter (where not p.is_guest and p.role = 'user'),
    'staff', count(*) filter (where p.role in ('admin', 'moderator')),
    'no_nickname', count(*) filter (where p.nickname is null),
    'no_nickname_members', count(*) filter (where p.nickname is null and not p.is_guest),
    'new_7d_general', count(*) filter (where p.created_at >= now() - interval '7 days' and not p.is_guest and p.role = 'user')
  ) into result
  from public.profiles p left join ids i on i.user_id = p.id;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.admin_member_list_unchecked(p_query text, p_role text, p_page integer, p_size integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  q text := btrim(coalesce(p_query, ''));
  pg integer := greatest(coalesce(p_page, 1), 1);
  sz integer := least(greatest(coalesce(p_size, 20), 1), 50);
  pat text;
  total bigint;
begin
  if char_length(q) > 20 then
    raise exception '닉네임은 20자까지입니다.' using errcode = '22023';
  end if;
  -- (087) 'general' = 일반 회원만(역할 user이고 비회원 아님) - 운영진·비회원 빼고 보기
  if p_role is not null and p_role not in ('user', 'moderator', 'admin', 'general') then
    raise exception '역할을 다시 골라 주세요.' using errcode = '22023';
  end if;
  pat := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  select count(*) into total from public.profiles p
   where (q = '' or p.nickname ilike pat escape '\') and (p_role is null or (p_role = 'general' and p.role = 'user' and not p.is_guest) or p.role = p_role);
  return jsonb_build_object(
    'total', total, 'page', pg, 'size', sz,
    'members', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'nickname', x.nickname, 'role', x.role, 'level', x.level,
               'main_title', x.main_title, 'influencer', x.influencer, 'nickname_state', x.nickname_state, 'is_guest', x.is_guest, 'created_at', x.created_at)
             order by x.created_at desc, x.id desc)
      from (
        select p.id, p.nickname, p.role, p.level, p.main_title, p.is_guest, p.created_at, p.influencer, p.nickname_state
          from public.profiles p
         where (q = '' or p.nickname ilike pat escape '\') and (p_role is null or (p_role = 'general' and p.role = 'user' and not p.is_guest) or p.role = p_role)
         order by p.created_at desc, p.id desc
         limit sz offset (pg - 1) * sz
      ) x
    ), '[]'::jsonb));
end;
$function$;

commit;
