-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_admin_activity_after.sql)
-- 089: 운영자 회원 활동 목록(admin_member_activity) 권한·상태·쪽 나누기, 일반 회원은 남의 숨김·대기 항목을 못 봄(RLS),
--   알림 보완: 글·빌드 추천(post_voted·build_voted)·회원 팔로우(member_followed) 생성, 본인 제외, 차단 제외, 같은 사람 반복 무시, 「N명」 묶음,
--   댓글·답글 알림 하나씩 + comment_id, 휴대폰 알림 없음(push_group null), 읽음 처리·안 읽은 수, 함수 수
\set ON_ERROR_STOP 1
\set QUIET 1
\set M  '00000000-0000-0000-0000-000000000941'
\set B  '00000000-0000-0000-0000-000000000942'
\set C  '00000000-0000-0000-0000-000000000943'
\set D  '00000000-0000-0000-0000-000000000944'
\set MO '00000000-0000-0000-0000-000000000945'
\set OP '00000000-0000-0000-0000-000000000946'
insert into auth.users (id, email) values (:'M', 'm9@x.com'), (:'B', 'b9@x.com'), (:'C', 'c9@x.com'), (:'D', 'd9@x.com'),
  (:'MO', 'mo9@x.com'), (:'OP', 'op9@x.com');
update public.profiles set nickname = '활동회원' where id = :'M';
update public.profiles set nickname = '비회원아님' where id = :'B';
update public.profiles set nickname = '씨씨' where id = :'C';
update public.profiles set nickname = '디디' where id = :'D';
update public.profiles set nickname = '감독', role = 'moderator' where id = :'MO';
update public.profiles set nickname = '운영', role = 'admin', level = 0, xp = 0, main_title = null where id = :'OP';
update public.xp_rules set value = 0 where key in ('comment_interval', 'post_interval');

create function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false); end $$;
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
create function pg_temp.notes(u uuid, k text) returns integer language sql stable as $$
  select count(*)::int from public.notifications where user_id = u and kind = k $$;
create function pg_temp.last_msg(u uuid, k text) returns text language sql stable as $$
  select message from public.notifications where user_id = u and kind = k order by id desc limit 1 $$;

-- ===== 1. 함수 수·권한 =====
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 함수 수: 쓰기 107 / 첫 줄 검사 32 / 허용 목록 75 그대로 · 읽기 74 → 75 (' || pg_temp.counts() || ')', pg_temp.counts() = '114/35/79/78');
select t.ok('admin_member_activity: 비로그인 실행 권한 없음 · 로그인은 실행 가능(안에서 운영자 검사)',
  not has_function_privilege('anon', 'public.admin_member_activity(uuid, text, integer, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.admin_member_activity(uuid, text, integer, integer)', 'execute'));
select t.ok('내부 함수(notify_reaction · notify_new_comment 새 모양 · 트리거 함수)는 누구도 직접 실행 못 함',
  not has_function_privilege('authenticated', 'public.notify_reaction(uuid, uuid, text, bigint, bigint)', 'execute')
  and not has_function_privilege('anon', 'public.notify_reaction(uuid, uuid, text, bigint, bigint)', 'execute')
  and not has_function_privilege('authenticated', 'public.notify_new_comment(text, bigint, uuid, uuid, boolean, bigint)', 'execute')
  and to_regprocedure('public.notify_new_comment(text, bigint, uuid, uuid, boolean)') is null);
select t.ok('reaction_notices: 로그인·비로그인 모두 읽기·쓰기 권한 없음',
  not has_table_privilege('authenticated', 'public.reaction_notices', 'select')
  and not has_table_privilege('authenticated', 'public.reaction_notices', 'insert')
  and not has_table_privilege('anon', 'public.reaction_notices', 'select'));
select t.ok('새 종류 3개는 휴대폰 알림 묶음 없음(push_group null) · 댓글은 그대로 comments',
  public.push_group('post_voted') is null and public.push_group('build_voted') is null and public.push_group('member_followed') is null
  and public.push_group('post_comment') = 'comments' and public.push_group('comment_reply') = 'comments');

-- ===== 2. 준비: M의 글·댓글·상대법·빌드 (공개·숨김·대기·삭제 섞어서). M은 개인 페이지가 없는 일반 회원 =====
create temp table src as select * from public.builds where counter_id = (select id from public.counters where counter_champion = 'Quinn') order by id limit 1;
insert into public.posts (author_id, title, body, created_at) select :'M', '글 ' || i, '본문', now() - make_interval(mins => 100 - i) from generate_series(1, 22) i;
update public.posts set status = 'hidden', hidden_note = '검사', hidden_at = now() where author_id = :'M' and title = '글 22';
update public.posts set deleted_at = now(), delete_kind = 'author' where author_id = :'M' and title = '글 21';
set session_replication_role = replica;  -- 준비 데이터만: 검사 트리거를 거치지 않는다
insert into public.counters (target_champion, counter_champion, status, proposed_by, created_at) values
  ('Garen', 'Teemo', 'pending', :'M', now() - interval '3 hours'),
  ('Garen', 'Vayne', 'approved', :'M', now() - interval '2 hours'),
  ('Garen', 'Quinn', 'hidden', :'M', now() - interval '1 hour');
insert into public.counter_deletions (counter_id, target_champion, counter_champion, reason, proposer_id, deleted_at) values (99999, 'Garen', 'Kennen', '검사', :'M', now() - interval '30 minutes');
insert into public.edit_proposals (type, target_champion, counter_champion, counter_id, proposer_id, content, status)
  select 'new_counter', 'Garen', 'Vayne', id, :'M', '{}'::jsonb, 'approved' from public.counters where target_champion = 'Garen' and counter_champion = 'Vayne';
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, hide_reason, reject_reason, created_at)
  select (select id from public.counters where target_champion = 'Garen' and counter_champion = 'Vayne'), :'M', s.runes, s.summoner_spells, s.starting_items,
         s.core_items, s.max_skill, s.patch, st, case when st = 'hidden' then '검사' end, case when st = 'rejected' then '검사' end, now() - make_interval(mins => i::int)
    from src s, unnest(array['approved', 'pending', 'hidden', 'rejected']) with ordinality u(st, i);
set session_replication_role = origin;
insert into public.post_comments (post_id, author_id, body, created_at)
  select (select id from public.posts where author_id = :'M' and title = '글 1'), :'M', '댓글 ' || i, now() - make_interval(mins => 10 - i) from generate_series(1, 3) i;
update public.post_comments set status = 'hidden', hidden_note = '검사', hidden_at = now() where author_id = :'M' and body = '댓글 2';
update public.post_comments set deleted_at = now(), delete_kind = 'author' where author_id = :'M' and body = '댓글 3';
insert into public.post_comments (post_id, author_id, body) select id, :'M', '지운 글의 댓글' from public.posts where author_id = :'M' and title = '글 21';
insert into public.doc_comments (counter_id, author_id, body)
  select id, :'M', '문서 댓글' from public.counters where target_champion = 'Garen' and counter_champion = 'Vayne';
create function pg_temp.u_target() returns uuid language sql immutable as $$ select '00000000-0000-0000-0000-000000000941'::uuid $$;
create function pg_temp.act(u uuid, k text, o integer default 0) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(u); return public.admin_member_activity(pg_temp.u_target(), k, o, 20); end $$;
select t.ok('준비: M은 개인 페이지가 열리지 않은 회원', not public.member_page_open(:'M'));

-- ===== 3. 권한: 운영자(운영자 모드)만 =====
set role anon;
select t.fails('비로그인: 실행 권한 없음', $q$ select public.admin_member_activity('00000000-0000-0000-0000-000000000941', 'posts', 0, 20) $q$, 'permission denied');
reset role;
set role authenticated;
select t.fails('일반 회원: 운영자만', $q$ select pg_temp.act('00000000-0000-0000-0000-000000000942', 'posts') $q$, '운영자만 할 수 있습니다');
select t.fails('본인도 운영자가 아니면 안 됨', $q$ select pg_temp.act('00000000-0000-0000-0000-000000000941', 'builds') $q$, '운영자만 할 수 있습니다');
select t.fails('감독관: 운영자만 (회원 정보 화면과 같음)', $q$ select pg_temp.act('00000000-0000-0000-0000-000000000945', 'posts') $q$, '운영자만 할 수 있습니다');
reset role;
update public.profiles set operator_mode = false where id = :'OP';
set role authenticated;
select t.fails('운영자라도 운영자 모드를 끄면 안 됨', $q$ select pg_temp.act('00000000-0000-0000-0000-000000000946', 'posts') $q$, '운영자만 할 수 있습니다');
reset role;
update public.profiles set operator_mode = true where id = :'OP';

-- ===== 4. 운영자: 목록 내용 =====
set role authenticated;
select pg_temp.act(:'OP', 'posts') as p1, pg_temp.act(:'OP', 'posts', 20) as p2, pg_temp.act(:'OP', 'comments') as cm,
       pg_temp.act(:'OP', 'matchups') as mt, pg_temp.act(:'OP', 'builds') as bd \gset
select t.fails('모르는 종류 거부', $q$ select pg_temp.act('00000000-0000-0000-0000-000000000946', 'votes') $q$, '목록 종류를 다시 골라 주세요');
select t.fails('없는 회원', $q$ select pg_temp.as_user('00000000-0000-0000-0000-000000000946'); select public.admin_member_activity('00000000-0000-0000-0000-000000000999', 'posts', 0, 20) $q$, '회원을 찾지 못했습니다');
reset role;
select t.ok('글: 22개 중 처음 20개 + 더 있음, 최신순(글 22가 맨 위)',
  jsonb_array_length(:'p1'::jsonb -> 'rows') = 20 and (:'p1'::jsonb ->> 'more')::boolean
  and (:'p1'::jsonb -> 'rows' -> 0 ->> 'title') = '글 22' and (:'p1'::jsonb -> 'rows' -> 19 ->> 'title') = '글 3');
select t.ok('글: 다음 쪽 2개 + 더 없음', jsonb_array_length(:'p2'::jsonb -> 'rows') = 2 and not (:'p2'::jsonb ->> 'more')::boolean
  and (:'p2'::jsonb -> 'rows' -> 1 ->> 'title') = '글 1');
select t.ok('글: 숨김 hidden · 삭제 deleted · 나머지 visible',
  (:'p1'::jsonb -> 'rows' -> 0 ->> 'state') = 'hidden' and (:'p1'::jsonb -> 'rows' -> 1 ->> 'state') = 'deleted'
  and (:'p1'::jsonb -> 'rows' -> 2 ->> 'state') = 'visible');
select t.ok('댓글: 글 댓글 4 + 문서 댓글 1 = 5개, 상태(공개·숨김·삭제), 지운 글의 댓글은 parent_state deleted',
  jsonb_array_length(:'cm'::jsonb -> 'rows') = 5
  and exists (select 1 from jsonb_array_elements(:'cm'::jsonb -> 'rows') e where e ->> 'excerpt' = '댓글 2' and e ->> 'state' = 'hidden')
  and exists (select 1 from jsonb_array_elements(:'cm'::jsonb -> 'rows') e where e ->> 'excerpt' = '댓글 3' and e ->> 'state' = 'deleted')
  and exists (select 1 from jsonb_array_elements(:'cm'::jsonb -> 'rows') e where e ->> 'excerpt' = '지운 글의 댓글' and e ->> 'parent_state' = 'deleted')
  and exists (select 1 from jsonb_array_elements(:'cm'::jsonb -> 'rows') e where e ->> 'kind' = 'doc' and e ->> 'counter_champion' = 'Vayne' and e ->> 'parent_state' = 'approved'));
select t.ok('댓글: 본문은 앞 80자만(excerpt), 전체 본문 칸 없음',
  not exists (select 1 from jsonb_array_elements(:'cm'::jsonb -> 'rows') e where e ? 'body'));
select t.ok('상대법: 대기·공개·숨김 + 지운 것(deleted) 4개, 최신순',
  (select string_agg(e ->> 'counter_champion' || ':' || (e ->> 'state'), ',' order by i) from jsonb_array_elements(:'mt'::jsonb -> 'rows') with ordinality x(e, i))
    = 'Kennen:deleted,Quinn:hidden,Vayne:approved,Teemo:pending');
select t.ok('빌드: 공개·대기·숨김·거절 4개 모두, 상대법 상태 같이',
  (select string_agg(e ->> 'state', ',' order by i) from jsonb_array_elements(:'bd'::jsonb -> 'rows') with ordinality x(e, i)) = 'approved,pending,hidden,rejected'
  and (:'bd'::jsonb -> 'rows' -> 0 ->> 'parent_state') = 'approved');

-- ===== 5. 일반 회원은 남의 숨김·대기 항목을 못 본다 (RLS) =====
set role authenticated;
select pg_temp.as_user(:'B');
select t.ok('일반 회원 B: M의 숨김·지운 글은 안 보임 (공개 20개만)',
  (select count(*) from public.posts where author_id = '00000000-0000-0000-0000-000000000941') = 20
  and not exists (select 1 from public.posts where author_id = '00000000-0000-0000-0000-000000000941' and (status = 'hidden' or deleted_at is not null)));
select t.ok('일반 회원 B: M의 숨김·지운 댓글은 안 보임',
  not exists (select 1 from public.post_comments where author_id = '00000000-0000-0000-0000-000000000941' and (status = 'hidden' or deleted_at is not null)));
select t.ok('일반 회원 B: M의 대기·숨김 상대법은 안 보임 (공개만)',
  (select string_agg(counter_champion, ',') from public.counters where proposed_by = '00000000-0000-0000-0000-000000000941') = 'Vayne');
select t.ok('일반 회원 B: M의 대기·숨김·거절 빌드는 안 보임 (공개만)',
  (select string_agg(status, ',') from public.builds where author_id = '00000000-0000-0000-0000-000000000941') = 'approved');
select t.fails('일반 회원 B: 기존 회원 정보 함수도 막힘(같은 검사)', $q$ select public.admin_member_detail('00000000-0000-0000-0000-000000000941', 30) $q$, '운영자만 할 수 있습니다');
reset role;

-- ===== 6. 글 추천 알림 =====
create function pg_temp.vp(u uuid, p bigint) returns jsonb language plpgsql as $$ begin perform pg_temp.as_user(u); return public.vote_post(p); end $$;
select id as p1 from public.posts where author_id = :'M' and title = '글 1' \gset
set role authenticated;
select pg_temp.vp(:'B', :p1);
reset role;
select t.ok('B가 M의 글을 추천 → M에게 post_voted 1개 「1명」, 글 번호 연결',
  pg_temp.notes(:'M', 'post_voted') = 1 and pg_temp.last_msg(:'M', 'post_voted') = '내 글 ' || chr(12300) || '글 1' || chr(12301) || '에 1명이 추천했습니다.'
  and (select post_id from public.notifications where user_id = :'M' and kind = 'post_voted') = :p1);
set role authenticated;
select pg_temp.vp(:'B', :p1), pg_temp.vp(:'B', :p1), pg_temp.vp(:'B', :p1);  -- 취소 → 추천 → 취소
select pg_temp.vp(:'B', :p1);  -- 다시 추천
reset role;
select t.ok('같은 사람이 취소·다시 추천을 반복해도 알림 그대로 1개 「1명」',
  pg_temp.notes(:'M', 'post_voted') = 1 and pg_temp.last_msg(:'M', 'post_voted') like '%1명이 추천%');
set role authenticated;
select pg_temp.vp(:'C', :p1);
reset role;
select t.ok('다른 사람 C가 추천 → 안 읽은 같은 알림에 묶여 「2명」 (줄 수 1)',
  pg_temp.notes(:'M', 'post_voted') = 1 and pg_temp.last_msg(:'M', 'post_voted') like '%2명이 추천%');
set role authenticated;
select t.fails('본인 글은 추천 불가(RPC)', $q$ select pg_temp.vp('00000000-0000-0000-0000-000000000941', (select id from public.posts where author_id = '00000000-0000-0000-0000-000000000941' and title = '글 1')) $q$, '내 글은 추천할 수 없습니다');
reset role;
insert into public.post_votes (post_id, user_id) select id, :'M' from public.posts where author_id = :'M' and title = '글 2';
select t.ok('본인 추천이 표에 들어가도(트리거) 알림 없음', pg_temp.notes(:'M', 'post_voted') = 1);
-- 읽음 처리 → 새 사람은 새 줄
select count(*) as unread0 from public.notifications where user_id = :'M' and read_at is null \gset
set role authenticated;
select pg_temp.as_user(:'M');
select public.mark_notifications_read(array[(select id from public.notifications where kind = 'post_voted' and user_id = '00000000-0000-0000-0000-000000000941')]) as marked \gset
select t.ok('읽음 처리(mark_notifications_read)가 새 종류에도 동작 · 안 읽은 수(빨간 점과 같은 조회, RLS로 내 것만) 1 줄어듦',
  :marked = 1 and (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000941' and read_at is null) = :unread0 - 1);
reset role;
set role authenticated;
select pg_temp.vp(:'D', :p1);
reset role;
select t.ok('읽은 뒤 새 사람 D가 추천 → 새 줄 「1명」 (줄 수 2)',
  pg_temp.notes(:'M', 'post_voted') = 2 and pg_temp.last_msg(:'M', 'post_voted') like '%1명이 추천%');
set role authenticated;
select pg_temp.vp(:'C', :p1), pg_temp.vp(:'C', :p1);  -- 이미 센 C가 취소 → 다시
reset role;
select t.ok('이미 센 사람이 다시 눌러도 늘지 않음 (줄 2, 「1명」)', pg_temp.notes(:'M', 'post_voted') = 2 and pg_temp.last_msg(:'M', 'post_voted') like '%1명이 추천%');
-- 차단: M이 C를 차단한 뒤 C의 새 추천(다른 글)은 알리지 않음
insert into public.user_blocks (blocker_id, blocked_id) values (:'M', :'C');
select id as p3 from public.posts where author_id = :'M' and title = '글 3' \gset
set role authenticated;
select pg_temp.vp(:'C', :p3);
reset role;
select t.ok('받는 사람이 차단한 사람의 추천은 알리지 않음', not exists (select 1 from public.notifications where user_id = :'M' and kind = 'post_voted' and post_id = :p3));
delete from public.user_blocks where blocker_id = :'M';
set role authenticated;
select pg_temp.as_user(:'M');
select public.mark_all_notifications_read((select max(id) from public.notifications where user_id = '00000000-0000-0000-0000-000000000941')) is not null as marked_all \gset
select t.ok('모두 읽음(mark_all_notifications_read)도 새 종류 포함 → 안 읽은 0',
  :'marked_all'::boolean and (select count(*) from public.notifications where user_id = '00000000-0000-0000-0000-000000000941' and read_at is null) = 0);
reset role;

-- ===== 7. 빌드 추천 알림 — 090부터 만들지 않음 (트리거는 남음, 추천 자체는 옛 앱용으로 그대로 동작) =====
create function pg_temp.vb(u uuid, b bigint, v smallint) returns jsonb language plpgsql as $$ begin perform pg_temp.as_user(u); return public.vote_build(b, v); end $$;
select id as b1 from public.builds where author_id = :'M' and status = 'approved' \gset
set role authenticated;
select pg_temp.vb(:'B', :b1, -1::smallint);
reset role;
select t.ok('비추천은 알림 없음', pg_temp.notes(:'M', 'build_voted') = 0);
set role authenticated;
select pg_temp.vb(:'B', :b1, 1::smallint);
reset role;
select t.ok('[090] 비추천 → 추천으로 바꿈: 추천은 들어가고(up 1) build_voted 알림은 없음 (트리거 build_votes_notify는 그대로 있음)',
  pg_temp.notes(:'M', 'build_voted') = 0 and (select up_count from public.builds where id = :b1) = 1
  and exists (select 1 from pg_trigger where tgname = 'build_votes_notify' and tgrelid = 'public.build_votes'::regclass));
set role authenticated;
select pg_temp.vb(:'B', :b1, null), pg_temp.vb(:'B', :b1, 1::smallint), pg_temp.vb(:'B', :b1, -1::smallint), pg_temp.vb(:'B', :b1, 1::smallint);
select pg_temp.vb(:'C', :b1, 1::smallint);
reset role;
select t.ok('[090] B 반복·C 추천: 추천 수는 2, 알림은 여전히 없음', pg_temp.notes(:'M', 'build_voted') = 0 and (select up_count from public.builds where id = :b1) = 2);
set role authenticated;
select t.fails('본인 빌드는 투표 불가(RPC)', $q$ select pg_temp.vb('00000000-0000-0000-0000-000000000941', (select id from public.builds where author_id = '00000000-0000-0000-0000-000000000941' and status = 'approved'), 1::smallint) $q$, '내 빌드에는 투표할 수 없습니다');
reset role;
update public.build_votes set user_id = null where build_id = :b1 and user_id = :'C';  -- 탈퇴로 user_id만 비워짐 흉내
select t.ok('user_id만 비워지는 변경도 알림 없음', pg_temp.notes(:'M', 'build_voted') = 0);

-- ===== 8. 회원 팔로우 알림 =====
-- B의 개인 페이지를 연다 (공개 빌드 5개)
set session_replication_role = replica;
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status)
  select s.counter_id, :'B', s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, 'approved' from src s, generate_series(1, 5);
set session_replication_role = origin;
select t.ok('준비: B 개인 페이지 열림', public.member_page_open(:'B'));
create function pg_temp.fl(u uuid, m uuid) returns jsonb language plpgsql as $$ begin perform pg_temp.as_user(u); return public.follow_member(m); end $$;
create function pg_temp.ufl(u uuid, m uuid) returns jsonb language plpgsql as $$ begin perform pg_temp.as_user(u); return public.unfollow_member(m); end $$;
set role authenticated;
select pg_temp.fl(:'C', :'B');
reset role;
select t.ok('C가 B를 팔로우 → B에게 member_followed 「새 팔로워 1명」 (누가 했는지는 적지 않음)',
  pg_temp.notes(:'B', 'member_followed') = 1 and pg_temp.last_msg(:'B', 'member_followed') = '새 팔로워 1명이 생겼습니다.');
set role authenticated;
select pg_temp.ufl(:'C', :'B'), pg_temp.fl(:'C', :'B'), pg_temp.ufl(:'C', :'B'), pg_temp.fl(:'C', :'B');
select pg_temp.fl(:'D', :'B');
reset role;
select t.ok('팔로우 취소·다시 팔로우 반복은 무시, D만 더해져 「2명」', pg_temp.notes(:'B', 'member_followed') = 1 and pg_temp.last_msg(:'B', 'member_followed') like '%2명이%');

-- ===== 9. 댓글·답글: 하나씩 전부 + 댓글 번호 =====
create function pg_temp.cm(u uuid, p bigint, body text, par bigint default null) returns bigint language plpgsql as $$
begin perform pg_temp.as_user(u); return public.create_comment(p, body, '{}', par); end $$;
create function pg_temp.dc(u uuid, k bigint, body text, par bigint default null) returns bigint language plpgsql as $$
begin perform pg_temp.as_user(u); return public.create_doc_comment(k, body, par); end $$;
select id as p4 from public.posts where author_id = :'M' and title = '글 4' \gset
select count(*) as mc0 from public.notifications where user_id = :'M' and kind = 'post_comment' \gset
set role authenticated;
select pg_temp.cm(:'B', :p4, '첫 댓글') as c1 \gset
select pg_temp.cm(:'B', :p4, '둘째 댓글') as c2 \gset
select pg_temp.cm(:'C', :p4, '셋째 댓글') as c3 \gset
reset role;
select t.ok('댓글 3개 → 글쓴이 M에게 post_comment 3줄 (묶지 않음), 각 줄의 comment_id = 그 댓글',
  pg_temp.notes(:'M', 'post_comment') = :mc0 + 3
  and (select array_agg(comment_id order by id) from public.notifications where user_id = :'M' and kind = 'post_comment' and post_id = :p4) = array[:c1, :c2, :c3]::bigint[]
  and pg_temp.last_msg(:'M', 'post_comment') = '내 글 ' || chr(12300) || '글 4' || chr(12301) || '에 새 댓글이 달렸습니다.');
set role authenticated;
select pg_temp.cm(:'M', :p4, '내가 내 글에') as c4 \gset
select pg_temp.cm(:'M', :p4, '내 댓글에 내가 답글', :c4) as c5 \gset
reset role;
select t.ok('본인 글에 본인 댓글·본인 댓글에 본인 답글은 알림 없음',
  pg_temp.notes(:'M', 'post_comment') = :mc0 + 3 and pg_temp.notes(:'M', 'comment_reply') = 0);
set role authenticated;
select pg_temp.cm(:'C', :p4, 'B 댓글에 답글', :c1) as r1 \gset
select pg_temp.cm(:'D', :p4, 'B 댓글에 또 답글', :c1) as r2 \gset
select pg_temp.cm(:'B', :p4, 'M 댓글에 B가 답글', :c4) as r3 \gset
reset role;
select t.ok('답글 2개 → 부모 작성자 B에게 comment_reply 2줄(각 comment_id) + 글쓴이 M에게도 post_comment 2줄',
  (select array_agg(comment_id order by id) from public.notifications where user_id = :'B' and kind = 'comment_reply') = array[:r1, :r2]::bigint[]
  and (select count(*) from public.notifications where user_id = :'M' and kind = 'post_comment' and comment_id in (:r1, :r2)) = 2);
select t.ok('글쓴이 M의 댓글에 단 답글 → M에게는 답글 알림 한 줄만(글 댓글 알림과 겹치지 않음)',
  (select count(*) from public.notifications where user_id = :'M' and comment_id = :r3) = 1
  and (select kind from public.notifications where user_id = :'M' and comment_id = :r3) = 'comment_reply');
-- 문서 댓글: 상대법(가렌 vs 베인)을 처음 제안한 M에게
select id as k1 from public.counters where target_champion = 'Garen' and counter_champion = 'Vayne' \gset
set role authenticated;
select pg_temp.dc(:'B', :k1, '문서 댓글 1') as d1 \gset
select pg_temp.dc(:'C', :k1, '문서 댓글 2') as d2 \gset
select pg_temp.dc(:'C', :k1, '문서 답글', :d1) as d3 \gset
reset role;
select t.ok('문서 댓글 2개 + 답글 1개 → 제안자 M에게 doc_comment 3줄 하나씩(comment_id·counter_id) · 답글 → B에게 comment_reply(post_id 없음)',
  (select array_agg(comment_id order by id) from public.notifications where user_id = :'M' and kind = 'doc_comment' and counter_id = :k1) = array[:d1, :d2, :d3]::bigint[]
  and (select count(*) from public.notifications where user_id = :'B' and kind = 'comment_reply' and comment_id = :d3 and counter_id = :k1 and post_id is null) = 1);
-- 위키 방식으로 바로 만든 상대법(제안 기록 없음): 만든 사람(counters.proposed_by)에게 (089 전에는 아무에게도 안 감)
set session_replication_role = replica;
insert into public.counters (target_champion, counter_champion, status, proposed_by, wiki) values ('Garen', 'Jax', 'approved', :'D', true);
set session_replication_role = origin;
select id as k2 from public.counters where target_champion = 'Garen' and counter_champion = 'Jax' \gset
select t.ok('준비: 가렌 vs 잭스는 제안 기록 없음', public.origin_proposal_id(:k2) is null);
set role authenticated;
select pg_temp.dc(:'B', :k2, '위키 상대법 댓글') as d4 \gset
select pg_temp.dc(:'D', :k2, '만든 사람 본인 댓글') as d5 \gset
reset role;
select t.ok('제안 기록이 없는 상대법 → 만든 사람 D에게 doc_comment (본인 댓글은 제외)',
  (select array_agg(comment_id) from public.notifications where user_id = :'D' and kind = 'doc_comment' and counter_id = :k2) = array[:d4]::bigint[]);
-- 휴대폰 알림: 댓글은 예전처럼 요청, 추천·팔로우는 요청 없음
insert into vault.decrypted_secrets values ('push_function_url', 'https://fn.example/push'), ('push_webhook_secret', 's') on conflict do nothing;
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:'M', 'https://push.example/m9', 'k', 'a');
select count(*) as calls0 from net.calls \gset
select id as p5 from public.posts where author_id = :'M' and title = '글 5' \gset
set role authenticated;
select pg_temp.vp(:'B', :p5);
reset role;
select t.ok('추천 알림은 알림함에는 생기지만 휴대폰 알림 요청 없음',
  exists (select 1 from public.notifications where user_id = :'M' and kind = 'post_voted' and post_id = :p5) and (select count(*) from net.calls) = :calls0);
set role authenticated;
select pg_temp.cm(:'B', :p5, '푸시 가는 댓글');
reset role;
select t.ok('댓글 알림은 예전처럼 휴대폰 알림 요청 1건', (select count(*) from net.calls) = :calls0 + 1);
-- 알림이 실패해도 추천은 된다 (트리거 안에서 잡음)
alter table public.reaction_notices add constraint tmp_fail check (kind <> 'post_voted') not valid;
select id as p6 from public.posts where author_id = :'M' and title = '글 6' \gset
set role authenticated;
select t.ok('알림을 못 만들어도 추천은 성공', (pg_temp.vp(:'B', :p6) ->> 'up')::int = 1);
reset role;
alter table public.reaction_notices drop constraint tmp_fail;
select t.ok('그때 알림은 없음', not exists (select 1 from public.notifications where post_id = :p6 and kind = 'post_voted'));
