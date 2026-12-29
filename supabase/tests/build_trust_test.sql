-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_trust_after.sql)
-- 090 빌드 신뢰도: 표·RLS·권한·함수 수, rate_build 거절(비로그인·비회원·닉네임 없음·내 빌드·숨김/대기 빌드·숨긴 상대법·없는 빌드·범위 밖 점수·활동 제한),
--   1인 1표 고치기, 단순 평균(반올림)·정렬 점수(베이즈 평균)·평가 없음 null, 평가 수는 돌려주지 않음, 운영자도 한 표(가중치 없음),
--   남의 평가는 못 봄(운영자 포함), 직접 쓰기 불가, 추천 수·추천 기능 그대로, 탈퇴(점수 남음)·빌드 삭제(평가 지움), 기존 빌드 0명 시작
\set ON_ERROR_STOP 1
\set QUIET 1
\set A  '00000000-0000-0000-0000-000000000981'
\set R1 '00000000-0000-0000-0000-000000000982'
\set R2 '00000000-0000-0000-0000-000000000983'
\set G  '00000000-0000-0000-0000-000000000984'
\set N  '00000000-0000-0000-0000-000000000985'
\set OP '00000000-0000-0000-0000-000000000986'
\set RS '00000000-0000-0000-0000-000000000987'
\set R3 '00000000-0000-0000-0000-000000000988'
insert into auth.users (id, email) values (:'A', 'a98@x.com'), (:'R1', 'r1@x.com'), (:'R2', 'r2@x.com'), (:'G', 'g98@x.com'),
  (:'N', 'n98@x.com'), (:'OP', 'op98@x.com'), (:'RS', 'rs98@x.com'), (:'R3', 'r3@x.com');
update public.profiles set nickname = '작성자' where id = :'A';
update public.profiles set nickname = '평가하나' where id = :'R1';
update public.profiles set nickname = '평가둘' where id = :'R2';
update public.profiles set nickname = '평가셋' where id = :'R3';
update public.profiles set nickname = '손님', is_guest = true where id = :'G';
update public.profiles set nickname = '운영', role = 'admin' where id = :'OP';
update public.profiles set nickname = '제한중' where id = :'RS';
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'RS', '검사', 7, now() + interval '7 days', :'OP');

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
create function pg_temp.t(p_id bigint) returns text language sql stable as $$
  select trust_count || '/' || trust_sum || '/' || coalesce(trust_score::text, '-') || '/' || coalesce(trust_rank::text, '-')
    from public.builds where id = p_id $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ===== 0. 검사 데이터: A의 공개 빌드 pub·pub2, 숨김 hid, 대기 pen, 숨긴 상대법 밑 공개 빌드 hz =====
begin;
alter table public.builds disable trigger builds_check_new;
insert into public.counters (target_champion, counter_champion, sort_order, status) values ('Garen', 'TrA', 0, 'approved'), ('Garen', 'TrZ', 1, 'hidden');
create temp table src as select * from public.builds where status = 'approved' order by id limit 1;
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, hide_reason, hidden_at, name, up_count)
select c.id, :'A', s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, v.st,
       case when v.st = 'hidden' then '검사' end, case when v.st = 'hidden' then now() end, v.nm, 3
  from (values ('TrA', 'approved', 'pub'), ('TrA', 'approved', 'pub2'), ('TrA', 'hidden', 'hid'), ('TrA', 'pending', 'pen'), ('TrZ', 'approved', 'hz')) v(cnt, st, nm)
  join public.counters c on c.target_champion = 'Garen' and c.counter_champion = v.cnt, src s;
commit;
alter table public.builds enable trigger builds_check_new;
select (select id from public.builds where name = 'pub') as pub, (select id from public.builds where name = 'pub2') as pub2,
       (select id from public.builds where name = 'hid') as hid, (select id from public.builds where name = 'pen') as pen,
       (select id from public.builds where name = 'hz') as hz \gset

-- ===== 1. 모양·권한·함수 수 =====
select t.ok('기존 빌드는 모두 평가 0명으로 시작 (집계 0 · 점수 null · 정렬 점수 null)',
  not exists (select 1 from public.builds where trust_count <> 0 or trust_sum <> 0 or trust_score is not null or trust_rank is not null));
select t.ok('build_ratings: RLS 켬 · 정책은 「내 평가 읽기」(select, authenticated) 하나뿐',
  (select relrowsecurity from pg_class where oid = 'public.build_ratings'::regclass)
  and (select count(*) from pg_policies where tablename = 'build_ratings') = 1
  and (select cmd = 'SELECT' and roles = '{authenticated}' from pg_policies where tablename = 'build_ratings'));
select t.ok('권한: 비로그인은 표 읽기·쓰기 없음, 로그인은 읽기만(넣기·고치기·지우기 없음)',
  not exists (select 1 from unnest(array['select', 'insert', 'update', 'delete']) p where has_table_privilege('anon', 'public.build_ratings', p))
  and has_table_privilege('authenticated', 'public.build_ratings', 'select')
  and not exists (select 1 from unnest(array['insert', 'update', 'delete']) p where has_table_privilege('authenticated', 'public.build_ratings', p)));
select t.ok('rate_build: 로그인만 실행 · 비로그인·public 없음 · security definer · search_path 빈 값 / 집계 트리거 함수는 아무도 직접 못 부름',
  has_function_privilege('authenticated', 'public.rate_build(bigint, integer)', 'execute')
  and not has_function_privilege('anon', 'public.rate_build(bigint, integer)', 'execute')
  and (select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'public.rate_build(bigint, integer)'::regprocedure)
  and not has_function_privilege('authenticated', 'public.apply_build_rating()', 'execute')
  and not has_function_privilege('anon', 'public.apply_build_rating()', 'execute'));
select t.ok('함수 수: 쓰기 107 → 108 / 첫 줄 검사 32 → 33 (rate_build) / 허용 목록 75 그대로 · 읽기 75 그대로 (' || pg_temp.counts() || ')',
  pg_temp.counts() = '108/33/75/75' and not exists (select 1 from public.restriction_exemptions where name like 'rate_build%'));
select t.ok('점수 칸 0~100 검사 · (빌드, 사람) 하나', (select count(*) from pg_constraint where conrelid = 'public.build_ratings'::regclass and contype in ('c', 'u')) = 2);

-- ===== 2. 거절 =====
set role authenticated;
select pg_temp.as_user(null);
select t.fails('비로그인: 로그인 필요', format('select public.rate_build(%s, 50)', :pub), '로그인이 필요');
select pg_temp.as_user(:'G');
select t.fails('비회원(guest): 평가 불가', format('select public.rate_build(%s, 50)', :pub), '비회원은 평가할 수 없습니다');
select pg_temp.as_user(:'N');
select t.fails('닉네임 없음: 평가 불가', format('select public.rate_build(%s, 50)', :pub), '닉네임을 정한 뒤에');
select pg_temp.as_user(:'A');
select t.fails('내 빌드: 평가 불가', format('select public.rate_build(%s, 50)', :pub), '내 빌드는 평가할 수 없습니다');
select pg_temp.as_user(:'RS');
select t.fails('활동 제한 중: 평가 불가 (068 제한 문장)', format('select public.rate_build(%s, 50)', :pub), '검사');
select pg_temp.as_user(:'R1');
select t.fails('숨긴 빌드: 불가', format('select public.rate_build(%s, 50)', :hid), '공개된 빌드에만');
select t.fails('대기 빌드: 불가', format('select public.rate_build(%s, 50)', :pen), '공개된 빌드에만');
select t.fails('숨긴 상대법 밑 공개 빌드: 불가', format('select public.rate_build(%s, 50)', :hz), '공개된 빌드에만');
select t.fails('없는 빌드: 불가', 'select public.rate_build(987654321, 50)', '공개된 빌드에만');
select t.fails('점수 -1: 불가', format('select public.rate_build(%s, -1)', :pub), '0~100');
select t.fails('점수 101: 불가', format('select public.rate_build(%s, 101)', :pub), '0~100');
select t.fails('점수 null: 불가', format('select public.rate_build(%s, null)', :pub), '0~100');
select t.fails('표에 직접 넣기: 권한 없음', format('insert into public.build_ratings (build_id, user_id, score) values (%s, %L, 90)', :pub, :'R1'), 'permission denied');
reset role;
select t.ok('거절 뒤: 평가 줄 0 · 집계 그대로', (select count(*) from public.build_ratings) = 0 and pg_temp.t(:pub) = '0/0/-/-');

-- ===== 3. 평가·고치기·평균·정렬 점수 =====
set role authenticated;
select pg_temp.as_user(:'R1');
select public.rate_build(:pub, 80) as r1 \gset
select t.ok('R1 80점: {trust 80, mine 80}만 돌려줌(평가 수 없음)', :'r1'::jsonb = '{"trust": 80, "mine": 80}'::jsonb);
reset role;
select t.ok('집계 1명 · 합 80 · 점수 80 · 정렬 점수 (80 + 250) / 6 = 55.0000', pg_temp.t(:pub) = '1/80/80/55.0000');
set role authenticated;
select pg_temp.as_user(:'R1');
select public.rate_build(:pub, 40) as r1b \gset
reset role;
select t.ok('R1이 40으로 고침: 여전히 1명(1인 1표) · 합 40 · 줄 하나', pg_temp.t(:pub) = '1/40/40/48.3333'
  and (select count(*) from public.build_ratings where build_id = :pub) = 1 and :'r1b'::jsonb = '{"trust": 40, "mine": 40}'::jsonb);
select updated_at as u0 from public.build_ratings where build_id = :pub and user_id = :'R1' \gset
set role authenticated;
select pg_temp.as_user(:'R1');
select public.rate_build(:pub, 40) as r1c \gset
reset role;
select t.ok('같은 점수를 다시 보내도 그대로 (줄·고친 시각·집계 안 바뀜)', pg_temp.t(:pub) = '1/40/40/48.3333'
  and (select updated_at from public.build_ratings where build_id = :pub and user_id = :'R1') = :'u0'::timestamptz);
set role authenticated;
select pg_temp.as_user(:'R2');
select public.rate_build(:pub, 100) as r2 \gset
select pg_temp.as_user(:'OP');
select public.rate_build(:pub, 0) as rop \gset
reset role;
select t.ok('R2 100 · 운영자 0: 단순 평균 (40 + 100 + 0) / 3 = 46.67 → 47 (운영자도 한 표, 가중치 없음) · 정렬 점수 (140 + 250) / 8 = 48.75',
  pg_temp.t(:pub) = '3/140/47/48.7500' and :'rop'::jsonb = '{"trust": 47, "mine": 0}'::jsonb);

-- 반올림: 50.5 → 51
set role authenticated;
select pg_temp.as_user(:'R1');
select public.rate_build(:pub2, 50);
select pg_temp.as_user(:'R2');
select public.rate_build(:pub2, 51);
reset role;
select t.ok('평균 50.5 → 51 (반올림)', (select trust_score from public.builds where id = :pub2) = 51);

-- 베이즈 정렬: 100점 1명(58.33) < 75점 3명(59.38) < 80점 10명(70.00), 0점 1명(41.67)도 평가 없음보다 앞
select t.ok('정렬 점수 예시: 100×1 = 58.3333 · 75×3 = 59.3750 · 80×10 = 70.0000 · 0×1 = 41.6667 (같은 식으로 계산)',
  round((100 + 250)::numeric / 6, 4) = 58.3333 and round((225 + 250)::numeric / 8, 4) = 59.3750
  and round((800 + 250)::numeric / 15, 4) = 70.0000 and round((0 + 250)::numeric / 6, 4) = 41.6667);

-- ===== 4. 남의 평가는 못 봄 (운영자도) =====
set role authenticated;
select pg_temp.as_user(:'R1');
select t.ok('R1: 내 평가만 보임 (2줄: pub 40 · pub2 50)', (select string_agg(score::text, ',' order by score) from public.build_ratings) = '40,50');
select pg_temp.as_user(:'OP');
select t.ok('운영자도 남의 평가는 안 보임 (내 것 1줄)', (select count(*) from public.build_ratings) = 1);
select pg_temp.as_user(:'R1');
select t.fails('내 평가 직접 고치기: 권한 없음', format('update public.build_ratings set score = 100 where build_id = %s', :pub), 'permission denied');
select t.fails('내 평가 직접 지우기: 권한 없음', format('delete from public.build_ratings where build_id = %s', :pub), 'permission denied');
reset role;
set role anon;
select t.fails('비로그인: 표 읽기 권한 없음', 'select count(*) from public.build_ratings', 'permission denied');
select t.ok('비로그인도 빌드의 화면 점수·정렬 점수는 읽음', (select trust_score from public.builds where id = :pub) = 47);
reset role;

-- ===== 5. 추천은 그대로 =====
select t.ok('평가해도 추천 수(up_count 3 · down_count 0)는 그대로', (select up_count = 3 and down_count = 0 from public.builds where id = :pub));
set role authenticated;
select pg_temp.as_user(:'R3');
select public.vote_build(:pub, 1::smallint) as v \gset
reset role;
select t.ok('추천(vote_build)은 예전처럼 동작 (옛 앱) · 신뢰도는 그대로', (:'v'::jsonb ->> 'up')::int = 4 and pg_temp.t(:pub) = '3/140/47/48.7500');

-- ===== 6. 탈퇴·빌드 삭제 =====
delete from auth.users where id = :'R2';
select t.ok('R2 탈퇴: 줄의 사람만 비고 점수는 남음 · 집계 그대로', pg_temp.t(:pub) = '3/140/47/48.7500'
  and (select count(*) from public.build_ratings where user_id is null and build_id = :pub and score = 100) = 1);
begin;
alter table public.builds disable trigger user;
delete from public.builds where id = :pub2;
select t.ok('빌드가 지워지면 그 평가도 지워짐', not exists (select 1 from public.build_ratings where build_id = :pub2));
rollback;

-- ===== 7. /builds 정렬 =====
select t.ok('all_builds_page 기본: 평가가 있는 빌드가 평가 없는 빌드보다 앞 · trust 칸에 화면 점수 (pub2 51 → pub 47 → 평가 없음)',
  (select string_agg(coalesce(i ->> 'trust', '-'), ',' order by k) from jsonb_array_elements(public.all_builds_page() -> 'items') with ordinality x(i, k))
  like '51,47,-%');
select t.ok('all_builds_page 최신순은 신뢰도와 상관없이 최신 → id', (select string_agg(i ->> 'id', ',' order by k)
  from jsonb_array_elements(public.all_builds_page('recent') -> 'items') with ordinality x(i, k))
  = (select string_agg(b.id::text, ',' order by b.created_at desc, b.id desc) from public.builds b join public.counters c on c.id = b.counter_id
      where b.status = 'approved' and c.status = 'approved'));
