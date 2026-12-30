-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_request_after.sql)
-- 092 상대법 요청: 표·RLS·권한·함수 수, request_build 거절(비로그인·비회원·닉네임 없음·활동 제한·잘못된 챔피언·같은 챔피언·공개 빌드 있음·숨긴 상대법),
--   같은 쌍 하나로 합치기 + 같은 사람 한 번만, 합류 알림 묶음(안 읽은 동안 수만 고침, 읽은 뒤 새 줄, 휴대폰 알림 없음),
--   목록 정렬(최초 요청 순)·5개씩·더보기·내 요청, 완료 처리(새 상대법·새 빌드·숨김 풀기·상대법 다시 공개) + 요청한 모든 분께 알림,
--   보상(요청 뒤 쓴 빌드만·자기 요청 해결 없음·하루 상한·숨기면 회수), 다시 요청, 취소·0명이면 지움·탈퇴, 신고·접힘,
--   운영자 숨김·다시 보이기·삭제·운영자 목록, 옛 앱 호환(기존 알림 묶음·함수 그대로), 되돌리기 블록, 다시 실행하면 멈춤.
\set ON_ERROR_STOP 1
\set QUIET 1
\set A  '00000000-0000-0000-0000-000000000c01'
\set B  '00000000-0000-0000-0000-000000000c02'
\set C  '00000000-0000-0000-0000-000000000c03'
\set D  '00000000-0000-0000-0000-000000000c04'
\set E  '00000000-0000-0000-0000-000000000c05'
\set F  '00000000-0000-0000-0000-000000000c06'
\set G  '00000000-0000-0000-0000-000000000c07'
\set N  '00000000-0000-0000-0000-000000000c08'
\set OP '00000000-0000-0000-0000-000000000c09'
\set RS '00000000-0000-0000-0000-000000000c0a'
\set W  '00000000-0000-0000-0000-000000000c0b'
\set doc '{"summary":"요약","level_notes":{"1":"a","2":"b","3":"c","6":"d"},"lane_cautions":""}'
insert into auth.users (id, email) values (:'A', 'ra@x.com'), (:'B', 'rb@x.com'), (:'C', 'rc@x.com'), (:'D', 'rd@x.com'), (:'E', 're@x.com'),
  (:'F', 'rf@x.com'), (:'N', 'rn@x.com'), (:'OP', 'rop@x.com'), (:'RS', 'rrs@x.com'), (:'W', 'rw@x.com');
insert into auth.users (id, email, is_anonymous) values (:'G', null, true);
update public.profiles set nickname = '요청이' where id = :'A';
update public.profiles set nickname = '합류이' where id = :'B';
update public.profiles set nickname = '해결사' where id = :'C';
update public.profiles set nickname = '넷째' where id = :'D';
update public.profiles set nickname = '다섯째' where id = :'E';
update public.profiles set nickname = '여섯째' where id = :'F';
update public.profiles set nickname = '손님' where id = :'G';
update public.profiles set nickname = '요청운영', role = 'admin' where id = :'OP';
update public.profiles set nickname = '제한중' where id = :'RS';
update public.profiles set nickname = '탈퇴예정' where id = :'W';
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'RS', '검사제한', 7, now() + interval '7 days', :'OP');
update public.xp_rules set value = 1 where key = 'approval_on';  -- fixtures가 켠 값 그대로 (빌드는 위키 함수로 바로 공개)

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
create function pg_temp.md5of(sig text) returns text language sql stable as $$
  select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = to_regprocedure('public.' || sig) $$;
-- 요청 번호 (쌍으로, 살아 있는 줄 또는 가장 최근 줄)
create function pg_temp.rq(tg text, mn text) returns bigint language sql stable as $$
  select id from public.build_requests where target_champion = tg and counter_champion = mn order by (status in ('open', 'hidden')) desc, id desc limit 1 $$;
create function pg_temp.waiting(p bigint) returns integer language sql stable security definer as $$
  select count(*)::integer from public.build_request_members where request_id = p $$;
create function pg_temp.req_xp(u uuid) returns integer language sql stable as $$
  select coalesce(sum(amount), 0)::integer from public.xp_events where user_id = u and type = 'request_solved' $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ===== 1. 모양·권한·함수 수 =====
select t.ok('표 3개 · RLS 켬', (select count(*) from pg_class where oid in ('public.build_requests'::regclass, 'public.build_request_members'::regclass, 'public.build_request_reports'::regclass) and relrowsecurity) = 3);
select t.ok('함수 수: 쓰기 108 → 114 / 첫 줄 검사 33 → 35 / 허용 목록 75 → 79 · 읽기 75 → 78 (' || pg_temp.counts() || ')', pg_temp.counts() = '114/35/79/78');
select t.ok('요청하기·신고는 첫 줄 검사, 취소·운영자 3개는 허용 목록',
  (select count(*) from public.restriction_exemptions where kind = 'function' and name in
     ('cancel_build_request(bigint)', 'hide_build_request(bigint, text)', 'restore_build_request(bigint)', 'delete_build_request(bigint, text)')) = 4
  and not exists (select 1 from public.restriction_exemptions where name in ('request_build(text, text)', 'report_build_request(bigint, text, text)')));
select t.ok('내부 함수·트리거 함수는 회원이 못 부름', not exists (
  select 1 from unnest(array['build_request_public_builds(text, text)', 'build_request_lock(text, text)', 'build_request_notify_join(bigint, uuid)',
                             'build_request_solve(text, text, bigint)', 'build_requests_on_build()', 'build_requests_on_counter()', 'build_request_members_cleanup()']) f
   where has_function_privilege('authenticated', 'public.' || f, 'execute') or has_function_privilege('anon', 'public.' || f, 'execute')));
select t.ok('쓰기 함수는 비로그인(anon) 실행 권한 없음, 목록·쌍 상태는 비로그인도',
  not has_function_privilege('anon', 'public.request_build(text, text)', 'execute')
  and not has_function_privilege('anon', 'public.admin_build_requests(text, integer, integer)', 'execute')
  and has_function_privilege('anon', 'public.build_requests_page(integer, integer, text)', 'execute')
  and has_function_privilege('anon', 'public.build_request_for(text, text)', 'execute'));
select t.ok('설정 값 3줄 (20 · 60 · 3)', (select string_agg(key || '=' || value, ' ' order by key) from public.xp_rules where key like 'request_%')
  = 'request_report_fold=3 request_solve=20 request_solve_daily_cap=60');
select t.ok('알림 설정 칸 requests 기본 켜짐 · 휴대폰 알림 묶음: 완료만 requests, 합류는 없음',
  (select column_default from information_schema.columns where table_name = 'push_settings' and column_name = 'requests') = 'true'
  and public.push_group('request_solved') = 'requests' and public.push_group('request_joined') is null);
select t.ok('옛 알림 묶음 그대로 (댓글·공지·추천 알림 없음)', public.push_group('comment_reply') = 'comments' and public.push_group('member_page_opened') = 'notice'
  and public.push_group('build_voted') is null and public.push_group('build_edited') = 'build_edits');
select t.ok('091 all_builds_page 지문 그대로', pg_temp.md5of('all_builds_page(text, integer, integer)') = 'f2cef50d183c3b657005da498fd0dc0b');

-- ===== 2. 요청하기 거절 =====
set role authenticated;
select pg_temp.as_user(null);
select t.fails('로그인 정보 없음: 로그인 필요', $$select public.request_build('Darius', 'Garen')$$, '로그인이 필요');
select pg_temp.as_user(:'G');
select t.fails('비회원: 요청 불가', $$select public.request_build('Darius', 'Garen')$$, '비회원은 요청할 수 없습니다');
select pg_temp.as_user(:'N');
select t.fails('닉네임 없음: 요청 불가', $$select public.request_build('Darius', 'Garen')$$, '닉네임을 정한 뒤에');
select pg_temp.as_user(:'RS');
select t.fails('활동 제한 중: 요청 불가 (068 제한 문장)', $$select public.request_build('Darius', 'Garen')$$, '검사제한');
select pg_temp.as_user(:'A');
select t.fails('잘못된 챔피언 이름', $$select public.request_build('Dar ius', 'Garen')$$, '챔피언을 다시 골라');
select t.fails('같은 챔피언끼리', $$select public.request_build('Darius', 'Darius')$$, '같은 챔피언끼리');
select t.fails('공개 빌드가 있는 상대법(다리우스 상대 퀸)', $$select public.request_build('Darius', 'Quinn')$$, '이미 공개된 빌드가 있는');
select t.fails('표에 직접 넣기 불가', $$insert into public.build_requests (target_champion, counter_champion) values ('Darius', 'Garen')$$, 'permission denied');
select t.fails('요청한 사람 표 직접 읽기 불가', 'select * from public.build_request_members', 'permission denied');
select t.fails('신고 표 직접 읽기 불가', 'select * from public.build_request_reports', 'permission denied');
reset role;
insert into public.counters (target_champion, counter_champion, sort_order, status) values ('Darius', 'Lux', 90, 'hidden');
set role authenticated;
select t.fails('숨긴 상대법: 요청 불가', $$select public.request_build('Darius', 'Lux')$$, '운영진이 숨긴 상대법');
reset role;
select t.ok('거절 뒤: 요청 0줄', (select count(*) from public.build_requests) = 0);

-- ===== 3. 합치기·한 번만 세기·합류 알림 =====
set role authenticated;
select pg_temp.as_user(:'A');
select public.request_build('Darius', 'Garen') as r1 \gset
select t.ok('A: 새 요청 (created · waiting 1)', (:'r1'::jsonb ->> 'created')::boolean and (:'r1'::jsonb ->> 'waiting')::int = 1 and not (:'r1'::jsonb ->> 'already')::boolean);
select public.request_build('Darius', 'Garen') as r1b \gset
select t.ok('A가 다시 눌러도 한 번만 (already · waiting 1 · 같은 번호)', (:'r1b'::jsonb ->> 'already')::boolean and (:'r1b'::jsonb ->> 'waiting')::int = 1
  and (:'r1b'::jsonb ->> 'request_id') = (:'r1'::jsonb ->> 'request_id'));
select pg_temp.as_user(:'B');
select public.request_build('Darius', 'Garen') as r1c \gset
select t.ok('B: 같은 쌍은 같은 요청에 합류 (created false · waiting 2)', not (:'r1c'::jsonb ->> 'created')::boolean and (:'r1c'::jsonb ->> 'waiting')::int = 2
  and (:'r1c'::jsonb ->> 'request_id') = (:'r1'::jsonb ->> 'request_id'));
reset role;
select (:'r1'::jsonb ->> 'request_id')::bigint as p1 \gset
create function pg_temp.jn(u uuid, rq bigint) returns text[] language sql stable as $$
  select coalesce(array_agg(message || case when read_at is null then '' else ' (읽음)' end order by id), '{}') from public.notifications
   where kind = 'request_joined' and user_id = u and request_id = rq $$;
select t.ok('합류 알림(Q2): 먼저 요청한 A에게 1줄 「2명」, 방금 합류한 B 본인에게는 없음',
  (select count(*) from public.notifications where kind = 'request_joined') = 1
  and pg_temp.jn(:'A', :p1) = array['내가 요청한 상대법을 2명이 기다려요.'] and pg_temp.jn(:'B', :p1) = '{}');
select t.ok('합류 알림은 휴대폰 알림을 부르지 않음 (push_wanted false · push_group null)', not public.push_wanted(:'A', 'request_joined') and not public.push_wanted(:'B', 'request_joined'));
set role authenticated;
select pg_temp.as_user(:'E');
select public.request_build('Darius', 'Garen') \gset
reset role;
select t.ok('세 번째 합류(E): 요청한 모두(A·B)에게 「3명」 — A는 안 읽은 줄의 수만 갱신(1줄), B는 새 줄, E 본인은 없음',
  pg_temp.jn(:'A', :p1) = array['내가 요청한 상대법을 3명이 기다려요.']
  and pg_temp.jn(:'B', :p1) = array['내가 요청한 상대법을 3명이 기다려요.']
  and pg_temp.jn(:'E', :p1) = '{}'
  and (select count(*) from public.notifications where kind = 'request_joined') = 2);
set role authenticated;
select pg_temp.as_user(:'B');
select public.request_build('Darius', 'Garen') \gset
reset role;
select t.ok('이미 누른 B가 다시 눌러도: 수·알림 그대로 (아무에게도 새 알림 없음)',
  pg_temp.waiting(:p1) = 3 and (select count(*) from public.notifications where kind = 'request_joined') = 2
  and pg_temp.jn(:'A', :p1) = array['내가 요청한 상대법을 3명이 기다려요.']);
update public.notifications set read_at = now() where kind = 'request_joined' and user_id = :'A';
set role authenticated;
select pg_temp.as_user(:'D');
select public.request_build('Darius', 'Garen') \gset
reset role;
select t.ok('A가 읽은 뒤 D 합류: A는 새 줄 「4명」(읽은 줄은 그대로), B는 안 읽은 줄이 「4명」으로 갱신, E는 새 줄, D 본인은 없음',
  pg_temp.jn(:'A', :p1) = array['내가 요청한 상대법을 3명이 기다려요. (읽음)', '내가 요청한 상대법을 4명이 기다려요.']
  and pg_temp.jn(:'B', :p1) = array['내가 요청한 상대법을 4명이 기다려요.']
  and pg_temp.jn(:'E', :p1) = array['내가 요청한 상대법을 4명이 기다려요.']
  and pg_temp.jn(:'D', :p1) = '{}'
  and (select count(*) from public.notifications where kind = 'request_joined' and read_at is null) = 3);
select t.ok('사람마다 이 요청의 안 읽은 합류 알림은 많아야 1줄 (묶음)',
  not exists (select 1 from public.notifications where kind = 'request_joined' and read_at is null group by user_id, request_id having count(*) > 1));
select t.ok('같은 쌍의 살아 있는 요청은 하나 (부분 고유 색인)', (select count(*) from public.build_requests where target_champion = 'Darius' and counter_champion = 'Garen') = 1);
select t.fails('같은 쌍 두 번째 줄 직접 넣기(운영 권한)도 막힘', $$insert into public.build_requests (target_champion, counter_champion) values ('Darius', 'Garen')$$, 'duplicate key');

-- 쌍 상태
set role authenticated;
select pg_temp.as_user(:'B');
select t.ok('쌍 상태(B): 요청 가능 · 기다리는 요청 4명 · 내가 누름 · 상대법 없음',
  (select x ->> 'can_request' = 'true' and x ->> 'counter_id' is null and (x -> 'request' ->> 'waiting')::int = 4 and (x -> 'request' ->> 'joined')::boolean
     from public.build_request_for('Darius', 'Garen') x));
select pg_temp.as_user(:'F');
select t.ok('쌍 상태(F): 내가 안 누름', (select (x -> 'request' ->> 'joined')::boolean = false from public.build_request_for('Darius', 'Garen') x));
select t.ok('쌍 상태: 공개 빌드 있음 → blocked has_builds', (select x ->> 'blocked' = 'has_builds' and (x ->> 'public_builds')::int = 2 and x -> 'request' = 'null'::jsonb
  from public.build_request_for('Darius', 'Quinn') x));
select t.ok('쌍 상태: 숨긴 상대법 → blocked hidden_matchup', (select x ->> 'blocked' from public.build_request_for('Darius', 'Lux') x) = 'hidden_matchup');
select pg_temp.as_user(null);
reset role;
set role anon;
select t.ok('쌍 상태: 비로그인도 읽음 (joined false)', (select (x -> 'request' ->> 'joined')::boolean = false from public.build_request_for('Darius', 'Garen') x));
reset role;

-- ===== 4. 목록: 최초 요청 순 · 5개씩 · 더보기 · 내 요청 =====
set role authenticated;
select pg_temp.as_user(:'B');
select public.request_build('Darius', 'Annie'), public.request_build('Darius', 'Brand'), public.request_build('Darius', 'Corki'),
       public.request_build('Darius', 'Diana'), public.request_build('Darius', 'Ekko'), public.request_build('Darius', 'Fizz') \gset
reset role;
-- 최초 요청 시각을 섞어 둔다 (Garen이 가장 늦게 요청된 것으로)
update public.build_requests set created_at = '2026-12-01 10:00+09' where counter_champion = 'Corki';
update public.build_requests set created_at = '2026-12-02 10:00+09' where counter_champion = 'Annie';
update public.build_requests set created_at = '2026-12-03 10:00+09' where counter_champion = 'Fizz';
update public.build_requests set created_at = '2026-12-04 10:00+09' where counter_champion = 'Brand';
update public.build_requests set created_at = '2026-12-05 10:00+09' where counter_champion = 'Ekko';
update public.build_requests set created_at = '2026-12-06 10:00+09' where counter_champion = 'Diana';
update public.build_requests set created_at = '2026-12-07 10:00+09' where counter_champion = 'Garen';
set role anon;
select pg_temp.as_user(null);
select t.ok('목록 1쪽(5개): 최초 요청 순 · total 7 · 더보기 있음',
  (select string_agg(i ->> 'mine', ' ' order by k) from jsonb_array_elements(public.build_requests_page(0, 5) -> 'items') with ordinality t(i, k)) = 'Corki Annie Fizz Brand Ekko'
  and (public.build_requests_page(0, 5) ->> 'total')::int = 7 and (public.build_requests_page(0, 5) ->> 'has_more')::boolean);
select t.ok('더보기(다음 5개): 나머지 2개 · 더보기 없음 · 중복 없음',
  (select string_agg(i ->> 'mine', ' ' order by k) from jsonb_array_elements(public.build_requests_page(5, 5) -> 'items') with ordinality t(i, k)) = 'Diana Garen'
  and not (public.build_requests_page(5, 5) ->> 'has_more')::boolean);
select t.ok('목록 줄에 사람 정보 없음 (기다리는 수·내가 눌렀나만)',
  (select bool_and(not (i ?| array['user_id', 'nickname', 'first', 'members'])) and bool_and((i ->> 'joined')::boolean = false)
     from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i)
  and (select (i ->> 'waiting')::int from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i where i ->> 'mine' = 'Garen') = 4);
select t.ok('비로그인 「내 요청」은 빈 목록', (public.build_requests_page(0, 5, 'mine') ->> 'total')::int = 0);
reset role;
set role authenticated;
select pg_temp.as_user(:'A');
select t.ok('A의 내 요청: Garen 하나 (joined)', (select string_agg((i ->> 'mine') || ':' || (i ->> 'joined'), ' ') from jsonb_array_elements(public.build_requests_page(0, 5, 'mine') -> 'items') i) = 'Garen:true');
reset role;

-- ===== 5. 완료: 새 상대법 → 요청한 모든 분께 알림 + 보상 =====
delete from public.wiki_last_write;
set role authenticated;
select pg_temp.as_user(:'C');
select public.create_matchup('Darius', 'Garen', t.build() || :'doc'::jsonb) as m1 \gset
reset role;
select (:'m1'::jsonb ->> 'build_id')::bigint as b1, (:'m1'::jsonb ->> 'counter_id')::bigint as k1 \gset
select t.ok('새 상대법의 첫 빌드 → 요청 완료 (해결 빌드 · 상대법 · 보상 대상)',
  (select status = 'done' and solved_build_id = :b1 and counter_id = :k1 and rewardable and solved_at is not null from public.build_requests where id = :p1));
select t.ok('완료 알림: 요청한 4명(A·B·D·E) 모두, 작성자 C는 없음 · 빌드·상대법·요청 번호',
  (select string_agg(p.nickname, ' ' order by p.nickname) from public.notifications n join public.profiles p on p.id = n.user_id
    where n.kind = 'request_solved' and n.request_id = :p1 and n.build_id = :b1 and n.counter_id = :k1
      and n.message = '요청한 상대법에 빌드가 올라왔어요.') = '넷째 다섯째 요청이 합류이');
select t.ok('완료 알림은 휴대폰 알림 묶음 requests (웹 구독이 없으면 보내지 않음 — 073 조건 그대로)',
  public.push_group('request_solved') = 'requests' and not public.push_wanted(:'A', 'request_solved'));
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:'A', 'https://push.example/a', 'k', 'a');
insert into public.push_settings (user_id) values (:'B');
update public.push_settings set requests = false where user_id = :'B';
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:'B', 'https://push.example/b', 'k', 'b');
select t.ok('알림 설정: 켜짐(설정 줄 없음)이면 보냄, 「요청」을 끄면 안 보냄', public.push_wanted(:'A', 'request_solved') and not public.push_wanted(:'B', 'request_solved'));
select t.ok('끈 설정은 다른 묶음에 영향 없음', public.push_wanted(:'B', 'comment_reply'));
select t.ok('보상: C에게 요청 해결 +20 (새 상대법 +100은 따로)', pg_temp.req_xp(:'C') = 20
  and (select amount from public.xp_events where user_id = :'C' and type = 'new_matchup') = 100);
select t.ok('요청자는 보상 없음', pg_temp.req_xp(:'A') = 0 and pg_temp.req_xp(:'B') = 0);
select t.ok('완료된 요청은 목록에서 빠짐 · 내 요청에는 완료로 남음',
  not exists (select 1 from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i where i ->> 'mine' = 'Garen'));
set role authenticated;
select pg_temp.as_user(:'A');
select t.ok('A의 내 요청: 완료 · 해결 빌드 번호', (select i ->> 'status' = 'done' and (i ->> 'build_id')::bigint = :b1
  from jsonb_array_elements(public.build_requests_page(0, 5, 'mine') -> 'items') i where i ->> 'mine' = 'Garen'));
select t.fails('완료된 요청은 취소 불가', format('select public.cancel_build_request(%s)', :p1), '취소할 수 있는 요청이 아닙니다');
select t.fails('이제 공개 빌드가 있어 다시 요청 불가', $$select public.request_build('Darius', 'Garen')$$, '이미 공개된 빌드가 있는');
reset role;
select t.ok('그 상대법에 둘째 빌드가 올라와도 알림 다시 안 감', (select count(*) from public.notifications where kind = 'request_solved') = 4);
delete from public.wiki_last_write;
set role authenticated;
select pg_temp.as_user(:'B');
select public.create_build(:k1, t.build(array['6631', '3047', '3071']) || :'doc'::jsonb) \gset
reset role;
select t.ok('둘째 빌드 뒤에도 완료 알림 4줄 그대로', (select count(*) from public.notifications where kind = 'request_solved') = 4);

-- ===== 6. 자기 요청 자기 해결: 완료는 되지만 보상·본인 알림 없음 =====
set role authenticated;
select pg_temp.as_user(:'A');
select public.request_build('Darius', 'Ashe') \gset
reset role;
delete from public.wiki_last_write;
set role authenticated;
select public.create_matchup('Darius', 'Ashe', t.build() || :'doc'::jsonb) \gset
reset role;
select t.ok('자기 요청 해결: 완료 · 보상 대상 아님 · 알림 없음 (요청한 사람이 본인뿐)',
  (select status = 'done' and not rewardable from public.build_requests where id = pg_temp.rq('Darius', 'Ashe'))
  and not exists (select 1 from public.notifications where kind = 'request_solved' and request_id = pg_temp.rq('Darius', 'Ashe'))
  and pg_temp.req_xp(:'A') = 0);

-- ===== 7. 숨김 풀기·상대법 다시 공개로 완료 (요청 전에 쓴 빌드 → 보상 없음) =====
set session_replication_role = replica;  -- 검사 데이터: 트리거 없이 넣기
insert into public.counters (target_champion, counter_champion, sort_order, status) values ('Darius', 'Teemo', 91, 'approved'), ('Darius', 'Zed', 92, 'hidden');
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, hide_reason, created_at)
select c.id, :'C', s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, x.st, x.why, '2026-11-01'
  from (values ('Teemo', 'hidden', '검사 숨김'), ('Zed', 'approved', null)) x(cn, st, why)
  join public.counters c on c.target_champion = 'Darius' and c.counter_champion = x.cn,
  (select * from public.builds where status = 'approved' order by id limit 1) s;
set session_replication_role = origin;
set role authenticated;
select pg_temp.as_user(:'B');
select public.request_build('Darius', 'Teemo') \gset
select t.fails('숨긴 상대법(제드)은 요청 불가', $$select public.request_build('Darius', 'Zed')$$, '운영진이 숨긴 상대법');
reset role;
-- 제드: 상대법이 숨겨진 동안 요청이 생긴 경우(예: 요청 뒤 운영자가 숨김)를 흉내
insert into public.build_requests (target_champion, counter_champion) values ('Darius', 'Zed');
insert into public.build_request_members (request_id, user_id) values (pg_temp.rq('Darius', 'Zed'), :'D');
update public.builds set status = 'approved', hide_reason = null where counter_id = (select id from public.counters where counter_champion = 'Teemo' and target_champion = 'Darius');
select t.ok('숨긴 빌드를 다시 공개 → 완료 · 요청 전에 쓴 빌드라 보상 없음 · B에게 알림',
  (select status = 'done' and not rewardable from public.build_requests where id = pg_temp.rq('Darius', 'Teemo'))
  and exists (select 1 from public.notifications where kind = 'request_solved' and user_id = :'B' and request_id = pg_temp.rq('Darius', 'Teemo')));
update public.counters set status = 'approved' where target_champion = 'Darius' and counter_champion = 'Zed';
select t.ok('숨긴 상대법을 다시 공개 → 공개 빌드가 있으면 완료 · D에게 알림',
  (select status = 'done' and solved_build_id is not null from public.build_requests where id = pg_temp.rq('Darius', 'Zed'))
  and exists (select 1 from public.notifications where kind = 'request_solved' and user_id = :'D' and request_id = pg_temp.rq('Darius', 'Zed')));
select t.ok('C의 요청 해결 보상은 여전히 20 (두 건은 보상 대상 아님)', pg_temp.req_xp(:'C') = 20);

-- ===== 8. 하루 상한 (20 x 3 = 60) · 숨기면 회수되고 다음 것이 들어옴 =====
-- B가 요청한 Annie·Brand·Corki·Diana를 C가 모두 해결 (오늘 Garen 포함 5건)
create temp table solved (cn text, bid bigint);
grant all on solved to authenticated;
delete from public.wiki_last_write;
set role authenticated;
select pg_temp.as_user(:'C');
insert into solved select 'Annie', (public.create_matchup('Darius', 'Annie', t.build() || '{"summary":"요약","level_notes":{"1":"a","2":"b","3":"c","6":"d"},"lane_cautions":""}'::jsonb) ->> 'build_id')::bigint;
reset role;
delete from public.wiki_last_write;
set role authenticated;
insert into solved select 'Brand', (public.create_matchup('Darius', 'Brand', t.build() || '{"summary":"요약","level_notes":{"1":"a","2":"b","3":"c","6":"d"},"lane_cautions":""}'::jsonb) ->> 'build_id')::bigint;
reset role;
delete from public.wiki_last_write;
set role authenticated;
insert into solved select 'Corki', (public.create_matchup('Darius', 'Corki', t.build() || '{"summary":"요약","level_notes":{"1":"a","2":"b","3":"c","6":"d"},"lane_cautions":""}'::jsonb) ->> 'build_id')::bigint;
reset role;
delete from public.wiki_last_write;
set role authenticated;
insert into solved select 'Diana', (public.create_matchup('Darius', 'Diana', t.build() || '{"summary":"요약","level_notes":{"1":"a","2":"b","3":"c","6":"d"},"lane_cautions":""}'::jsonb) ->> 'build_id')::bigint;
reset role;
select t.ok('하루 상한: 오늘 해결 5건 중 먼저 3건만 +20 = 60', pg_temp.req_xp(:'C') = 60
  and (select count(*) from public.build_requests where status = 'done' and rewardable and solved_build_id in (select id from public.builds where author_id = :'C')) = 5);
update public.builds set status = 'hidden', hide_reason = '검사 숨김' where id = :b1;
select t.ok('보상받은 빌드를 숨기면 회수되고 다음 것(4번째)이 들어와 여전히 60',
  pg_temp.req_xp(:'C') = 60 and (select count(*) from public.xp_events where user_id = :'C' and type = 'request_solved' and change = 'revoke') = 1
  and (select reason from public.xp_events where user_id = :'C' and type = 'request_solved' and change = 'revoke') = '빌드 숨김');

-- ===== 9. 다시 요청: 공개 빌드가 다시 0이 된 상대법 =====
update public.builds set status = 'hidden', hide_reason = '검사 숨김' where counter_id = :k1 and status = 'approved';
set role authenticated;
select pg_temp.as_user(:'F');
select public.request_build('Darius', 'Garen') as again \gset
reset role;
select t.ok('다시 요청: 새 줄(1명부터) · 예전 완료 줄은 기록으로 남음',
  (:'again'::jsonb ->> 'created')::boolean and (:'again'::jsonb ->> 'request_id')::bigint <> :p1 and (:'again'::jsonb ->> 'waiting')::int = 1
  and (select status from public.build_requests where id = :p1) = 'done');

-- ===== 10. 취소 · 0명이면 지움 · 탈퇴 =====
set role authenticated;
select pg_temp.as_user(:'A');
select public.request_build('Darius', 'Ekko') \gset
select pg_temp.as_user(:'B');
select t.ok('B 취소: Ekko 2명 → 1명 (요청은 남음)', (public.cancel_build_request(pg_temp.rq('Darius', 'Ekko')) ->> 'waiting')::int = 1);
select t.fails('B 다시 취소: 내가 요청한 상대법이 아님', format('select public.cancel_build_request(%s)', pg_temp.rq('Darius', 'Ekko')), '내가 요청한 상대법이 아닙니다');
select pg_temp.as_user(:'RS');
select t.fails('활동 제한 중이어도 취소는 함수가 받는다(요청한 적 없어서 거절)', format('select public.cancel_build_request(%s)', pg_temp.rq('Darius', 'Ekko')), '내가 요청한 상대법이 아닙니다');
select pg_temp.as_user(:'A');
select pg_temp.rq('Darius', 'Ekko') as ekko \gset
select t.ok('마지막 사람 A 취소 → 요청이 지워짐 (removed)', (public.cancel_build_request(:ekko) ->> 'removed')::boolean);
reset role;
select t.ok('지워진 요청: 줄·요청한 사람 없음', not exists (select 1 from public.build_requests where id = :ekko) and pg_temp.waiting(:ekko) = 0);
set role authenticated;
select pg_temp.as_user(:'W');
select public.request_build('Darius', 'Galio') \gset
select pg_temp.as_user(:'E');
select public.request_build('Darius', 'Gnar') \gset
select pg_temp.as_user(:'W');
select public.request_build('Darius', 'Gnar') \gset
reset role;
select pg_temp.rq('Darius', 'Galio') as galio, pg_temp.rq('Darius', 'Gnar') as gnar \gset
delete from auth.users where id = :'W';
select t.ok('탈퇴: 혼자 요청한 Galio는 지워지고, 함께 요청한 Gnar는 1명으로 남음 (E에게 간 합류 알림은 그대로)',
  not exists (select 1 from public.build_requests where id = :galio) and pg_temp.waiting(:gnar) = 1
  and exists (select 1 from public.notifications where kind = 'request_joined' and user_id = :'E' and request_id = :gnar));

-- ===== 11. 신고 · 접힘 =====
set role authenticated;
select pg_temp.as_user(:'E');
-- Fizz: B가 처음 요청, E 합류
select public.request_build('Darius', 'Fizz') \gset
select pg_temp.rq('Darius', 'Fizz') as fizz \gset
select t.fails('요청한 사람은 자기 요청 신고 불가', format($$select public.report_build_request(%s, 'troll')$$, :fizz), '내가 요청한 상대법은 신고할 수 없습니다');
select pg_temp.as_user(:'A');
select t.fails('신고 이유 없음', format($$select public.report_build_request(%s, 'hate')$$, :fizz), '신고 이유를 골라');
select t.fails('기타는 내용 필요', format($$select public.report_build_request(%s, 'other', '  ')$$, :fizz), '기타 이유를 적어');
select public.report_build_request(:fizz, 'troll') \gset
select t.fails('한 사람 한 번', format($$select public.report_build_request(%s, 'spam')$$, :fizz), '이미 신고한 요청');
select pg_temp.as_user(:'G');
select t.fails('비회원은 신고 불가', format($$select public.report_build_request(%s, 'spam')$$, :fizz), '비회원은 신고할 수 없습니다');
select pg_temp.as_user(:'C');
select public.report_build_request(:fizz, 'spam') \gset
select t.ok('신고 2명: 아직 목록에 있음', exists (select 1 from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i where (i ->> 'id')::bigint = :fizz));
select pg_temp.as_user(:'D');
select public.report_build_request(:fizz, 'other', '말이 안 되는 조합') \gset
select t.ok('신고 3명(request_report_fold): 공개 목록에서 접힘 · 쌍 상태·합류는 그대로',
  not exists (select 1 from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i where (i ->> 'id')::bigint = :fizz)
  and (select (x -> 'request' ->> 'id')::bigint from public.build_request_for('Darius', 'Fizz') x) = :fizz);
select t.fails('일반 회원은 운영자 목록 불가', $$select public.admin_build_requests('reported')$$, '운영자만');
select t.fails('일반 회원은 숨기기 불가', format($$select public.hide_build_request(%s, '사유')$$, :fizz), '운영자만');
select t.fails('일반 회원은 삭제 불가', format('select public.delete_build_request(%s)', :fizz), '운영자만');
select pg_temp.as_user(:'OP');
select t.ok('운영자 목록(신고): 3건 · 이유별 수 · 처음 요청한 분 닉네임은 운영자에게만',
  (select (i ->> 'reports')::int = 3 and i -> 'report_reasons' = '{"spam": 1, "other": 1, "troll": 1}'::jsonb and i -> 'first' ->> 'nickname' = '합류이'
     from jsonb_array_elements(public.admin_build_requests('reported') -> 'items') i where (i ->> 'id')::bigint = :fizz));
select public.restore_build_request(:fizz) \gset
select t.ok('운영자 [다시 보이기]: 신고 기록을 지우고 목록에 다시', exists (select 1 from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i where (i ->> 'id')::bigint = :fizz));
reset role;
select t.ok('신고 0줄 · 처리 기록 dismiss_reports', not exists (select 1 from public.build_request_reports where request_id = :fizz)
  and exists (select 1 from public.moderation_log where target_kind = 'build_request' and target_id = :fizz::text and action = 'dismiss_reports'));

-- ===== 12. 운영자 숨김 · 다시 보이기 · 삭제 =====
set role authenticated;
select pg_temp.as_user(:'OP');
select t.fails('숨기는 이유 필요', format($$select public.hide_build_request(%s, ' ')$$, :fizz), '숨기는 이유를');
select public.hide_build_request(:fizz, '장난 요청') \gset
select t.fails('완료된 요청은 숨기기 불가', format($$select public.hide_build_request(%s, '사유')$$, :p1), '숨길 수 있는 요청이 아닙니다');
select pg_temp.as_user(:'A');
select t.ok('숨긴 요청: 목록에 없음 · 직접 읽어도 안 보임 · 쌍 상태 hidden_request',
  not exists (select 1 from jsonb_array_elements(public.build_requests_page(0, 50) -> 'items') i where (i ->> 'id')::bigint = :fizz)
  and not exists (select 1 from public.build_requests where id = :fizz)
  and (select x ->> 'blocked' = 'hidden_request' and x -> 'request' = 'null'::jsonb from public.build_request_for('Darius', 'Fizz') x));
select t.ok('숨기지 않은 요청은 직접 읽을 수 있음 (사람 칸 없음)', exists (select 1 from public.build_requests where id = :p1));
select t.fails('숨긴 쌍은 다시 요청 불가', $$select public.request_build('Darius', 'Fizz')$$, '운영진이 숨긴 요청');
select t.fails('숨긴 요청은 신고 불가', format($$select public.report_build_request(%s, 'spam')$$, :fizz), '신고할 수 없는 요청');
select pg_temp.as_user(:'OP');
select t.ok('운영자는 숨긴 요청을 읽음 · 운영자 목록 hidden', exists (select 1 from public.build_requests where id = :fizz)
  and (select count(*) from jsonb_array_elements(public.admin_build_requests('hidden') -> 'items') i where (i ->> 'id')::bigint = :fizz) = 1);
select public.restore_build_request(:fizz) \gset
select t.ok('다시 보이기: 기다림으로', (select status from public.build_requests where id = :fizz) = 'open');
-- 운영자도 요청할 수 있음 (경험치 없음)
select public.request_build('Darius', 'Vayne') \gset
select pg_temp.rq('Darius', 'Vayne') as vayne \gset
select pg_temp.as_user(:'B');
select public.request_build('Darius', 'Vayne') \gset
select pg_temp.as_user(:'OP');
select public.delete_build_request(:vayne, '정리') \gset
select t.fails('없는 요청 삭제', format('select public.delete_build_request(%s)', :vayne), '요청을 찾지 못했습니다');
reset role;
select t.ok('삭제: 요청·요청한 사람·그 요청의 알림이 함께 지워짐 · 처리 기록 3종',
  not exists (select 1 from public.build_requests where id = :vayne) and pg_temp.waiting(:vayne) = 0
  and not exists (select 1 from public.notifications where request_id = :vayne)
  and (select string_agg(distinct action, ' ' order by action) from public.moderation_log where target_kind = 'build_request') = 'delete dismiss_reports hide restore');
set role authenticated;
select pg_temp.as_user(:'B');
select t.ok('삭제한 쌍은 다시 요청할 수 있음', (public.request_build('Darius', 'Vayne') ->> 'created')::boolean);
reset role;

-- ===== 13. 옛 앱 호환 =====
select t.ok('옛 앱이 읽는 알림 칸 그대로 (새 칸 request_id만 더함)', (select count(*) from information_schema.columns where table_name = 'notifications'
  and column_name in ('id', 'user_id', 'kind', 'proposal_id', 'message', 'created_at', 'read_at', 'build_id', 'post_id', 'counter_id', 'comment_id', 'request_id')) = 12);
select t.ok('옛 알림 종류 모두 그대로 허용', (select pg_get_constraintdef(oid) from pg_constraint where conname = 'notifications_kind_check') like '%member_followed%request_solved%request_joined%');
select t.ok('옛 앱의 알림 설정 저장(아는 칸만 upsert)은 requests를 건드리지 않음',
  (select requests from public.push_settings where user_id = :'B') = false);
insert into public.push_settings (user_id, my_results, comments) values (:'D', true, false)
  on conflict (user_id) do update set my_results = excluded.my_results, comments = excluded.comments;
select t.ok('새 설정 줄은 requests 켜짐', (select requests from public.push_settings where user_id = :'D'));
select t.ok('다른 경험치 종류의 계산 그대로 (빌드 +30은 그대로)',
  (select amount from public.xp_events where user_id = :'B' and type = 'build' and change = 'grant' limit 1) = 30);

-- ===== 14. 되돌리기 블록 (트랜잭션 안에서 실행 → 091 상태) =====
begin;
-- (092 파일 맨 위 되돌리기 블록과 같은 내용, begin/commit만 뺌)
-- (1) 새 트리거·함수 (트리거가 먼저)
drop trigger if exists builds_request_solve on public.builds;
drop trigger if exists counters_request_solve on public.counters;
drop trigger if exists build_request_members_cleanup on public.build_request_members;
drop function if exists public.request_build(text, text);
drop function if exists public.cancel_build_request(bigint);
drop function if exists public.report_build_request(bigint, text, text);
drop function if exists public.hide_build_request(bigint, text);
drop function if exists public.restore_build_request(bigint);
drop function if exists public.delete_build_request(bigint, text);
drop function if exists public.build_requests_page(integer, integer, text);
drop function if exists public.build_request_for(text, text);
drop function if exists public.admin_build_requests(text, integer, integer);
drop function if exists public.build_requests_on_build();
drop function if exists public.build_requests_on_counter();
drop function if exists public.build_request_members_cleanup();
drop function if exists public.build_request_solve(text, text, bigint);
drop function if exists public.build_request_notify_join(bigint, uuid);
drop function if exists public.build_request_lock(text, text);
drop function if exists public.build_request_public_builds(text, text);
delete from public.restriction_exemptions where kind = 'function'
   and name in ('cancel_build_request(bigint)', 'hide_build_request(bigint, text)', 'restore_build_request(bigint)', 'delete_build_request(bigint, text)');
-- (2) 바꾼 함수 4개를 091 상태 본문으로 (push_wanted는 requests 칸을 지우기 전에)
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
  where x.rn <= public.xp_rule('comment_daily_cap') / greatest(public.xp_rule('comment'), 1);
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
  end if;
  return null;
end;
$function$
;
-- (3) 요청 해결 경험치를 받은 분들의 경험치를 다시 계산 (조용히: 레벨 알림 없음) — 표를 지우기 전에
select public.sync_rewards(u.user_id, true) from (select distinct e.user_id from public.xp_events e where e.type = 'request_solved') u;
-- (4) 알림·설정·기록 칸
delete from public.notifications where kind in ('request_solved', 'request_joined');
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check CHECK ((kind = ANY (ARRAY['revision_request'::text, 'revision_cancelled'::text, 'proposal_approved'::text, 'proposal_rejected'::text, 'build_approved'::text, 'build_rejected'::text, 'build_hidden'::text, 'build_restored'::text, 'level_up'::text, 'level_down'::text, 'title_earned'::text, 'title_revoked'::text, 'post_comment'::text, 'post_hidden'::text, 'post_restored'::text, 'comment_hidden'::text, 'comment_restored'::text, 'doc_comment'::text, 'doc_comment_hidden'::text, 'doc_comment_restored'::text, 'moderator_granted'::text, 'moderator_revoked'::text, 'inquiry_answered'::text, 'proposal_submitted'::text, 'build_submitted'::text, 'inquiry_received'::text, 'counter_restored'::text, 'matchup_created'::text, 'build_created'::text, 'post_deleted'::text, 'comment_deleted'::text, 'doc_comment_deleted'::text, 'post_created'::text, 'error_reported'::text, 'error_report_handled'::text, 'report_received'::text, 'influencer_applied'::text, 'influencer_received'::text, 'influencer_expiring'::text, 'influencer_approved'::text, 'influencer_rejected'::text, 'influencer_expired'::text, 'influencer_revoked'::text, 'nickname_reset_soon'::text, 'nickname_reset'::text, 'link_removed'::text, 'followed_build_created'::text, 'notice_posted'::text, 'new_followers'::text, 'comment_reply'::text, 'profile_photo_removed'::text, 'build_edited'::text, 'warning_received'::text, 'member_page_opened'::text, 'post_voted'::text, 'build_voted'::text, 'member_followed'::text])));
alter table public.notifications drop column request_id;
delete from public.moderation_log where target_kind = 'build_request';
alter table public.moderation_log drop constraint moderation_log_target_kind_check;
alter table public.moderation_log add constraint moderation_log_target_kind_check CHECK ((target_kind = ANY (ARRAY['post'::text, 'comment'::text, 'doc_comment'::text, 'proposal'::text, 'user'::text, 'inquiry'::text, 'build'::text, 'wiki_report'::text, 'influencer_application'::text, 'link'::text, 'link_domain'::text])));
alter table public.push_settings drop column requests;
delete from public.xp_rules where key in ('request_solve', 'request_solve_daily_cap', 'request_report_fold');
-- (5) 표 (요청·요청한 사람·신고가 모두 지워진다)
drop table public.build_request_reports;
drop table public.build_request_members;
drop table public.build_requests;
select t.ok('되돌리기: 표·칸 없음 · 함수 4개 091판 지문 · 함수 수 108/33/75/75 · 요청 경험치 회수 · 요청 알림 없음',
  to_regclass('public.build_requests') is null and to_regclass('public.build_request_members') is null
  and not exists (select 1 from information_schema.columns where (table_name = 'push_settings' and column_name = 'requests') or (table_name = 'notifications' and column_name = 'request_id'))
  and pg_temp.md5of('push_group(text)') = '518954ff1bc7fb8960d82e28ac0c6264' and pg_temp.md5of('push_wanted(uuid, text)') = 'fa8eb83cd5786a7155e5f2439917b04e'
  and pg_temp.md5of('xp_should_have(uuid)') = '68033a7fa5796e276c9196b208ca6be1' and pg_temp.md5of('xp_reason(text, text, integer, integer, boolean)') = '359598c5ece10f35b5a4e411f9c7498b'
  and pg_temp.counts() = '108/33/75/75' and pg_temp.req_xp(:'C') = 0
  and not exists (select 1 from public.xp_rules where key like 'request_%')
  and not exists (select 1 from public.moderation_log where target_kind = 'build_request'));
rollback;
select t.ok('되돌리기 검사 뒤 그대로 (트랜잭션 취소)', to_regclass('public.build_requests') is not null and pg_temp.req_xp(:'C') = 60);

-- ===== 15. 다시 실행하면 멈춤 =====
select t.fails('092를 한 번 더 실행하면 멈춤 (092 파일의 실행 전 확인 첫 검사)', $q$do $chk$
begin
  if to_regclass('public.build_requests') is not null or to_regprocedure('public.request_build(text, text)') is not null then
    raise exception '092가 이미 실행됐습니다. 다시 실행하지 않습니다.';
  end if;
end $chk$$q$, '이미 실행됐습니다');
