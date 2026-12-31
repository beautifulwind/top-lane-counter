-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_withdraw_notice_names_after.sql)
-- 086 (SPEC 6-155): 탈퇴 알림 속 닉네임(N1) · 껍데기 글 숨김 사유·신고·알림 속 제목(N4) · 사진 바꾼 시각 이틀 정리(N2) · 제한 중 장인 신청 취소(N3)
--   1. 탈퇴 시나리오: 탈퇴하는 장인 W가 탈퇴 정리 대상 표 전부에 줄을 가진 상태를 만들고(빠진 표가 없는지 먼저 확인),
--      085 본문(되돌리기 블록)으로 탈퇴한 결과와 086 본문으로 탈퇴한 결과를 "모든 표"에서 비교한다.
--      → 지우는 대상·익명으로 남기는 대상이 하나도 빠지거나 늘지 않고, 다른 점은 086이 의도한 셋(알림 문장, 껍데기 글 hidden_note, 껍데기 글 대상 신고)뿐.
--   2. 의도한 변경: 팔로워·운영자 알림 문장, 껍데기 글 알림 제목, 다른 사람 것은 그대로
--   3. N2 influencer_daily 6번 단계  4. N3 제한 중 취소(닉네임 되돌림), 다른 제한 검사는 그대로
--   5. 함수 수 그대로, 되돌리기 블록으로 085 본문(지문 5개), 다른 함수 지문 그대로, 다시 실행하면 멈춤
\set ON_ERROR_STOP 1
\set QUIET 1
\set OP '00000000-0000-0000-0000-000000000b01'
\set W  '00000000-0000-0000-0000-000000000b02'
\set F  '00000000-0000-0000-0000-000000000b03'
\set M  '00000000-0000-0000-0000-000000000b04'
\set X  '00000000-0000-0000-0000-000000000b05'
\set R  '00000000-0000-0000-0000-000000000b06'
\set Y  '00000000-0000-0000-0000-000000000b07'
insert into auth.users (id, email) values
  (:'OP', 'op@x.com'), (:'W', 'w@x.com'), (:'F', 'f@x.com'), (:'M', 'm@x.com'), (:'X', 'x@x.com'), (:'R', 'r@x.com'), (:'Y', 'y@x.com');
insert into auth.identities (user_id, provider, provider_id) values (:'W', 'google', 'g-w086'), (:'M', 'google', 'g-m086');
update public.profiles set nickname = '운영', role = 'admin' where id = :'OP';
update public.profiles set nickname = '탈퇴장인', influencer = 'pro', influencer_at = now(), photo_path = :'W' || '/photo.webp', photo_updated_at = now() where id = :'W';
update public.profiles set nickname = '팬', main_title = null where id = :'F';
update public.profiles set nickname = '남은회원' where id = :'M';
update public.profiles set nickname = '다른장인', influencer = 'creator', influencer_at = now() where id = :'X';
update public.profiles set nickname = '신청자' where id = :'R';
update public.profiles set nickname = '유명인' where id = :'Y';

create function pg_temp.counts() returns text language sql stable as $$
  with f as (select p.oid, p.prosrc, p.provolatile, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig
               from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
                and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute')))
  select (select count(*) from f where provolatile = 'v')
    || '/' || (select count(*) from f where provolatile = 'v' and (prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                                             or prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);'))
    || '/' || (select count(*) from f where provolatile = 'v' and exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = f.sig))
    || '/' || (select count(*) from f where provolatile in ('s', 'i')) $$;
-- 바꾼 5개를 뺀 모든 함수 지문 (권한·설정 포함)
create function pg_temp.fn_fp() returns text language sql stable as $$
  select count(*) || '/' || md5(string_agg(p.proname || '(' || oidvectortypes(p.proargtypes) || ')' || pg_get_function_result(p.oid) || p.provolatile::text
           || replace(p.prosrc, E'\r', '') || p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '') || coalesce(array_to_string(p.proacl, ','), ''),
           '|' order by p.proname, oidvectortypes(p.proargtypes)))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind in ('f', 'p')
     and p.proname not in ('withdraw_cleanup', 'board_on_profile_delete', 'influencer_daily', 'restriction_guard', 'cancel_influencer_application') $$;
-- 바꾼 5개 함수 본문 지문 (085 본문과 몇 개가 같은지 / 086 본문과 몇 개가 같은지)
create function pg_temp.five() returns text language sql stable as $$
  select count(*) filter (where md5(replace(prosrc, E'\r', '')) = any (array['0edeaa12f8d7d12834491c05d99c2890', 'dd27d6c8f4d3d827c7984c907bff1eda',
           'aa5931ee527089d4c910dd132324e505', '067e8916e43e9a5219b731c814ad5144', 'e211f8e13016e63e109efe8f65886b70'])) || '/'
      || count(*) filter (where prosrc like '%(086)%')
    from pg_proc where oid in ('public.withdraw_cleanup(uuid)'::regprocedure, 'public.board_on_profile_delete()'::regprocedure,
                               'public.influencer_daily()'::regprocedure, 'public.restriction_guard()'::regprocedure,
                               'public.cancel_influencer_application(bigint)'::regprocedure) $$;
-- 권한·설정(보안) 그대로인지: 5개 함수의 security definer · search_path · 실행 권한
create function pg_temp.five_attrs() returns text language sql stable as $$
  select string_agg(proname || ':' || prosecdef::text || ':' || coalesce(array_to_string(proconfig, ','), '') || ':' || coalesce(array_to_string(proacl, ','), ''), '|' order by proname)
    from pg_proc where oid in ('public.withdraw_cleanup(uuid)'::regprocedure, 'public.board_on_profile_delete()'::regprocedure,
                               'public.influencer_daily()'::regprocedure, 'public.restriction_guard()'::regprocedure,
                               'public.cancel_influencer_application(bigint)'::regprocedure) $$;
select pg_temp.fn_fp() as fn0, pg_temp.five_attrs() as attrs0 \gset

-- ===== 0. 준비: 탈퇴할 장인 W가 탈퇴 정리 대상 표 "전부"에 줄을 갖게 한다 =====
-- 줄을 많이 넣으려고 검사 트리거를 끄고(replica) 직접 넣는다. 탈퇴는 트리거를 켠 뒤(origin) 실행한다.
create temp table ids (name text primary key, id bigint);
insert into ids select 'counter', min(id) from public.counters;
insert into ids select 'fixture_build', min(id) from public.builds;
set session_replication_role = replica;
-- 빌드: W의 공개 빌드 2개(팔로워 알림 대상 · 다른 장인 대조용은 X), 미공개(대기·거절) 2개
insert into public.builds (counter_id, author_id, runes, summoner_spells, max_skill, patch, status, name, revision_note)
select c.id, :'W', b.runes, b.summoner_spells, b.max_skill, b.patch, s.status, s.name, s.note
  from public.builds b, public.counters c,
       (values ('approved', 'w_pub', null), ('approved', 'w_pub2', null), ('pending', 'w_pending', null), ('revision_requested', 'w_rev', '고쳐 주세요')) s(status, name, note)
 where b.id = (select id from ids where name = 'fixture_build') and c.id = (select id from ids where name = 'counter');
insert into public.builds (counter_id, author_id, runes, summoner_spells, max_skill, patch, status, name)
select b.counter_id, :'X', b.runes, b.summoner_spells, b.max_skill, b.patch, 'approved', 'x_pub' from public.builds b where b.id = (select id from ids where name = 'fixture_build');
insert into ids select name, id from public.builds where name in ('w_pub', 'w_pub2', 'w_pending', 'w_rev', 'x_pub');
-- 글: W의 껍데기가 될 글(다른 사람 댓글 있음, 운영진 숨김 사유 있음) · 그냥 지워질 글 / M의 글
insert into public.posts (author_id, title, body, hidden_note, hidden_by, hidden_at) values (:'W', '탈퇴장인의 긴 제목이 들어간 껍데기 글입니다', '본문', '탈퇴장인 욕설로 숨김', :'OP', now());
insert into ids select 'shell_post', max(id) from public.posts where author_id = :'W';
insert into public.posts (author_id, title, body) values (:'W', '그냥 지워질 글', '본문');
insert into ids select 'plain_post', max(id) from public.posts where author_id = :'W';
insert into public.posts (author_id, title, body) values (:'M', '남은회원의 글', '본문');
insert into ids select 'm_post', max(id) from public.posts where author_id = :'M';
insert into public.post_comments (post_id, author_id, body) select id, :'M', 'M의 댓글' from ids where name = 'shell_post';
insert into public.post_comments (post_id, author_id, body) select id, :'W', 'W의 댓글' from ids where name = 'm_post';
insert into public.doc_comments (counter_id, author_id, body) select id, :'W', 'W의 문서 댓글' from ids where name = 'counter';
insert into public.reports (reporter_id, reason, post_id) select :'M', 'abuse', id from ids where name = 'shell_post';
insert into public.reports (reporter_id, reason, post_id) select :'M', 'spam', id from ids where name = 'plain_post';
insert into public.reports (reporter_id, reason, post_id) select :'W', 'spam', id from ids where name = 'm_post';
insert into public.reports (reporter_id, reason, comment_id) select :'F', 'spam', id from public.post_comments where author_id = :'M';
insert into public.post_votes (post_id, user_id) select id, :'W' from ids where name = 'm_post';
insert into public.build_votes (build_id, user_id, value) select id, :'W', 1 from ids where name = 'x_pub';
insert into public.build_vote_log (build_id, counter_id, voter_id, author_id, new_value)
select b.id, b.counter_id, :'W', :'X', 1 from public.builds b where b.name = 'x_pub';
insert into public.hide_log (author_id, kind, target_id) select :'W', 'post', id from ids where name = 'shell_post';
insert into public.board_attachments (author_id, path, mime, size, post_id) select :'W', 'w/a.webp', 'image/webp', 100, id from ids where name = 'plain_post';
insert into public.board_last_write (user_id) values (:'W');
insert into public.wiki_last_write (user_id) values (:'W');
insert into public.build_editors (build_id, user_id) select id, :'W' from ids where name = 'x_pub';
insert into public.build_revisions (build_id, counter_id, editor_id, kind, after, version)
select b.id, b.counter_id, :'W', 'edit', '{}'::jsonb, 1 from public.builds b where b.name = 'x_pub';
insert into public.build_bookmarks (user_id, build_id) select :'W', id from ids where name = 'x_pub';
insert into public.wiki_reports (counter_id, reporter_id, reason) select id, :'W', 'wrong' from ids where name = 'counter';
insert into public.edit_proposals (type, target_champion, counter_champion, proposer_id, content) values ('new_counter', 'Darius', 'Garen', :'W', '{}'::jsonb);
-- 알림: W 본인 것 / 팔로워 F가 받은 W 새 빌드(한 번·묶음) / 대조: F가 받은 다른 장인 X의 새 빌드 / 운영자가 받은 신청 알림(W · 대조 R)
--       / M이 받은 껍데기 글 답글 알림, 운영자가 받은 껍데기 글 새 글 알림 / 대조: M 글의 새 글 알림
insert into public.notifications (user_id, kind, message) values (:'W', 'build_edited', 'W 본인 알림');
insert into public.notifications (user_id, kind, message, build_id, counter_id)
select :'F', 'followed_build_created', '팔로우한 장인 탈퇴장인의 새 빌드가 올라왔습니다.', b.id, b.counter_id from public.builds b where b.name = 'w_pub';
insert into public.notifications (user_id, kind, message, build_id, counter_id)
select :'M', 'followed_build_created', '팔로우한 장인 탈퇴장인의 새 빌드가 3개 올라왔습니다.', b.id, b.counter_id from public.builds b where b.name = 'w_pub2';
insert into public.notifications (user_id, kind, message, build_id, counter_id)
select :'F', 'followed_build_created', '팔로우한 장인 다른장인의 새 빌드가 올라왔습니다.', b.id, b.counter_id from public.builds b where b.name = 'x_pub';
insert into public.notifications (user_id, kind, message) values
  (:'OP', 'influencer_applied', '장인 인증 신청이 들어왔습니다. (탈퇴장인 ' || chr(183) || ' 프로게이머)'),
  (:'OP', 'influencer_applied', '장인 인증 신청이 들어왔습니다. (예전희망 ' || chr(183) || ' 크리에이터)'),
  (:'OP', 'influencer_applied', '장인 인증 신청이 들어왔습니다. (탈퇴장인2 ' || chr(183) || ' 크리에이터)'),
  (:'OP', 'influencer_applied', '장인 인증 신청이 들어왔습니다. (신청자 ' || chr(183) || ' 프로게이머)');
insert into public.notifications (user_id, kind, message, post_id)
select :'M', 'comment_reply', chr(12300) || public.post_snippet(p.title) || chr(12301) || '에 쓴 내 댓글에 새 답글이 달렸습니다.', p.id from public.posts p where p.id = (select id from ids where name = 'shell_post');
insert into public.notifications (user_id, kind, message, post_id)
select :'OP', 'post_created', '새 글이 올라왔습니다. ' || chr(12300) || public.post_snippet(p.title) || chr(12301), p.id from public.posts p where p.author_id is not null;
insert into public.build_edit_notices (notification_id, user_id, build_id, audience, last_kind, editor_id, author_id)
select n.id, :'W', b.id, 'author', 'edit', :'X', :'W' from public.notifications n, public.builds b where n.user_id = :'W' and b.name = 'w_pub';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:'W', 'https://push.example/w', 'k', 'a');
insert into public.push_settings (user_id) values (:'W');
insert into public.device_push_tokens (user_id, platform, token) values (:'W', 'android', repeat('w', 40));
insert into public.xp_events (user_id, type, amount) values (:'W', 'post', 5);
insert into public.user_titles (user_id, title_key) values (:'W', 'top_addict');
insert into public.user_blocks (blocker_id, blocked_id) values (:'W', :'M'), (:'M', :'W');
insert into public.influencer_follows (follower_id, influencer_id) values (:'F', :'W'), (:'W', :'X');
insert into public.member_follows (follower_id, member_id) values (:'W', :'F'), (:'M', :'F');
insert into public.new_follower_counted (influencer_id, follower_id) values (:'W', :'F'), (:'X', :'W');
insert into public.follow_rate (user_id) values (:'W');
insert into public.user_champions (user_id, champion) values (:'W', 'Garen');
insert into public.inquiries (user_id, category, body) values (:'W', 'other', '문의 내용입니다');
insert into public.inquiry_quota (user_id, day) values (:'W', current_date);
insert into public.nickname_changes (user_id, old_nickname, new_nickname) values (:'W', '예전희망', '탈퇴장인2');
insert into public.ext_links (owner_id, url, host) values (:'W', 'https://youtube.com/@w086', 'youtube.com');
insert into public.link_reports (link_id, reporter_id, reason) select id, :'M', 'spam' from public.ext_links where owner_id = :'W';
insert into public.ext_links (owner_id, url, host) values (:'X', 'https://youtube.com/@x086', 'youtube.com');
insert into public.link_reports (link_id, reporter_id, reason) select id, :'W', 'not_own' from public.ext_links where owner_id = :'X';
insert into public.user_warnings (user_id, memo) values (:'W', '경고 메모');
insert into public.user_restrictions (user_id, reason, days, starts_at, ends_at) values (:'W', '제한 사유', 1, now() - interval '2 days', now() - interval '1 day');
insert into public.profile_photo_changes (user_id, created_at) values (:'W', now() - interval '5 days'), (:'W', now() - interval '1 hour'),
                                                                     (:'M', now() - interval '3 days'), (:'M', now() - interval '1 day');
insert into public.profile_photo_reports (owner_id, photo_path, reporter_id, reason) values (:'W', :'W' || '/photo.webp', :'M', 'obscene');
insert into public.member_page_notices (user_id) values (:'W');
insert into public.influencer_applications (user_id, kind, nickname, old_nickname, channel_url, channel_key, status, expires_at, ended_at, review_note, reviewed_by)
values (:'W', 'pro', '탈퇴장인', '예전희망', 'https://youtube.com/@w086', 'youtube.com/@w086', 'approved', now(), now(), '확인 탈퇴장인', :'OP');
insert into public.moderation_log (actor_id, actor_nickname, actor_role, action, target_kind, target_id, target_nickname, note)
values (:'OP', '운영', 'admin', 'rename_member', 'user', :'W', '탈퇴장인', '예전희망 → 탈퇴장인'),
       (:'OP', '운영', 'admin', 'hide', 'post', (select id from ids where name = 'm_post')::text, null, '대조용');
insert into public.reaction_notices (kind, target, actor_id) values ('post_voted', (select id from ids where name = 'm_post')::text, :'W');  -- 089: W가 남의 글을 추천한 기록
insert into public.build_ratings (build_id, user_id, score) select id, :'W', 70 from ids where name = 'x_pub';  -- 090: W가 남의 빌드에 매긴 신뢰도
insert into public.build_requests (target_champion, counter_champion) values ('Darius', 'Nami'), ('Darius', 'Sona');  -- 092: 상대법 요청 (Nami는 W 혼자, Sona는 W가 신고)
insert into public.build_request_members (request_id, user_id) select id, :'W' from public.build_requests where counter_champion = 'Nami';
insert into public.build_request_reports (request_id, reporter_id, reason) select id, :'W', 'spam' from public.build_requests where counter_champion = 'Sona';
set session_replication_role = origin;

-- 탈퇴 정리에 걸리는 표(사용자·프로필을 가리키는 FK가 있는 표 + 이름으로 묶인 표) 전부에 W의 줄이 있는지 — 빠진 표가 있으면 시나리오를 고칠 것
create temp table w_tables as
select distinct c.conrelid::regclass::text as tbl, a.attname as col
  from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any (c.conkey)
 where c.contype = 'f' and c.confrelid in ('auth.users'::regclass, 'public.profiles'::regclass)
   and c.conrelid not in ('public.counters'::regclass, 'public.matchup_docs'::regclass, 'public.doc_revisions'::regclass, 'public.offmeta_champions'::regclass,
                          'public.counter_status_log'::regclass, 'public.counter_deletions'::regclass, 'public.build_status_log'::regclass,
                          'public.proposal_reviewing'::regclass, 'public.follow_notify_queue'::regclass, 'public.reports'::regclass);
-- (빠진 표: 상대법·문서 기록·운영 처리 기록처럼 W와 상관없이 같은 규칙(FK set null)인 표, 운영자만 쓰는 표, 1분마다 비우는 대기열. reports는 reporter·handled_by가 따로라 아래에서 셈)
create function pg_temp.w_rows() returns text language plpgsql as $$
declare r record; n bigint; missing text := '';
begin
  for r in select tbl, string_agg(col, ',') as cols from w_tables group by tbl order by tbl loop
    execute format('select count(*) from %s where %s', r.tbl,
                   (select string_agg(format('%I = %L::uuid', c, '00000000-0000-0000-0000-000000000b02'), ' or ') from unnest(string_to_array(r.cols, ',')) c)) into n;
    if n = 0 then missing := missing || r.tbl || ' '; end if;
  end loop;
  return missing;
end $$;
select t.ok('준비: 탈퇴 정리 대상 표 전부(' || (select count(distinct tbl) from w_tables) || '개)에 W의 줄이 있음 (빠진 표: ' || pg_temp.w_rows() || ')', pg_temp.w_rows() = '');
select t.ok('준비: 탈퇴 정리 대상 표 46개 (089 reaction_notices · 090 build_ratings · 092 build_request_members·build_request_reports 포함 - 새 표가 생기면 이 시나리오와 reset 스크립트를 함께 고칠 것)', (select count(distinct tbl) from w_tables) = 46);

-- 모든 표 지문: public 표 전부 + auth.users·identities + storage.objects.
-- 086이 일부러 바꾸는 칸·줄은 뺀 지문(base)과 그 칸만의 지문(diff)을 따로 낸다.
create temp table shells as select id from ids where name = 'shell_post';
create function pg_temp.snap(p_mode text) returns text language plpgsql as $$
declare r record; q text; one text; acc text := '';
begin
  for r in select c.oid::regclass::text as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where c.relkind = 'r' and (s.nspname = 'public' or c.oid in ('auth.users'::regclass, 'auth.identities'::regclass, 'storage.objects'::regclass))
            order by 1 loop
    q := case
      when p_mode = 'base' and r.t = 'notifications' then 'select (to_jsonb(x) - ''message'')::text as v from public.notifications x'
      when p_mode = 'base' and r.t = 'posts' then 'select (to_jsonb(x) - ''hidden_note'')::text as v from public.posts x'
      when p_mode = 'base' and r.t = 'reports' then 'select to_jsonb(x)::text as v from public.reports x where x.post_id is null or x.post_id not in (select id from shells)'
      when p_mode = 'base' then format('select to_jsonb(x)::text as v from %s x', r.t)
      when r.t = 'notifications' then 'select jsonb_build_object(''id'', id, ''message'', message)::text as v from public.notifications'
      when r.t = 'posts' then 'select jsonb_build_object(''id'', id, ''hidden_note'', hidden_note)::text as v from public.posts'
      when r.t = 'reports' then 'select to_jsonb(x)::text as v from public.reports x where x.post_id in (select id from shells)'
      else null end;
    if q is null then continue; end if;
    execute format('select %L || '':'' || count(*) || '':'' || coalesce(md5(string_agg(v, ''|'' order by v)), ''-'') from (%s) y', r.t, q) into one;
    acc := acc || one || E'\n';
  end loop;
  return acc;
end $$;
-- 표마다 줄 수만 (차이가 나면 어느 표인지 보이게)
create function pg_temp.table_counts() returns text language plpgsql as $$
declare r record; n bigint; acc text := '';
begin
  for r in select c.oid::regclass::text as t from pg_class c join pg_namespace s on s.oid = c.relnamespace
            where c.relkind = 'r' and (s.nspname = 'public' or c.oid in ('auth.users'::regclass, 'auth.identities'::regclass, 'storage.objects'::regclass))
            order by 1 loop
    execute format('select count(*) from %s', r.t) into n;
    acc := acc || r.t || '=' || n || ' ';
  end loop;
  return acc;
end $$;
select pg_temp.table_counts() as counts_before \gset

-- ===== 1. 085 본문으로 탈퇴 ↔ 086 본문으로 탈퇴: 모든 표 비교 =====
begin;  -- 한 거래 안에서 둘 다 실행 → now()가 같아 시각 칸도 그대로 비교된다
savepoint before_withdraw;
-- 되돌리기 블록(086 파일 그대로)으로 085 본문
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

  -- 글 (040 그대로)
  update public.posts p
     set title = '', body = '', deleted_at = coalesce(p.deleted_at, now()), delete_kind = coalesce(p.delete_kind, 'author'),
         delete_note = null, up_count = 0
   where p.author_id = old.id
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

  return jsonb_build_object('expired', n_expired, 'expiring_notified', n_warned, 'nickname_reset', n_reset, 'purged', n_purged,
                            'nickname_holds_purged', n_holds);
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
begin
  if me is null then
    raise exception '로그인해 주세요.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.influencer_applications where id = p_id and user_id = me) then
    raise exception '신청을 찾지 못했습니다.' using errcode = 'P0002';
  end if;
  return public.influencer_close(p_id, 'cancelled', null, false, false);
end;
$function$;
select t.ok('되돌리기 블록: 5개 함수가 085 본문 (085 지문 일치 / 086 표시 남음 = ' || pg_temp.five() || ')', pg_temp.five() = '5/0');
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 되돌리기 블록: 다른 함수 지문·5개 함수 권한·설정 그대로, 함수 수 107/32/75/74 (' || pg_temp.counts() || ')',
  pg_temp.fn_fp() = :'fn0' and pg_temp.five_attrs() = :'attrs0' and pg_temp.counts() = '114/35/79/78');
select public.withdraw_account_unchecked(:'W');
select pg_temp.snap('base') as old_base, pg_temp.snap('diff') as old_diff, pg_temp.table_counts() as old_counts,
       (select count(*) from public.profile_photo_changes) as old_photo \gset
rollback to savepoint before_withdraw;
select t.ok('거래 되돌림 뒤: 086 본문으로 돌아옴 (' || pg_temp.five() || ')', pg_temp.five() = '0/5' and pg_temp.table_counts() = :'counts_before');
select public.withdraw_account_unchecked(:'W');
select pg_temp.snap('base') as new_base, pg_temp.snap('diff') as new_diff, pg_temp.table_counts() as new_counts \gset

select t.ok('W 계정은 두 경우 모두 지워짐', not exists (select 1 from auth.users where id = :'W') and not exists (select 1 from public.profiles where id = :'W'));
select t.ok('지우는 대상·남기는 대상이 같음: reports 말고 모든 표의 줄 수가 같고, reports는 껍데기 글 대상 신고 1줄만 적음',
  regexp_replace(:'old_counts', '(^| )reports=[0-9]+ ', '\1') = regexp_replace(:'new_counts', '(^| )reports=[0-9]+ ', '\1')
  and substring(:'old_counts' from '(?:^| )reports=([0-9]+) ')::int = substring(:'new_counts' from '(?:^| )reports=([0-9]+) ')::int + 1);
select t.ok('모든 표의 모든 칸이 같음 (알림 문장·껍데기 글 hidden_note·껍데기 글 대상 신고 빼고)', :'old_base' = :'new_base');
select t.ok('다른 점은 의도한 셋뿐: 지문이 다른 표 = notifications · posts · reports',
  (select string_agg(split_part(o, ':', 1), ',' order by 1) from unnest(string_to_array(:'old_diff', E'\n')) with ordinality a(o, i)
     join unnest(string_to_array(:'new_diff', E'\n')) with ordinality b(n, j) on i = j where o <> n) = 'notifications,posts,reports');
select t.ok('탈퇴 정리 대상 표 전부에 W의 줄이 하나도 없음 (cascade·set null 그대로)', pg_temp.w_rows() = (select string_agg(tbl, ' ' order by tbl) || ' ' from (select distinct tbl from w_tables) x));

-- ===== 2. 의도한 변경 (086) =====
select t.ok('N1 팔로워 알림: W 빌드 알림 2개(한 번·묶음)가 「팔로우한 장인(탈퇴한 사용자)의 …」, 닉네임 없음',
  (select string_agg(message, ' / ' order by id) from public.notifications where kind = 'followed_build_created' and build_id in (select id from ids where name in ('w_pub', 'w_pub2')))
    = '팔로우한 장인(탈퇴한 사용자)의 새 빌드가 올라왔습니다. / 팔로우한 장인(탈퇴한 사용자)의 새 빌드가 3개 올라왔습니다.');
select t.ok('N1 대조: 다른 장인 X의 새 빌드 알림은 그대로',
  exists (select 1 from public.notifications where kind = 'followed_build_created' and message = '팔로우한 장인 다른장인의 새 빌드가 올라왔습니다.'));
select t.ok('N1 운영자 신청 알림: W가 썼던 닉네임 3개(지금·변경 기록·신청)는 「탈퇴한 사용자」, 다른 신청자는 그대로',
  (select string_agg(message, ' / ' order by id) from public.notifications where kind = 'influencer_applied')
    = '장인 인증 신청이 들어왔습니다. (탈퇴한 사용자 ' || chr(183) || ' 프로게이머) / 장인 인증 신청이 들어왔습니다. (탈퇴한 사용자 ' || chr(183) || ' 크리에이터) / '
   || '장인 인증 신청이 들어왔습니다. (탈퇴한 사용자 ' || chr(183) || ' 크리에이터) / 장인 인증 신청이 들어왔습니다. (신청자 ' || chr(183) || ' 프로게이머)');
select t.ok('N1: 알림 문장 어디에도 「탈퇴장인」·「예전희망」이 남지 않음', not exists (select 1 from public.notifications where message like '%탈퇴장인%' or message like '%예전희망%'));
select t.ok('N4 껍데기 글: 제목·본문·숨김 사유 비움, 작성자 비움, 지운 때 있음',
  (select title = '' and body = '' and hidden_note is null and author_id is null and deleted_at is not null from public.posts where id = (select id from ids where name = 'shell_post')));
select t.ok('N4 껍데기 글 대상 신고는 지움, 그 글에 달린 다른 사람 댓글 대상 신고는 그대로',
  not exists (select 1 from public.reports where post_id = (select id from ids where name = 'shell_post'))
  and exists (select 1 from public.reports where comment_id is not null and reporter_id = :'F'));
select t.ok('N4 알림 속 글 제목: 껍데기 글의 답글·새 글 알림은 「삭제된 글」, 남은회원 글 알림은 그대로',
  (select string_agg(message, ' / ' order by id) from public.notifications where post_id = (select id from ids where name = 'shell_post'))
    = chr(12300) || '삭제된 글' || chr(12301) || '에 쓴 내 댓글에 새 답글이 달렸습니다. / 새 글이 올라왔습니다. ' || chr(12300) || '삭제된 글' || chr(12301)
  and exists (select 1 from public.notifications where kind = 'post_created' and message = '새 글이 올라왔습니다. ' || chr(12300) || '남은회원의 글' || chr(12301)));
select t.ok('그냥 지워질 글은 지워지고 그 글의 알림·신고도 함께(cascade, 085와 같음)',
  not exists (select 1 from public.posts where id = (select id from ids where name = 'plain_post'))
  and not exists (select 1 from public.notifications where post_id = (select id from ids where name = 'plain_post')));
select t.ok('사진 바꾼 시각: 탈퇴는 W 줄만 지움(085와 같음), M 줄 2개는 매일 작업 전까지 그대로',
  (select count(*) from public.profile_photo_changes) = :old_photo and (select count(*) from public.profile_photo_changes where user_id = :'M') = 2);
rollback;

-- ===== 3. N2 매일 작업 6번 단계 =====
select public.influencer_daily() ->> 'photo_changes_purged' as purged_photo \gset
select t.ok('influencer_daily: 이틀 지난 사진 시각 2줄(W 5일·M 3일) 정리, 하루·1시간 전 줄은 남김',
  :'purged_photo' = '2'
  and (select string_agg(user_id::text || ':' || (created_at > now() - interval '2 days')::text, ',' order by user_id, created_at) from public.profile_photo_changes)
      = :'W' || ':true,' || :'M' || ':true');
select t.ok('influencer_daily: 다른 단계 결과 키 그대로 + photo_changes_purged',
  (select array_agg(k order by k) from jsonb_object_keys(public.influencer_daily()) k)
    = array['expired', 'expiring_notified', 'nickname_holds_purged', 'nickname_reset', 'photo_changes_purged', 'purged']);

-- ===== 4. N3 활동 제한 중 장인 신청 취소 =====
create function pg_temp.call(u uuid, q text) returns text language plpgsql as $$
declare r text;
begin
  perform set_config('request.jwt.claim.sub', u::text, true);
  execute q into r;
  return coalesce(r, 'ok');
exception when others then
  return sqlstate || ':' || sqlerrm;
end $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
set role authenticated;
select t.ok('R이 Y의 닉네임으로 장인 신청 (신청 중에는 같은 닉네임)', pg_temp.call(:'R', $q$select apply_influencer('pro', '유명인', 'https://youtube.com/@famous086', 'a@b.com')::text$q$) ~ '^[0-9]+$');
reset role;
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'R', '검사용 제한', 3, now() + interval '3 days', :'OP');
set role authenticated;
select t.ok('제한 중: 닉네임 직접 바꾸기는 전처럼 TL423', pg_temp.call(:'R', $q$update public.profiles set nickname = '바꾼이름' where id = auth.uid() returning nickname$q$) like 'TL423:%');
select pg_temp.call(:'R', $q$select cancel_influencer_application((select max(id) from influencer_applications where kind = 'pro' and channel_url = 'https://youtube.com/@famous086'))$q$) as cancel_back \gset
reset role;  -- 확인은 표를 직접 읽으므로 관리자 권한으로
select t.ok('제한 중: 신청 취소가 되고 닉네임이 「신청자」로 돌아감 (086 전에는 TL423)',
  :'cancel_back' = '신청자'
  and (select nickname from public.profiles where id = :'R') = '신청자'
  and (select status from public.influencer_applications where channel_url = 'https://youtube.com/@famous086') = 'cancelled');
set role authenticated;
select t.ok('취소가 끝나면 건너뛰기 설정은 꺼짐 (같은 거래 안에서도)', pg_temp.call(:'R', $q$select coalesce(current_setting('app.restriction_bypass', true), '') || 'x'$q$) = 'x');
select t.ok('취소한 뒤에도 제한 검사 그대로 (닉네임 바꾸기 TL423)',
  pg_temp.call(:'R', $q$update public.profiles set nickname = '또바꿈' where id = auth.uid() returning nickname$q$) like 'TL423:%');
select t.ok('없는 신청 취소는 전처럼 P0002',
  pg_temp.call(:'R', $q$select coalesce((select 'x' from (select cancel_influencer_application(-1)) z), 'y')$q$) like 'P0002:%');
begin;
select pg_temp.call(:'R', $q$select cancel_influencer_application((select max(id) from influencer_applications where channel_url = 'https://youtube.com/@famous086'))$q$) as again \gset
select t.ok('같은 거래 안: 이미 끝난 신청 취소는 TL409, 그 뒤 닉네임 바꾸기는 TL423', :'again' like 'TL409:%'
  and pg_temp.call(:'R', $q$update public.profiles set nickname = '또바꿈2' where id = auth.uid() returning nickname$q$) like 'TL423:%');
rollback;
select t.ok('남의 신청은 여전히 취소 불가', pg_temp.call(:'Y', $q$select cancel_influencer_application((select max(id) from influencer_applications))$q$) like 'P0002:%');
reset role;

-- ===== 5. 함수 수·지문·권한 그대로, 다시 실행하면 멈춤 =====
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 086 뒤: 함수 수 쓰기 107 / 첫 줄 검사 32 / 허용 목록 75 / 읽기 74 (' || pg_temp.counts() || ')', pg_temp.counts() = '114/35/79/78');
select t.ok('086 뒤: 바꾼 5개 말고 다른 함수 지문 그대로 · 5개 함수 권한·설정 그대로 · 086 본문 5개', pg_temp.fn_fp() = :'fn0' and pg_temp.five_attrs() = :'attrs0' and pg_temp.five() = '0/5');
select t.ok('cancel_influencer_application은 허용 목록 그대로, 첫 줄 검사 없음',
  exists (select 1 from public.restriction_exemptions where kind = 'function' and name = 'cancel_influencer_application(bigint)')
  and (select prosrc not like '%assert_can_write%' from pg_proc where oid = 'public.cancel_influencer_application(bigint)'::regprocedure));
select t.fails('086을 한 번 더 실행하면 멈춤 (086 파일의 실행 전 확인 그대로)', $q$do $chk$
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
end $chk$;$q$, '086이 바꿀 함수 5개 중 본문이 085 상태와 다른 것이 있습니다');
