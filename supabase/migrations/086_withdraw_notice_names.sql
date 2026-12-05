-- =====================================================================
-- 086: 탈퇴·보관 기간·활동 제한이 개인정보처리방침·이용약관에 적힌 대로 동작하도록 고치기 (2026-12-05, SPEC 6-155, 1.5 패치 C-4)
--      기존 함수 5개의 본문만 바꾼다. 새 함수·표·칸·정책·권한·인덱스·트리거 없음, 데이터 일괄 변경 없음.
--      함수 수(쓰기 107 / 첫 줄 검사 32 / 허용 목록 75, 읽기 74)는 그대로.
--
-- 왜 (방침·약관과 실제 동작 대조, SPEC 6-155):
--   N1 withdraw_cleanup - 탈퇴한 회원의 닉네임이 다른 사람 알림 문장에 최대 90일 남았다.
--      팔로워가 받은 「팔로우한 장인 ○○의 새 빌드…」, 운영자가 받은 「장인 인증 신청이 들어왔습니다. (○○ · 유형)」.
--      방침 4번 「남는 기록에는 누가 썼는지 알 수 있는 정보가 남지 않습니다」. 빌드 수정 알림만 「탈퇴한 사용자」로 바꾸고 있었다(067).
--      → 탈퇴 때 이 두 종류의 문장 속 닉네임을 「탈퇴한 사용자」로 바꾼다. 알림 자체는 그대로(90일 정리 규칙 그대로).
--   N4 board_on_profile_delete - 다른 사람 댓글이 달려 껍데기로 남는 내 글에 운영진 숨김 사유(hidden_note)가 남고,
--      그 글을 대상으로 한 신고(사유·내용)와 다른 사람 알림 문장 속 글 제목(「…」)이 남았다. 댓글 껍데기는 숨김 사유·신고를 이미 지운다(058·059).
--      → 껍데기 글도 같게: hidden_note 지움, 그 글 대상 신고 지움, 알림 문장 속 제목을 「삭제된 글」로.
--   N2 influencer_daily - 장인 프로필 사진을 바꾼 시각(profile_photo_changes)을 방침은 「이틀 동안」 남긴다고 적었지만,
--      그 사람이 다음에 사진을 바꿀 때만 지워져 안 바꾸면 계속 남았다. → 매일 작업에 「이틀 지난 줄 정리」를 더한다(6번 단계).
--   N3 restriction_guard + cancel_influencer_application - 약관 제7조의2는 활동 제한 중에도 장인 신청 취소를 허용하지만,
--      신청한 닉네임을 다른 회원이 쓰고 있어 닉네임을 되돌려야 하면 profiles.nickname 제한 검사에 걸려 TL423으로 실패했다(6-123 「알려진 어긋남」).
--      → 취소 함수가 그 호출 동안만(거래 안 설정 app.restriction_bypass) 제한 검사를 건너뛰게 한다. 다른 경로의 제한 검사는 그대로.
--
-- 바꾸지 않는 것: 탈퇴 때 지우거나 익명으로 남기는 대상(FK·다른 트리거), 로그인·비회원·닉네임·Turnstile 흐름, RLS 정책, 권한,
--   all_builds_page(085), 웹·앱·Edge Function·서비스 워커. 이미 탈퇴한 회원의 남은 알림은 일괄로 고치지 않는다(90일 뒤 자동 삭제).
--
-- 실행 전 supabase/scripts/check_withdraw_notice_names_before.sql, 실행 뒤 check_withdraw_notice_names_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 운영 본문이 저장소와 달라도 멈춘다).
-- pg_cron 등록은 바꾸지 않는다(influencer-daily '0 3 * * *' UTC 그대로 - 6번 단계도 그 작업 안에서 돈다).
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 085 상태(함수 5개의 변경 전 본문)로 돌아간다.
--    데이터는 되돌리지 않는다(이미 바뀐 알림 문장·지운 숨김 사유·신고·사진 시각은 그대로). 권한은 create or replace라 그대로 남는다.
--    되돌린 뒤 check_withdraw_notice_names_before.sql 2번이 「5 / 5」이면 정상.
--     begin;
--     CREATE OR REPLACE FUNCTION public.withdraw_cleanup(p_user uuid)
--      RETURNS void
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       prof public.profiles%rowtype;
--       names text[];
--     begin
--       select * into prof from public.profiles where id = p_user;
--       if not found then
--         return;
--       end if;
--
--       if prof.influencer is not null and prof.nickname_key is not null then
--         insert into public.nickname_holds (nickname_key, hold_until)
--         values (prof.nickname_key, now() + make_interval(days => coalesce(public.xp_rule('influencer_nickname_hold_days'), 30)))
--         on conflict (nickname_key) do update set hold_until = greatest(public.nickname_holds.hold_until, excluded.hold_until);
--       end if;
--
--       -- 이 회원이 썼던 닉네임 (지금 + 변경 기록 + 장인 신청의 희망/옛/되돌린 닉네임)
--       select coalesce(array_agg(distinct x.n), '{}') into names
--         from (select prof.nickname as n
--               union all select c.old_nickname from public.nickname_changes c where c.user_id = p_user
--               union all select c.new_nickname from public.nickname_changes c where c.user_id = p_user
--               union all select a.nickname from public.influencer_applications a where a.user_id = p_user
--               union all select a.old_nickname from public.influencer_applications a where a.user_id = p_user
--               union all select a.nickname_reverted from public.influencer_applications a where a.user_id = p_user) x
--        where x.n is not null;
--
--       update public.moderation_log m
--          set note = public.moderation_note_scrub(m.target_kind, m.action, m.note, m.target_nickname, names),
--              target_id = null,
--              target_nickname = '탈퇴한 이용자'
--        where (m.target_kind = 'user' and m.target_id = p_user::text)
--           or (m.target_kind = 'influencer_application'
--               and m.target_id in (select a.id::text from public.influencer_applications a where a.user_id = p_user))
--           or (m.target_kind = 'link'
--               and (m.target_id in (select l.id::text from public.ext_links l where l.owner_id = p_user)
--                    or m.target_nickname = any (names)));
--     end;
--     $function$;
--     CREATE OR REPLACE FUNCTION public.board_on_profile_delete()
--      RETURNS trigger
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     begin
--       -- 058: 탑신병자 커뮤니티 댓글 - 다른 사람의 남은 답글이 달린 내 댓글은 껍데기(작성자는 FK가 비움), 나머지는 삭제
--       with shells as (
--         update public.post_comments c
--            set body = '', deleted_at = coalesce(c.deleted_at, now()), delete_kind = coalesce(c.delete_kind, 'author'),
--                delete_note = null, hidden_note = null
--          where c.author_id = old.id
--            and exists (select 1 from public.post_comments r
--                         where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null)
--         returning c.id)
--       delete from public.reports where comment_id in (select id from shells);
--       delete from public.post_comments c
--        where c.author_id = old.id
--          and not exists (select 1 from public.post_comments r
--                           where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null);
--       -- 059: 문서 댓글 (같은 규칙)
--       with shells as (
--         update public.doc_comments c
--            set body = '', deleted_at = coalesce(c.deleted_at, now()), delete_kind = coalesce(c.delete_kind, 'author'),
--                delete_note = null, hidden_note = null
--          where c.author_id = old.id
--            and exists (select 1 from public.doc_comments r
--                         where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null)
--         returning c.id)
--       delete from public.reports where doc_comment_id in (select id from shells);
--       delete from public.doc_comments c
--        where c.author_id = old.id
--          and not exists (select 1 from public.doc_comments r
--                           where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null);
--
--       -- 글 (040 그대로)
--       update public.posts p
--          set title = '', body = '', deleted_at = coalesce(p.deleted_at, now()), delete_kind = coalesce(p.delete_kind, 'author'),
--              delete_note = null, up_count = 0
--        where p.author_id = old.id
--          and exists (select 1 from public.post_comments c where c.post_id = p.id and c.author_id <> old.id);
--       delete from public.posts p
--        where p.author_id = old.id
--          and not exists (select 1 from public.post_comments c where c.post_id = p.id and c.author_id <> old.id);
--       return old;
--     end;
--     $function$;
--     CREATE OR REPLACE FUNCTION public.influencer_daily()
--      RETURNS jsonb
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       r record;
--       back text;
--       n_expired integer := 0;
--       n_warned integer := 0;
--       n_reset integer := 0;
--       n_purged integer := 0;
--       n_holds integer := 0;
--       warn_days integer := coalesce(public.xp_rule('influencer_expiring_days'), 3);
--       left_days integer;
--     begin
--       -- 1) 만료: 기한이 지난 처리 전 신청
--       for r in select id, user_id, created_at, expires_at from public.influencer_applications
--                 where status = 'pending' and expires_at <= now() order by id loop
--         back := public.influencer_close(r.id, 'expired', null, false, false);
--         if r.user_id is not null then
--           insert into public.notifications (user_id, kind, message)
--           values (r.user_id, 'influencer_expired',
--                   format('%s일 안에 확인이 끝나지 않아 신청이 만료됐습니다. 다시 신청할 수 있습니다.',
--                          round(extract(epoch from (r.expires_at - r.created_at)) / 86400)::integer)
--                   || public.influencer_reverted_sentence(back));
--         end if;
--         n_expired := n_expired + 1;
--       end loop;
--
--       -- 2) 만료 전 알림: 남은 기간이 warn_days 이하, 아직 안 보낸 신청만 (한 신청에 한 번)
--       for r in select id, user_id, kind, expires_at from public.influencer_applications
--                 where status = 'pending' and expiring_notified_at is null and user_id is not null
--                   and expires_at <= now() + make_interval(days => warn_days) for update loop
--         left_days := greatest(ceil(extract(epoch from (r.expires_at - now())) / 86400)::integer, 1);
--         insert into public.notifications (user_id, kind, message)
--         values (r.user_id, 'influencer_expiring', case when r.kind = 'grandmaster'
--           then format('신청이 %s일 뒤 만료됩니다. 아직 친구 요청을 보내지 않았다면 {운영자 닉네임}으로 보내 주세요.', left_days)
--           else format('신청이 %s일 뒤 만료됩니다. 확인 메일에 아직 회신하지 않았다면 만료되기 전에 회신해 주세요.', left_days) end);
--         update public.influencer_applications set expiring_notified_at = now() where id = r.id;
--         n_warned := n_warned + 1;
--       end loop;
--
--       -- 3) 유예가 끝난 "닉네임 변경 예정" 회원 -> 임시 닉네임
--       for r in select id from public.profiles where nickname_state = 'yielding' and nickname_reset_at <= now() for update loop
--         perform public.system_set_nickname(r.id, public.influencer_temp_nickname(), null, null, 'reset');
--         insert into public.notifications (user_id, kind, message)
--         values (r.id, 'nickname_reset', '운영 원칙에 따라 닉네임이 임시 닉네임으로 바뀌었습니다. 새 닉네임을 정해 주세요.');
--         n_reset := n_reset + 1;
--       end loop;
--
--       -- 4) 끝난 지 influencer_keep_days(365)일 지난 신청 정리 (처리 전/승인 중인 것은 남김)
--       delete from public.influencer_applications
--        where status not in ('pending', 'approved')
--          and coalesce(revoked_at, ended_at) < now() - make_interval(days => coalesce(public.xp_rule('influencer_keep_days'), 365));
--       get diagnostics n_purged = row_count;
--
--       -- 5) (055) 기간이 지난 탈퇴 장인 닉네임 예약 정리
--       delete from public.nickname_holds where hold_until <= now();
--       get diagnostics n_holds = row_count;
--
--       return jsonb_build_object('expired', n_expired, 'expiring_notified', n_warned, 'nickname_reset', n_reset, 'purged', n_purged,
--                                 'nickname_holds_purged', n_holds);
--     end;
--     $function$;
--     CREATE OR REPLACE FUNCTION public.restriction_guard()
--      RETURNS trigger
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       nj jsonb;
--       oj jsonb;
--       col text;
--       changed boolean := false;
--     begin
--       if (select auth.uid()) is null then
--         return new;
--       end if;
--       if tg_op = 'UPDATE' then
--         nj := to_jsonb(new);
--         oj := to_jsonb(old);
--         if nj ? 'deleted_at' and nj ->> 'deleted_at' is not null then
--           return new;
--         end if;
--         foreach col in array tg_argv loop
--           if right(col, 1) = '?' then
--             col := left(col, -1);
--             if nj -> col is distinct from oj -> col and nj -> col <> 'null'::jsonb then
--               changed := true;
--             end if;
--           elsif nj -> col is distinct from oj -> col then
--             changed := true;
--           end if;
--         end loop;
--         if not changed then
--           return new;
--         end if;
--       end if;
--       perform public.assert_can_write();
--       return new;
--     end;
--     $function$;
--     CREATE OR REPLACE FUNCTION public.cancel_influencer_application(p_id bigint)
--      RETURNS text
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       me uuid := (select auth.uid());
--     begin
--       if me is null then
--         raise exception '로그인해 주세요.' using errcode = '42501';
--       end if;
--       if not exists (select 1 from public.influencer_applications where id = p_id and user_id = me) then
--         raise exception '신청을 찾지 못했습니다.' using errcode = 'P0002';
--       end if;
--       return public.influencer_close(p_id, 'cancelled', null, false, false);
--     end;
--     $function$;
--     commit;
-- =====================================================================
begin;

do $chk$
begin
  -- 바꿀 함수 5개가 085까지의 본문과 같을 때만 실행한다(이미 실행했거나, 운영 DB 본문이 저장소와 다르면 멈춤)
  if to_regprocedure('public.withdraw_cleanup(uuid)') is null
    or to_regprocedure('public.cancel_influencer_application(bigint)') is null
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.withdraw_cleanup(uuid)')), ''), E'\r', '')) <> '0edeaa12f8d7d12834491c05d99c2890'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.board_on_profile_delete()')), ''), E'\r', '')) <> 'dd27d6c8f4d3d827c7984c907bff1eda'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.influencer_daily()')), ''), E'\r', '')) <> 'aa5931ee527089d4c910dd132324e505'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.restriction_guard()')), ''), E'\r', '')) <> '067e8916e43e9a5219b731c814ad5144'
    or md5(replace(coalesce((select prosrc from pg_proc where oid = to_regprocedure('public.cancel_influencer_application(bigint)')), ''), E'\r', '')) <> 'e211f8e13016e63e109efe8f65886b70' then
    raise exception '086이 바꿀 함수 5개 중 본문이 085 상태와 다른 것이 있습니다(086을 이미 실행했거나 운영 본문이 다름). 실행을 멈춥니다. check_withdraw_notice_names_before.sql 2번을 확인해 주세요.';
  end if;
end $chk$;

CREATE OR REPLACE FUNCTION public.withdraw_cleanup(p_user uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  prof public.profiles%rowtype;
  names text[];
begin
  select * into prof from public.profiles where id = p_user;
  if not found then
    return;
  end if;

  if prof.influencer is not null and prof.nickname_key is not null then
    insert into public.nickname_holds (nickname_key, hold_until)
    values (prof.nickname_key, now() + make_interval(days => coalesce(public.xp_rule('influencer_nickname_hold_days'), 30)))
    on conflict (nickname_key) do update set hold_until = greatest(public.nickname_holds.hold_until, excluded.hold_until);
  end if;

  -- 이 회원이 썼던 닉네임 (지금 + 변경 기록 + 장인 신청의 희망/옛/되돌린 닉네임)
  select coalesce(array_agg(distinct x.n), '{}') into names
    from (select prof.nickname as n
          union all select c.old_nickname from public.nickname_changes c where c.user_id = p_user
          union all select c.new_nickname from public.nickname_changes c where c.user_id = p_user
          union all select a.nickname from public.influencer_applications a where a.user_id = p_user
          union all select a.old_nickname from public.influencer_applications a where a.user_id = p_user
          union all select a.nickname_reverted from public.influencer_applications a where a.user_id = p_user) x
   where x.n is not null;

  -- (086) 다른 사람이 받은 알림 문장에 남은 이 회원의 닉네임을 지운다 (빌드 수정 알림은 067 build_edit_message가 이미 「탈퇴한 사용자」로 쓴다).
  --   ① 팔로워가 받은 「팔로우한 장인 ○○의 새 빌드가 (N개) 올라왔습니다.」 - 이 회원이 만든 빌드를 가리키는 알림만 (빌드는 남으므로 알림도 남는다)
  update public.notifications n
     set message = regexp_replace(n.message, '^팔로우한 장인 .+?의 새 빌드', '팔로우한 장인(탈퇴한 사용자)의 새 빌드')
   where n.kind = 'followed_build_created'
     and n.build_id in (select b.id from public.builds b where b.author_id = p_user)
     and n.message ~ '^팔로우한 장인 .+?의 새 빌드';
  --   ② 운영자가 받은 「장인 인증 신청이 들어왔습니다. (○○ · 유형)」 - 이 회원이 썼던 닉네임(names)과 정확히 맞는 것만
  update public.notifications n
     set message = x.lead || '탈퇴한 사용자 ' || chr(183) || ' ' || substr(n.message, char_length(x.prefix) + 1)
    from (select '장인 인증 신청이 들어왔습니다. (' as lead, '장인 인증 신청이 들어왔습니다. (' || nm || ' ' || chr(183) || ' ' as prefix
            from unnest(names) nm) x
   where n.kind = 'influencer_applied' and left(n.message, char_length(x.prefix)) = x.prefix;

  update public.moderation_log m
     set note = public.moderation_note_scrub(m.target_kind, m.action, m.note, m.target_nickname, names),
         target_id = null,
         target_nickname = '탈퇴한 이용자'
   where (m.target_kind = 'user' and m.target_id = p_user::text)
      or (m.target_kind = 'influencer_application'
          and m.target_id in (select a.id::text from public.influencer_applications a where a.user_id = p_user))
      or (m.target_kind = 'link'
          and (m.target_id in (select l.id::text from public.ext_links l where l.owner_id = p_user)
               or m.target_nickname = any (names)));
end;
$function$;

CREATE OR REPLACE FUNCTION public.board_on_profile_delete()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- 058: 탑신병자 커뮤니티 댓글 - 다른 사람의 남은 답글이 달린 내 댓글은 껍데기(작성자는 FK가 비움), 나머지는 삭제
  with shells as (
    update public.post_comments c
       set body = '', deleted_at = coalesce(c.deleted_at, now()), delete_kind = coalesce(c.delete_kind, 'author'),
           delete_note = null, hidden_note = null
     where c.author_id = old.id
       and exists (select 1 from public.post_comments r
                    where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null)
    returning c.id)
  delete from public.reports where comment_id in (select id from shells);
  delete from public.post_comments c
   where c.author_id = old.id
     and not exists (select 1 from public.post_comments r
                      where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null);
  -- 059: 문서 댓글 (같은 규칙)
  with shells as (
    update public.doc_comments c
       set body = '', deleted_at = coalesce(c.deleted_at, now()), delete_kind = coalesce(c.delete_kind, 'author'),
           delete_note = null, hidden_note = null
     where c.author_id = old.id
       and exists (select 1 from public.doc_comments r
                    where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null)
    returning c.id)
  delete from public.reports where doc_comment_id in (select id from shells);
  delete from public.doc_comments c
   where c.author_id = old.id
     and not exists (select 1 from public.doc_comments r
                      where r.parent_id = c.id and r.author_id is distinct from old.id and r.deleted_at is null);

  -- 글 (040) - 다른 사람 댓글이 달린 내 글은 껍데기, 나머지는 삭제
  -- (086) 껍데기 글: 다른 사람 알림 문장 속 제목(「…」)을 「삭제된 글」로 바꾸고, 운영진 숨김 사유를 지우고, 그 글을 대상으로 한 신고를 지운다 (댓글 껍데기와 같게)
  update public.notifications n
     set message = replace(n.message, chr(12300) || public.post_snippet(p.title) || chr(12301), chr(12300) || '삭제된 글' || chr(12301))
    from public.posts p
   where n.post_id = p.id and p.author_id = old.id and p.title <> ''
     and exists (select 1 from public.post_comments c where c.post_id = p.id and c.author_id <> old.id);
  update public.posts p
     set title = '', body = '', deleted_at = coalesce(p.deleted_at, now()), delete_kind = coalesce(p.delete_kind, 'author'),
         delete_note = null, hidden_note = null, up_count = 0
   where p.author_id = old.id
     and exists (select 1 from public.post_comments c where c.post_id = p.id and c.author_id <> old.id);
  delete from public.reports r
   using public.posts p
   where r.post_id = p.id and p.author_id = old.id
     and exists (select 1 from public.post_comments c where c.post_id = p.id and c.author_id <> old.id);
  delete from public.posts p
   where p.author_id = old.id
     and not exists (select 1 from public.post_comments c where c.post_id = p.id and c.author_id <> old.id);
  return old;
end;
$function$;

CREATE OR REPLACE FUNCTION public.influencer_daily()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  r record;
  back text;
  n_expired integer := 0;
  n_warned integer := 0;
  n_reset integer := 0;
  n_purged integer := 0;
  n_holds integer := 0;
  n_photo integer := 0;
  warn_days integer := coalesce(public.xp_rule('influencer_expiring_days'), 3);
  left_days integer;
begin
  -- 1) 만료: 기한이 지난 처리 전 신청
  for r in select id, user_id, created_at, expires_at from public.influencer_applications
            where status = 'pending' and expires_at <= now() order by id loop
    back := public.influencer_close(r.id, 'expired', null, false, false);
    if r.user_id is not null then
      insert into public.notifications (user_id, kind, message)
      values (r.user_id, 'influencer_expired',
              format('%s일 안에 확인이 끝나지 않아 신청이 만료됐습니다. 다시 신청할 수 있습니다.',
                     round(extract(epoch from (r.expires_at - r.created_at)) / 86400)::integer)
              || public.influencer_reverted_sentence(back));
    end if;
    n_expired := n_expired + 1;
  end loop;

  -- 2) 만료 전 알림: 남은 기간이 warn_days 이하, 아직 안 보낸 신청만 (한 신청에 한 번)
  for r in select id, user_id, kind, expires_at from public.influencer_applications
            where status = 'pending' and expiring_notified_at is null and user_id is not null
              and expires_at <= now() + make_interval(days => warn_days) for update loop
    left_days := greatest(ceil(extract(epoch from (r.expires_at - now())) / 86400)::integer, 1);
    insert into public.notifications (user_id, kind, message)
    values (r.user_id, 'influencer_expiring', case when r.kind = 'grandmaster'
      then format('신청이 %s일 뒤 만료됩니다. 아직 친구 요청을 보내지 않았다면 {운영자 닉네임}으로 보내 주세요.', left_days)
      else format('신청이 %s일 뒤 만료됩니다. 확인 메일에 아직 회신하지 않았다면 만료되기 전에 회신해 주세요.', left_days) end);
    update public.influencer_applications set expiring_notified_at = now() where id = r.id;
    n_warned := n_warned + 1;
  end loop;

  -- 3) 유예가 끝난 "닉네임 변경 예정" 회원 -> 임시 닉네임
  for r in select id from public.profiles where nickname_state = 'yielding' and nickname_reset_at <= now() for update loop
    perform public.system_set_nickname(r.id, public.influencer_temp_nickname(), null, null, 'reset');
    insert into public.notifications (user_id, kind, message)
    values (r.id, 'nickname_reset', '운영 원칙에 따라 닉네임이 임시 닉네임으로 바뀌었습니다. 새 닉네임을 정해 주세요.');
    n_reset := n_reset + 1;
  end loop;

  -- 4) 끝난 지 influencer_keep_days(365)일 지난 신청 정리 (처리 전/승인 중인 것은 남김)
  delete from public.influencer_applications
   where status not in ('pending', 'approved')
     and coalesce(revoked_at, ended_at) < now() - make_interval(days => coalesce(public.xp_rule('influencer_keep_days'), 365));
  get diagnostics n_purged = row_count;

  -- 5) (055) 기간이 지난 탈퇴 장인 닉네임 예약 정리
  delete from public.nickname_holds where hold_until <= now();
  get diagnostics n_holds = row_count;

  -- 6) (086) 장인 프로필 사진을 바꾼 시각: 하루 횟수(24시간)를 세는 데만 쓰므로 이틀 지난 줄 정리 (개인정보처리방침 「이틀 동안」)
  --    전에는 그 사람이 다음에 사진을 바꿀 때만 지워져(set_profile_photo) 안 바꾸면 계속 남았다.
  delete from public.profile_photo_changes where created_at < now() - interval '2 days';
  get diagnostics n_photo = row_count;

  return jsonb_build_object('expired', n_expired, 'expiring_notified', n_warned, 'nickname_reset', n_reset, 'purged', n_purged,
                            'nickname_holds_purged', n_holds, 'photo_changes_purged', n_photo);
end;
$function$;

CREATE OR REPLACE FUNCTION public.restriction_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  nj jsonb;
  oj jsonb;
  col text;
  changed boolean := false;
begin
  if (select auth.uid()) is null then
    return new;
  end if;
  -- (086) 장인 신청 취소(cancel_influencer_application)가 닉네임을 되돌리는 동안만 건너뛴다 - 약관 제7조의2: 제한 중에도 신청 취소는 할 수 있다.
  --   그 함수가 이 거래 안에서만(set_config 세 번째 인자 true) 켜고 끝나면 끈다. 이용자는 app.* 설정을 바꿀 수 없다.
  if coalesce(current_setting('app.restriction_bypass', true), '') = 'cancel_influencer_application' then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    nj := to_jsonb(new);
    oj := to_jsonb(old);
    if nj ? 'deleted_at' and nj ->> 'deleted_at' is not null then
      return new;
    end if;
    foreach col in array tg_argv loop
      if right(col, 1) = '?' then
        col := left(col, -1);
        if nj -> col is distinct from oj -> col and nj -> col <> 'null'::jsonb then
          changed := true;
        end if;
      elsif nj -> col is distinct from oj -> col then
        changed := true;
      end if;
    end loop;
    if not changed then
      return new;
    end if;
  end if;
  perform public.assert_can_write();
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.cancel_influencer_application(p_id bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  back text;
begin
  if me is null then
    raise exception '로그인해 주세요.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.influencer_applications where id = p_id and user_id = me) then
    raise exception '신청을 찾지 못했습니다.' using errcode = 'P0002';
  end if;
  -- (086) 활동 제한 중이어도 취소는 된다(허용 목록). 신청한 닉네임을 다른 회원이 쓰고 있어 닉네임을 되돌려야 할 때
  --   restriction_guard(profiles.nickname)에 걸리지 않도록 이 호출 동안만 건너뛰기를 켠다.
  perform set_config('app.restriction_bypass', 'cancel_influencer_application', true);
  back := public.influencer_close(p_id, 'cancelled', null, false, false);
  perform set_config('app.restriction_bypass', '', true);
  return back;
end;
$function$;

commit;
