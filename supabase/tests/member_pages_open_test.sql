-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_member_page_open_after.sql)
-- 084 member_pages_open: 권한(비로그인·로그인 가능, public 회수, 내부 member_page_open은 여전히 권한 없음), 읽기 함수(stable·definer·search_path·
--   068 쓰기 함수 검사 대상 아님, 쓰기 함수 107/32/75 그대로, 읽기 함수 72 → 73), member_page(075)와 같은 결과(모든 회원 × 기준 값 3가지 ×
--   빌드·상대법 상태 변경·정지·탈퇴), 닫히는 경우(5개 미만·닉네임 없음·비회원·운영자·장인·정지 중·숨김/대기/거절/재검토 빌드·숨긴/대기 상대법),
--   입력(null·빈 배열·모양 틀림·없는 id·중복·대소문자·순서·100개 상한), 돌려주는 값(id 문자열만), 부른 사람과 관계없이 같은 응답,
--   데이터를 바꾸지 않음, 되돌리기
\set ON_ERROR_STOP 1
\set QUIET 1
\set R  '00000000-0000-0000-0000-0000000009b1'
\set S  '00000000-0000-0000-0000-0000000009b2'
\set X  '00000000-0000-0000-0000-0000000009b3'
\set I  '00000000-0000-0000-0000-0000000009b4'
\set GU '00000000-0000-0000-0000-0000000009b5'
\set NN '00000000-0000-0000-0000-0000000009b6'
\set OP '00000000-0000-0000-0000-0000000009b7'
\set W  '00000000-0000-0000-0000-0000000009b8'
\set M  '00000000-0000-0000-0000-0000000009b9'
\set V  '00000000-0000-0000-0000-0000000009c1'
insert into auth.users (id, email) values (:'R', 'r9@x.com'), (:'S', 's9@x.com'), (:'X', 'x9@x.com'), (:'I', 'i9@x.com'), (:'GU', 'gu9@x.com'),
  (:'NN', 'nn9@x.com'), (:'OP', 'op9@x.com'), (:'W', 'w9@x.com'), (:'M', 'm9@x.com'), (:'V', 'v9@x.com');
update public.profiles set nickname = '루키' where id = :'R';
update public.profiles set nickname = '사파' where id = :'S';
update public.profiles set nickname = '정지중' where id = :'X';
update public.profiles set nickname = '장인님', influencer = 'creator', influencer_at = now() where id = :'I';
update public.profiles set nickname = '손님', is_guest = true where id = :'GU';
update public.profiles set nickname = null where id = :'NN';
update public.profiles set nickname = '운영', role = 'admin', level = 0, xp = 0, main_title = null where id = :'OP';
update public.profiles set nickname = '떠날사람' where id = :'W';
update public.profiles set nickname = '감독', role = 'moderator' where id = :'M';
update public.profiles set nickname = '구경꾼' where id = :'V';

-- 빌드 (member_page_test와 같은 모양)
--   R : 공개 5 + 숨김 2 + 대기 1 + 거절 1 + 재검토 1 + 숨긴 상대법에 공개 1 + 대기 상대법에 공개 1 -> 공개 5 (열림)
--   S : 공개 4 + 숨김 3 + 대기 2 + 숨긴 상대법에 공개 2 -> 공개 4 (닫힘)
--   X·I·GU·NN·W·M : 공개 5씩 / OP : 공개 5 / V : 없음
begin;
alter table public.builds disable trigger builds_check_new;
insert into public.counters (target_champion, counter_champion, sort_order, status) values ('Darius', 'Teemo', 9, 'hidden'), ('Darius', 'Vayne', 10, 'pending');
create temp table src as select * from public.builds where counter_id = (select id from public.counters where counter_champion = 'Quinn') order by id limit 1;
create function pg_temp.mk(author uuid, st text, n integer, champ text default 'Quinn') returns void language sql as $$
  insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status,
                             hide_reason, hidden_at, reject_reason, revision_note)
  select (select id from public.counters where counter_champion = champ), author, s.runes, s.summoner_spells, s.starting_items, s.core_items,
         s.max_skill, s.patch, st,
         case when st = 'hidden' then '검사' end, case when st = 'hidden' then now() end,
         case when st = 'rejected' then '검사' end, case when st = 'revision_requested' then '검사' end
    from src s, generate_series(1, n) $$;
select pg_temp.mk(:'R', 'approved', 5), pg_temp.mk(:'R', 'hidden', 2), pg_temp.mk(:'R', 'pending', 1), pg_temp.mk(:'R', 'rejected', 1),
       pg_temp.mk(:'R', 'revision_requested', 1), pg_temp.mk(:'R', 'approved', 1, 'Teemo'), pg_temp.mk(:'R', 'approved', 1, 'Vayne');
select pg_temp.mk(:'S', 'approved', 4), pg_temp.mk(:'S', 'hidden', 3), pg_temp.mk(:'S', 'pending', 2), pg_temp.mk(:'S', 'approved', 2, 'Teemo');
select pg_temp.mk(u, 'approved', 5) from unnest(array[:'X', :'I', :'GU', :'NN', :'W', :'M']::uuid[]) u;
set constraints all immediate;
alter table public.builds enable trigger builds_check_new;
commit;
begin;
alter table public.builds disable trigger builds_check_new;
select pg_temp.mk(:'OP', 'approved', 5);
set constraints all immediate;
alter table public.builds enable trigger builds_check_new;
commit;
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'X', '검사', 7, now() + interval '7 days', :'OP');

create function pg_temp.open(ids text[]) returns jsonb language sql stable as $$ select public.member_pages_open(ids) $$;
create function pg_temp.has(u text) returns boolean language sql stable as $$ select public.member_pages_open(array[u]) ? u $$;
-- member_page(075)와 다른 사람 수 (모든 프로필 + 탈퇴한 W 자리)
create function pg_temp.diff() returns integer language sql stable as $$
  select count(*)::int from (select id::text as id from public.profiles union select '00000000-0000-0000-0000-0000000009b8') p
   where pg_temp.has(p.id) is distinct from (public.member_page(p.id) is not null) $$;
-- 한 번에 묻기 = 하나씩 member_page
create function pg_temp.batch_same() returns boolean language sql stable as $$
  select coalesce((select array_agg(e order by e) from jsonb_array_elements_text(public.member_pages_open(array_agg(p.id::text))) e), '{}')
       = coalesce((select array_agg(p2.id::text order by p2.id::text) from public.profiles p2 where public.member_page(p2.id::text) is not null), '{}')
    from public.profiles p $$;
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
-- 새 함수를 뺀 public 함수 지문
create function pg_temp.fn_fp() returns text language sql stable as $$
  select md5(string_agg(p.proname || '(' || oidvectortypes(p.proargtypes) || ')' || pg_get_function_result(p.oid) || p.provolatile::text
                        || p.prosrc || p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '') || coalesce(array_to_string(p.proacl, ','), ''),
                        '|' order by p.proname || '(' || oidvectortypes(p.proargtypes) || ')'))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind in ('f', 'p') and p.proname <> 'member_pages_open' $$;
create function pg_temp.fp() returns text language sql stable as $$
  select (select md5(string_agg(p::text, '|' order by p.id)) from public.profiles p)
    || '#' || (select md5(string_agg(b::text, '|' order by b.id)) from public.builds b)
    || '#' || (select md5(string_agg(c::text, '|' order by c.id)) from public.counters c)
    || '#' || (select md5(coalesce(string_agg(n::text, '|' order by n.id), '')) from public.notifications n)
    || '#' || (select md5(coalesce(string_agg(f::text, '|' order by f.follower_id, f.member_id), '')) from public.member_follows f)
    || '#' || (select md5(coalesce(string_agg(m::text, '|' order by m.user_id), '')) from public.member_page_notices m) $$;
grant execute on all functions in schema pg_temp to anon, authenticated;
select pg_temp.fp() as fp0 \gset
select pg_temp.fn_fp() as fn0 \gset

-- ===== 1. 권한 / 읽기 함수 =====
select t.ok('비로그인(anon)·로그인(authenticated) 둘 다 부를 수 있음 (member_page와 같음)',
  has_function_privilege('anon', 'public.member_pages_open(text[])', 'execute')
  and has_function_privilege('authenticated', 'public.member_pages_open(text[])', 'execute'));
select t.ok('public 기본 권한은 회수 (권한 목록에 "=X/" 없음), 권한 목록이 member_page와 똑같음 (다른 역할에 따로 준 권한 없음)',
  (select not exists (select 1 from unnest(proacl) a where a::text like '=%')
     from pg_proc where oid = 'public.member_pages_open(text[])'::regprocedure)
  and (select array_agg(a::text order by a::text) from pg_proc, unnest(proacl) a where oid = 'public.member_pages_open(text[])'::regprocedure)
    = (select array_agg(a::text order by a::text) from pg_proc, unnest(proacl) a where oid = 'public.member_page(text, integer)'::regprocedure));
select t.ok('stable · security definer · search_path 빈 값 · jsonb (member_page와 같은 설정)',
  (select provolatile = 's' and prosecdef and proconfig = array['search_path=""'] and prorettype = 'jsonb'::regtype
     from pg_proc where oid = 'public.member_pages_open(text[])'::regprocedure)
  and (select proconfig from pg_proc where oid = 'public.member_pages_open(text[])'::regprocedure)
    = (select proconfig from pg_proc where oid = 'public.member_page(text, integer)'::regprocedure));
select t.ok('내부 member_page_open은 여전히 비로그인·로그인 실행 불가 (084가 권한을 넓히지 않음)',
  not has_function_privilege('anon', 'public.member_page_open(uuid)', 'execute')
  and not has_function_privilege('authenticated', 'public.member_page_open(uuid)', 'execute'));
select t.ok('열림 판단은 member_page_open을 부름 (조건을 새로 쓰지 않음 - 본문에 profiles·builds가 없음)',
  (select prosrc ~ 'public\.member_page_open\(' and prosrc !~ 'public\.(profiles|builds|counters)\b' and prosrc !~ 'member_page_min_builds'
     from pg_proc where oid = 'public.member_pages_open(text[])'::regprocedure));
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 068 쓰기 함수 검사 대상이 아니고 허용 목록에도 없음 · 쓰기 107 / 첫 줄 검사 32 / 허용 목록 75 그대로 · 읽기 72 → 73(085 all_builds_page 포함 74) (' || pg_temp.counts() || ')',
  pg_temp.counts() = '114/35/79/78' and not exists (select 1 from public.restriction_exemptions where name like 'member_pages_open%'));

-- ===== 2. member_page(075)와 같은 결과 =====
select pg_temp.open(array[:'R', :'S', :'X', :'I', :'GU', :'NN', :'OP', :'W', :'M', :'V']) as o1 \gset
select t.ok('열림 = R(공개 5)·W·M(감독관도 일반 회원) / 닫힘 = S(4개)·X(정지)·I(장인)·GU(비회원)·NN(닉네임 없음)·OP(운영자)·V(빌드 없음)',
  :'o1'::jsonb = jsonb_build_array(:'R', :'W', :'M'));
select t.ok('모든 회원에서 member_page가 열리는 사람 = member_pages_open이 돌려주는 사람 (하나씩)', pg_temp.diff() = 0);
select t.ok('모든 회원을 한 번에 물어도 같음', pg_temp.batch_same());
select t.ok('장인은 빠짐 - 장인 링크(public_profile)와 겹치는 사람 없음', not exists (
  select 1 from public.profiles p where p.influencer is not null and pg_temp.has(p.id::text)));
-- 기준 값 바꾸기
update public.xp_rules set value = 4 where key = 'member_page_min_builds';
select t.ok('기준 4: S도 열림, member_page와 같음', pg_temp.has(:'S') and pg_temp.diff() = 0);
update public.xp_rules set value = 6 where key = 'member_page_min_builds';
select t.ok('기준 6: R도 닫힘, member_page와 같음', not pg_temp.has(:'R') and pg_temp.diff() = 0);
update public.xp_rules set value = 5 where key = 'member_page_min_builds';
-- 상대법이 공개되면 셈, 숨기면 빠짐
update public.counters set status = 'approved' where counter_champion = 'Teemo';
select t.ok('숨긴 상대법이 공개되면 S(4 + 2)도 열림, member_page와 같음', pg_temp.has(:'S') and pg_temp.diff() = 0);
update public.counters set status = 'hidden' where counter_champion = 'Teemo';
update public.counters set status = 'hidden' where counter_champion = 'Quinn';
select t.ok('Quinn 상대법을 숨기면 거기 빌드가 모두 빠져 아무도 안 열림, member_page와 같음',
  pg_temp.open(array[:'R', :'W', :'M']) = '[]'::jsonb and pg_temp.diff() = 0);
update public.counters set status = 'approved' where counter_champion = 'Quinn';
-- 빌드 숨김·대기·거절·재검토
update public.builds set status = 'hidden', hide_reason = '검사', hidden_at = now()
 where id = (select max(id) from public.builds where author_id = :'R' and status = 'approved'
               and counter_id = (select id from public.counters where counter_champion = 'Quinn'));
select t.ok('R 빌드 하나를 숨기면 4개 → 닫힘, member_page와 같음', not pg_temp.has(:'R') and pg_temp.diff() = 0);
update public.builds set status = 'approved', hide_reason = null, hidden_at = null
 where id = (select max(id) from public.builds where author_id = :'R' and status = 'hidden');
select t.ok('다시 공개하면 열림', pg_temp.has(:'R') and pg_temp.diff() = 0);
begin;
alter table public.builds disable trigger builds_check_new;
select pg_temp.mk(:'V', 'pending', 2), pg_temp.mk(:'V', 'rejected', 1), pg_temp.mk(:'V', 'revision_requested', 1), pg_temp.mk(:'V', 'hidden', 1);
select pg_temp.mk(:'V', 'approved', 4);
set constraints all immediate;
alter table public.builds enable trigger builds_check_new;
commit;
select t.ok('V: 공개 4 + 대기 2·거절 1·재검토 1·숨김 1 → 닫힘, member_page와 같음', not pg_temp.has(:'V') and pg_temp.diff() = 0);
-- 정지
update public.user_restrictions set lifted_at = now(), lifted_by = :'OP', lift_note = '검사' where user_id = :'X';
select t.ok('정지를 풀면 X 열림, member_page와 같음', pg_temp.has(:'X') and pg_temp.diff() = 0);
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'X', '검사', 3, now() + interval '3 days', :'OP');
select t.ok('다시 정지되면 닫힘, member_page와 같음', not pg_temp.has(:'X') and pg_temp.diff() = 0);
-- 닉네임·비회원·운영자·장인
update public.profiles set influencer = null, influencer_at = null where id = :'I';
select t.ok('장인이 해제되면 일반 회원으로 열림, member_page와 같음', pg_temp.has(:'I') and pg_temp.diff() = 0);
update public.profiles set influencer = 'creator', influencer_at = now() where id = :'I';
select t.ok('다시 장인이 되면 빠짐', not pg_temp.has(:'I') and pg_temp.diff() = 0);
-- 탈퇴
delete from auth.users where id = :'W';
select t.ok('탈퇴(프로필 지워짐) → 빠짐, member_page도 null', not pg_temp.has(:'W') and public.member_page(:'W') is null and pg_temp.diff() = 0);

-- ===== 3. 입력 =====
select t.ok('null → []', public.member_pages_open(null) = '[]'::jsonb);
select t.ok('빈 배열 → []', public.member_pages_open('{}'::text[]) = '[]'::jsonb);
select t.ok('모양 틀린 id·null 칸·빈 글자·없는 id는 조용히 빠짐',
  public.member_pages_open(array['nobody', null, '', '1; drop table x', '00000000-0000-0000-0000-000000000000', :'R']) = jsonb_build_array(:'R'));
select t.ok('중복·대문자는 하나로, 소문자 id로 돌려줌', public.member_pages_open(array[:'R', upper(:'R'), :'R']) = jsonb_build_array(:'R'));
select t.ok('받은 순서대로 (처음 나온 자리 기준)', public.member_pages_open(array[:'M', :'S', :'R', :'M']) = jsonb_build_array(:'M', :'R'));
select t.ok('100개까지는 됨', public.member_pages_open(array_append(array_fill('x'::text, array[99]), :'R')) = jsonb_build_array(:'R'));
select t.fails('101개는 오류', $$select public.member_pages_open(array_fill('x'::text, array[101]))$$, '100명까지');
select t.fails('101개 오류 코드 22023 (중복이어도 받은 칸 수로 셈)',
  $q$do $d$ begin perform public.member_pages_open(array_fill('00000000-0000-0000-0000-0000000009b1'::text, array[101]));
     exception when sqlstate '22023' then raise exception '22023 확인'; end $d$$q$, '22023 확인');

-- ===== 4. 돌려주는 값 = id 문자열만 =====
select pg_temp.open(array[:'R', :'M', :'S']) as o2 \gset
select t.ok('배열이고 칸은 모두 문자열(id) - 객체·숫자 없음',
  jsonb_typeof(:'o2'::jsonb) = 'array' and not exists (select 1 from jsonb_array_elements(:'o2'::jsonb) e where jsonb_typeof(e) <> 'string'));
select t.ok('닉네임·이메일·빌드 수가 들어 있지 않음', :'o2'::jsonb::text !~ '루키|감독|@x\.com' and :'o2'::jsonb = jsonb_build_array(:'R', :'M'));

-- ===== 5. 부른 사람과 관계없이 같은 응답 =====
set role anon;
reset request.jwt.claim.sub;
select public.member_pages_open(array[:'R', :'S', :'X', :'I', :'M', :'OP']) as ra \gset
select t.fails('비로그인은 내부 member_page_open을 직접 부를 수 없음', $$select public.member_page_open('00000000-0000-0000-0000-0000000009b1')$$, 'permission denied');
reset role;
set role authenticated;
set request.jwt.claim.sub = :'V';
select public.member_pages_open(array[:'R', :'S', :'X', :'I', :'M', :'OP']) as rv \gset
set request.jwt.claim.sub = :'X';
select public.member_pages_open(array[:'R', :'S', :'X', :'I', :'M', :'OP']) as rx \gset
set request.jwt.claim.sub = :'OP';
select public.member_pages_open(array[:'R', :'S', :'X', :'I', :'M', :'OP']) as ro \gset
reset role;
reset request.jwt.claim.sub;
select t.ok('비로그인·로그인·정지된 본인·운영자 응답이 모두 같음 (R·M만)',
  :'ra'::jsonb = jsonb_build_array(:'R', :'M') and :'ra'::jsonb = :'rv'::jsonb and :'rv'::jsonb = :'rx'::jsonb and :'rx'::jsonb = :'ro'::jsonb);

-- ===== 6. 데이터·다른 함수 그대로 =====
-- (위에서 검사용으로 바꾼 것 말고) member_pages_open을 부르는 것만으로는 아무것도 바뀌지 않음
select pg_temp.fp() as fp1 \gset
select pg_temp.open(array[:'R', :'S', :'X', :'I', :'GU', :'NN', :'OP', :'M', :'V']) as dummy \gset
select t.ok('부르기 전후로 프로필·빌드·상대법·알림·회원 팔로우·보낸 기록이 같음', pg_temp.fp() = :'fp1');
select t.ok('다른 public 함수 지문 그대로 (member_page·member_page_open 포함)', pg_temp.fn_fp() = :'fn0');

-- ===== 7. 되돌리기 =====
begin;
drop function if exists public.member_pages_open(text[]);
commit;
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 되돌리면 함수 없음 · 107/32/75/73(085 포함) · 다른 함수 지문 그대로 (' || pg_temp.counts() || ')',
  to_regprocedure('public.member_pages_open(text[])') is null and pg_temp.counts() = '114/35/79/77' and pg_temp.fn_fp() = :'fn0');
