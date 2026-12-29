-- =====================================================================
-- 089: 운영자 회원 활동 목록 + 알림 보완 (2026-12-29, SPEC 6-194 · 6-196)
--   1. admin_member_activity(회원 id, 종류, 건너뛸 수, 개수) - 새 읽기 함수. 운영자만(require_operator).
--      회원 정보의 「활동 글 / 댓글 / 상대법 / 빌드」 숫자를 누르면 펼쳐지는 목록. 대기·숨김·거절·삭제 포함, 최신순 20개씩.
--   2. 알림 새 종류 3개: post_voted(내 글 추천), build_voted(내 빌드 추천), member_followed(회원 팔로우).
--      같은 사람이 같은 대상에 한 번만 센다(새 표 reaction_notices) - 취소·다시 추천을 반복해도 다시 가지 않는다.
--      받는 사람의 안 읽은 같은 알림이 있으면 그 줄에 묶는다(「N명이 추천했습니다」). 본인·차단은 제외.
--      세 종류는 push_group에 넣지 않는다 = 휴대폰 알림(앱 밖) 없음. 알림함·빨간 점만.
--   3. 댓글·답글 알림(post_comment·doc_comment·comment_reply)을 묶지 않고 댓글 하나마다 하나씩 + 댓글 번호(notifications.comment_id).
--      notify_new_comment에 인자(댓글 번호)를 하나 더하고, 부르는 두 함수 create_comment·create_doc_comment는 그 줄만 바꾼다.
--      상대법 문서 댓글의 받는 사람: 처음 제안한 분(예전 그대로), 제안 기록이 없으면 상대법을 만든 분(counters.proposed_by).
--      위키 방식(create_matchup)으로 만든 상대법은 제안 기록이 없어 지금까지 문서 댓글 알림이 아무에게도 가지 않았다.
--
-- 바꾸지 않는 것: push_group·push_wanted·push_on_notification·push_targets·Edge Function(web-push), 알림 읽음 함수,
--   RLS(notifications 본인 읽기), 다른 알림 종류, 기존 알림 데이터(이미 묶인 「새 댓글 N개」 줄은 그대로), pg_cron.
-- 함수 수: 쓰기 107 / 첫 줄 검사 32 / 허용 목록 75 그대로(create_comment·create_doc_comment는 이름·인자 그대로), 읽기 74 → 75.
--
-- 실행 전 supabase/scripts/check_admin_activity_before.sql, 실행 뒤 check_admin_activity_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 운영 본문이 저장소와 달라도 멈춘다).
-- pg_cron 없음.
-- ⚠️ 웹은 089 전 DB에서도 동작한다: 회원 활동 목록만 「불러오지 못했습니다」로 보이고, 알림 화면은 comment_id가 없으면 예전처럼 #comments로 간다.
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 088 상태로 돌아간다.
--    지워지는 데이터: 추천·회원 팔로우 알림 전부와 센 기록(reaction_notices), 알림의 댓글 번호 칸.
--    089 뒤에 하나씩 만들어진 댓글 알림 줄은 그대로 남는다(종류가 같아 예전 화면에서도 보인다).
--    되돌린 뒤 check_admin_activity_before.sql 1번이 「3 / 3」이면 정상.
--     begin;
--     CREATE OR REPLACE FUNCTION public.notify_new_comment(p_kind text, p_target bigint, p_owner uuid, p_parent_author uuid, p_is_reply boolean)
--      RETURNS void
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       me uuid := (select auth.uid());
--       lq text := chr(12300);  -- 낫표 여는 것 (SQL Editor에 붙여도 깨지지 않게 코드 번호로)
--       rq text := chr(12301);
--       what text;      -- 낫표로 감싼 글 제목 (문서는 없음 - 화면이 매치업 이름을 붙인다)
--       n public.notifications%rowtype;
--       cnt integer;
--     begin
--       if p_kind = 'post' then
--         select lq || public.post_snippet(title) || rq into what from public.posts where id = p_target;
--       end if;
--
--       -- 답글 -> 부모 댓글 작성자 (061: 그분이 나를 차단했으면 알리지 않는다)
--       if p_is_reply and p_parent_author is not null and p_parent_author is distinct from me
--          and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_parent_author and ub.blocked_id = me) then
--         select * into n from public.notifications
--          where user_id = p_parent_author and kind = 'comment_reply' and read_at is null
--            and ((p_kind = 'post' and post_id = p_target)
--                 or (p_kind = 'doc' and counter_id = p_target and post_id is null and build_id is null))
--          order by created_at limit 1 for update;
--         if found then
--           if p_kind = 'post' then
--             select count(*) into cnt from public.post_comments r join public.post_comments pc on pc.id = r.parent_id
--              where r.post_id = p_target and pc.author_id = p_parent_author and r.author_id is distinct from p_parent_author
--                and r.status = 'visible' and r.deleted_at is null and r.created_at >= n.created_at
--                and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_parent_author and ub.blocked_id = r.author_id);
--           else
--             select count(*) into cnt from public.doc_comments r join public.doc_comments pc on pc.id = r.parent_id
--              where r.counter_id = p_target and pc.author_id = p_parent_author and r.author_id is distinct from p_parent_author
--                and r.status = 'visible' and r.deleted_at is null and r.created_at >= n.created_at
--                and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_parent_author and ub.blocked_id = r.author_id);
--           end if;
--           update public.notifications
--              set message = case when p_kind = 'doc' then format('상대법 문서에 쓴 내 댓글에 새 답글 %s개가 달렸습니다.', greatest(cnt, 2))
--                                 else format('%s에 쓴 내 댓글에 새 답글 %s개가 달렸습니다.', what, greatest(cnt, 2)) end
--            where id = n.id;
--         else
--           insert into public.notifications (user_id, kind, message, post_id, counter_id)
--           values (p_parent_author, 'comment_reply',
--                   case when p_kind = 'doc' then '상대법 문서에 쓴 내 댓글에 새 답글이 달렸습니다.'
--                        else format('%s에 쓴 내 댓글에 새 답글이 달렸습니다.', what) end,
--                   case when p_kind = 'post' then p_target end, case when p_kind = 'doc' then p_target end);
--         end if;
--       end if;
--
--       -- 글 주인, 문서는 상대법을 처음 제안한 분 (답글의 부모 작성자와 같은 사람이면 위 알림 하나로. 061: 그분이 나를 차단했으면 알리지 않는다)
--       if p_owner is null or p_owner = me or (p_is_reply and p_owner is not distinct from p_parent_author)
--          or exists (select 1 from public.user_blocks ub where ub.blocker_id = p_owner and ub.blocked_id = me) then
--         return;
--       end if;
--       if p_kind = 'post' then
--         select * into n from public.notifications
--          where user_id = p_owner and kind = 'post_comment' and post_id = p_target and read_at is null
--          order by created_at limit 1 for update;
--         if found then
--           select count(*) into cnt from public.post_comments r
--            where r.post_id = p_target and r.author_id is distinct from p_owner and r.status = 'visible' and r.deleted_at is null and r.created_at >= n.created_at
--              and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_owner and ub.blocked_id = r.author_id);
--           update public.notifications set message = format('내 글 %s에 새 댓글 %s개가 달렸습니다.', what, greatest(cnt, 2)) where id = n.id;
--         else
--           insert into public.notifications (user_id, kind, message, post_id)
--           values (p_owner, 'post_comment', format('내 글 %s에 새 댓글이 달렸습니다.', what), p_target);
--         end if;
--       else
--         select * into n from public.notifications
--          where user_id = p_owner and kind = 'doc_comment' and counter_id = p_target and read_at is null
--          order by created_at limit 1 for update;
--         if found then
--           select count(*) into cnt from public.doc_comments r
--            where r.counter_id = p_target and r.author_id is distinct from p_owner and r.status = 'visible' and r.deleted_at is null and r.created_at >= n.created_at
--              and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_owner and ub.blocked_id = r.author_id);
--           update public.notifications set message = format('내가 제안한 상대법 문서에 새 댓글 %s개가 달렸습니다.', greatest(cnt, 2)) where id = n.id;
--         else
--           insert into public.notifications (user_id, kind, message, counter_id)
--           values (p_owner, 'doc_comment', '내가 제안한 상대법 문서에 새 댓글이 달렸습니다.', p_target);
--         end if;
--       end if;
--     end;
--     $function$
--
--     ;
--     CREATE OR REPLACE FUNCTION public.create_comment(p_post bigint, p_body text, p_media text[] DEFAULT '{}'::text[], p_parent bigint DEFAULT NULL::bigint)
--      RETURNS bigint
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (제한 중이면 사유·풀리는 시각 문장)
--       me uuid := public.board_writer();
--       b text := public.board_text_or_empty(p_body, '댓글', 1000, cardinality(coalesce(p_media, '{}')) > 0);
--       p public.posts%rowtype;
--       par public.post_comments%rowtype;
--       new_id bigint;
--     begin
--       if public.is_guest(me) then
--         raise exception '비회원은 댓글을 달 수 없습니다. 구글·카카오를 연결하면 달 수 있습니다.' using errcode = '42501';
--       end if;
--       select * into p from public.posts where id = p_post;
--       if not found or p.status <> 'visible' then
--         raise exception '글을 찾지 못했습니다.' using errcode = 'P0002';
--       end if;
--       if p.deleted_at is not null then
--         raise exception '삭제된 글에는 댓글을 달 수 없습니다.' using errcode = '23514';
--       end if;
--       if p_parent is not null then
--         select * into par from public.post_comments where id = p_parent;
--         if not found or par.post_id <> p.id or par.deleted_at is not null or par.status <> 'visible' then
--           raise exception '답글을 달 댓글을 찾지 못했습니다. (지워졌거나 숨겨졌을 수 있습니다)' using errcode = 'P0002';
--         end if;
--         if par.parent_id is not null then
--           raise exception '답글에는 답글을 달 수 없습니다. (댓글은 2단계까지)' using errcode = '23514';
--         end if;
--       end if;
--       perform public.board_throttle(me, 'comment');
--       insert into public.post_comments (post_id, author_id, body, parent_id) values (p.id, me, b, p_parent) returning id into new_id;
--       perform public.media_set(null, new_id, me, p_media);
--       perform public.notify_new_comment('post', p.id, p.author_id, par.author_id, p_parent is not null);
--       return new_id;
--     end;
--     $function$
--
--     ;
--     CREATE OR REPLACE FUNCTION public.create_doc_comment(p_counter bigint, p_body text, p_parent bigint DEFAULT NULL::bigint)
--      RETURNS bigint
--      LANGUAGE plpgsql
--      SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (제한 중이면 사유·풀리는 시각 문장)
--       me uuid := public.board_writer();
--       b text := public.board_text(p_body, '댓글', 1000);
--       k public.counters%rowtype;
--       par public.doc_comments%rowtype;
--       new_id bigint;
--     begin
--       select * into k from public.counters where id = p_counter;
--       if not found or k.status <> 'approved' then
--         raise exception '댓글을 달 수 없는 문서입니다.' using errcode = 'P0002';
--       end if;
--       if p_parent is not null then
--         if public.is_guest(me) then
--           raise exception '비회원은 답글을 달 수 없습니다. 구글·카카오를 연결하면 달 수 있습니다.' using errcode = '42501';
--         end if;
--         select * into par from public.doc_comments where id = p_parent;
--         if not found or par.counter_id <> k.id or par.deleted_at is not null or par.status <> 'visible' then
--           raise exception '답글을 달 댓글을 찾지 못했습니다. (지워졌거나 숨겨졌을 수 있습니다)' using errcode = 'P0002';
--         end if;
--         if par.parent_id is not null then
--           raise exception '답글에는 답글을 달 수 없습니다. (댓글은 2단계까지)' using errcode = '23514';
--         end if;
--       end if;
--       perform public.board_throttle(me, 'comment');
--       insert into public.doc_comments (counter_id, author_id, body, parent_id) values (k.id, me, b, p_parent) returning id into new_id;
--       perform public.notify_new_comment('doc', k.id,
--         (select proposer_id from public.edit_proposals where id = public.origin_proposal_id(k.id)),
--         par.author_id, p_parent is not null);
--       return new_id;
--     end;
--     $function$
--
--     ;
--     revoke all on function public.notify_new_comment(text, bigint, uuid, uuid, boolean) from public, anon, authenticated;
--     drop function public.notify_new_comment(text, bigint, uuid, uuid, boolean, bigint);
--     drop trigger post_votes_notify on public.post_votes;
--     drop trigger build_votes_notify on public.build_votes;
--     drop trigger member_follows_notify on public.member_follows;
--     drop function public.post_votes_notify();
--     drop function public.build_votes_notify();
--     drop function public.member_follows_notify();
--     drop function public.notify_reaction(uuid, uuid, text, bigint, bigint);
--     drop table public.reaction_notices;
--     drop function public.admin_member_activity(uuid, text, integer, integer);
--     delete from public.notifications where kind in ('post_voted', 'build_voted', 'member_followed');
--     alter table public.notifications drop constraint notifications_kind_check;
--     alter table public.notifications add constraint notifications_kind_check check (kind in (
--       'revision_request', 'revision_cancelled', 'proposal_approved', 'proposal_rejected', 'build_approved',
--       'build_rejected', 'build_hidden', 'build_restored', 'level_up', 'level_down', 'title_earned', 'title_revoked',
--       'post_comment', 'post_hidden', 'post_restored', 'comment_hidden', 'comment_restored', 'doc_comment',
--       'doc_comment_hidden', 'doc_comment_restored', 'moderator_granted', 'moderator_revoked', 'inquiry_answered',
--       'proposal_submitted', 'build_submitted', 'inquiry_received', 'counter_restored', 'matchup_created',
--       'build_created', 'post_deleted', 'comment_deleted', 'doc_comment_deleted', 'post_created', 'error_reported',
--       'error_report_handled', 'report_received', 'influencer_applied', 'influencer_received', 'influencer_expiring',
--       'influencer_approved', 'influencer_rejected', 'influencer_expired', 'influencer_revoked',
--       'nickname_reset_soon', 'nickname_reset', 'link_removed', 'followed_build_created', 'notice_posted',
--       'new_followers', 'comment_reply', 'profile_photo_removed',
--       'build_edited',
--       'warning_received',
--       'member_page_opened'));
--     alter table public.notifications drop column comment_id;
--     commit;
-- =====================================================================
begin;

-- ---------------------------------------------------------------------
-- 0. 실행 전 확인: 088까지 실행했는지, 089를 이미 실행했는지, 바꿀 함수 3개의 본문이 저장소(088까지)와 같은지
-- ---------------------------------------------------------------------
do $chk$
declare
  r record;
begin
  if to_regprocedure('public.admin_member_activity(uuid, text, integer, integer)') is not null
     or to_regclass('public.reaction_notices') is not null then
    raise exception '089를 이미 실행했습니다 (admin_member_activity 또는 reaction_notices가 있음). 실행을 멈춥니다.';
  end if;
  if to_regprocedure('public.member_follows_to_influencer()') is null or to_regclass('public.member_follows') is null then
    raise exception '083(member_follows)을 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  for r in
    select f.sig, f.old_md5, md5(replace(p.prosrc, E'\r', '')) as now_md5
      from (values
        ('notify_new_comment(text, bigint, uuid, uuid, boolean)', 'ac2f72338a0adb6c5fb8126f5b4a0079'),
        ('create_comment(bigint, text, text[], bigint)', '158cb89dd19c6c8aa806ac64e52c23d4'),
        ('create_doc_comment(bigint, text, bigint)', '7573369a585c85508c587f2329229165')
      ) f(sig, old_md5)
      left join pg_proc p on p.oid = to_regprocedure('public.' || f.sig)
  loop
    if r.now_md5 is distinct from r.old_md5 then
      raise exception '운영 DB의 % 본문이 저장소와 다릅니다 (지문 %). 실행을 멈춥니다.', r.sig, coalesce(r.now_md5, '함수 없음');
    end if;
  end loop;
end $chk$;

-- ---------------------------------------------------------------------
-- 1. 운영자: 회원이 쓴 항목 목록 (회원 정보 > 「활동 글 N개 · 댓글 · 상대법 · 빌드」를 누르면 펼쳐지는 목록)
--    승인 대기·숨김·거절·삭제된 것까지 모두, 최신순, p_offset부터 p_limit개(최대 50) + 더 있는지.
--    운영자(role admin + operator_mode)만: require_operator (admin_member_detail과 같은 검사). 감독관·일반 회원·비로그인은 42501.
--    공개 프로필(개인 페이지) 여부와 상관없이 회원 id만 있으면 된다. 본문은 돌려주지 않고 댓글만 앞 80자.
-- ---------------------------------------------------------------------
create function public.admin_member_activity(p_user uuid, p_kind text, p_offset integer default 0, p_limit integer default 20)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  off integer := greatest(coalesce(p_offset, 0), 0);
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 50);
  got jsonb;
begin
  perform public.require_operator();
  if p_kind is null or p_kind not in ('posts', 'comments', 'matchups', 'builds') then
    raise exception '목록 종류를 다시 골라 주세요.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    raise exception '회원을 찾지 못했습니다.' using errcode = 'P0002';
  end if;

  if p_kind = 'posts' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb) into got from (
      select p.id, p.title, p.created_at, p.is_notice,
             case when p.deleted_at is not null then 'deleted' else p.status end as state
        from public.posts p
       where p.author_id = p_user
       order by p.created_at desc, p.id desc
       offset off limit lim + 1
    ) x;
  elsif p_kind = 'comments' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.kind, x.id desc), '[]'::jsonb) into got from (
      select * from (
        select 'post'::text as kind, c.id, c.created_at, left(c.body, 80) as excerpt,
               case when c.deleted_at is not null then 'deleted' else c.status end as state,
               c.post_id, p.title as post_title,
               case when p.deleted_at is not null then 'deleted' else p.status end as parent_state,
               null::text as target_champion, null::text as counter_champion
          from public.post_comments c join public.posts p on p.id = c.post_id
         where c.author_id = p_user
        union all
        select 'doc', d.id, d.created_at, left(d.body, 80),
               case when d.deleted_at is not null then 'deleted' else d.status end,
               null::bigint, null::text, k.status, k.target_champion, k.counter_champion
          from public.doc_comments d join public.counters k on k.id = d.counter_id
         where d.author_id = p_user
      ) u
      order by u.created_at desc, u.kind, u.id desc
      offset off limit lim + 1
    ) x;
  elsif p_kind = 'matchups' then
    -- 지운 상대법(counter_deletions)은 쓴 날이 남지 않아 지운 날로 줄을 세운다
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb) into got from (
      select * from (
        select k.id, k.target_champion, k.counter_champion, k.created_at, k.status as state
          from public.counters k where k.proposed_by = p_user
        union all
        select d.counter_id, d.target_champion, d.counter_champion, d.deleted_at, 'deleted'
          from public.counter_deletions d where d.proposer_id = p_user
      ) u
      order by u.created_at desc, u.id desc
      offset off limit lim + 1
    ) x;
  else
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id desc), '[]'::jsonb) into got from (
      select b.id, b.seq, b.name, b.created_at, b.status as state,
             k.target_champion, k.counter_champion, k.status as parent_state
        from public.builds b join public.counters k on k.id = b.counter_id
       where b.author_id = p_user
       order by b.created_at desc, b.id desc
       offset off limit lim + 1
    ) x;
  end if;

  return jsonb_build_object(
    'rows', coalesce((select jsonb_agg(e order by i) from jsonb_array_elements(got) with ordinality t(e, i) where i <= lim), '[]'::jsonb),
    'more', jsonb_array_length(got) > lim);
end;
$$;
revoke all on function public.admin_member_activity(uuid, text, integer, integer) from public, anon;
grant execute on function public.admin_member_activity(uuid, text, integer, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 2. 알림: 댓글 위치(comment_id) 칸 + 새 종류 3개 (추천 2 + 회원 팔로우 1)
--    comment_id: post_comment·doc_comment·comment_reply 알림의 그 댓글 번호 (글 댓글이면 post_comments, 문서 댓글이면 doc_comments).
--      참조(FK)는 두지 않는다 - 두 표를 가리키고, 글·상대법이 지워지면 post_id·counter_id 참조로 알림이 함께 지워진다.
--    post_voted   : 내 글을 누가 추천함 (묶음 「N명이 추천했습니다」)
--    build_voted  : 내 빌드를 누가 추천함 (비추천은 알리지 않는다)
--    member_followed: 개인 페이지가 열린 회원을 누가 팔로우함 (장인 팔로우는 예전대로 하루 묶음 new_followers)
--    세 종류 모두 push_group에 넣지 않는다 = 휴대폰 알림 없음(알림함·빨간 점만). push_group·push_wanted·Edge Function 그대로.
-- ---------------------------------------------------------------------
alter table public.notifications add column comment_id bigint;
comment on column public.notifications.comment_id is '089: 댓글 알림이 가리키는 댓글 번호 (화면이 #comment-번호로 그 자리에 데려간다). 참조 없음';

alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'revision_request', 'revision_cancelled', 'proposal_approved', 'proposal_rejected', 'build_approved',
  'build_rejected', 'build_hidden', 'build_restored', 'level_up', 'level_down', 'title_earned', 'title_revoked',
  'post_comment', 'post_hidden', 'post_restored', 'comment_hidden', 'comment_restored', 'doc_comment',
  'doc_comment_hidden', 'doc_comment_restored', 'moderator_granted', 'moderator_revoked', 'inquiry_answered',
  'proposal_submitted', 'build_submitted', 'inquiry_received', 'counter_restored', 'matchup_created',
  'build_created', 'post_deleted', 'comment_deleted', 'doc_comment_deleted', 'post_created', 'error_reported',
  'error_report_handled', 'report_received', 'influencer_applied', 'influencer_received', 'influencer_expiring',
  'influencer_approved', 'influencer_rejected', 'influencer_expired', 'influencer_revoked',
  'nickname_reset_soon', 'nickname_reset', 'link_removed', 'followed_build_created', 'notice_posted',
  'new_followers', 'comment_reply', 'profile_photo_removed',
  'build_edited',
  'warning_received',
  'member_page_opened',
  'post_voted', 'build_voted', 'member_followed'));

-- ---------------------------------------------------------------------
-- 3. 추천·팔로우 알림 - 한 사람이 한 대상에 평생 한 번만 센다 (취소·다시 추천을 반복해도 알림이 다시 가지 않음)
-- ---------------------------------------------------------------------
create table public.reaction_notices (
  kind        text not null check (kind in ('post_voted', 'build_voted', 'member_followed')),
  target      text not null,  -- 글 번호 / 빌드 번호 / 팔로우 받은 회원 id (글자로)
  actor_id    uuid not null references public.profiles (id) on delete cascade,
  noticed_at  timestamptz not null default now(),
  primary key (kind, target, actor_id)
);
comment on table public.reaction_notices is '089: 추천·회원 팔로우 알림을 한 번 보낸 (종류, 대상, 누른 사람). 줄이 있으면 다시 알리지 않는다. DB 함수만 쓴다';
revoke all on public.reaction_notices from public, anon, authenticated;
alter table public.reaction_notices enable row level security;

-- 내부 함수(실행 권한 없음): 처음 누른 사람이면 받는 사람의 안 읽은 같은 알림 하나에 묶고(N명), 없으면 새로 만든다.
-- 본인 행동·받는 사람이 누른 사람을 차단한 경우는 알리지 않는다(댓글 알림과 같음).
create function public.notify_reaction(p_owner uuid, p_actor uuid, p_kind text, p_post bigint, p_build bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  lq text := chr(12300);
  rq text := chr(12301);
  tkey text := coalesce(p_post::text, p_build::text, p_owner::text);
  n public.notifications%rowtype;
  cnt integer := 1;
  msg text;
begin
  if p_owner is null or p_actor is null or p_owner = p_actor then
    return;
  end if;
  insert into public.reaction_notices (kind, target, actor_id) values (p_kind, tkey, p_actor)
  on conflict (kind, target, actor_id) do nothing;
  if not found then
    return;  -- 이미 한 번 알린 사람
  end if;
  if exists (select 1 from public.user_blocks ub where ub.blocker_id = p_owner and ub.blocked_id = p_actor) then
    return;
  end if;
  select * into n from public.notifications
   where user_id = p_owner and kind = p_kind and read_at is null
     and post_id is not distinct from p_post and build_id is not distinct from p_build
   order by created_at limit 1 for update;
  if found then
    select count(*) into cnt from public.reaction_notices r
     where r.kind = p_kind and r.target = tkey and r.noticed_at >= n.created_at
       and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_owner and ub.blocked_id = r.actor_id);
    cnt := greatest(cnt, 1);
  end if;
  msg := case p_kind
    when 'post_voted' then format('내 글 %s에 %s명이 추천했습니다.',
                                  lq || coalesce((select public.post_snippet(title) from public.posts where id = p_post), '') || rq, cnt)
    when 'build_voted' then format('내 빌드에 %s명이 추천했습니다.', cnt)
    else format('새 팔로워 %s명이 생겼습니다.', cnt)
  end;
  if n.id is not null then
    update public.notifications set message = msg where id = n.id;
  else
    insert into public.notifications (user_id, kind, message, post_id, build_id) values (p_owner, p_kind, msg, p_post, p_build);
  end if;
end;
$$;
revoke all on function public.notify_reaction(uuid, uuid, text, bigint, bigint) from public, anon, authenticated;

-- 트리거: 알림이 실패해도 추천·팔로우는 그대로 된다 (067 빌드 수정 알림과 같은 방식)
create function public.post_votes_notify()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    perform public.notify_reaction((select author_id from public.posts where id = new.post_id), new.user_id, 'post_voted', new.post_id, null);
  exception when others then
    raise warning '추천 알림을 만들지 못했습니다: %', sqlerrm;
  end;
  return null;
end;
$$;
create trigger post_votes_notify after insert on public.post_votes
  for each row execute function public.post_votes_notify();

create function public.build_votes_notify()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- 추천(1)이 새로 생겼을 때만 (비추천 → 추천으로 바꿈 포함). 비추천·취소·탈퇴로 user_id만 비워짐은 알리지 않는다
  if new.value <> 1 or new.user_id is null or (tg_op = 'UPDATE' and old.value = 1) then
    return null;
  end if;
  begin
    perform public.notify_reaction((select author_id from public.builds where id = new.build_id), new.user_id, 'build_voted', null, new.build_id);
  exception when others then
    raise warning '추천 알림을 만들지 못했습니다: %', sqlerrm;
  end;
  return null;
end;
$$;
create trigger build_votes_notify after insert or update of value on public.build_votes
  for each row execute function public.build_votes_notify();

create function public.member_follows_notify()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  begin
    perform public.notify_reaction(new.member_id, new.follower_id, 'member_followed', null, null);
  exception when others then
    raise warning '팔로우 알림을 만들지 못했습니다: %', sqlerrm;
  end;
  return null;
end;
$$;
create trigger member_follows_notify after insert on public.member_follows
  for each row execute function public.member_follows_notify();

revoke all on function public.post_votes_notify() from public, anon, authenticated;
revoke all on function public.build_votes_notify() from public, anon, authenticated;
revoke all on function public.member_follows_notify() from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. 댓글 알림: 묶지 않고 댓글 하나마다 알림 하나 + 그 댓글 번호(comment_id)
--    받는 사람·제외 규칙은 예전 그대로: 답글 → 부모 댓글 작성자, 글 → 글쓴이, 문서 → 상대법을 처음 제안한 분(없으면 만든 분 - 089).
--    본인 행동, 받는 사람이 쓴 사람을 차단한 경우, 답글의 부모 작성자 = 글쓴이(알림 하나로) 는 보내지 않는다.
--    이미 묶여 있는 예전 알림(「새 댓글 N개」)은 그대로 둔다.
-- ---------------------------------------------------------------------
create function public.notify_new_comment(p_kind text, p_target bigint, p_owner uuid, p_parent_author uuid, p_is_reply boolean, p_comment bigint)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  lq text := chr(12300);
  rq text := chr(12301);
  what text;
begin
  if p_kind = 'post' then
    select lq || public.post_snippet(title) || rq into what from public.posts where id = p_target;
  end if;

  if p_is_reply and p_parent_author is not null and p_parent_author is distinct from me
     and not exists (select 1 from public.user_blocks ub where ub.blocker_id = p_parent_author and ub.blocked_id = me) then
    insert into public.notifications (user_id, kind, message, post_id, counter_id, comment_id)
    values (p_parent_author, 'comment_reply',
            case when p_kind = 'doc' then '상대법 문서에 쓴 내 댓글에 새 답글이 달렸습니다.'
                 else format('%s에 쓴 내 댓글에 새 답글이 달렸습니다.', what) end,
            case when p_kind = 'post' then p_target end, case when p_kind = 'doc' then p_target end, p_comment);
  end if;

  if p_owner is null or p_owner = me or (p_is_reply and p_owner is not distinct from p_parent_author)
     or exists (select 1 from public.user_blocks ub where ub.blocker_id = p_owner and ub.blocked_id = me) then
    return;
  end if;
  if p_kind = 'post' then
    insert into public.notifications (user_id, kind, message, post_id, comment_id)
    values (p_owner, 'post_comment', format('내 글 %s에 새 댓글이 달렸습니다.', what), p_target, p_comment);
  else
    insert into public.notifications (user_id, kind, message, counter_id, comment_id)
    values (p_owner, 'doc_comment', '내가 제안한 상대법 문서에 새 댓글이 달렸습니다.', p_target, p_comment);
  end if;
end;
$$;
revoke all on function public.notify_new_comment(text, bigint, uuid, uuid, boolean, bigint) from public, anon, authenticated;

-- 댓글 쓰기 두 함수: 마지막 알림 줄에 새 댓글 번호(new_id)만 더한다 (나머지 본문은 068 그대로)
create or replace function public.create_comment(p_post bigint, p_body text, p_media text[] DEFAULT '{}'::text[], p_parent bigint DEFAULT NULL::bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (제한 중이면 사유·풀리는 시각 문장)
  me uuid := public.board_writer();
  b text := public.board_text_or_empty(p_body, '댓글', 1000, cardinality(coalesce(p_media, '{}')) > 0);
  p public.posts%rowtype;
  par public.post_comments%rowtype;
  new_id bigint;
begin
  if public.is_guest(me) then
    raise exception '비회원은 댓글을 달 수 없습니다. 구글·카카오를 연결하면 달 수 있습니다.' using errcode = '42501';
  end if;
  select * into p from public.posts where id = p_post;
  if not found or p.status <> 'visible' then
    raise exception '글을 찾지 못했습니다.' using errcode = 'P0002';
  end if;
  if p.deleted_at is not null then
    raise exception '삭제된 글에는 댓글을 달 수 없습니다.' using errcode = '23514';
  end if;
  if p_parent is not null then
    select * into par from public.post_comments where id = p_parent;
    if not found or par.post_id <> p.id or par.deleted_at is not null or par.status <> 'visible' then
      raise exception '답글을 달 댓글을 찾지 못했습니다. (지워졌거나 숨겨졌을 수 있습니다)' using errcode = 'P0002';
    end if;
    if par.parent_id is not null then
      raise exception '답글에는 답글을 달 수 없습니다. (댓글은 2단계까지)' using errcode = '23514';
    end if;
  end if;
  perform public.board_throttle(me, 'comment');
  insert into public.post_comments (post_id, author_id, body, parent_id) values (p.id, me, b, p_parent) returning id into new_id;
  perform public.media_set(null, new_id, me, p_media);
  perform public.notify_new_comment('post', p.id, p.author_id, par.author_id, p_parent is not null, new_id);
  return new_id;
end;
$function$;

create or replace function public.create_doc_comment(p_counter bigint, p_body text, p_parent bigint DEFAULT NULL::bigint)
 returns bigint
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (제한 중이면 사유·풀리는 시각 문장)
  me uuid := public.board_writer();
  b text := public.board_text(p_body, '댓글', 1000);
  k public.counters%rowtype;
  par public.doc_comments%rowtype;
  new_id bigint;
begin
  select * into k from public.counters where id = p_counter;
  if not found or k.status <> 'approved' then
    raise exception '댓글을 달 수 없는 문서입니다.' using errcode = 'P0002';
  end if;
  if p_parent is not null then
    if public.is_guest(me) then
      raise exception '비회원은 답글을 달 수 없습니다. 구글·카카오를 연결하면 달 수 있습니다.' using errcode = '42501';
    end if;
    select * into par from public.doc_comments where id = p_parent;
    if not found or par.counter_id <> k.id or par.deleted_at is not null or par.status <> 'visible' then
      raise exception '답글을 달 댓글을 찾지 못했습니다. (지워졌거나 숨겨졌을 수 있습니다)' using errcode = 'P0002';
    end if;
    if par.parent_id is not null then
      raise exception '답글에는 답글을 달 수 없습니다. (댓글은 2단계까지)' using errcode = '23514';
    end if;
  end if;
  perform public.board_throttle(me, 'comment');
  insert into public.doc_comments (counter_id, author_id, body, parent_id) values (k.id, me, b, p_parent) returning id into new_id;
  -- 089: 받는 사람 = 상대법을 처음 제안한 분, 제안 기록이 없으면(위키 방식 create_matchup으로 바로 만든 상대법) 만든 분(counters.proposed_by)
  perform public.notify_new_comment('doc', k.id,
    coalesce((select proposer_id from public.edit_proposals where id = public.origin_proposal_id(k.id)), k.proposed_by),
    par.author_id, p_parent is not null, new_id);
  return new_id;
end;
$function$;

drop function public.notify_new_comment(text, bigint, uuid, uuid, boolean);

commit;
