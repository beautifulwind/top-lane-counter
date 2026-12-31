-- =====================================================================
-- 092: 상대법 요청 (2026-12-30, 1.6 패치 「상대법 요청」 1단계: SQL 초안 — 운영 DB 미적용). 설계 docs/build-requests-v1.md · 쉬운 설명 docs/build-requests-092.md
--   빌드가 없는 상대법(상대법 페이지가 아직 없어도 됨)을 로그인 회원이 「다른 고수에게 요청하기」로 요청하고,
--   같은 챔피언 쌍의 요청은 하나로 합쳐 「N명이 기다려요」로 센다. 첫 공개 빌드가 올라오면 자동 완료 + 요청한 모든 분께 알림,
--   그 빌드 작성자에게 경험치(자기 요청 해결 제외, 하루 상한).
--
-- 새로 생기는 것: 표 3개 build_requests · build_request_members · build_request_reports (RLS 켬, 요청한 사람·신고 표는 직접 읽기 없음),
--   회원 함수 3개 request_build · cancel_build_request · report_build_request, 운영자 함수 3개 hide_/restore_/delete_build_request,
--   읽기 함수 3개 build_requests_page · build_request_for · admin_build_requests, 내부 함수 4개, 트리거 3개
--   (builds 공개 → 완료, counters 다시 공개 → 완료, 요청한 사람 0명 → 요청 지움),
--   notifications.request_id 칸 + 알림 종류 request_solved(휴대폰 알림 묶음 requests) · request_joined(휴대폰 알림 없음),
--   push_settings.requests 칸(기본 켜짐), xp_rules 3줄(request_solve 20 · request_solve_daily_cap 60 · request_report_fold 3),
--   운영 처리 기록 종류 build_request.
-- 바꾸는 기존 함수 4개 (줄을 더하기만, 다른 결과는 그대로): push_group(줄 1) · push_wanted(줄 2) · xp_should_have(union 1개) · xp_reason(elsif 1개).
-- 바꾸지 않는 것: 빌드·상대법 만들기 함수(create_build·create_matchup·wiki_insert_build), 신뢰도 평가·정렬(090·091), 추천 표, 칭호 계산(sync_rewards),
--   push_on_notification·push_targets·Edge Function, 기존 알림 종류의 동작, 기존 표의 데이터, pg_cron(없음).
-- 함수 수: 쓰기 108 → 114 / 첫 줄 검사 33 → 35 / 허용 목록 75 → 79 · 읽기 75 → 78.
-- 옛 앱(1.5.x): 새 함수를 부르지 않으므로 화면은 그대로. 새 알림 두 종류는 옛 알림 화면에서 문장만 보이고 누를 곳이 없다(모르는 종류 처리).
--   요청 완료 휴대폰 알림은 Edge Function을 다시 배포하기 전에는 제목 「탑신병자」 · 누르면 알림 목록(074 때와 같음).
--
-- 실행 전 supabase/scripts/check_request_before.sql, 실행 뒤 check_request_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 091이 없거나 바꿀 함수 4개의 운영 본문이 저장소와 달라도 멈춘다).
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "--     "는 빼고). 091 상태로 돌아간다.
--    지워지는 데이터: 상대법 요청·요청한 사람·요청 신고 전부, 요청 알림 두 종류 전부, 알림 설정의 「요청」 칸(끈 기록), 요청 운영 처리 기록.
--    요청 해결로 받은 경험치는 (3)에서 회수된다(레벨 알림 없이). 빌드·상대법·다른 알림·경험치는 그대로.
--    되돌린 뒤 check_request_before.sql 1번~3번이 「1 · 4 / 4 · 0」이면 정상.
--     begin;
--     -- (1) 새 트리거·함수 (트리거가 먼저)
--     drop trigger if exists builds_request_solve on public.builds;
--     drop trigger if exists counters_request_solve on public.counters;
--     drop trigger if exists build_request_members_cleanup on public.build_request_members;
--     drop function if exists public.request_build(text, text);
--     drop function if exists public.cancel_build_request(bigint);
--     drop function if exists public.report_build_request(bigint, text, text);
--     drop function if exists public.hide_build_request(bigint, text);
--     drop function if exists public.restore_build_request(bigint);
--     drop function if exists public.delete_build_request(bigint, text);
--     drop function if exists public.build_requests_page(integer, integer, text);
--     drop function if exists public.build_request_for(text, text);
--     drop function if exists public.admin_build_requests(text, integer, integer);
--     drop function if exists public.build_requests_on_build();
--     drop function if exists public.build_requests_on_counter();
--     drop function if exists public.build_request_members_cleanup();
--     drop function if exists public.build_request_solve(text, text, bigint);
--     drop function if exists public.build_request_notify_join(bigint, uuid);
--     drop function if exists public.build_request_lock(text, text);
--     drop function if exists public.build_request_public_builds(text, text);
--     delete from public.restriction_exemptions where kind = 'function'
--        and name in ('cancel_build_request(bigint)', 'hide_build_request(bigint, text)', 'restore_build_request(bigint)', 'delete_build_request(bigint, text)');
--     -- (2) 바꾼 함수 4개를 091 상태 본문으로 (push_wanted는 requests 칸을 지우기 전에)
--     CREATE OR REPLACE FUNCTION public.push_group(p_kind text)
--      RETURNS text
--      LANGUAGE sql
--      IMMUTABLE
--      SET search_path TO ''
--     AS $function$
--       select case
--         when p_kind in ('proposal_submitted', 'build_submitted', 'inquiry_received', 'matchup_created', 'build_created', 'post_created',
--                         'error_reported', 'report_received', 'influencer_applied') then 'staff_new'
--         when p_kind in ('proposal_approved', 'proposal_rejected', 'build_approved', 'build_rejected',
--                         'revision_request', 'counter_restored', 'build_restored',
--                         'influencer_received', 'influencer_expiring', 'influencer_approved', 'influencer_rejected',
--                         'influencer_expired', 'influencer_revoked', 'nickname_reset_soon', 'nickname_reset', 'link_removed',
--                         'profile_photo_removed',
--                         'warning_received') then 'my_results'  -- 062: 링크 삭제와 같은 묶음, 069: 운영자 경고도
--         when p_kind in ('followed_build_created') then 'follow_builds'
--         when p_kind in ('notice_posted') then 'notice'
--         when p_kind in ('new_followers') then 'new_followers'
--         when p_kind in ('build_edited') then 'build_edits'  -- 067 빌드 수정 알림
--         when p_kind in ('post_comment', 'doc_comment', 'comment_reply') then 'comments'  -- 074 댓글·답글
--         when p_kind in ('member_page_opened') then 'notice'  -- 083 개인 페이지 열림 (알림 설정 「공지」)
--       end;
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.push_wanted(p_user uuid, p_kind text)
--      RETURNS boolean
--      LANGUAGE sql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--       select case public.push_group(p_kind)
--         when 'staff_new' then
--           exists (select 1 from public.profiles p
--                    where p.id = p_user and (p.role = 'moderator' or (p.role = 'admin' and p.operator_mode)))
--           and coalesce((select s.staff_new from public.push_settings s where s.user_id = p_user), true)
--         when 'my_results' then
--           coalesce((select s.my_results from public.push_settings s where s.user_id = p_user), true)
--         when 'follow_builds' then
--           coalesce((select s.follow_builds from public.push_settings s where s.user_id = p_user), true)
--         when 'notice' then
--           coalesce((select s.notice from public.push_settings s where s.user_id = p_user), true)
--         when 'new_followers' then
--           coalesce((select s.new_followers from public.push_settings s where s.user_id = p_user), false)  -- 설정 줄이 없으면 꺼짐
--         when 'build_edits' then
--           coalesce((select s.build_edits from public.push_settings s where s.user_id = p_user), true)  -- 067
--         when 'comments' then
--           coalesce((select s.comments from public.push_settings s where s.user_id = p_user), true)  -- 074 댓글·답글
--         else false
--       end
--       and (exists (select 1 from public.push_subscriptions where user_id = p_user)
--            or exists (select 1 from public.device_push_tokens where user_id = p_user));  -- 073: 웹 구독 또는 앱 기기 토큰
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.xp_should_have(p_user uuid)
--      RETURNS TABLE(source_key text, kind text, ref_id text, amount integer, at timestamp with time zone, target_champion text, counter_champion text)
--      LANGUAGE sql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--       -- 새 상대법(예전 승인 제안): 승인 + 상대법 공개 중 (숨기면 0, 다시 공개·재승인하면 같은 키로 돌아온다)
--       select 'proposal:' || p.id, 'new_counter', p.id::text, public.xp_rule('new_counter'), p.reviewed_at, p.target_champion, p.counter_champion
--       from public.edit_proposals p join public.counters c on c.id = p.counter_id
--       where p.proposer_id = p_user and p.type = 'new_counter' and p.status = 'approved' and c.status = 'approved'
--       union all
--       -- 문서 수정(예전 승인 제안): 승인 + 상대법이 있음 (숨김은 회수하지 않고 완전 삭제만)
--       select 'proposal:' || p.id, 'doc_edit', p.id::text, public.xp_rule('doc_edit'), p.reviewed_at, p.target_champion, p.counter_champion
--       from public.edit_proposals p join public.counters c on c.id = p.counter_id
--       where p.proposer_id = p_user and p.type = 'doc_edit' and p.status = 'approved'
--       union all
--       -- 빌드(예전 승인): 공개 중, 새 상대법의 첫 빌드는 상대법 +100에 포함
--       select 'build:' || b.id, 'build', b.id::text, public.xp_rule('build'), b.reviewed_at, c.target_champion, c.counter_champion
--       from public.builds b join public.counters c on c.id = b.counter_id
--       where b.author_id = p_user and b.status = 'approved' and b.proposal_id is null and not b.wiki
--       union all
--       -- 위키 등록(038): 새 상대법 +100(공개 중, 첫 빌드 포함) · 새 빌드 +30(공개 중, 첫 빌드 제외)
--       --   그날(한국 시간) 먼저 등록한 순서대로 합계 create_daily_cap까지 — 하나가 숨겨지면 다음 것이 들어온다
--       select w.source_key, w.kind, w.ref_id, w.amount, w.at, w.target_champion, w.counter_champion
--       from (
--         select k.*, sum(k.amount) over (
--           partition by (k.at at time zone 'Asia/Seoul')::date order by k.at, k.source_key) as run
--         from (
--           select 'matchup:' || c.id as source_key, 'new_matchup' as kind, c.id::text as ref_id, public.xp_rule('new_counter') as amount,
--                  c.created_at as at, c.target_champion, c.counter_champion
--           from public.counters c
--           where c.proposed_by = p_user and c.wiki and c.status = 'approved'
--           union all
--           select 'build:' || b.id, 'build', b.id::text, public.xp_rule('build'), b.created_at, c.target_champion, c.counter_champion
--           from public.builds b join public.counters c on c.id = b.counter_id
--           where b.author_id = p_user and b.wiki and b.status = 'approved' and b.id is distinct from c.first_build_id
--         ) k
--       ) w
--       where w.run <= coalesce(public.xp_rule('create_daily_cap'), 200)
--       union all
--       -- 추천: 처음 누른 추천만, 받은 사람 기준 하루(한국 시간) 상한 — 상한은 지워진 빌드의 추천까지 넣고 센다
--       select 'vote:' || v.id, 'vote', v.build_id::text, public.xp_rule('vote'), v.created_at, c.target_champion, c.counter_champion
--       from (
--         select l.*, row_number() over (
--           partition by (l.created_at at time zone 'Asia/Seoul')::date order by l.created_at, l.id) as rn
--         from public.build_vote_log l
--         where l.author_id = p_user and l.first_up
--       ) v
--       join public.builds b on b.id = v.build_id
--       join public.counters c on c.id = b.counter_id
--       where v.rn <= public.xp_rule('vote_daily_cap') / greatest(public.xp_rule('vote'), 1)
--       union all
--       -- 게시판 글: 보이는 글(숨김·삭제 아님)을 그날(한국 시간) 먼저 쓴 순서대로 상한까지
--       select 'post:' || p.id, 'post', p.id::text, public.xp_rule('post'), p.created_at, null::text, null::text
--       from (
--         select p.id, p.created_at, row_number() over (
--           partition by (p.created_at at time zone 'Asia/Seoul')::date order by p.created_at, p.id) as rn
--         from public.posts p
--         where p.author_id = p_user and p.status = 'visible' and p.deleted_at is null
--       ) p
--       where p.rn <= public.xp_rule('post_daily_cap') / greatest(public.xp_rule('post'), 1)
--       union all
--       -- 댓글: 게시판 댓글 + 문서 댓글(숨김·삭제 아님)을 합쳐 그날 먼저 쓴 순서대로 상한까지
--       select x.source_key, x.kind, x.ref_id, public.xp_rule('comment'), x.created_at, x.target_champion, x.counter_champion
--       from (
--         select y.*, row_number() over (
--           partition by (y.created_at at time zone 'Asia/Seoul')::date order by y.created_at, y.kind, y.id) as rn
--         from (
--           select 'comment:' || c.id as source_key, 'comment' as kind, c.id::text as ref_id, c.id, c.created_at,
--                  null::text as target_champion, null::text as counter_champion
--           from public.post_comments c
--           where c.author_id = p_user and c.status = 'visible' and c.deleted_at is null
--           union all
--           select 'doc_comment:' || d.id, 'doc_comment', d.counter_id || ':' || d.id, d.id, d.created_at, k.target_champion, k.counter_champion
--           from public.doc_comments d join public.counters k on k.id = d.counter_id
--           where d.author_id = p_user and d.status = 'visible' and d.deleted_at is null
--         ) y
--       ) x
--       where x.rn <= public.xp_rule('comment_daily_cap') / greatest(public.xp_rule('comment'), 1);
--     $function$
--     ;
--     CREATE OR REPLACE FUNCTION public.xp_reason(p_kind text, p_ref text, p_want integer, p_have integer, p_seen boolean)
--      RETURNS text
--      LANGUAGE plpgsql
--      STABLE SECURITY DEFINER
--      SET search_path TO ''
--     AS $function$
--     declare
--       st text;
--       cst text;
--       del timestamptz;
--     begin
--       if p_want > 0 and p_have > 0 then
--         return '규칙 변경';
--       end if;
--       if p_want > 0 then
--         return case when p_seen then '다시 공개·승인' else null end;
--       end if;
--       -- 회수
--       if p_kind in ('new_counter', 'doc_edit') then
--         select p.status, c.status into st, cst
--         from public.edit_proposals p left join public.counters c on c.id = p.counter_id where p.id = p_ref::bigint;
--         if not found or cst is null then return '상대법 삭제'; end if;
--         if st = 'revoked' or cst = 'hidden' then return '상대법 숨김 (승인 취소)'; end if;
--         return '승인 취소';
--       elsif p_kind = 'new_matchup' then  -- 038
--         select status into cst from public.counters where id = p_ref::bigint;
--         if not found then return '상대법 삭제'; end if;
--         if cst = 'hidden' then return '상대법 숨김'; end if;
--         return '규칙 변경';
--       elsif p_kind = 'build' then
--         select status into st from public.builds where id = p_ref::bigint;
--         if not found then return '상대법 삭제'; end if;
--         if st = 'hidden' then return '빌드 숨김'; end if;
--         return '승인 취소';
--       elsif p_kind = 'vote' then
--         if not exists (select 1 from public.builds where id = p_ref::bigint) then return '빌드 삭제 (상대법 삭제)'; end if;
--         return '규칙 변경';
--       elsif p_kind = 'post' then
--         select status, deleted_at into st, del from public.posts where id = p_ref::bigint;
--         if not found or del is not null then return '글 삭제'; end if;
--         if st = 'hidden' then return '글 숨김'; end if;
--         return '규칙 변경';
--       elsif p_kind = 'comment' then
--         select status, deleted_at into st, del from public.post_comments where id = p_ref::bigint;
--         if not found or del is not null then return '댓글 삭제'; end if;
--         if st = 'hidden' then return '댓글 숨김'; end if;
--         return '규칙 변경';
--       elsif p_kind = 'doc_comment' then
--         if not exists (select 1 from public.counters where id = split_part(p_ref, ':', 1)::bigint) then return '상대법 삭제'; end if;
--         select status, deleted_at into st, del from public.doc_comments where id = split_part(p_ref, ':', 2)::bigint;
--         if not found or del is not null then return '댓글 삭제'; end if;
--         if st = 'hidden' then return '댓글 숨김'; end if;
--         return '규칙 변경';
--       end if;
--       return null;
--     end;
--     $function$
--     ;
--     -- (3) 요청 해결 경험치를 받은 분들의 경험치를 다시 계산 (조용히: 레벨 알림 없음) — 표를 지우기 전에
--     select public.sync_rewards(u.user_id, true) from (select distinct e.user_id from public.xp_events e where e.type = 'request_solved') u;
--     -- (4) 알림·설정·기록 칸
--     delete from public.notifications where kind in ('request_solved', 'request_joined');
--     alter table public.notifications drop constraint notifications_kind_check;
--     alter table public.notifications add constraint notifications_kind_check CHECK ((kind = ANY (ARRAY['revision_request'::text, 'revision_cancelled'::text, 'proposal_approved'::text, 'proposal_rejected'::text, 'build_approved'::text, 'build_rejected'::text, 'build_hidden'::text, 'build_restored'::text, 'level_up'::text, 'level_down'::text, 'title_earned'::text, 'title_revoked'::text, 'post_comment'::text, 'post_hidden'::text, 'post_restored'::text, 'comment_hidden'::text, 'comment_restored'::text, 'doc_comment'::text, 'doc_comment_hidden'::text, 'doc_comment_restored'::text, 'moderator_granted'::text, 'moderator_revoked'::text, 'inquiry_answered'::text, 'proposal_submitted'::text, 'build_submitted'::text, 'inquiry_received'::text, 'counter_restored'::text, 'matchup_created'::text, 'build_created'::text, 'post_deleted'::text, 'comment_deleted'::text, 'doc_comment_deleted'::text, 'post_created'::text, 'error_reported'::text, 'error_report_handled'::text, 'report_received'::text, 'influencer_applied'::text, 'influencer_received'::text, 'influencer_expiring'::text, 'influencer_approved'::text, 'influencer_rejected'::text, 'influencer_expired'::text, 'influencer_revoked'::text, 'nickname_reset_soon'::text, 'nickname_reset'::text, 'link_removed'::text, 'followed_build_created'::text, 'notice_posted'::text, 'new_followers'::text, 'comment_reply'::text, 'profile_photo_removed'::text, 'build_edited'::text, 'warning_received'::text, 'member_page_opened'::text, 'post_voted'::text, 'build_voted'::text, 'member_followed'::text])));
--     alter table public.notifications drop column request_id;
--     delete from public.moderation_log where target_kind = 'build_request';
--     alter table public.moderation_log drop constraint moderation_log_target_kind_check;
--     alter table public.moderation_log add constraint moderation_log_target_kind_check CHECK ((target_kind = ANY (ARRAY['post'::text, 'comment'::text, 'doc_comment'::text, 'proposal'::text, 'user'::text, 'inquiry'::text, 'build'::text, 'wiki_report'::text, 'influencer_application'::text, 'link'::text, 'link_domain'::text])));
--     alter table public.push_settings drop column requests;
--     delete from public.xp_rules where key in ('request_solve', 'request_solve_daily_cap', 'request_report_fold');
--     -- (5) 표 (요청·요청한 사람·신고가 모두 지워진다)
--     drop table public.build_request_reports;
--     drop table public.build_request_members;
--     drop table public.build_requests;
--     commit;
-- =====================================================================

-- ---------- 0. 실행 전 확인 ----------
do $$
declare
  fp text;
begin
  if to_regclass('public.build_requests') is not null or to_regprocedure('public.request_build(text, text)') is not null then
    raise exception '092가 이미 실행됐습니다. 다시 실행하지 않습니다.';
  end if;
  if (select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'))
     is distinct from 'f2cef50d183c3b657005da498fd0dc0b' or to_regclass('public.build_ratings') is null then
    raise exception '090·091이 아직 실행되지 않았거나 all_builds_page 본문이 저장소의 091판과 다릅니다. 실행을 멈춥니다.';
  end if;
  select string_agg(x.name, ', ') into fp from (values
      ('push_group(text)', '518954ff1bc7fb8960d82e28ac0c6264'),
      ('push_wanted(uuid, text)', 'fa8eb83cd5786a7155e5f2439917b04e'),
      ('xp_should_have(uuid)', '68033a7fa5796e276c9196b208ca6be1'),
      ('xp_reason(text, text, integer, integer, boolean)', '359598c5ece10f35b5a4e411f9c7498b')) x(name, want)
   where (select md5(replace(p.prosrc, E'\r', '')) from pg_proc p where p.oid = to_regprocedure('public.' || x.name)) is distinct from x.want;
  if fp is not null then
    raise exception '운영 DB의 함수 본문이 저장소와 다릅니다: %. 실행을 멈춥니다.', fp;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public'
               and ((table_name = 'push_settings' and column_name = 'requests') or (table_name = 'notifications' and column_name = 'request_id'))) then
    raise exception 'push_settings.requests 또는 notifications.request_id 칸이 이미 있습니다. 실행을 멈춥니다.';
  end if;
  if position('member_followed' in (select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check')) = 0
     or position('request_' in (select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check')) > 0
     or position('link_domain' in (select pg_get_constraintdef(oid) from pg_constraint where conname = 'moderation_log_target_kind_check')) = 0
     or position('build_request' in (select pg_get_constraintdef(oid) from pg_constraint where conname = 'moderation_log_target_kind_check')) > 0 then
    raise exception '알림 종류·운영 처리 기록 종류 검사식이 저장소(091 상태)와 다릅니다. 실행을 멈춥니다.';
  end if;
  if exists (select 1 from public.xp_rules where key in ('request_solve', 'request_solve_daily_cap', 'request_report_fold')) then
    raise exception 'xp_rules에 요청 설정 값이 이미 있습니다. 실행을 멈춥니다.';
  end if;
end $$;

begin;

-- ---------- 1. 표: 상대법 요청 · 요청한 사람 · 요청 신고 ----------
-- 같은 챔피언 쌍(내 챔피언 counter_champion + 상대 target_champion, counters와 같은 이름)의 "살아 있는" 요청(기다림·숨김)은 하나뿐(부분 고유 색인).
-- 완료(done)된 줄은 기록으로 남고, 그 쌍의 공개 빌드가 다시 0이 되면 새 요청을 만들 수 있다(새 줄, 기다리는 사람 1명부터).
-- 사람을 가리키는 칸은 요청 표에 두지 않는다: 누가 요청했는지는 요청한 사람 표에만 있고, 그 표는 아무도 직접 읽지 못한다.
create table public.build_requests (
  id bigint generated always as identity primary key,
  target_champion text not null check (target_champion ~ '^[A-Za-z]{1,30}$'),   -- 상대 챔피언
  counter_champion text not null check (counter_champion ~ '^[A-Za-z]{1,30}$'), -- 내 챔피언 (이 챔피언으로 상대를 상대하는 법)
  status text not null default 'open' check (status in ('open', 'done', 'hidden')), -- 기다림 / 완료 / 운영자 숨김
  created_at timestamptz not null default now(),        -- 최초 요청 시각 = 목록 정렬 기준 (처음 요청한 분이 취소해도 그대로)
  solved_at timestamptz,                                -- 완료 시각 (첫 공개 빌드)
  solved_build_id bigint references public.builds (id) on delete set null, -- 요청을 해결한 빌드 (작성자 = 보상 받는 분)
  counter_id bigint references public.counters (id) on delete set null,   -- 완료 때의 상대법 (요청 때는 없을 수 있다)
  rewardable boolean not null default false,            -- 완료 때 고정: 보상 대상인가 (자기 요청 해결·요청 전에 쓴 빌드는 false)
  hidden_at timestamptz,
  hide_reason text check (hide_reason is null or char_length(hide_reason) <= 200),
  check (target_champion <> counter_champion),
  check (status <> 'done' or solved_at is not null),
  check (status <> 'hidden' or coalesce(btrim(hide_reason), '') <> '')
);
comment on table public.build_requests is '상대법 요청 (092). 같은 챔피언 쌍의 기다림·숨김 요청은 하나. 사람 정보 없음 — 요청한 사람은 build_request_members';
create unique index build_requests_live on public.build_requests (target_champion, counter_champion) where status in ('open', 'hidden');
create index build_requests_open_order on public.build_requests (created_at, id) where status = 'open';
create index build_requests_solved_build on public.build_requests (solved_build_id) where solved_build_id is not null;

create table public.build_request_members (
  request_id bigint not null references public.build_requests (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (request_id, user_id)  -- 같은 사람이 여러 번 눌러도 한 번만 센다
);
comment on table public.build_request_members is '상대법 요청에 「나도 필요해요」한 사람 (092, 처음 요청한 분 포함). 직접 읽기 없음 — 함수가 수와 「내가 눌렀나」만 돌려준다';
create index build_request_members_user on public.build_request_members (user_id, joined_at desc);

create table public.build_request_reports (
  request_id bigint not null references public.build_requests (id) on delete cascade,
  reporter_id uuid not null references public.profiles (id) on delete cascade,
  reason text not null check (reason in ('troll', 'spam', 'other')),  -- 장난·말이 안 되는 조합 / 도배 / 기타
  detail text check (detail is null or char_length(detail) <= 200),
  created_at timestamptz not null default now(),
  primary key (request_id, reporter_id),  -- 한 사람이 한 요청에 한 번
  check (reason <> 'other' or coalesce(btrim(detail), '') <> '')
);
comment on table public.build_request_reports is '상대법 요청 신고 (092). 신고한 사람이 request_report_fold명 이상이면 공개 목록에서 접힌다(운영자 화면에는 보임)';

alter table public.build_requests enable row level security;
alter table public.build_request_members enable row level security;
alter table public.build_request_reports enable row level security;
revoke all on public.build_requests from public, anon, authenticated;
revoke all on public.build_request_members from public, anon, authenticated;
revoke all on public.build_request_reports from public, anon, authenticated;
-- 요청 표는 사람 정보가 없어 숨기지 않은 줄을 누구나 읽는다(알림 화면이 챔피언 쌍을 붙이려고). 쓰기는 함수로만.
grant select on public.build_requests to anon, authenticated;
create policy "build_requests: 숨기지 않은 것 읽기" on public.build_requests for select
  using (status <> 'hidden' or public.is_admin());

-- ---------- 2. 설정 값 (xp_rules) ----------
insert into public.xp_rules (key, value, note) values
  ('request_solve', 20, '상대법 요청 해결: 요청된 상대법에 첫 공개 빌드를 쓴 분 +경험치 (092). 빌드 기본 경험치와 따로. 자기 요청 해결·요청 전에 쓴 빌드는 없음'),
  ('request_solve_daily_cap', 60, '상대법 요청 해결 경험치 하루(한국 시간) 상한 (092, 20 x 3건)'),
  ('request_report_fold', 3, '상대법 요청: 신고한 사람이 이 수 이상이면 공개 목록에서 접힘 — 운영자가 [다시 보이기]하면 신고 기록을 지운다 (092)');

-- ---------- 3. 알림 칸·종류, 운영 처리 기록 종류 ----------
alter table public.notifications add column request_id bigint references public.build_requests (id) on delete cascade;
comment on column public.notifications.request_id is '상대법 요청 알림(092 request_solved·request_joined)의 요청 번호';
create index notifications_request_idx on public.notifications (request_id) where request_id is not null;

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
  'post_voted', 'build_voted', 'member_followed',
  'request_solved', 'request_joined'));  -- 092

alter table public.moderation_log drop constraint moderation_log_target_kind_check;
alter table public.moderation_log add constraint moderation_log_target_kind_check check (target_kind in (
  'post', 'comment', 'doc_comment', 'proposal', 'user', 'inquiry', 'build', 'wiki_report', 'influencer_application', 'link', 'link_domain',
  'build_request'));  -- 092

-- ---------- 4. 알림 설정 칸: 요청한 상대법 완료 (기본 켜짐) ----------
alter table public.push_settings add column requests boolean not null default true;
comment on column public.push_settings.requests is '요청한 상대법에 빌드가 올라왔을 때 휴대폰 알림 (092: request_solved). 기본 켜짐';
grant update (requests) on public.push_settings to authenticated;  -- 본인 줄만 (RLS 그대로, 074와 같은 방식)

-- ---------- 5. 내부 함수 (실행 권한 없음) ----------
-- 그 챔피언 쌍의 공개 빌드 수 (상대법도 공개). 상대법이 없으면 0
create function public.build_request_public_builds(p_target text, p_mine text)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::integer from public.builds b join public.counters c on c.id = b.counter_id
   where c.target_champion = p_target and c.counter_champion = p_mine and c.status = 'approved' and b.status = 'approved';
$$;
comment on function public.build_request_public_builds(text, text) is '챔피언 쌍의 공개 빌드 수 (092). 내부용';
revoke all on function public.build_request_public_builds(text, text) from public, anon, authenticated;

-- 같은 챔피언 쌍의 요청·완료가 동시에 일어나도 한 줄씩 (트랜잭션 끝까지 잠금)
create function public.build_request_lock(p_target text, p_mine text)
returns void
language sql
volatile
security definer
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended('build_request:' || p_target || '/' || p_mine, 0));
$$;
comment on function public.build_request_lock(text, text) is '챔피언 쌍 잠금 (092). 내부용';
revoke all on function public.build_request_lock(text, text) from public, anon, authenticated;

-- 「나도 필요해요」 합류 알림 (Q2 확정): 이 요청에 남아 있는 모든 요청자에게(방금 합류한 본인 제외).
--   한 사람당 안 읽은 줄이 있으면 그 줄의 수만 고치고(묶음), 없으면(처음이거나 읽은 뒤) 새 줄. 휴대폰 알림 없음(push_group null).
--   같은 쌍은 build_request_lock으로 잠겨 있어 동시에 눌러도 한 사람에게 안 읽은 줄이 둘 생기지 않는다.
create function public.build_request_notify_join(p_request bigint, p_actor uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  n_wait integer;
  msg text;
  u uuid;
begin
  select count(*) into n_wait from public.build_request_members where request_id = p_request;
  msg := format('내가 요청한 상대법을 %s명이 기다려요.', n_wait);
  for u in select m.user_id from public.build_request_members m
            where m.request_id = p_request and m.user_id is distinct from p_actor order by m.joined_at, m.user_id loop
    update public.notifications set message = msg
     where user_id = u and kind = 'request_joined' and request_id = p_request and read_at is null;
    if not found then
      insert into public.notifications (user_id, kind, message, request_id) values (u, 'request_joined', msg, p_request);
    end if;
  end loop;
end;
$$;
comment on function public.build_request_notify_join(bigint, uuid) is '상대법 요청 합류 알림 (092): 요청한 모든 분(합류한 본인 제외)에게, 안 읽은 줄은 숫자만 갱신. 휴대폰 알림 없음. 내부용';
revoke all on function public.build_request_notify_join(bigint, uuid) from public, anon, authenticated;

-- 완료 처리: 그 쌍의 기다리는 요청을 완료로 바꾸고, 요청한 모든 분(빌드를 쓴 본인 제외)에게 request_solved 알림.
--   보상 여부(rewardable)는 여기서 고정: 작성자가 있고, 요청 뒤에 쓴 빌드이고, 작성자가 요청한 사람이 아니고, 다른 요청자가 있을 때.
--   경험치 자체는 xp_should_have가 계산한다(빌드가 숨겨지면 자동 회수, 다시 공개되면 돌아옴).
create function public.build_request_solve(p_target text, p_mine text, p_build bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r public.build_requests%rowtype;
  b public.builds%rowtype;
begin
  perform public.build_request_lock(p_target, p_mine);
  select * into r from public.build_requests
   where target_champion = p_target and counter_champion = p_mine and status = 'open' for update;
  if not found then
    return;  -- 기다리는 요청 없음 (숨긴 요청은 그대로 둔다)
  end if;
  select * into b from public.builds where id = p_build;
  if not found then
    return;
  end if;
  update public.build_requests
     set status = 'done', solved_at = now(), solved_build_id = b.id, counter_id = b.counter_id,
         rewardable = b.author_id is not null and b.created_at >= r.created_at
                      and not exists (select 1 from public.build_request_members m where m.request_id = r.id and m.user_id = b.author_id)
                      and exists (select 1 from public.build_request_members m where m.request_id = r.id and m.user_id <> b.author_id)
   where id = r.id;
  insert into public.notifications (user_id, kind, message, build_id, counter_id, request_id)
  select m.user_id, 'request_solved', '요청한 상대법에 빌드가 올라왔어요.', b.id, b.counter_id, r.id
    from public.build_request_members m
   where m.request_id = r.id and m.user_id is distinct from b.author_id
   order by m.joined_at, m.user_id;
end;
$$;
comment on function public.build_request_solve(text, text, bigint) is '상대법 요청 완료 처리 + 요청한 분들께 알림 (092). 내부용';
revoke all on function public.build_request_solve(text, text, bigint) from public, anon, authenticated;

-- ---------- 6. 트리거: 공개 빌드가 생기는 모든 길 ----------
-- 빌드가 새로 공개될 때(새 빌드·새 상대법의 첫 빌드·숨김 풀기·예전 승인): 그 상대법이 공개 중이면 완료 처리
create function public.build_requests_on_build()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  k public.counters%rowtype;
begin
  if tg_op = 'UPDATE' and old.status = 'approved' then
    return null;  -- 이미 공개였던 빌드
  end if;
  select * into k from public.counters where id = new.counter_id;
  if not found or k.status <> 'approved' then
    return null;
  end if;
  perform public.build_request_solve(k.target_champion, k.counter_champion, new.id);
  return null;
end;
$$;
revoke all on function public.build_requests_on_build() from public, anon, authenticated;
create trigger builds_request_solve
  after insert or update of status on public.builds
  for each row when (new.status = 'approved')
  execute function public.build_requests_on_build();

-- 숨겼던 상대법을 다시 공개할 때: 공개 빌드가 있으면 가장 먼저 쓴 빌드로 완료 처리
create function public.build_requests_on_counter()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  bid bigint;
begin
  select b.id into bid from public.builds b where b.counter_id = new.id and b.status = 'approved' order by b.created_at, b.id limit 1;
  if bid is not null then
    perform public.build_request_solve(new.target_champion, new.counter_champion, bid);
  end if;
  return null;
end;
$$;
revoke all on function public.build_requests_on_counter() from public, anon, authenticated;
create trigger counters_request_solve
  after update of status on public.counters
  for each row when (old.status is distinct from 'approved' and new.status = 'approved')
  execute function public.build_requests_on_counter();

-- 기다리는 요청에 남은 사람이 0명이면(모두 취소·탈퇴) 요청을 지운다
create function public.build_request_members_cleanup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.build_requests q
   where q.id = old.request_id and q.status = 'open'
     and not exists (select 1 from public.build_request_members m where m.request_id = old.request_id);
  return null;
end;
$$;
revoke all on function public.build_request_members_cleanup() from public, anon, authenticated;
create trigger build_request_members_cleanup
  after delete on public.build_request_members
  for each row execute function public.build_request_members_cleanup();

-- ---------- 7. 회원 쓰기 함수 ----------
-- 요청하기 = 「나도 필요해요」: 쌍에 기다리는 요청이 없으면 만들고, 있으면 합류. 이미 눌렀으면 아무것도 바꾸지 않는다(한 번만 센다).
create function public.request_build(p_target text, p_mine text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (제한 중이면 사유·풀리는 시각 문장)
  me uuid := (select auth.uid());
  r public.build_requests%rowtype;
  cst text;
  made boolean := false;
  joined boolean;
begin
  if me is null then
    raise exception '로그인이 필요합니다.' using errcode = '42501';
  end if;
  if public.is_guest(me) then
    raise exception '비회원은 요청할 수 없습니다. 구글·카카오를 연결하면 요청할 수 있습니다.' using errcode = '42501';
  end if;
  if not public.has_nickname() then
    raise exception '닉네임을 정한 뒤에 요청할 수 있습니다.' using errcode = '42501';
  end if;
  if coalesce(p_target, '') !~ '^[A-Za-z]{1,30}$' or coalesce(p_mine, '') !~ '^[A-Za-z]{1,30}$' then
    raise exception '챔피언을 다시 골라 주세요.' using errcode = '23514';
  end if;
  -- Q12(미확정): 지금은 이름 형식만 검사(create_matchup과 같음). 운영 champion_catalog가 모든 챔피언을 담고 있다고 확인되면
  --   아래 세 줄의 맨 앞 "-- "를 지워 없는 챔피언 요청을 막을 수 있다(그때는 이 함수 지문·시험도 함께 바꾼다).
  -- if not exists (select 1 from public.champion_catalog where champion_id = p_target) or not exists (select 1 from public.champion_catalog where champion_id = p_mine) then
  --   raise exception '챔피언을 다시 골라 주세요.' using errcode = '23514';
  -- end if;
  if p_target = p_mine then
    raise exception '같은 챔피언끼리는 요청할 수 없습니다.' using errcode = '23514';
  end if;
  perform public.build_request_lock(p_target, p_mine);
  select status into cst from public.counters where target_champion = p_target and counter_champion = p_mine;
  if cst is not null and cst <> 'approved' then
    raise exception '운영진이 숨긴 상대법이라 요청할 수 없습니다.' using errcode = '23514';
  end if;
  if public.build_request_public_builds(p_target, p_mine) >= 1 then
    raise exception '이미 공개된 빌드가 있는 상대법입니다. 그 빌드를 먼저 확인해 주세요.' using errcode = '23514';
  end if;
  select * into r from public.build_requests
   where target_champion = p_target and counter_champion = p_mine and status in ('open', 'hidden') for update;
  if found and r.status = 'hidden' then
    raise exception '운영진이 숨긴 요청이라 요청할 수 없습니다.' using errcode = '23514';
  end if;
  if not found then
    insert into public.build_requests (target_champion, counter_champion) values (p_target, p_mine) returning * into r;
    made := true;
  end if;
  insert into public.build_request_members (request_id, user_id) values (r.id, me) on conflict do nothing;
  joined := found;
  if joined and not made then
    perform public.build_request_notify_join(r.id, me);
  end if;
  return jsonb_build_object('request_id', r.id, 'created', made, 'already', not joined, 'joined', true,
                            'waiting', (select count(*) from public.build_request_members m where m.request_id = r.id));
end;
$$;
comment on function public.request_build(text, text) is '상대법 요청하기·「나도 필요해요」 (092). 로그인 회원(비회원 제외)·닉네임·공개 빌드 0개일 때만';
revoke all on function public.request_build(text, text) from public, anon;
grant execute on function public.request_build(text, text) to authenticated;

-- 내 요청 취소 (기다리는 중·숨김일 때만). 남은 사람이 0명이면 요청이 지워진다(트리거). 활동 제한 중에도 가능(허용 목록)
create function public.cancel_build_request(p_request bigint)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  st text;
begin
  if me is null then
    raise exception '로그인이 필요합니다.' using errcode = '42501';
  end if;
  select status into st from public.build_requests where id = p_request for update;
  if st is null or st = 'done' then
    raise exception '취소할 수 있는 요청이 아닙니다. (이미 빌드가 올라왔거나 지워진 요청)' using errcode = 'P0002';
  end if;
  delete from public.build_request_members where request_id = p_request and user_id = me;
  if not found then
    raise exception '내가 요청한 상대법이 아닙니다.' using errcode = 'P0002';
  end if;
  return jsonb_build_object('request_id', p_request,
                            'waiting', (select count(*) from public.build_request_members m where m.request_id = p_request),
                            'removed', not exists (select 1 from public.build_requests where id = p_request));
end;
$$;
comment on function public.cancel_build_request(bigint) is '내 상대법 요청 취소 (092). 마지막 사람이 취소하면 요청이 지워진다';
revoke all on function public.cancel_build_request(bigint) from public, anon;
grant execute on function public.cancel_build_request(bigint) to authenticated;
insert into public.restriction_exemptions (kind, name, reason) values ('function', 'cancel_build_request(bigint)', '092 내 상대법 요청 취소 (요청은 막음)');

-- 요청 신고 (기다리는 요청만, 한 사람 한 번, 내가 요청한 것은 못 함)
create function public.report_build_request(p_request bigint, p_reason text, p_detail text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (제한 중이면 사유·풀리는 시각 문장)
  me uuid := public.board_writer();  -- 로그인 + 닉네임
  d text := nullif(btrim(coalesce(p_detail, '')), '');
begin
  if public.is_guest(me) then
    raise exception '비회원은 신고할 수 없습니다. 구글·카카오를 연결하면 신고할 수 있습니다.' using errcode = '42501';
  end if;
  if coalesce(p_reason, '') not in ('troll', 'spam', 'other') then
    raise exception '신고 이유를 골라 주세요.' using errcode = '22023';
  end if;
  if p_reason = 'other' and d is null then
    raise exception '기타 이유를 적어 주세요.' using errcode = '22023';
  end if;
  if char_length(coalesce(d, '')) > 200 then
    raise exception '신고 내용은 200자까지 쓸 수 있습니다.' using errcode = '22001';
  end if;
  if not exists (select 1 from public.build_requests where id = p_request and status = 'open') then
    raise exception '신고할 수 없는 요청입니다.' using errcode = 'P0002';
  end if;
  if exists (select 1 from public.build_request_members where request_id = p_request and user_id = me) then
    raise exception '내가 요청한 상대법은 신고할 수 없습니다. 필요 없으면 요청을 취소해 주세요.' using errcode = '23514';
  end if;
  insert into public.build_request_reports (request_id, reporter_id, reason, detail) values (p_request, me, p_reason, d);
exception when unique_violation then
  raise exception '이미 신고한 요청입니다.' using errcode = '23505';
end;
$$;
comment on function public.report_build_request(bigint, text, text) is '상대법 요청 신고 (092). 이유 troll·spam·other';
revoke all on function public.report_build_request(bigint, text, text) from public, anon;
grant execute on function public.report_build_request(bigint, text, text) to authenticated;

-- ---------- 8. 운영자 쓰기 함수 (require_operator, 운영 처리 기록에 남김) ----------
create function public.hide_build_request(p_request bigint, p_reason text)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  why text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform public.require_operator();
  if why is null or char_length(why) > 200 then
    raise exception '숨기는 이유를 200자 안으로 적어 주세요.' using errcode = '22023';
  end if;
  update public.build_requests set status = 'hidden', hidden_at = now(), hide_reason = why where id = p_request and status = 'open';
  if not found then
    raise exception '숨길 수 있는 요청이 아닙니다. (기다리는 요청만)' using errcode = 'P0002';
  end if;
  perform public.log_moderation('hide', 'build_request', p_request::text, why);
end;
$$;
comment on function public.hide_build_request(bigint, text) is '운영자: 상대법 요청 숨기기 (092). 숨긴 쌍은 다시 요청할 수 없다';
revoke all on function public.hide_build_request(bigint, text) from public, anon;
grant execute on function public.hide_build_request(bigint, text) to authenticated;
insert into public.restriction_exemptions (kind, name, reason) values ('function', 'hide_build_request(bigint, text)', '092 운영자 전용 (require_operator)');

-- 숨긴 요청 다시 보이기 / 신고로 접힌 요청 다시 보이기 (둘 다 그 요청의 신고 기록을 지운다)
create function public.restore_build_request(p_request bigint)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  r public.build_requests%rowtype;
begin
  perform public.require_operator();
  select * into r from public.build_requests where id = p_request for update;
  if not found or r.status = 'done' then
    raise exception '다시 보이게 할 수 있는 요청이 아닙니다.' using errcode = 'P0002';
  end if;
  if r.status = 'hidden' and public.build_request_public_builds(r.target_champion, r.counter_champion) >= 1 then
    raise exception '그사이 공개 빌드가 생긴 상대법입니다. 다시 보이게 하지 말고 삭제해 주세요.' using errcode = '23514';
  end if;
  delete from public.build_request_reports where request_id = p_request;
  if r.status = 'hidden' then
    update public.build_requests set status = 'open', hidden_at = null, hide_reason = null where id = p_request;
    perform public.log_moderation('restore', 'build_request', p_request::text, null);
  else
    perform public.log_moderation('dismiss_reports', 'build_request', p_request::text, null);
  end if;
end;
$$;
comment on function public.restore_build_request(bigint) is '운영자: 숨긴·신고로 접힌 상대법 요청 다시 보이기 (092)';
revoke all on function public.restore_build_request(bigint) from public, anon;
grant execute on function public.restore_build_request(bigint) to authenticated;
insert into public.restriction_exemptions (kind, name, reason) values ('function', 'restore_build_request(bigint)', '092 운영자 전용 (require_operator)');

-- 삭제: 요청·요청한 사람·신고·그 요청의 알림이 함께 지워진다. 지운 뒤에는 그 쌍을 다시 요청할 수 있다
create function public.delete_build_request(p_request bigint, p_reason text default null)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.require_operator();
  delete from public.build_requests where id = p_request;
  if not found then
    raise exception '요청을 찾지 못했습니다. (이미 지워졌을 수 있습니다)' using errcode = 'P0002';
  end if;
  perform public.log_moderation('delete', 'build_request', p_request::text, nullif(btrim(coalesce(p_reason, '')), ''));
end;
$$;
comment on function public.delete_build_request(bigint, text) is '운영자: 상대법 요청 삭제 (092)';
revoke all on function public.delete_build_request(bigint, text) from public, anon;
grant execute on function public.delete_build_request(bigint, text) to authenticated;
insert into public.restriction_exemptions (kind, name, reason) values ('function', 'delete_build_request(bigint, text)', '092 운영자 전용 (require_operator)');

-- ---------- 9. 읽기 함수 ----------
-- 목록: 'all' = 기다리는 요청(신고로 접힌 것 제외)을 최초 요청 순(오래된 것 위). 'mine' = 내가 누른 요청(기다림 먼저 최초 요청 순, 그다음 완료 최근 순).
--   p_offset·p_limit으로 5개씩·더보기. 요청한 사람이 누구인지는 돌려주지 않는다(수와 「내가 눌렀나」만).
create function public.build_requests_page(p_offset integer default 0, p_limit integer default 5, p_scope text default 'all')
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  lim integer := least(greatest(coalesce(p_limit, 5), 1), 50);
  off integer := greatest(coalesce(p_offset, 0), 0);
  fold integer := coalesce(public.xp_rule('request_report_fold'), 3);
  mine boolean := coalesce(p_scope, 'all') = 'mine';
  n integer;
  items jsonb;
begin
  if mine and me is null then
    return jsonb_build_object('total', 0, 'offset', off, 'items', '[]'::jsonb, 'has_more', false);
  end if;
  select count(*) into n from public.build_requests q
   where case when mine then q.status in ('open', 'done')
                             and exists (select 1 from public.build_request_members m where m.request_id = q.id and m.user_id = me)
              else q.status = 'open'
                   and (select count(*) from public.build_request_reports x where x.request_id = q.id) < fold end;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'target', v.target_champion, 'mine', v.counter_champion, 'status', v.status,
           'created_at', v.created_at, 'solved_at', v.solved_at, 'build_id', v.solved_build_id,
           'waiting', v.waiting, 'joined', v.joined) order by v.ord), '[]'::jsonb)
    into items
    from (
      select q.*, (select count(*) from public.build_request_members m where m.request_id = q.id) as waiting,
             (me is not null and exists (select 1 from public.build_request_members m where m.request_id = q.id and m.user_id = me)) as joined,
             row_number() over (order by
               case when mine then (q.status = 'open') end desc,
               case when not mine or q.status = 'open' then q.created_at end asc,
               q.solved_at desc nulls last, q.id asc) as ord
        from public.build_requests q
       where case when mine then q.status in ('open', 'done')
                                 and exists (select 1 from public.build_request_members m where m.request_id = q.id and m.user_id = me)
                  else q.status = 'open'
                       and (select count(*) from public.build_request_reports x where x.request_id = q.id) < fold end
       order by ord
       limit lim offset off
    ) v;
  return jsonb_build_object('total', n, 'offset', off, 'items', items, 'has_more', off + lim < n);
end;
$$;
comment on function public.build_requests_page(integer, integer, text) is '상대법 요청 목록 (092). all = 기다리는 요청 최초 요청 순, mine = 내 요청';
revoke all on function public.build_requests_page(integer, integer, text) from public;
grant execute on function public.build_requests_page(integer, integer, text) to anon, authenticated;

-- 한 쌍의 요청 상태 (빈 상대법 화면·아직 없는 상대법 화면의 버튼용)
create function public.build_request_for(p_target text, p_mine text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  n integer;
  cst text;
  cid bigint;
  r public.build_requests%rowtype;
  why text;
begin
  if coalesce(p_target, '') !~ '^[A-Za-z]{1,30}$' or coalesce(p_mine, '') !~ '^[A-Za-z]{1,30}$' or p_target = p_mine then
    raise exception '챔피언을 다시 골라 주세요.' using errcode = '22023';
  end if;
  n := public.build_request_public_builds(p_target, p_mine);
  select status, id into cst, cid from public.counters where target_champion = p_target and counter_champion = p_mine;
  select * into r from public.build_requests where target_champion = p_target and counter_champion = p_mine and status in ('open', 'hidden');
  why := case when n >= 1 then 'has_builds'
              when cst is not null and cst <> 'approved' then 'hidden_matchup'
              when r.status = 'hidden' then 'hidden_request' end;
  return jsonb_build_object(
    'public_builds', n,
    'counter_id', case when cst = 'approved' then cid end,
    'can_request', why is null,
    'blocked', why,
    'request', case when r.status = 'open' then jsonb_build_object(
      'id', r.id, 'created_at', r.created_at,
      'waiting', (select count(*) from public.build_request_members m where m.request_id = r.id),
      'joined', me is not null and exists (select 1 from public.build_request_members m where m.request_id = r.id and m.user_id = me)) end);
end;
$$;
comment on function public.build_request_for(text, text) is '챔피언 쌍의 요청 상태 (092): 공개 빌드 수, 요청 가능 여부, 기다리는 요청';
revoke all on function public.build_request_for(text, text) from public;
grant execute on function public.build_request_for(text, text) to anon, authenticated;

-- 운영자 목록: open(기다림, 접힌 것 포함) / reported(신고 있음) / hidden / done / all. 처음 요청한 분의 닉네임은 운영자에게만
create function public.admin_build_requests(p_filter text default 'open', p_offset integer default 0, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  f text := coalesce(p_filter, 'open');
  lim integer := least(greatest(coalesce(p_limit, 20), 1), 100);
  off integer := greatest(coalesce(p_offset, 0), 0);
  n integer;
  items jsonb;
begin
  perform public.require_operator();
  if f not in ('open', 'reported', 'hidden', 'done', 'all') then
    raise exception '목록 종류를 다시 골라 주세요.' using errcode = '22023';
  end if;
  select count(*) into n from public.build_requests q
   where f = 'all' or (f = 'reported' and q.status = 'open' and exists (select 1 from public.build_request_reports x where x.request_id = q.id))
      or (f <> 'reported' and q.status = f);
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', v.id, 'target', v.target_champion, 'mine', v.counter_champion, 'status', v.status,
           'created_at', v.created_at, 'solved_at', v.solved_at, 'build_id', v.solved_build_id, 'rewardable', v.rewardable,
           'hidden_at', v.hidden_at, 'hide_reason', v.hide_reason, 'waiting', v.waiting,
           'reports', v.reports, 'report_reasons', v.reasons,
           'first', case when v.first_id is not null then jsonb_build_object('id', v.first_id, 'nickname', v.first_nickname) end)
           order by v.ord), '[]'::jsonb)
    into items
    from (
      select q.*,
             (select count(*) from public.build_request_members m where m.request_id = q.id) as waiting,
             (select count(*) from public.build_request_reports x where x.request_id = q.id) as reports,
             (select jsonb_object_agg(z.reason, z.c) from (select x.reason, count(*) as c from public.build_request_reports x where x.request_id = q.id group by x.reason) z) as reasons,
             fm.user_id as first_id, fp.nickname as first_nickname,
             row_number() over (order by
               case when f = 'reported' then (select count(*) from public.build_request_reports x where x.request_id = q.id) end desc nulls last,
               case when f = 'done' then q.solved_at end desc nulls last,
               case when f = 'hidden' then q.hidden_at end desc nulls last,
               q.created_at asc, q.id asc) as ord
        from public.build_requests q
        left join lateral (select m.user_id from public.build_request_members m where m.request_id = q.id order by m.joined_at, m.user_id limit 1) fm on true
        left join public.profiles fp on fp.id = fm.user_id
       where f = 'all' or (f = 'reported' and q.status = 'open' and exists (select 1 from public.build_request_reports x where x.request_id = q.id))
          or (f <> 'reported' and q.status = f)
       order by ord
       limit lim offset off
    ) v;
  return jsonb_build_object('total', n, 'offset', off, 'items', items, 'has_more', off + lim < n,
                            'fold', coalesce(public.xp_rule('request_report_fold'), 3));
end;
$$;
comment on function public.admin_build_requests(text, integer, integer) is '운영자: 상대법 요청 목록 (092)';
revoke all on function public.admin_build_requests(text, integer, integer) from public, anon;
grant execute on function public.admin_build_requests(text, integer, integer) to authenticated;

-- ---------- 10. 기존 함수 4개: 줄 더하기 (나머지는 091 상태 본문 그대로, 바꾼 줄에 「092」 주석) ----------
-- 지문(줄바꿈 CR 뺀 md5): push_group 518954ff… → 5ba43d22…, push_wanted fa8eb83c… → d52cce9f…,
--   xp_should_have 68033a7f… → 5dcaf9df…, xp_reason 359598c5… → 38fa6d31…
CREATE OR REPLACE FUNCTION public.push_group(p_kind text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  select case
    when p_kind in ('proposal_submitted', 'build_submitted', 'inquiry_received', 'matchup_created', 'build_created', 'post_created',
                    'error_reported', 'report_received', 'influencer_applied') then 'staff_new'
    when p_kind in ('proposal_approved', 'proposal_rejected', 'build_approved', 'build_rejected',
                    'revision_request', 'counter_restored', 'build_restored',
                    'influencer_received', 'influencer_expiring', 'influencer_approved', 'influencer_rejected',
                    'influencer_expired', 'influencer_revoked', 'nickname_reset_soon', 'nickname_reset', 'link_removed',
                    'profile_photo_removed',
                    'warning_received') then 'my_results'  -- 062: 링크 삭제와 같은 묶음, 069: 운영자 경고도
    when p_kind in ('followed_build_created') then 'follow_builds'
    when p_kind in ('notice_posted') then 'notice'
    when p_kind in ('new_followers') then 'new_followers'
    when p_kind in ('build_edited') then 'build_edits'  -- 067 빌드 수정 알림
    when p_kind in ('post_comment', 'doc_comment', 'comment_reply') then 'comments'  -- 074 댓글·답글
    when p_kind in ('member_page_opened') then 'notice'  -- 083 개인 페이지 열림 (알림 설정 「공지」)
    when p_kind in ('request_solved') then 'requests'  -- 092 요청한 상대법에 빌드가 올라옴 (request_joined는 묶음 없음 = 휴대폰 알림 없음)
  end;
$function$
;

CREATE OR REPLACE FUNCTION public.push_wanted(p_user uuid, p_kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case public.push_group(p_kind)
    when 'staff_new' then
      exists (select 1 from public.profiles p
               where p.id = p_user and (p.role = 'moderator' or (p.role = 'admin' and p.operator_mode)))
      and coalesce((select s.staff_new from public.push_settings s where s.user_id = p_user), true)
    when 'my_results' then
      coalesce((select s.my_results from public.push_settings s where s.user_id = p_user), true)
    when 'follow_builds' then
      coalesce((select s.follow_builds from public.push_settings s where s.user_id = p_user), true)
    when 'notice' then
      coalesce((select s.notice from public.push_settings s where s.user_id = p_user), true)
    when 'new_followers' then
      coalesce((select s.new_followers from public.push_settings s where s.user_id = p_user), false)  -- 설정 줄이 없으면 꺼짐
    when 'build_edits' then
      coalesce((select s.build_edits from public.push_settings s where s.user_id = p_user), true)  -- 067
    when 'comments' then
      coalesce((select s.comments from public.push_settings s where s.user_id = p_user), true)  -- 074 댓글·답글
    when 'requests' then
      coalesce((select s.requests from public.push_settings s where s.user_id = p_user), true)  -- 092 요청한 상대법 완료
    else false
  end
  and (exists (select 1 from public.push_subscriptions where user_id = p_user)
       or exists (select 1 from public.device_push_tokens where user_id = p_user));  -- 073: 웹 구독 또는 앱 기기 토큰
$function$
;

CREATE OR REPLACE FUNCTION public.xp_should_have(p_user uuid)
 RETURNS TABLE(source_key text, kind text, ref_id text, amount integer, at timestamp with time zone, target_champion text, counter_champion text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  -- 새 상대법(예전 승인 제안): 승인 + 상대법 공개 중 (숨기면 0, 다시 공개·재승인하면 같은 키로 돌아온다)
  select 'proposal:' || p.id, 'new_counter', p.id::text, public.xp_rule('new_counter'), p.reviewed_at, p.target_champion, p.counter_champion
  from public.edit_proposals p join public.counters c on c.id = p.counter_id
  where p.proposer_id = p_user and p.type = 'new_counter' and p.status = 'approved' and c.status = 'approved'
  union all
  -- 문서 수정(예전 승인 제안): 승인 + 상대법이 있음 (숨김은 회수하지 않고 완전 삭제만)
  select 'proposal:' || p.id, 'doc_edit', p.id::text, public.xp_rule('doc_edit'), p.reviewed_at, p.target_champion, p.counter_champion
  from public.edit_proposals p join public.counters c on c.id = p.counter_id
  where p.proposer_id = p_user and p.type = 'doc_edit' and p.status = 'approved'
  union all
  -- 빌드(예전 승인): 공개 중, 새 상대법의 첫 빌드는 상대법 +100에 포함
  select 'build:' || b.id, 'build', b.id::text, public.xp_rule('build'), b.reviewed_at, c.target_champion, c.counter_champion
  from public.builds b join public.counters c on c.id = b.counter_id
  where b.author_id = p_user and b.status = 'approved' and b.proposal_id is null and not b.wiki
  union all
  -- 위키 등록(038): 새 상대법 +100(공개 중, 첫 빌드 포함) · 새 빌드 +30(공개 중, 첫 빌드 제외)
  --   그날(한국 시간) 먼저 등록한 순서대로 합계 create_daily_cap까지 — 하나가 숨겨지면 다음 것이 들어온다
  select w.source_key, w.kind, w.ref_id, w.amount, w.at, w.target_champion, w.counter_champion
  from (
    select k.*, sum(k.amount) over (
      partition by (k.at at time zone 'Asia/Seoul')::date order by k.at, k.source_key) as run
    from (
      select 'matchup:' || c.id as source_key, 'new_matchup' as kind, c.id::text as ref_id, public.xp_rule('new_counter') as amount,
             c.created_at as at, c.target_champion, c.counter_champion
      from public.counters c
      where c.proposed_by = p_user and c.wiki and c.status = 'approved'
      union all
      select 'build:' || b.id, 'build', b.id::text, public.xp_rule('build'), b.created_at, c.target_champion, c.counter_champion
      from public.builds b join public.counters c on c.id = b.counter_id
      where b.author_id = p_user and b.wiki and b.status = 'approved' and b.id is distinct from c.first_build_id
    ) k
  ) w
  where w.run <= coalesce(public.xp_rule('create_daily_cap'), 200)
  union all
  -- 추천: 처음 누른 추천만, 받은 사람 기준 하루(한국 시간) 상한 — 상한은 지워진 빌드의 추천까지 넣고 센다
  select 'vote:' || v.id, 'vote', v.build_id::text, public.xp_rule('vote'), v.created_at, c.target_champion, c.counter_champion
  from (
    select l.*, row_number() over (
      partition by (l.created_at at time zone 'Asia/Seoul')::date order by l.created_at, l.id) as rn
    from public.build_vote_log l
    where l.author_id = p_user and l.first_up
  ) v
  join public.builds b on b.id = v.build_id
  join public.counters c on c.id = b.counter_id
  where v.rn <= public.xp_rule('vote_daily_cap') / greatest(public.xp_rule('vote'), 1)
  union all
  -- 게시판 글: 보이는 글(숨김·삭제 아님)을 그날(한국 시간) 먼저 쓴 순서대로 상한까지
  select 'post:' || p.id, 'post', p.id::text, public.xp_rule('post'), p.created_at, null::text, null::text
  from (
    select p.id, p.created_at, row_number() over (
      partition by (p.created_at at time zone 'Asia/Seoul')::date order by p.created_at, p.id) as rn
    from public.posts p
    where p.author_id = p_user and p.status = 'visible' and p.deleted_at is null
  ) p
  where p.rn <= public.xp_rule('post_daily_cap') / greatest(public.xp_rule('post'), 1)
  union all
  -- 댓글: 게시판 댓글 + 문서 댓글(숨김·삭제 아님)을 합쳐 그날 먼저 쓴 순서대로 상한까지
  select x.source_key, x.kind, x.ref_id, public.xp_rule('comment'), x.created_at, x.target_champion, x.counter_champion
  from (
    select y.*, row_number() over (
      partition by (y.created_at at time zone 'Asia/Seoul')::date order by y.created_at, y.kind, y.id) as rn
    from (
      select 'comment:' || c.id as source_key, 'comment' as kind, c.id::text as ref_id, c.id, c.created_at,
             null::text as target_champion, null::text as counter_champion
      from public.post_comments c
      where c.author_id = p_user and c.status = 'visible' and c.deleted_at is null
      union all
      select 'doc_comment:' || d.id, 'doc_comment', d.counter_id || ':' || d.id, d.id, d.created_at, k.target_champion, k.counter_champion
      from public.doc_comments d join public.counters k on k.id = d.counter_id
      where d.author_id = p_user and d.status = 'visible' and d.deleted_at is null
    ) y
  ) x
  where x.rn <= public.xp_rule('comment_daily_cap') / greatest(public.xp_rule('comment'), 1)
  union all
  -- 092 상대법 요청 해결: 요청을 완료시킨 빌드(공개 중, 상대법도 공개)의 작성자. 완료 때 고정한 rewardable만.
  --   그날(한국 시간, 완료 시각) 먼저 완료한 순서대로 request_solve_daily_cap까지 — 하나가 숨겨지면 다음 것이 들어온다
  select 'request:' || r.id, 'request_solved', r.id::text, coalesce(public.xp_rule('request_solve'), 20), r.solved_at, r.target_champion, r.counter_champion
  from (
    select q.id, q.solved_at, q.target_champion, q.counter_champion, row_number() over (
      partition by (q.solved_at at time zone 'Asia/Seoul')::date order by q.solved_at, q.id) as rn
    from public.build_requests q
    join public.builds b on b.id = q.solved_build_id
    join public.counters c on c.id = b.counter_id
    where b.author_id = p_user and q.status = 'done' and q.rewardable and b.status = 'approved' and c.status = 'approved'
  ) r
  where r.rn <= coalesce(public.xp_rule('request_solve_daily_cap'), 60) / greatest(coalesce(public.xp_rule('request_solve'), 20), 1);
$function$
;

CREATE OR REPLACE FUNCTION public.xp_reason(p_kind text, p_ref text, p_want integer, p_have integer, p_seen boolean)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  st text;
  cst text;
  del timestamptz;
begin
  if p_want > 0 and p_have > 0 then
    return '규칙 변경';
  end if;
  if p_want > 0 then
    return case when p_seen then '다시 공개·승인' else null end;
  end if;
  -- 회수
  if p_kind in ('new_counter', 'doc_edit') then
    select p.status, c.status into st, cst
    from public.edit_proposals p left join public.counters c on c.id = p.counter_id where p.id = p_ref::bigint;
    if not found or cst is null then return '상대법 삭제'; end if;
    if st = 'revoked' or cst = 'hidden' then return '상대법 숨김 (승인 취소)'; end if;
    return '승인 취소';
  elsif p_kind = 'new_matchup' then  -- 038
    select status into cst from public.counters where id = p_ref::bigint;
    if not found then return '상대법 삭제'; end if;
    if cst = 'hidden' then return '상대법 숨김'; end if;
    return '규칙 변경';
  elsif p_kind = 'build' then
    select status into st from public.builds where id = p_ref::bigint;
    if not found then return '상대법 삭제'; end if;
    if st = 'hidden' then return '빌드 숨김'; end if;
    return '승인 취소';
  elsif p_kind = 'vote' then
    if not exists (select 1 from public.builds where id = p_ref::bigint) then return '빌드 삭제 (상대법 삭제)'; end if;
    return '규칙 변경';
  elsif p_kind = 'post' then
    select status, deleted_at into st, del from public.posts where id = p_ref::bigint;
    if not found or del is not null then return '글 삭제'; end if;
    if st = 'hidden' then return '글 숨김'; end if;
    return '규칙 변경';
  elsif p_kind = 'comment' then
    select status, deleted_at into st, del from public.post_comments where id = p_ref::bigint;
    if not found or del is not null then return '댓글 삭제'; end if;
    if st = 'hidden' then return '댓글 숨김'; end if;
    return '규칙 변경';
  elsif p_kind = 'doc_comment' then
    if not exists (select 1 from public.counters where id = split_part(p_ref, ':', 1)::bigint) then return '상대법 삭제'; end if;
    select status, deleted_at into st, del from public.doc_comments where id = split_part(p_ref, ':', 2)::bigint;
    if not found or del is not null then return '댓글 삭제'; end if;
    if st = 'hidden' then return '댓글 숨김'; end if;
    return '규칙 변경';
  elsif p_kind = 'request_solved' then  -- 092 상대법 요청 해결
    select b.status, c.status into st, cst
      from public.build_requests q left join public.builds b on b.id = q.solved_build_id left join public.counters c on c.id = b.counter_id
     where q.id = p_ref::bigint;
    if not found then return '요청 삭제'; end if;
    if st is null then return '빌드 삭제'; end if;
    if st = 'hidden' then return '빌드 숨김'; end if;
    if cst is distinct from 'approved' then return '상대법 숨김'; end if;
    return '규칙 변경';
  end if;
  return null;
end;
$function$
;

commit;
