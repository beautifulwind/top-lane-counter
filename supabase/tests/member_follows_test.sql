-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_member_follows_after.sql)
-- 083 회원 팔로우 + 「개인 페이지가 열렸다」 알림: 권한·함수 수(쓰기 107/32/75, 읽기 72), 표 잠금, 팔로우 규칙(열린 페이지만·자기 자신·장인·
--   활동 제한·비로그인·게스트·1분 30번 공유·차단), 취소(닫힌 페이지·제한 중에도), member_follow_state, my_follows_page(장인+회원·닫힘·정지·쪽),
--   옛 my_following·my_following_cards 그대로, 장인이 되면 옮김, 탈퇴 시 지움, 알림(넘어가는 순간 한 번·제외 대상·상대법 공개·평생 한 번·
--   이미 5개 이상은 자동 없음), push_group·push_wanted, 일괄 발송과 같은 기준의 중복 없음, 되돌리기
\set ON_ERROR_STOP 1
\set QUIET 1
\set A  '00000000-0000-0000-0000-0000000008a1'
\set B  '00000000-0000-0000-0000-0000000008b1'
\set C  '00000000-0000-0000-0000-0000000008c1'
\set P  '00000000-0000-0000-0000-0000000008d1'
\set S  '00000000-0000-0000-0000-0000000008e1'
\set I  '00000000-0000-0000-0000-0000000008f1'
\set X  '00000000-0000-0000-0000-0000000008a2'
\set GU '00000000-0000-0000-0000-0000000008a3'
\set OP '00000000-0000-0000-0000-0000000008a4'
\set W  '00000000-0000-0000-0000-0000000008a5'
\set R  '00000000-0000-0000-0000-0000000008a6'
insert into auth.users (id, email) values (:'A', 'a8@x.com'), (:'B', 'b8@x.com'), (:'C', 'c8@x.com'), (:'P', 'p8@x.com'), (:'S', 's8@x.com'),
  (:'I', 'i8@x.com'), (:'X', 'x8@x.com'), (:'GU', 'gu8@x.com'), (:'OP', 'op8@x.com'), (:'W', 'w8@x.com'), (:'R', 'r8@x.com');
update public.profiles set nickname = '팔로워' where id = :'A';
update public.profiles set nickname = '베' where id = :'B';
update public.profiles set nickname = '씨' where id = :'C';
update public.profiles set nickname = '예전부터' where id = :'P';
update public.profiles set nickname = '넷' where id = :'S';
update public.profiles set nickname = '장인님', influencer = 'creator', influencer_at = now() where id = :'I';
update public.profiles set nickname = '정지중' where id = :'X';
update public.profiles set nickname = '손님', is_guest = true where id = :'GU';
update public.profiles set nickname = '운영', role = 'admin', level = 0, xp = 0, main_title = null where id = :'OP';
update public.profiles set nickname = '떠날사람' where id = :'W';
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'X', '검사', 7, now() + interval '7 days', :'OP');

create temp table src as select * from public.builds where counter_id = (select id from public.counters where counter_champion = 'Quinn') order by id limit 1;
grant select on src to authenticated;
-- 빌드 n개 (검사 트리거만 잠깐 끔 - 083 알림 트리거는 켜 둔다). 상태별로
create function pg_temp.mk(author uuid, st text, n integer, champ text default 'Quinn') returns void language plpgsql as $$
begin
  alter table public.builds disable trigger builds_check_new;
  insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, hide_reason, hidden_at)
  select (select id from public.counters where counter_champion = champ), author, s.runes, s.summoner_spells, s.starting_items, s.core_items,
         s.max_skill, s.patch, st, case when st = 'hidden' then '검사' end, case when st = 'hidden' then now() end
    from src s, generate_series(1, n);
  set constraints all immediate;
  alter table public.builds enable trigger builds_check_new;
end $$;
-- 한 개씩 n번 (사이트에서 하나씩 올리는 것과 같음)
create function pg_temp.one_by_one(author uuid, n integer, champ text default 'Quinn') returns void language plpgsql as $$
begin
  for i in 1..n loop perform pg_temp.mk(author, 'approved', 1, champ); end loop;
end $$;
create function pg_temp.notes(u uuid) returns integer language sql stable as $$
  select count(*)::int from public.notifications where user_id = u and kind = 'member_page_opened' $$;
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
create function pg_temp.fl(follower uuid, m uuid) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(follower); return public.follow_member(m); end $$;
create function pg_temp.ufl(follower uuid, m uuid) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(follower); return public.unfollow_member(m); end $$;
create function pg_temp.page(u uuid, pg integer default 1) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(u); return public.my_follows_page(pg); end $$;
create function pg_temp.state(u uuid, m text) returns jsonb language plpgsql as $$
begin perform pg_temp.as_user(u); return public.member_follow_state(m); end $$;

-- ===== 1. 모양·권한·함수 수 =====
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 함수 수: 쓰기 105 → 107 / 첫 줄 검사 31 → 32 / 허용 목록 74 → 75 · 읽기 70 → 72(+ 084 member_pages_open · 085 all_builds_page = 74) (' || pg_temp.counts() || ')', pg_temp.counts() = '114/35/79/78');
select t.ok('권한: follow_member·unfollow_member·my_follows_page = 로그인만 / member_follow_state = 비로그인·로그인 / public 회수',
  has_function_privilege('authenticated', 'public.follow_member(uuid)', 'execute') and not has_function_privilege('anon', 'public.follow_member(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.unfollow_member(uuid)', 'execute') and not has_function_privilege('anon', 'public.unfollow_member(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.my_follows_page(integer)', 'execute') and not has_function_privilege('anon', 'public.my_follows_page(integer)', 'execute')
  and has_function_privilege('anon', 'public.member_follow_state(text)', 'execute') and has_function_privilege('authenticated', 'public.member_follow_state(text)', 'execute')
  and not exists (select 1 from pg_proc p, unnest(p.proacl) a
                   where p.proname in ('follow_member', 'unfollow_member', 'my_follows_page', 'member_follow_state', 'member_page_open', 'member_page_notify')
                     and a::text like '=%'));
select t.ok('내부 함수(member_page_open·member_page_notify)와 트리거 함수는 아무도 실행 못 함',
  not exists (select 1 from pg_proc p where p.proname in ('member_page_open', 'member_page_notify', 'user_blocks_unfollow_member',
                                                           'member_follows_to_influencer', 'builds_member_page_notice', 'counters_member_page_notice')
                and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))));
select t.ok('첫 줄 검사: follow_member는 첫 줄 assert_can_write / unfollow_member는 허용 목록(팔로우 취소)',
  (select prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);' from pg_proc where oid = 'public.follow_member(uuid)'::regprocedure)
  and exists (select 1 from public.restriction_exemptions where kind = 'function' and name = 'unfollow_member(uuid)' and reason = '팔로우 취소')
  and not exists (select 1 from public.restriction_exemptions where name like 'follow_member%'));
select t.ok('표 잠금: member_follows·member_page_notices = RLS 켬 · 정책 없음 · anon/authenticated 권한 없음',
  (select bool_and(relrowsecurity) from pg_class where oid in ('public.member_follows'::regclass, 'public.member_page_notices'::regclass))
  and not exists (select 1 from pg_policy where polrelid in ('public.member_follows'::regclass, 'public.member_page_notices'::regclass))
  and not has_table_privilege('authenticated', 'public.member_follows', 'select,insert,update,delete')
  and not has_table_privilege('anon', 'public.member_follows', 'select')
  and not has_table_privilege('authenticated', 'public.member_page_notices', 'select,insert,update,delete'));
select t.ok('push_group: member_page_opened → notice(알림 설정 「공지」), 다른 종류는 그대로',
  public.push_group('member_page_opened') = 'notice' and public.push_group('notice_posted') = 'notice'
  and public.push_group('post_comment') = 'comments' and public.push_group('title_earned') is null);
select t.ok('push_group 본문: 083·092 줄을 빼면 074 본문(2be75ed9…) 그대로 · push_wanted 본문(fa8eb83c…) 그대로',
  md5(replace(replace(replace((select prosrc from pg_proc where oid = 'public.push_group(text)'::regprocedure), E'\r', ''), E'\n    when p_kind in (''request_solved'') then ''requests''  -- 092 요청한 상대법에 빌드가 올라옴 (request_joined는 묶음 없음 = 휴대폰 알림 없음)', ''),
              E'\n    when p_kind in (''member_page_opened'') then ''notice''  -- 083 개인 페이지 열림 (알림 설정 「공지」)', '')) = '2be75ed999aa158e20557beda4db0814'
  and (select md5(replace(replace(replace(prosrc, E'\r', ''), E'\n    when p_kind in (''request_solved'') then ''requests''  -- 092 요청한 상대법에 빌드가 올라옴 (request_joined는 묶음 없음 = 휴대폰 알림 없음)', ''), E'\n    when ''requests'' then\n      coalesce((select s.requests from public.push_settings s where s.user_id = p_user), true)  -- 092 요청한 상대법 완료', '')) from pg_proc where oid = 'public.push_wanted(uuid, text)'::regprocedure) = 'fa8eb83cd5786a7155e5f2439917b04e');

-- ===== 2. 자동 알림: 넘어가는 순간 한 번 =====
select pg_temp.one_by_one(:'B', 4);
select t.ok('공개 빌드 4개: 알림 없음 · 페이지 닫힘', pg_temp.notes(:'B') = 0 and not public.member_page_open(:'B'));
select pg_temp.one_by_one(:'B', 1);
select t.ok('5번째 빌드: 알림 1개 · 문장 그대로 · 평생 한 번 기록(알림 번호 연결)',
  pg_temp.notes(:'B') = 1
  and (select message from public.notifications where user_id = :'B' and kind = 'member_page_opened')
      = '빌드 5개 이상 적어서 페이지가 생성됐습니다. 이제 다른 사람들이 팔로우해서 페이지를 확인할 수 있습니다.'
  and (select notification_id from public.member_page_notices where user_id = :'B')
      = (select id from public.notifications where user_id = :'B' and kind = 'member_page_opened')
  and (select read_at is null and build_id is null and post_id is null from public.notifications where user_id = :'B' and kind = 'member_page_opened'));
select pg_temp.one_by_one(:'B', 2);
select t.ok('6·7번째: 더 없음', pg_temp.notes(:'B') = 1);
-- 숨겼다 되돌리기 (7 → 4 → 7)
update public.builds set status = 'hidden', hide_reason = '검사', hidden_at = now()
 where id in (select id from public.builds where author_id = :'B' and status = 'approved' order by id limit 3);
select t.ok('숨겨서 4개: 페이지 닫힘', not public.member_page_open(:'B'));
update public.builds set status = 'approved', hide_reason = null, hidden_at = null where author_id = :'B' and status = 'hidden';
select t.ok('다시 공개해 5개를 넘어도: 알림 그대로 1개', pg_temp.notes(:'B') = 1 and public.member_page_open(:'B'));
-- 지웠다 다시 쓰기 (알림을 지워도)
delete from public.notifications where user_id = :'B' and kind = 'member_page_opened';
delete from public.builds where id in (select id from public.builds where author_id = :'B' order by id limit 4);
select pg_temp.one_by_one(:'B', 2);
select t.ok('빌드를 지우고(3개) 알림도 지운 뒤 다시 5개: 알림 0개(다시 안 감) · 기록은 남음(알림 번호만 비움)',
  pg_temp.notes(:'B') = 0 and exists (select 1 from public.member_page_notices where user_id = :'B' and notification_id is null));

-- 제외 대상: 장인·운영자·비회원·정지 중 · 닉네임 없음
select pg_temp.one_by_one(u, 5) from unnest(array[:'I', :'GU', :'X', :'R']::uuid[]) u;
begin;
alter table public.builds disable trigger builds_check_new;
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status)
select s.counter_id, :'OP', s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, 'approved' from src s, generate_series(1, 5);
set constraints all immediate;
alter table public.builds enable trigger builds_check_new;
commit;
select t.ok('5개를 넘어도 알림 없음: 장인 · 비회원 · 정지 중 · 닉네임 없음 · 운영자',
  pg_temp.notes(:'I') + pg_temp.notes(:'GU') + pg_temp.notes(:'X') + pg_temp.notes(:'R') + pg_temp.notes(:'OP') = 0
  and not exists (select 1 from public.member_page_notices where user_id in (:'I', :'GU', :'X', :'R', :'OP')));

-- 숨긴 상대법이 다시 공개될 때: C = Quinn 3 + Teemo(숨김) 2 → Teemo 공개로 5
insert into public.counters (target_champion, counter_champion, sort_order, status) values ('Darius', 'Teemo', 9, 'approved');
select pg_temp.one_by_one(:'C', 3), pg_temp.mk(:'C', 'approved', 2, 'Teemo');
select t.ok('준비: C 공개 빌드 5개라 알림 1개(Teemo 공개 상태)', pg_temp.notes(:'C') = 1);
delete from public.member_page_notices where user_id = :'C';
delete from public.notifications where user_id = :'C' and kind = 'member_page_opened';
update public.counters set status = 'hidden' where counter_champion = 'Teemo';
select t.ok('Teemo 숨김: C 공개 빌드 3개 · 닫힘', not public.member_page_open(:'C'));
update public.counters set status = 'approved' where counter_champion = 'Teemo';
select t.ok('Teemo 다시 공개 → 3에서 5로 넘어감: 알림 1개', pg_temp.notes(:'C') = 1);
update public.counters set status = 'hidden' where counter_champion = 'Teemo';
update public.counters set status = 'approved' where counter_champion = 'Teemo';
select t.ok('한 번 더 숨겼다 공개: 그대로 1개', pg_temp.notes(:'C') = 1);

-- 이미 5개 이상(083 전부터): 자동 알림 트리거를 끈 채 6개를 넣어 흉내 → 7번째에도 자동 알림 없음
alter table public.builds disable trigger builds_member_page_notice;
select pg_temp.mk(:'P', 'approved', 6);
alter table public.builds enable trigger builds_member_page_notice;
select pg_temp.one_by_one(:'P', 1);
select t.ok('083 전부터 5개 이상인 사람: 7번째 빌드에도 자동 알림 없음(일괄 스크립트 대상)',
  pg_temp.notes(:'P') = 0 and public.member_page_open(:'P'));

-- ===== 3. 일괄 발송 (backfill 스크립트와 같은 기준: 열림 + 기록 없음 → member_page_notify) =====
select count(*) as todo0 from public.profiles p
 where public.member_page_open(p.id) and not exists (select 1 from public.member_page_notices s where s.user_id = p.id) \gset
select count(*) filter (where public.member_page_notify(p.id)) as sent1 from public.profiles p
 where public.member_page_open(p.id) and not exists (select 1 from public.member_page_notices s where s.user_id = p.id) \gset
select count(*) filter (where public.member_page_notify(p.id)) as sent2 from public.profiles p where public.member_page_open(p.id) \gset
select t.ok('일괄: 대상 = 열렸고 기록 없는 사람(' || :'todo0' || '명, P 포함 · 기록 있는 B 제외) · 보냄 = 대상 수 · 다시 돌리면 0',
  :'sent1'::int = :'todo0'::int and :'sent2'::int = 0 and pg_temp.notes(:'P') = 1 and pg_temp.notes(:'B') = 0);
update public.user_restrictions set lifted_at = now(), lifted_by = :'OP' where user_id = :'X';
select count(*) filter (where public.member_page_notify(p.id)) as sent3 from public.profiles p
 where public.member_page_open(p.id) and not exists (select 1 from public.member_page_notices s where s.user_id = p.id) \gset
select t.ok('정지가 풀린 X: 일괄을 다시 돌리면 그때 1번 받음 · 장인·운영자·비회원·닉네임 없음은 여전히 없음',
  :'sent3'::int = 1 and pg_temp.notes(:'X') = 1
  and pg_temp.notes(:'I') + pg_temp.notes(:'GU') + pg_temp.notes(:'R') + pg_temp.notes(:'OP') = 0);
select t.ok('한 사람당 알림 최대 1개 · 기록 표와 알림 수가 맞음',
  not exists (select 1 from public.notifications where kind = 'member_page_opened' group by user_id having count(*) > 1)
  and (select count(*) from public.notifications where kind = 'member_page_opened')
      = (select count(*) from public.member_page_notices where notification_id is not null));

-- ===== 4. 푸시 판정 =====
insert into public.push_subscriptions (user_id, endpoint, p256dh, auth) values (:'B', 'https://push.example/b8', 'k', 'a');
insert into public.device_push_tokens (user_id, platform, token) values (:'C', 'ios', md5('c8') || md5('tok8'));
select t.ok('push_wanted(member_page_opened): 웹 구독 있음 → 보냄 / 앱 토큰만 → 보냄 / 둘 다 없음 → 안 보냄',
  public.push_wanted(:'B', 'member_page_opened') and public.push_wanted(:'C', 'member_page_opened') and not public.push_wanted(:'P', 'member_page_opened'));
insert into public.push_settings (user_id, notice) values (:'B', false);
insert into public.push_settings (user_id, notice, my_results, follow_builds, comments) values (:'C', true, false, false, false);
select t.ok('「공지」를 끄면 안 보냄 · 다른 묶음을 꺼도 「공지」가 켜져 있으면 보냄 · 공지 알림과 같은 판정',
  not public.push_wanted(:'B', 'member_page_opened') and not public.push_wanted(:'B', 'notice_posted')
  and public.push_wanted(:'C', 'member_page_opened') and public.push_wanted(:'C', 'notice_posted'));
-- 실제 발송 요청: vault 값이 있으면 net.http_post 한 번 (push_on_notification 그대로)
insert into vault.decrypted_secrets (name, decrypted_secret) values ('push_function_url', 'https://fn.example/web-push'), ('push_webhook_secret', 's')
on conflict (name) do update set decrypted_secret = excluded.decrypted_secret;
update public.push_settings set notice = true where user_id = :'B';
delete from public.member_page_notices where user_id = :'B';
select count(*) as calls0 from net.calls \gset
select public.member_page_notify(:'B') as again \gset
select t.ok('알림이 생기면 푸시 요청 1번(그 알림 번호를 실어 보냄)',
  :'again'::boolean and (select count(*) from net.calls) = :'calls0'::int + 1
  and (select (body ->> 'notification_id')::bigint from net.calls order by id desc limit 1)
      = (select max(id) from public.notifications where user_id = :'B' and kind = 'member_page_opened'));

-- ===== 5. 팔로우 =====
-- 열린 사람: B(5개 이상), P, C, X(정지 풀림). 닫힘: S(4개)
select pg_temp.one_by_one(:'S', 4);
select t.ok('준비: B·P·C·X 열림 / S·I(장인)·GU·OP 닫힘',
  public.member_page_open(:'B') and public.member_page_open(:'P') and public.member_page_open(:'C') and public.member_page_open(:'X')
  and not public.member_page_open(:'S') and not public.member_page_open(:'I') and not public.member_page_open(:'GU') and not public.member_page_open(:'OP'));
set role authenticated;
select t.ok('팔로우: { following: true, follower_count: 1 } · 같은 사람 다시 눌러도 1',
  pg_temp.fl(:'A', :'B') = '{"following": true, "follower_count": 1}'::jsonb
  and pg_temp.fl(:'A', :'B') = '{"following": true, "follower_count": 1}'::jsonb);
select t.fails('닫힌 페이지(빌드 4개) 팔로우 거부', $q$ select pg_temp.fl('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008e1') $q$,
  '개인 페이지가 열린 회원만 팔로우할 수 있습니다');
select t.fails('장인은 이 함수로 안 됨(장인 팔로우로)', $q$ select pg_temp.fl('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008f1') $q$,
  '개인 페이지가 열린 회원만');
select t.fails('없는 사람 · null', $q$ select pg_temp.fl('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-000000000999') $q$, '개인 페이지가 열린 회원만');
select t.fails('자기 자신 거부', $q$ select pg_temp.fl('00000000-0000-0000-0000-0000000008b1', '00000000-0000-0000-0000-0000000008b1') $q$,
  '나 자신은 팔로우할 수 없습니다');
select t.fails('로그인 안 함(uid 없음)', $q$ select pg_temp.fl(null, '00000000-0000-0000-0000-0000000008b1') $q$, '로그인해 주세요');
select t.ok('게스트도 팔로우 가능(장인 팔로우와 같음)', (pg_temp.fl(:'GU', :'B') ->> 'follower_count')::int = 2);
reset role;
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'A', '검사', 7, now() + interval '7 days', :'OP');
set role authenticated;
select t.fails('활동 제한 중: 팔로우 불가(장인 팔로우와 같은 문장)', $q$ select pg_temp.fl('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008c1') $q$,
  '활동');
select t.fails('활동 제한 중: 장인 팔로우도 같은 결과(비교)', $q$ select pg_temp.as_user('00000000-0000-0000-0000-0000000008a1'); select public.follow_influencer('00000000-0000-0000-0000-0000000008f1') $q$,
  '활동');
select t.ok('활동 제한 중: 취소는 됨', pg_temp.ufl(:'A', :'B') = '{"following": false, "follower_count": 1}'::jsonb);
reset role;
update public.user_restrictions set lifted_at = now(), lifted_by = :'OP' where user_id = :'A';
set role authenticated;
select pg_temp.fl(:'A', :'B'), pg_temp.fl(:'A', :'C'), pg_temp.fl(:'A', :'P'), pg_temp.fl(:'A', :'X');
reset role;
-- 비로그인은 실행 권한 없음
set role anon;
select t.fails('비로그인: follow_member 실행 권한 없음', $q$ select public.follow_member('00000000-0000-0000-0000-0000000008b1') $q$, 'permission denied');
select t.fails('비로그인: my_follows_page 실행 권한 없음', $q$ select public.my_follows_page(1) $q$, 'permission denied');
reset role;

-- 1분 30번: 장인·회원 팔로우를 합쳐 센다
update public.follow_rate set window_start = now(), n = 0 where user_id = :'A';
set role authenticated;
select pg_temp.as_user(:'A');
select public.follow_influencer(:'I') from generate_series(1, 15);
select pg_temp.ufl(:'A', :'S') from generate_series(1, 15);
select t.fails('1분 30번(장인 15 + 회원 취소 15) 뒤 31번째 회원 팔로우 거부', $q$ select pg_temp.fl('00000000-0000-0000-0000-0000000008a1', '00000000-0000-0000-0000-0000000008b1') $q$,
  '팔로우를 너무 자주 눌렀습니다');
reset role;
update public.follow_rate set window_start = now() - interval '2 minutes' where user_id = :'A';

-- ===== 6. member_follow_state =====
set role anon;
select pg_temp.state(null, :'B') as st_anon, coalesce(pg_temp.state(null, :'S')::text, 'null') as st_closed, coalesce(pg_temp.state(null, 'x')::text, 'null') as st_bad \gset
reset role;
set role authenticated;
select pg_temp.state(:'A', :'B') as st_a, pg_temp.state(:'W', :'B') as st_w, coalesce(pg_temp.state(:'A', :'I')::text, 'null') as st_inf \gset
reset role;
select t.ok('member_follow_state: 비로그인 = { follower_count 2, following false } · 로그인 팔로우함 true · 안 함 false',
  :'st_anon'::jsonb = '{"follower_count": 2, "following": false}'::jsonb
  and :'st_a'::jsonb = '{"follower_count": 2, "following": true}'::jsonb
  and :'st_w'::jsonb = '{"follower_count": 2, "following": false}'::jsonb);
select t.ok('member_follow_state: 닫힌 페이지·장인·모양 틀린 id → null', :'st_closed' = 'null' and :'st_inf' = 'null' and :'st_bad' = 'null');

-- ===== 7. my_follows_page =====
-- A 팔로우: 장인 I(방금) + 회원 B·C·P·X. 순서 정하기 위해 시각을 고정
update public.influencer_follows set created_at = now() - interval '1 minute' where follower_id = :'A' and influencer_id = :'I';
update public.member_follows set created_at = now() - interval '2 minutes' where follower_id = :'A' and member_id = :'B';
update public.member_follows set created_at = now() - interval '3 minutes' where follower_id = :'A' and member_id = :'C';
update public.member_follows set created_at = now() - interval '4 minutes' where follower_id = :'A' and member_id = :'P';
update public.member_follows set created_at = now() - interval '5 minutes' where follower_id = :'A' and member_id = :'X';
create function pg_temp.kinds(j jsonb) returns text language sql immutable as $$
  select coalesce(string_agg((e ->> 'nickname') || ':' || (e ->> 'kind') || ':' || (e ->> 'page_open'), ',' order by o), '')
    from jsonb_array_elements(j -> 'items') with ordinality x(e, o) $$;
set role authenticated;
select pg_temp.page(:'A') as pa \gset
reset role;
select t.ok('목록: 장인·회원 함께 팔로우한 때 최신순 · kind로 구분 · total 5 · size 20 (' || pg_temp.kinds(:'pa') || ')',
  pg_temp.kinds(:'pa') = '장인님:influencer:true,베:member:true,씨:member:true,예전부터:member:true,정지중:member:true'
  and (:'pa'::jsonb ->> 'total')::int = 5 and (:'pa'::jsonb ->> 'size')::int = 20 and (:'pa'::jsonb ->> 'page')::int = 1);
select t.ok('목록 칸: id·kind·nickname·photo_path·influencer·main_title·page_open·follower_count·build_count (이메일·역할 없음)',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(e) k)
                   = array['build_count', 'follower_count', 'id', 'influencer', 'kind', 'main_title', 'nickname', 'page_open', 'photo_path'])
     from jsonb_array_elements(:'pa'::jsonb -> 'items') e)
  and (select (e ->> 'follower_count')::int = 2 and (e ->> 'build_count')::int >= 5 and e ->> 'influencer' is null
         from jsonb_array_elements(:'pa'::jsonb -> 'items') e where e ->> 'nickname' = '베')
  and (select e ->> 'influencer' = 'creator' from jsonb_array_elements(:'pa'::jsonb -> 'items') e where e ->> 'kind' = 'influencer'));
-- C 페이지 닫힘(빌드 숨김) · X 다시 정지
update public.builds set status = 'hidden', hide_reason = '검사', hidden_at = now()
 where id in (select id from public.builds where author_id = :'C' and status = 'approved' order by id limit 3);
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'X', '검사2', 7, now() + interval '7 days', :'OP');
set role authenticated;
select pg_temp.page(:'A') as pb \gset
reset role;
select t.ok('닫힌 회원(C): 목록에 남고 page_open false · 팔로워 수·빌드 수 null / 정지 중(X): 목록·total에서 빠짐',
  pg_temp.kinds(:'pb') = '장인님:influencer:true,베:member:true,씨:member:false,예전부터:member:true'
  and (:'pb'::jsonb ->> 'total')::int = 4
  and (select e -> 'follower_count' = 'null'::jsonb and e -> 'build_count' = 'null'::jsonb and e ->> 'nickname' = '씨'
         from jsonb_array_elements(:'pb'::jsonb -> 'items') e where e ->> 'nickname' = '씨'));
set role authenticated;
select t.ok('닫힌 회원도 취소 가능', (pg_temp.ufl(:'A', :'C') ->> 'following')::boolean = false);
select t.fails('게스트는 목록 거부', $q$ select pg_temp.page('00000000-0000-0000-0000-0000000008a3') $q$, '비회원은 팔로우한 사람 목록을 볼 수 없습니다');
reset role;
-- 쪽 나누기: A가 회원 25명 더 팔로우 (트리거로 열지 않고 페이지를 직접 열어 둔다)
insert into auth.users (id, email) select ('00000000-0000-0000-0000-0000000009' || lpad(g::text, 2, '0'))::uuid, 'm' || g || '@x.com' from generate_series(1, 25) g;
update public.profiles set nickname = '회원' || right(id::text, 2) where id::text like '00000000-0000-0000-0000-0000000009%';
insert into public.member_follows (follower_id, member_id, created_at)
select :'A', p.id, now() - interval '1 hour' - (right(p.id::text, 2)::int || ' seconds')::interval from public.profiles p where p.id::text like '00000000-0000-0000-0000-0000000009%';
set role authenticated;
select pg_temp.page(:'A', 1) as q1, pg_temp.page(:'A', 2) as q2, pg_temp.page(:'A', 3) as q3 \gset
reset role;
select t.ok('쪽: total 28 · 1쪽 20 · 2쪽 8 · 3쪽 0 · 겹치거나 빠진 사람 없음',
  (:'q1'::jsonb ->> 'total')::int = 28 and jsonb_array_length(:'q1'::jsonb -> 'items') = 20
  and jsonb_array_length(:'q2'::jsonb -> 'items') = 8 and jsonb_array_length(:'q3'::jsonb -> 'items') = 0
  and (select count(distinct e ->> 'id') from (select jsonb_array_elements(:'q1'::jsonb -> 'items') e union all select jsonb_array_elements(:'q2'::jsonb -> 'items')) z) = 28);

-- 옛 함수는 그대로 (회원 줄 안 나옴)
set role authenticated;
select pg_temp.as_user(:'A');
select public.my_following(1) as old1, public.my_following_cards(1) as old2 \gset
reset role;
select t.ok('옛 my_following·my_following_cards: 장인 1명만(회원 줄 없음) · 칸 모양 그대로',
  (:'old1'::jsonb ->> 'total')::int = 1 and (:'old2'::jsonb ->> 'total')::int = 1
  and (select array_agg(k order by k) from jsonb_object_keys(:'old1'::jsonb -> 'items' -> 0) k) = array['follower_count', 'id', 'influencer', 'nickname']
  and (select array_agg(k order by k) from jsonb_object_keys(:'old2'::jsonb -> 'items' -> 0) k)
      = array['build_count', 'follower_count', 'id', 'influencer', 'nickname', 'photo_path']);

-- ===== 8. 차단 · 장인이 됨 · 탈퇴 =====
insert into public.user_blocks (blocker_id, blocked_id) values (:'A', :'P');
select t.ok('차단하면 내 팔로우가 지워짐(A → P) · 다른 팔로우는 그대로',
  not exists (select 1 from public.member_follows where follower_id = :'A' and member_id = :'P')
  and exists (select 1 from public.member_follows where follower_id = :'A' and member_id = :'B'));
select created_at as b_at from public.member_follows where follower_id = :'A' and member_id = :'B' \gset
update public.profiles set influencer = 'creator', influencer_at = now() where id = :'B';
select t.ok('B가 장인이 됨: 팔로우 2줄(A·GU)이 장인 팔로우로 옮겨짐(팔로우한 때 그대로) · 회원 팔로우 줄 없음',
  not exists (select 1 from public.member_follows where member_id = :'B')
  and (select count(*) from public.influencer_follows where influencer_id = :'B') = 2
  and (select created_at from public.influencer_follows where follower_id = :'A' and influencer_id = :'B') = :'b_at'::timestamptz);
set role authenticated;
select pg_temp.page(:'A') as pc \gset
reset role;
select t.ok('목록에서 B는 장인으로 보임', (select e ->> 'kind' from jsonb_array_elements(:'pc'::jsonb -> 'items') e where e ->> 'id' = :'B') = 'influencer');
delete from auth.users where id = :'X';
select t.ok('탈퇴(프로필 삭제): 그 사람을 팔로우한 줄·보낸 기록이 함께 지워짐',
  not exists (select 1 from public.member_follows where member_id = :'X') and not exists (select 1 from public.member_page_notices where user_id = :'X'));

-- ===== 9. 되돌리기 =====
select t.ok('되돌리기 전 지문: 알림 종류 검사에 member_page_opened', pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check')) like '%member_page_opened%');
begin;
drop trigger member_follows_to_influencer on public.profiles;
drop trigger counters_member_page_notice on public.counters;
drop trigger builds_member_page_notice on public.builds;
drop trigger user_blocks_unfollow_member on public.user_blocks;
drop function public.member_follows_to_influencer();
drop function public.counters_member_page_notice();
drop function public.builds_member_page_notice();
drop function public.user_blocks_unfollow_member();
drop function public.my_follows_page(integer);
drop function public.member_follow_state(text);
drop function public.unfollow_member(uuid);
drop function public.follow_member(uuid);
drop function public.member_page_notify(uuid);
drop function if exists public.member_pages_open(text[]);  -- 084가 member_page_open을 부르므로 084부터 되돌린다 (084 파일 되돌리기 안내)
drop function public.member_page_open(uuid);
delete from public.restriction_exemptions where kind = 'function' and name = 'unfollow_member(uuid)';
drop table public.member_page_notices;
drop table public.member_follows;
delete from public.notifications where kind = 'member_page_opened';
delete from public.notifications where kind in ('post_voted', 'build_voted', 'member_followed');  -- 089 종류 (089를 먼저 되돌린 것과 같게)
create or replace function public.push_group(p_kind text)
returns text language sql immutable set search_path = ''
as $$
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
  end;
$$;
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
  'warning_received'));
commit;
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 되돌리기: 쓰기 105/31/74 · 읽기 71(085 포함, 089 뒤 72) · push_group 074 본문(2be75ed9…) · 표·트리거·허용 목록 줄 없음 (' || pg_temp.counts() || ')',
  pg_temp.counts() = '112/34/78/75'
  and (select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = 'public.push_group(text)'::regprocedure) = '2be75ed999aa158e20557beda4db0814'
  and to_regclass('public.member_follows') is null and to_regclass('public.member_page_notices') is null
  and not exists (select 1 from pg_trigger where tgname in ('member_follows_to_influencer', 'counters_member_page_notice', 'builds_member_page_notice', 'user_blocks_unfollow_member'))
  and not exists (select 1 from public.restriction_exemptions where name = 'unfollow_member(uuid)')
  and pg_get_constraintdef((select oid from pg_constraint where conname = 'notifications_kind_check')) not like '%member_page_opened%');
