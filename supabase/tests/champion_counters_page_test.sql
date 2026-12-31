-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_champion_counters_page_after.sql)
-- 082 champion_counters_page: 모양·권한(비로그인·로그인 가능, public 회수), 읽기 함수 70 · 쓰기 함수 105/31/74 그대로,
--   정렬(sort_order → id)·순위(rank는 검색과 상관없이 전체 순위)·쪽 나누기(크기 기본 20, 1~100)·상대 챔피언 필터,
--   맨 앞 빌드(장인 먼저 → 추천 → 점수 → 최신, 화면 withTopBuild와 같음)·요약(빌드 → 문서 → ''),
--   090: 맨 앞 빌드 순서가 신뢰도순(trust_rank → 최신, 장인 먼저 없음)으로 바뀌어 검사는 집계 칸에 신뢰도를 넣고 본다.
--   보이는 범위(숨김·대기·거절 상대법 제외, 숨김·대기·거절·재검토 빌드 제외, 차단한 사람 빌드 제외, 탈퇴 작성자 빌드는 후보, 활동 제한 중인 작성자도 그대로),
--   부른 사람마다 RLS로 읽은 결과(지금 화면이 받는 것)와 같음, 다른 함수 지문 그대로, 되돌리기 블록으로 081 상태, 다시 실행하면 멈춤
\set ON_ERROR_STOP 1
\set QUIET 1
\set A   '00000000-0000-0000-0000-0000000007a1'
\set B   '00000000-0000-0000-0000-0000000007a2'
\set OP  '00000000-0000-0000-0000-0000000007a3'
\set INF '00000000-0000-0000-0000-0000000007a4'
\set X   '00000000-0000-0000-0000-0000000007a5'
\set BL  '00000000-0000-0000-0000-0000000007a6'
\set R   '00000000-0000-0000-0000-0000000007a7'
\set GU  '00000000-0000-0000-0000-0000000007a8'
\set MO  '00000000-0000-0000-0000-0000000007a9'
insert into auth.users (id, email) values (:'A', 'a@x.com'), (:'B', 'b@x.com'), (:'OP', 'op@x.com'), (:'INF', 'inf@x.com'),
  (:'X', 'x@x.com'), (:'BL', 'bl@x.com'), (:'R', 'r@x.com'), (:'MO', 'mo@x.com');
insert into auth.users (id, email, is_anonymous) values (:'GU', null, true);
update public.profiles set nickname = '보는에이' where id = :'A';
update public.profiles set nickname = '보는비' where id = :'B';
update public.profiles set nickname = '운영', role = 'admin' where id = :'OP';
update public.profiles set nickname = '감독', role = 'moderator' where id = :'MO';
update public.profiles set nickname = '장인', influencer = 'pro', influencer_at = now() where id = :'INF';
update public.profiles set nickname = '일반' where id = :'X';
update public.profiles set nickname = '차단될' where id = :'BL';
update public.profiles set nickname = '제한중' where id = :'R';
insert into public.user_blocks (blocker_id, blocked_id) values (:'A', :'BL'), (:'B', :'INF');
insert into public.user_restrictions (user_id, reason, days, ends_at, created_by) values (:'R', '검사', 7, now() + interval '7 days', :'OP');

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
-- 새 함수를 뺀 모든 함수 지문
create function pg_temp.fn_fp() returns text language sql stable as $$
  select count(*) || '/' || md5(string_agg(p.proname || '(' || oidvectortypes(p.proargtypes) || ')' || pg_get_function_result(p.oid) || p.provolatile::text
           || replace(p.prosrc, E'\r', '') || p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '') || coalesce(array_to_string(p.proacl, ','), ''),
           '|' order by p.proname, oidvectortypes(p.proargtypes)))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind in ('f', 'p') and p.proname <> 'champion_counters_page' $$;
-- 부르기 (u = null이면 비로그인)
create function pg_temp.page(u uuid, tgt text, cs text[] default null, pg integer default 1, sz integer default 20) returns jsonb language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  return public.champion_counters_page(tgt, cs, pg, sz);
end $$;
-- 줄을 「상대:요약:장인」으로 (맨 앞 빌드 id는 따로 검사)
create function pg_temp.line(r jsonb) returns text language sql immutable as $$
  select coalesce(string_agg((i ->> 'counter_champion') || ':' || (i ->> 'summary') || ':' || (i ->> 'top_influencer'), '|' order by (i ->> 'rank')::int), '')
    from jsonb_array_elements(r -> 'items') i $$;
create function pg_temp.names(r jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(right(i ->> 'counter_champion', 1), '' order by (i ->> 'rank')::int), '') from jsonb_array_elements(r -> 'items') i $$;
create function pg_temp.ranks(r jsonb) returns text language sql immutable as $$
  select coalesce(string_agg(i ->> 'rank', ',' order by (i ->> 'rank')::int), '') from jsonb_array_elements(r -> 'items') i $$;
create function pg_temp.item(r jsonb, c text) returns jsonb language sql immutable as $$
  select i from jsonb_array_elements(r -> 'items') i where i ->> 'counter_champion' = c $$;
-- 지금 화면이 받는 것: 부른 사람 권한(RLS)으로 counters·builds·profiles·user_blocks·matchup_docs를 읽고 화면 규칙으로 맨 앞 빌드를 고른 결과
-- (security invoker - 함수와 다른 방식(distinct on)으로 적는다)
-- 비로그인은 화면도 차단 목록을 읽지 않는다(읽을 권한도 없음)
create function pg_temp.my_blocks() returns setof uuid language plpgsql stable as $$
begin
  if (select auth.uid()) is not null then
    return query select blocked_id from public.user_blocks where blocker_id = (select auth.uid());
  end if;
end $$;
create function pg_temp.expect(tgt text) returns text language sql stable as $$
  with c as (select id, counter_champion, sort_order from public.counters where target_champion = tgt and status = 'approved'),
  blk as (select b as blocked_id from pg_temp.my_blocks() b),
  top as (
    select distinct on (b.counter_id) b.counter_id, b.id, b.summary, p.influencer
      from public.builds b left join public.profiles p on p.id = b.author_id
     where b.counter_id in (select id from c) and b.status = 'approved'
       and (b.author_id is null or b.author_id not in (select blocked_id from blk))
     order by b.counter_id, b.trust_rank desc nulls last, b.created_at desc, b.id desc) -- 090: 신뢰도순 (장인 먼저 없음)
  select coalesce(string_agg(c.counter_champion || ':' || coalesce(top.id::text, '-') || ':' || coalesce(nullif(top.summary, ''), nullif(d.summary, ''), '')
                             || ':' || (top.influencer is not null)::text, '|' order by c.sort_order, c.id), '')
    from c left join top on top.counter_id = c.id left join public.matchup_docs d on d.counter_id = c.id $$;
create function pg_temp.got(tgt text) returns text language sql stable as $$
  select coalesce(string_agg((i ->> 'counter_champion') || ':' || coalesce(i ->> 'top_build_id', '-') || ':' || (i ->> 'summary') || ':' || (i ->> 'top_influencer'),
                             '|' order by (i ->> 'rank')::int), '')
    from generate_series(1, 3) g, jsonb_array_elements(public.champion_counters_page(tgt, null, g, 100) -> 'items') i $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ===== 0. 검사 데이터 =====
-- Garen을 이기는 공개 상대법 25개 CntA~CntY. sort_order = 번호 % 3 → 순서는 0(C F I L O R U X) → 1(A D G J M P S V Y) → 2(B E H K N Q T W), 같은 sort_order 안은 id 순
-- 그 밖에 숨김·대기·거절 상대법 1개씩(나오면 안 됨), 다른 챔피언(Teemo)의 상대법 1개(섞이면 안 됨)
begin;
alter table public.builds disable trigger builds_check_new;
insert into public.counters (target_champion, counter_champion, sort_order, status)
select 'Garen', 'Cnt' || chr(64 + i), i % 3, 'approved' from generate_series(1, 25) i order by i;
insert into public.counters (target_champion, counter_champion, sort_order, status) values
  ('Garen', 'HidZ', 0, 'hidden'), ('Garen', 'PenZ', 0, 'pending'), ('Garen', 'RejZ', 0, 'rejected'), ('Teemo', 'CntA', 0, 'approved');
insert into public.matchup_docs (counter_id, level_notes, summary)
select id, '{"1": "a", "2": "b", "3": "c", "6": "d"}'::jsonb, case counter_champion when 'CntL' then 'doc-l' when 'CntO' then 'doc-o' when 'CntX' then 'doc-x' else '' end
  from public.counters where target_champion in ('Garen', 'Teemo') and counter_champion in ('CntL', 'CntO', 'CntX', 'CntA', 'HidZ');
create temp table src as select * from public.builds where counter_id = (select id from public.counters where counter_champion = 'Quinn' and target_champion = 'Darius') order by id limit 1;
create temp table plan (n int, tgt text, cnt text, author uuid, st text, up int, down int, summ text, made timestamptz);
insert into plan values
  -- C: 추천은 일반이 많아도 장인 빌드가 맨 앞
  (1, 'Garen', 'CntC', :'X', 'approved', 5, 0, 'x5', '2026-11-01'), (2, 'Garen', 'CntC', :'INF', 'approved', 1, 0, 'inf1', '2026-11-01'),
  -- F: 추천이 같으면 점수(추천 − 비추천)
  (3, 'Garen', 'CntF', :'X', 'approved', 3, 0, 'good', '2026-11-01'), (4, 'Garen', 'CntF', :'X', 'approved', 3, 2, 'bad', '2026-11-05'),
  -- I: 추천·점수가 같으면 최신
  (5, 'Garen', 'CntI', :'X', 'approved', 2, 0, 'old', '2026-11-01'), (6, 'Garen', 'CntI', :'X', 'approved', 2, 0, 'new', '2026-11-02'),
  -- L: 숨김·대기·거절·재검토 빌드는 추천이 많아도 후보 아님, 공개 빌드 요약이 비어 있으면 문서 요약
  (7, 'Garen', 'CntL', :'X', 'hidden', 99, 0, 'hid', '2026-11-01'), (8, 'Garen', 'CntL', :'A', 'pending', 99, 0, 'pen', '2026-11-01'),
  (9, 'Garen', 'CntL', :'X', 'rejected', 99, 0, 'rej', '2026-11-01'), (10, 'Garen', 'CntL', :'X', 'revision_requested', 99, 0, 'rev', '2026-11-01'),
  (11, 'Garen', 'CntL', :'X', 'approved', 0, 0, '', '2026-11-01'),
  -- U: 차단한 사람(A가 BL 차단)의 빌드는 A에게만 건너뜀
  (12, 'Garen', 'CntU', :'BL', 'approved', 9, 0, 'bl', '2026-11-01'), (13, 'Garen', 'CntU', :'X', 'approved', 1, 0, 'x1', '2026-11-01'),
  -- X: 장인 빌드 요약이 비어 있으면 문서 요약 + 장인 칩 / B는 장인을 차단 → 일반 빌드
  (14, 'Garen', 'CntX', :'INF', 'approved', 0, 0, '', '2026-11-01'), (15, 'Garen', 'CntX', :'X', 'approved', 9, 0, 'x9', '2026-11-01'),
  -- A: 탈퇴한 작성자(author null)의 빌드도 후보, 장인 아님
  (16, 'Garen', 'CntA', null, 'approved', 9, 0, 'gone', '2026-11-01'), (17, 'Garen', 'CntA', :'X', 'approved', 1, 0, 'xa', '2026-11-01'),
  -- D: 활동 제한 중인 작성자의 빌드도 그대로(지금 화면이 빼지 않음)
  (18, 'Garen', 'CntD', :'R', 'approved', 9, 0, 'r9', '2026-11-01'), (19, 'Garen', 'CntD', :'X', 'approved', 1, 0, 'xd', '2026-11-01'),
  -- 숨긴 상대법의 빌드·다른 챔피언 상대법의 빌드는 섞이지 않음
  (20, 'Garen', 'HidZ', :'X', 'approved', 9, 0, 'hz', '2026-11-01'), (21, 'Teemo', 'CntA', :'INF', 'approved', 9, 0, 'teemo', '2026-11-01');
-- O: 빌드 없음 + 문서 요약 / R: 빌드도 문서도 없음 (A의 대기 빌드만) / 나머지: 빌드 없음
insert into plan values (22, 'Garen', 'CntR', :'A', 'pending', 99, 0, 'mine', '2026-11-01');
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, hide_reason, hidden_at,
                           reviewed_by, reviewed_at, reject_reason, revision_requested_by, revision_note, up_count, down_count, summary, created_at)
select c.id, p.author, s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, p.st,
       case when p.st = 'hidden' then '검사' end, case when p.st = 'hidden' then now() end,
       case when p.st = 'rejected' then :'OP'::uuid end, case when p.st = 'rejected' then now() end, case when p.st = 'rejected' then '검사' end,
       case when p.st = 'revision_requested' then :'OP'::uuid end, case when p.st = 'revision_requested' then '검사' end,
       p.up, p.down, p.summ, p.made
  from plan p join public.counters c on c.target_champion = p.tgt and c.counter_champion = p.cnt, src s
 order by p.n;
commit;
alter table public.builds enable trigger builds_check_new;
create temp table bid as select p.summ, b.id from plan p join public.counters c on c.target_champion = p.tgt and c.counter_champion = p.cnt
  join public.builds b on b.counter_id = c.id and b.summary is not distinct from p.summ and b.author_id is not distinct from p.author and b.up_count = p.up;
grant select on bid to anon, authenticated;
-- 090: 맨 앞 빌드가 「장인 → 추천 → 점수 → 최신」에서 「신뢰도 정렬 점수 → 최신」으로 바뀌었다.
--   아래 082 기대 순서가 그대로 뜻을 갖도록 집계 칸에 신뢰도를 넣는다(평가 1명씩): 장인 빌드는 60을 더 받은 「높은 점수」라서 앞이고(장인이라서가 아님),
--   추천·점수가 같은 빌드는 신뢰도도 같아 최신이 앞. 평가 표 build_ratings 검사는 build_trust_test.
update public.builds b set trust_count = 1,
       trust_sum = least(100, case when p.influencer is not null then 60 else 0 end + b.up_count * 5 + (b.up_count - b.down_count))
  from public.builds b2 left join public.profiles p on p.id = b2.author_id
 where b2.id = b.id;
select t.ok('검사 데이터: 빌드 22개, 요약이 빈 빌드 2개(트리거가 문서 요약으로 채우지 않음)',
  (select count(*) from bid) = 22 and (select count(*) from bid where summ = '') = 2);

-- ===== 1. 모양·권한·함수 수 =====
select t.ok('champion_counters_page(text, text[], integer, integer): jsonb · stable · security definer · search_path 빈 값 · 같은 이름 하나 · 인자 기본값',
  (select provolatile = 's' and prosecdef and proconfig = array['search_path=""'] and prorettype = 'jsonb'::regtype
          and pg_get_function_arguments(oid) = 'p_champion text, p_counters text[] DEFAULT NULL::text[], p_page integer DEFAULT 1, p_size integer DEFAULT 20'
     from pg_proc where oid = 'public.champion_counters_page(text, text[], integer, integer)'::regprocedure)
  and (select count(*) from pg_proc where proname = 'champion_counters_page') = 1);
select t.ok('권한: 비로그인·로그인 실행 가능, public 회수',
  has_function_privilege('anon', 'public.champion_counters_page(text, text[], integer, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.champion_counters_page(text, text[], integer, integer)', 'execute')
  and not exists (select 1 from pg_proc p, unnest(p.proacl) a where p.oid = 'public.champion_counters_page(text, text[], integer, integer)'::regprocedure and a::text like '=%'));
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 함수 수: 쓰기 107 / 첫 줄 검사 32 / 허용 목록 75(083 포함) · 읽기 71 → 72(084 member_pages_open·085 all_builds_page 포함 74) (' || pg_temp.counts() || ')',
  pg_temp.counts() = '114/35/79/78' and not exists (select 1 from public.restriction_exemptions where name like 'champion_counters_page%'));
select pg_temp.fn_fp() as fn0 \gset

-- ===== 2. 순서·쪽 나누기 =====
set role anon;
select pg_temp.page(null, 'Garen') as p1, pg_temp.page(null, 'Garen', null, 2) as p2, pg_temp.page(null, 'Garen', null, 3) as p3 \gset
reset role;
select t.ok('1쪽: total 25 · page 1 · size 20 · 20줄 · 순서 sort_order → id (C F I L O R U X A D G J M P S V Y B E H)',
  (:'p1'::jsonb ->> 'total')::int = 25 and (:'p1'::jsonb ->> 'page')::int = 1 and (:'p1'::jsonb ->> 'size')::int = 20
  and pg_temp.names(:'p1') = 'CFILORUXADGJMPSVYBEH' and pg_temp.ranks(:'p1') = '1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20');
select t.ok('2쪽: 나머지 5줄(K N Q T W, 순위 21~25) / 3쪽: 빈 목록, total 25 그대로',
  pg_temp.names(:'p2') = 'KNQTW' and pg_temp.ranks(:'p2') = '21,22,23,24,25'
  and (:'p3'::jsonb -> 'items') = '[]'::jsonb and (:'p3'::jsonb ->> 'total')::int = 25 and (:'p3'::jsonb ->> 'page')::int = 3);
select t.ok('숨김·대기·거절 상대법과 다른 챔피언(Teemo) 상대법은 없음',
  pg_temp.page(null, 'Garen', null, 1, 100)::text !~ '(HidZ|PenZ|RejZ|teemo)');
select t.ok('줄의 칸은 id · counter_champion · rank · summary · top_build_id · top_influencer 뿐 / 맨 위 칸은 total · page · size · items 뿐',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(i) k) = array['counter_champion', 'id', 'rank', 'summary', 'top_build_id', 'top_influencer'])
     from jsonb_array_elements(pg_temp.page(null, 'Garen', null, 1, 100) -> 'items') i)
  and (select array_agg(k order by k) from jsonb_object_keys(:'p1'::jsonb) k) = array['items', 'page', 'size', 'total']);
select t.ok('크기: 10이면 3쪽(10·10·5) / 0·음수·null은 1·1·20 / 1000은 100',
  pg_temp.names(pg_temp.page(null, 'Garen', null, 3, 10)) = 'KNQTW'
  and (pg_temp.page(null, 'Garen', null, 1, 0) ->> 'size')::int = 1 and jsonb_array_length(pg_temp.page(null, 'Garen', null, 1, -5) -> 'items') = 1
  and (pg_temp.page(null, 'Garen', null, 1, null) ->> 'size')::int = 20 and (pg_temp.page(null, 'Garen', null, 1, 1000) ->> 'size')::int = 100
  and jsonb_array_length(pg_temp.page(null, 'Garen', null, 1, 1000) -> 'items') = 25);
select t.ok('쪽 번호: null·0·음수는 1쪽',
  pg_temp.names(pg_temp.page(null, 'Garen', null, null)) = 'CFILORUXADGJMPSVYBEH' and (pg_temp.page(null, 'Garen', null, 0) ->> 'page')::int = 1
  and (pg_temp.page(null, 'Garen', null, -3) ->> 'page')::int = 1);
select t.ok('없는 챔피언·null 챔피언: total 0, 빈 목록',
  pg_temp.page(null, 'Nobody')::text = '{"page": 1, "size": 20, "items": [], "total": 0}' and pg_temp.page(null, null)::text = '{"page": 1, "size": 20, "items": [], "total": 0}');

-- ===== 3. 상대 챔피언 필터 (검색) =====
select t.ok('필터: 일치한 상대만, 순위는 전체 순위 그대로(CntW 25위 · CntC 1위 · CntA 9위), 없는 id·숨긴 상대법은 무시, 중복 id는 한 번',
  pg_temp.names(pg_temp.page(null, 'Garen', array['CntW', 'CntC', 'CntA', 'Nobody', 'HidZ', 'CntC'])) = 'CAW'
  and pg_temp.ranks(pg_temp.page(null, 'Garen', array['CntW', 'CntC', 'CntA'])) = '1,9,25'
  and (pg_temp.page(null, 'Garen', array['CntW', 'CntC', 'CntA', 'Nobody']) ->> 'total')::int = 3);
select t.ok('필터 + 쪽: 12개 중 크기 5의 3쪽 = 2줄, total 12',
  (select (r ->> 'total')::int = 12 and jsonb_array_length(r -> 'items') = 2
     from (select pg_temp.page(null, 'Garen', (select array_agg('Cnt' || chr(64 + i)) from generate_series(1, 12) i), 3, 5) r) x));
select t.ok('빈 배열은 0개 / null은 전체',
  (pg_temp.page(null, 'Garen', array[]::text[]) ->> 'total')::int = 0 and (pg_temp.page(null, 'Garen', null) ->> 'total')::int = 25);

-- ===== 4. 맨 앞 빌드·요약 (비로그인) =====
set role anon;
select pg_temp.page(null, 'Garen', array['CntC', 'CntF', 'CntI', 'CntL', 'CntO', 'CntR', 'CntU', 'CntX', 'CntA', 'CntD', 'CntB']) as g0 \gset
reset role;
select t.ok('[090 신뢰도순] 비로그인 요약·장인 칩: 신뢰도 높은 장인 빌드(C) · 신뢰도(F) · 최신(I) · 공개 빌드만, 빈 요약이면 문서(L) · 빌드 없으면 문서(O) · 둘 다 없으면 빈 값(R·B) · 차단 없음(U) · 장인 빈 요약이면 문서 요약 + 칩(X) · 탈퇴 작성자(A) · 활동 제한 작성자(D)',
  pg_temp.line(:'g0') = 'CntC:inf1:true|CntF:good:false|CntI:new:false|CntL:doc-l:false|CntO:doc-o:false|CntR::false|CntU:bl:false|CntX:doc-x:true|CntA:gone:false|CntD:r9:false|CntB::false');
select t.ok('맨 앞 빌드 id: C=inf1 · L=요약 빈 공개 빌드 · O·R=null · X=장인 빌드',
  (pg_temp.item(:'g0', 'CntC') ->> 'top_build_id')::bigint = (select id from bid where summ = 'inf1')
  and (pg_temp.item(:'g0', 'CntL') ->> 'top_build_id')::bigint = (select b.id from public.builds b join public.counters c on c.id = b.counter_id
                                                                    where c.counter_champion = 'CntL' and c.target_champion = 'Garen' and b.status = 'approved')
  and pg_temp.item(:'g0', 'CntO') -> 'top_build_id' = 'null'::jsonb and pg_temp.item(:'g0', 'CntR') -> 'top_build_id' = 'null'::jsonb
  and (pg_temp.item(:'g0', 'CntX') ->> 'top_build_id')::bigint = (select b.id from public.builds b join public.counters c on c.id = b.counter_id
                                                                    where c.counter_champion = 'CntX' and b.author_id = :'INF'));

-- ===== 5. 부른 사람마다 (차단·내 대기 빌드·운영자·감독관) =====
set role authenticated;
select pg_temp.page(:'A', 'Garen', array['CntU', 'CntR', 'CntL', 'CntX']) as ga, pg_temp.page(:'B', 'Garen', array['CntU', 'CntX', 'CntC']) as gb,
       pg_temp.page(:'OP', 'Garen', null, 1, 100) as gop, pg_temp.page(:'MO', 'Garen', null, 1, 100) as gmo, pg_temp.page(:'GU', 'Garen', null, 1, 100) as ggu,
       pg_temp.page(:'R', 'Garen', null, 1, 100) as gr \gset
reset role;
select t.ok('A(BL 차단): U는 BL 빌드를 건너뛰어 x1 / 내 대기 빌드(R·L)는 후보 아님 / X는 그대로 장인',
  pg_temp.line(:'ga') = 'CntL:doc-l:false|CntR::false|CntU:x1:false|CntX:doc-x:true');
select t.ok('B(장인 차단): X는 일반 빌드 x9 · 칩 없음 / C도 일반 빌드 x5 · 칩 없음 / 상대법 줄은 빠지지 않음',
  pg_temp.line(:'gb') = 'CntC:x5:false|CntU:bl:false|CntX:x9:false' and (:'gb'::jsonb ->> 'total')::int = 3);
select t.ok('운영자·감독관·비회원·활동 제한 중인 사람: 비로그인과 같은 25줄 (숨긴 상대법·숨긴 빌드가 더 보이지 않음)',
  :'gop'::jsonb = pg_temp.page(null, 'Garen', null, 1, 100) and :'gmo'::jsonb = :'gop'::jsonb and :'ggu'::jsonb = :'gop'::jsonb and :'gr'::jsonb = :'gop'::jsonb);

-- ===== 6. 지금 화면이 받는 것(RLS로 읽은 결과)과 같음 =====
set role anon;
select pg_temp.expect('Garen') = pg_temp.got('Garen') as eq_anon, pg_temp.expect('Teemo') = pg_temp.got('Teemo') as eq_teemo,
       pg_temp.expect('Darius') = pg_temp.got('Darius') as eq_darius \gset
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false) is not null as s1 \gset
select pg_temp.expect('Garen') = pg_temp.got('Garen') as eq_a \gset
select set_config('request.jwt.claim.sub', :'B', false) is not null as s2 \gset
select pg_temp.expect('Garen') = pg_temp.got('Garen') as eq_b \gset
select set_config('request.jwt.claim.sub', :'OP', false) is not null as s3 \gset
select pg_temp.expect('Garen') = pg_temp.got('Garen') as eq_op \gset
select set_config('request.jwt.claim.sub', :'MO', false) is not null as s4 \gset
select pg_temp.expect('Garen') = pg_temp.got('Garen') as eq_mo \gset
reset role;
reset request.jwt.claim.sub;
select t.ok('부른 사람 권한(RLS)으로 표를 읽어 화면 규칙으로 고른 결과와 같음: 비로그인(Garen·Teemo·Darius) · A · B · 운영자 · 감독관',
  :'eq_anon' and :'eq_teemo' and :'eq_darius' and :'eq_a' and :'eq_b' and :'eq_op' and :'eq_mo');

-- ===== 7. 되돌리기 블록 (082 파일 그대로) → 081 상태, 다시 실행하면 멈춤 =====
begin;
drop function public.champion_counters_page(text, text[], integer, integer);
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 되돌리기: 함수 없음 · 쓰기 107/32/75 · 읽기 73(083·084·085 포함) · 다른 함수 지문 그대로 (' || pg_temp.counts() || ')',
  to_regprocedure('public.champion_counters_page(text, text[], integer, integer)') is null and pg_temp.counts() = '114/35/79/77' and pg_temp.fn_fp() = :'fn0');
rollback;
select t.fails('082를 한 번 더 실행하면 멈춤 (082 파일의 실행 전 확인 그대로)', $q$do $chk$
begin
  if to_regprocedure('public.unselect_my_champion(text)') is null then
    raise exception '081(unselect_my_champion)을 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'champion_counters_page') then
    raise exception 'champion_counters_page가 이미 있습니다(082를 이미 실행함). 실행을 멈춥니다.';
  end if;
end $chk$$q$, '이미 있습니다');
