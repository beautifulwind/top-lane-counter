-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_all_builds_page_after.sql)
-- 085 all_builds_page: 모양·권한(비로그인·로그인 가능, public 회수), 읽기 함수 74 · 쓰기 함수 107/32/75 그대로,
--   추천순(장인 → 추천 → 최신 → id)·최신순(최신 → id)·이상한 정렬 값은 추천순, 쪽 나누기(기본 20, 1~100, 너무 큰 쪽은 마지막 쪽, 0·null은 1쪽),
--   보이는 범위(숨김·대기·거절·재검토 빌드, 숨긴·대기 상대법 밑 빌드 제외 - 운영자·감독관·작성자 본인도), 차단(빼고 hidden에 셈, 비로그인 차단 없음),
--   작성자 정보(장인만 닉네임·사진, 일반·탈퇴는 null, author_id 없음), 빈 DB(total 0 · pages 1 · items []),
--   부른 사람 권한(RLS)으로 지금 화면 쿼리를 읽어 화면 규칙으로 정렬한 결과와 같음, 다른 함수 지문 그대로, 되돌리기 블록으로 084 상태, 다시 실행하면 멈춤
--   090: 기본(추천순 자리)이 신뢰도순(trust_rank, 평가 없음 맨 뒤, 장인 먼저 없음)으로 바뀌어 순서 검사는 집계 칸에 신뢰도를 넣고 본다.
\set ON_ERROR_STOP 1
\set QUIET 1
\set A   '00000000-0000-0000-0000-0000000008a1'
\set B   '00000000-0000-0000-0000-0000000008a2'
\set OP  '00000000-0000-0000-0000-0000000008a3'
\set INF '00000000-0000-0000-0000-0000000008a4'
\set X   '00000000-0000-0000-0000-0000000008a5'
\set BL  '00000000-0000-0000-0000-0000000008a6'
\set MO  '00000000-0000-0000-0000-0000000008a7'
\set INF2 '00000000-0000-0000-0000-0000000008a8'
insert into auth.users (id, email) values (:'A', 'a@x.com'), (:'B', 'b@x.com'), (:'OP', 'op@x.com'), (:'INF', 'inf@x.com'),
  (:'X', 'x@x.com'), (:'BL', 'bl@x.com'), (:'MO', 'mo@x.com'), (:'INF2', 'inf2@x.com');
update public.profiles set nickname = '보는에이' where id = :'A';
update public.profiles set nickname = '보는비' where id = :'B';
update public.profiles set nickname = '운영', role = 'admin' where id = :'OP';
update public.profiles set nickname = '감독', role = 'moderator' where id = :'MO';
update public.profiles set nickname = '장인', influencer = 'pro', influencer_at = now(), photo_path = '00000000-0000-0000-0000-0000000008a4/a.webp', photo_updated_at = now() where id = :'INF';
update public.profiles set nickname = '장인둘', influencer = 'creator', influencer_at = now() where id = :'INF2';
update public.profiles set nickname = '일반' where id = :'X';
update public.profiles set nickname = '차단될' where id = :'BL';
insert into public.user_blocks (blocker_id, blocked_id) values (:'A', :'BL'), (:'B', :'INF');

-- 아래 도우미는 검사 데이터 표(bid)를 쓰므로, 표가 생기기 전에 만들 수 있게 본문 확인을 미룬다
set check_function_bodies = off;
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
   where n.nspname = 'public' and p.prokind in ('f', 'p') and p.proname <> 'all_builds_page' $$;
-- 부르기 (u = null이면 비로그인)
create function pg_temp.page(u uuid, srt text default 'recommended', pg integer default 1, sz integer default 20) returns jsonb language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  return public.all_builds_page(srt, pg, sz);
end $$;
-- 줄 id를 이름표(bid.tag)로: 검사 데이터가 아닌 빌드(fixtures의 퀸 빌드)는 '·'
create function pg_temp.tags(r jsonb) returns text language sql stable as $$
  select coalesce(string_agg(coalesce((select tag from bid where bid.id = (i ->> 'id')::bigint), '·'), ' ' order by k), '')
    from jsonb_array_elements(r -> 'items') with ordinality t(i, k) $$;
-- 함수가 돌려준 모든 쪽의 id를 차례로
create function pg_temp.got(srt text) returns text language sql stable as $$
  select coalesce(string_agg(i ->> 'id', ',' order by g, k), '')
    from generate_series(1, (public.all_builds_page(srt, 1, 7) ->> 'pages')::int) g,
         jsonb_array_elements(public.all_builds_page(srt, g, 7) -> 'items') with ordinality t(i, k) $$;
-- 지금 화면이 받는 것: 부른 사람 권한(RLS)으로 지금 쿼리(publicBuilds: builds + counters!inner, 둘 다 approved)를 읽고,
-- 화면처럼 차단한 사람 빌드를 빼고 compareAllBuilds / compareRecentBuilds 순서로 (security invoker)
create function pg_temp.my_blocks() returns setof uuid language plpgsql stable as $$
begin
  if (select auth.uid()) is not null then
    return query select blocked_id from public.user_blocks where blocker_id = (select auth.uid());
  end if;
end $$;
create function pg_temp.expect(srt text) returns text language sql stable as $$
  with v as (
    select b.id, b.up_count, b.trust_rank, b.created_at, (p.influencer is not null) as inf
      from public.builds b join public.counters c on c.id = b.counter_id left join public.profiles p on p.id = b.author_id
     where b.status = 'approved' and c.status = 'approved'
       and (b.author_id is null or b.author_id not in (select x from pg_temp.my_blocks() x)))
  select coalesce(case when srt = 'recent' then string_agg(id::text, ',' order by created_at desc, id desc)
                       else string_agg(id::text, ',' order by trust_rank desc nulls last, created_at desc, id desc) end, '')
    from v $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ===== 0. 검사 데이터 =====
-- 공개 상대법 Garen←CntA, Garen←CntB / 숨긴 상대법 HidZ, 대기 상대법 PenZ (그 밑 빌드는 나오면 안 됨)
begin;
alter table public.builds disable trigger builds_check_new;
insert into public.counters (target_champion, counter_champion, sort_order, status) values
  ('Garen', 'CntA', 0, 'approved'), ('Garen', 'CntB', 1, 'approved'), ('Garen', 'HidZ', 2, 'hidden'), ('Garen', 'PenZ', 3, 'pending');
create temp table src as select * from public.builds where status = 'approved' order by id limit 1;
create temp table plan (n int, tag text, cnt text, author uuid, st text, up int, made timestamptz);
insert into plan values
  -- 장인 빌드: 추천이 적어도 맨 앞 (추천순), 장인끼리는 추천 → 최신
  (1, 'i1', 'CntA', :'INF', 'approved', 1, '2026-11-01'), (2, 'i2', 'CntB', :'INF2', 'approved', 3, '2026-11-02'),
  -- 일반: 추천 많은 순, 추천이 같으면 최신, 시각까지 같으면 id 큰 것
  (3, 'x9', 'CntA', :'X', 'approved', 9, '2026-11-03'), (4, 'x5old', 'CntA', :'X', 'approved', 5, '2026-11-01'),
  (5, 'x5new', 'CntB', :'X', 'approved', 5, '2026-11-05'), (6, 'tieA', 'CntA', :'X', 'approved', 2, '2026-11-04'),
  (7, 'tieB', 'CntB', :'X', 'approved', 2, '2026-11-04'),
  -- 탈퇴한 작성자: 일반 빌드로
  (8, 'gone', 'CntA', null, 'approved', 4, '2026-11-06'),
  -- 차단될 사람(A가 BL 차단)
  (9, 'bl', 'CntB', :'BL', 'approved', 7, '2026-11-07'),
  -- 나오면 안 됨: 숨김·대기·거절·재검토 빌드 (운영자·감독관·작성자 본인이어도), 숨긴·대기 상대법 밑 공개 빌드
  (10, 'hid', 'CntA', :'X', 'hidden', 99, '2026-11-08'), (11, 'pen', 'CntA', :'A', 'pending', 99, '2026-11-08'),
  (12, 'rej', 'CntA', :'X', 'rejected', 99, '2026-11-08'), (13, 'rev', 'CntA', :'X', 'revision_requested', 99, '2026-11-08'),
  (14, 'hz', 'HidZ', :'INF', 'approved', 99, '2026-11-08'), (15, 'pz', 'PenZ', :'X', 'approved', 99, '2026-11-08');
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, hide_reason, hidden_at,
                           reviewed_by, reviewed_at, reject_reason, revision_requested_by, revision_note, up_count, created_at, name)
select c.id, p.author, s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, p.st,
       case when p.st = 'hidden' then '검사' end, case when p.st = 'hidden' then now() end,
       case when p.st = 'rejected' then :'OP'::uuid end, case when p.st = 'rejected' then now() end, case when p.st = 'rejected' then '검사' end,
       case when p.st = 'revision_requested' then :'OP'::uuid end, case when p.st = 'revision_requested' then '검사' end,
       p.up, p.made, 'n-' || p.tag
  from plan p join public.counters c on c.target_champion = 'Garen' and c.counter_champion = p.cnt, src s
 order by p.n;
commit;
alter table public.builds enable trigger builds_check_new;
create temp table bid as select p.tag, b.id from plan p join public.builds b on b.name = 'n-' || p.tag;
-- 090: 기본 순서가 「추천순(장인 먼저)」 → 「신뢰도순(정렬 점수 trust_rank, 평가 없으면 맨 뒤)」으로 바뀌었다.
--   아래 085 순서 검사가 그대로 뜻을 갖도록, 예전 기대 순서와 같은 신뢰도를 집계 칸에 직접 넣는다(평가 1명씩, 표 build_ratings는 090 시험에서).
--   장인 빌드(i2·i1)는 장인이라서가 아니라 점수가 높아서 앞이다. 평가 없는 fixtures 2개는 맨 뒤(예전 추천 0과 같은 자리).
update public.builds b set trust_count = 1, trust_sum = v.score
  from (values ('i2', 100), ('i1', 95), ('x9', 90), ('bl', 85), ('x5new', 80), ('x5old', 80), ('gone', 75), ('tieA', 70), ('tieB', 70),
               ('hid', 100), ('pen', 100), ('rej', 100), ('rev', 100), ('hz', 100), ('pz', 100)) v(tag, score)
  join bid on bid.tag = v.tag
 where b.id = bid.id;
grant select on bid to anon, authenticated;
select count(*) as n_fixture from public.builds b join public.counters c on c.id = b.counter_id
 where b.status = 'approved' and c.status = 'approved' and b.id not in (select id from bid) \gset
select t.ok('검사 데이터: 빌드 15개 + fixtures 공개 빌드 ' || :'n_fixture' || '개(작성자 없음, 오늘 만든 것 → 최신순 맨 앞·추천 0)',
  (select count(*) from bid) = 15 and :'n_fixture'::int = 2);

-- ===== 1. 모양·권한·함수 수 =====
select t.ok('all_builds_page(text, integer, integer): jsonb · stable · security definer · search_path 빈 값 · 같은 이름 하나 · 인자 기본값',
  (select provolatile = 's' and prosecdef and proconfig = array['search_path=""'] and prorettype = 'jsonb'::regtype
          and pg_get_function_arguments(oid) = 'p_sort text DEFAULT ''recommended''::text, p_page integer DEFAULT 1, p_size integer DEFAULT 20'
     from pg_proc where oid = 'public.all_builds_page(text, integer, integer)'::regprocedure)
  and (select count(*) from pg_proc where proname = 'all_builds_page') = 1);
select t.ok('권한: 비로그인·로그인 실행 가능, public 회수',
  has_function_privilege('anon', 'public.all_builds_page(text, integer, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.all_builds_page(text, integer, integer)', 'execute')
  and not exists (select 1 from pg_proc p, unnest(p.proacl) a where p.oid = 'public.all_builds_page(text, integer, integer)'::regprocedure and a::text like '=%'));
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 함수 수: 쓰기 107 / 첫 줄 검사 32 / 허용 목록 75 그대로 · 읽기 73 → 74 (' || pg_temp.counts() || ')',
  pg_temp.counts() = '114/35/79/78' and not exists (select 1 from public.restriction_exemptions where name like 'all_builds_page%'));
select pg_temp.fn_fp() as fn0 \gset

-- ===== 2. 순서·쪽 나누기 (비로그인) =====
set role anon;
select pg_temp.page(null) as p1, pg_temp.page(null, 'recent') as r1, pg_temp.page(null, 'recommended', 1, 4) as s1,
       pg_temp.page(null, 'recommended', 3, 4) as s3, pg_temp.page(null, 'recommended', 999, 4) as s999,
       pg_temp.page(null, 'recommended', 0, 4) as s0, pg_temp.page(null, 'recommended', null, 4) as snull,
       pg_temp.page(null, null) as pnull, pg_temp.page(null, 'zzz') as pzzz, pg_temp.page(null, 'recommended', 1, 0) as sz0,
       pg_temp.page(null, 'recommended', 1, 1000) as sz1000, pg_temp.page(null, 'recommended', 1, null) as sznull \gset
reset role;
select t.ok('[090 신뢰도순] 기본 1쪽: 정렬 점수 높은 순(i2 i1 x9 bl) → 같은 점수는 최신(x5new x5old) → gone → 시각까지 같으면 id 큰 것(tieB tieA) → 평가 없음 맨 뒤 (' || pg_temp.tags(:'p1') || ')',
  pg_temp.tags(:'p1') = 'i2 i1 x9 bl x5new x5old gone tieB tieA · ·');
select t.ok('최신순 1쪽: 장인을 앞세우지 않고 최신 → 같은 시각이면 id 큰 것(x5old → i1) (' || pg_temp.tags(:'r1') || ')',
  pg_temp.tags(:'r1') = '· · bl gone x5new tieB tieA x9 i2 x5old i1');
select t.ok('total 11 (fixtures 2 + 공개 9) · hidden 0 · page 1 · pages 1 · size 20 / 맨 위 칸은 total · hidden · page · pages · size · items 뿐',
  (:'p1'::jsonb ->> 'total')::int = 11 and (:'p1'::jsonb ->> 'hidden')::int = 0 and (:'p1'::jsonb ->> 'page')::int = 1
  and (:'p1'::jsonb ->> 'pages')::int = 1 and (:'p1'::jsonb ->> 'size')::int = 20
  and (select array_agg(k order by k) from jsonb_object_keys(:'p1'::jsonb) k) = array['hidden', 'items', 'page', 'pages', 'size', 'total']);
select t.ok('4개씩: 1쪽 i2 i1 x9 bl / 3쪽 tieA · · (3줄) · pages 3',
  pg_temp.tags(:'s1') = 'i2 i1 x9 bl' and pg_temp.tags(:'s3') = 'tieA · ·' and (:'s3'::jsonb ->> 'pages')::int = 3 and (:'s3'::jsonb ->> 'page')::int = 3);
select t.ok('너무 큰 쪽(999) → 마지막 쪽(3)으로 맞추고 page 3 / 0·null → 1쪽',
  :'s999'::jsonb = :'s3'::jsonb and :'s0'::jsonb = :'s1'::jsonb and :'snull'::jsonb = :'s1'::jsonb);
select t.ok('정렬 값 null·이상한 값 → 추천순',
  :'pnull'::jsonb = :'p1'::jsonb and :'pzzz'::jsonb = :'p1'::jsonb);
select t.ok('크기 0 → 1 · 1000 → 100 · null → 20',
  (:'sz0'::jsonb ->> 'size')::int = 1 and jsonb_array_length(:'sz0'::jsonb -> 'items') = 1 and (:'sz0'::jsonb ->> 'pages')::int = 11
  and (:'sz1000'::jsonb ->> 'size')::int = 100 and (:'sznull'::jsonb ->> 'size')::int = 20);

-- ===== 3. 줄 내용·작성자 정보 =====
select (select i from jsonb_array_elements(:'p1'::jsonb -> 'items') i where (i ->> 'id')::bigint = (select id from bid where tag = 'i1')) as j_inf,
       (select i from jsonb_array_elements(:'p1'::jsonb -> 'items') i where (i ->> 'id')::bigint = (select id from bid where tag = 'x9')) as j_x,
       (select i from jsonb_array_elements(:'p1'::jsonb -> 'items') i where (i ->> 'id')::bigint = (select id from bid where tag = 'gone')) as j_gone \gset
select t.ok('줄의 칸은 id · name · seq · max_skill · up · trust(090) · difficulty · created_at · target · mine · author 뿐 (author_id 없음)',
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(i) k)
                   = array['author', 'created_at', 'difficulty', 'id', 'max_skill', 'mine', 'name', 'seq', 'target', 'trust', 'up'])
     from jsonb_array_elements(:'p1'::jsonb -> 'items') i));
select t.ok('장인 빌드: author = { influencer, nickname, photo_path }뿐, 값이 표와 같음 · 상대법 target Garen / mine CntA · up · name',
  :'j_inf'::jsonb -> 'author' = jsonb_build_object('influencer', 'pro', 'nickname', '장인', 'photo_path', '00000000-0000-0000-0000-0000000008a4/a.webp')
  and :'j_inf'::jsonb ->> 'target' = 'Garen' and :'j_inf'::jsonb ->> 'mine' = 'CntA'
  and (:'j_inf'::jsonb ->> 'up')::int = 1 and :'j_inf'::jsonb ->> 'name' = 'n-i1');
select t.ok('일반 회원 빌드·탈퇴 작성자 빌드: author null (닉네임·사진이 나가지 않음)',
  :'j_x'::jsonb -> 'author' = 'null'::jsonb and :'j_gone'::jsonb -> 'author' = 'null'::jsonb
  and position('일반' in :'p1') = 0 and position('차단될' in :'p1') = 0);
select t.ok('세는 값·별점이 표와 같음 (difficulty null → null, 칸은 있음)',
  (select bool_and((i ->> 'up')::int = b.up_count and (i ->> 'seq')::int = b.seq and i -> 'difficulty' = coalesce(to_jsonb(b.difficulty), 'null'::jsonb)
                   and i ->> 'max_skill' = b.max_skill)
     from jsonb_array_elements(:'p1'::jsonb -> 'items') i join public.builds b on b.id = (i ->> 'id')::bigint));

-- ===== 4. 차단·부른 사람 =====
set role authenticated;
select pg_temp.page(:'A') as ga, pg_temp.page(:'B') as gb, pg_temp.page(:'OP') as gop, pg_temp.page(:'MO') as gmo, pg_temp.page(:'X') as gx,
       pg_temp.page(:'A', 'recommended', 999, 5) as ga999 \gset
reset role;
reset request.jwt.claim.sub;
select t.ok('A(BL 차단): bl 빠짐 · total 11 그대로 · hidden 1 (' || pg_temp.tags(:'ga') || ')',
  pg_temp.tags(:'ga') = 'i2 i1 x9 x5new x5old gone tieB tieA · ·' and (:'ga'::jsonb ->> 'total')::int = 11 and (:'ga'::jsonb ->> 'hidden')::int = 1);
select t.ok('A가 5개씩 999쪽: 보이는 10개 기준 마지막 쪽(2) · pages 2',
  (:'ga999'::jsonb ->> 'page')::int = 2 and (:'ga999'::jsonb ->> 'pages')::int = 2 and jsonb_array_length(:'ga999'::jsonb -> 'items') = 5);
select t.ok('B(장인 INF 차단): i1 빠지고 hidden 1, 다른 장인 빌드 i2는 그대로 맨 앞',
  pg_temp.tags(:'gb') = 'i2 x9 bl x5new x5old gone tieB tieA · ·' and (:'gb'::jsonb ->> 'hidden')::int = 1);
select t.ok('운영자·감독관·작성자 본인(X: 숨김·거절·재검토 빌드 주인, A: 대기 빌드 주인 → A는 차단만 다름): 비로그인과 같은 목록 (숨김·대기 빌드가 더 보이지 않음)',
  :'gop'::jsonb = :'p1'::jsonb and :'gmo'::jsonb = :'p1'::jsonb and :'gx'::jsonb = :'p1'::jsonb
  and pg_temp.tags(:'ga') !~ '(hid|pen|rej|rev|hz|pz)');
select t.ok('비로그인 목록에 숨김·대기·거절·재검토 빌드, 숨긴·대기 상대법 밑 빌드 없음',
  pg_temp.tags(pg_temp.page(null, 'recommended', 1, 100)) !~ '(hid|pen|rej|rev|hz|pz)');

-- ===== 5. 지금 화면이 받는 것(RLS로 읽은 결과 + 화면 규칙)과 같음 - 7개씩 모든 쪽을 이어 붙여 =====
set role anon;
select pg_temp.expect('recommended') = pg_temp.got('recommended') as eq_anon, pg_temp.expect('recent') = pg_temp.got('recent') as eq_anon_r \gset
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false) is not null as s1x \gset
select pg_temp.expect('recommended') = pg_temp.got('recommended') and pg_temp.expect('recent') = pg_temp.got('recent') as eq_a \gset
select set_config('request.jwt.claim.sub', :'B', false) is not null as s2x \gset
select pg_temp.expect('recommended') = pg_temp.got('recommended') and pg_temp.expect('recent') = pg_temp.got('recent') as eq_b \gset
select set_config('request.jwt.claim.sub', :'OP', false) is not null as s3x \gset
select pg_temp.expect('recommended') = pg_temp.got('recommended') and pg_temp.expect('recent') = pg_temp.got('recent') as eq_op \gset
select set_config('request.jwt.claim.sub', :'X', false) is not null as s4x \gset
select pg_temp.expect('recommended') = pg_temp.got('recommended') and pg_temp.expect('recent') = pg_temp.got('recent') as eq_x \gset
reset role;
reset request.jwt.claim.sub;
select t.ok('부른 사람 권한(RLS)으로 지금 쿼리를 읽어 화면 규칙으로 정렬한 결과와 같음(추천순·최신순): 비로그인 · A · B · 운영자 · 작성자 X',
  :'eq_anon' and :'eq_anon_r' and :'eq_a' and :'eq_b' and :'eq_op' and :'eq_x');

-- ===== 6. 장인 해제·빈 DB =====
begin;
update public.profiles set influencer = null, influencer_at = null where id = :'INF';
select t.ok('[090] 장인을 해제해도 순서는 그대로(장인 여부는 정렬에 안 들어감) · author null',
  pg_temp.tags(pg_temp.page(null)) = 'i2 i1 x9 bl x5new x5old gone tieB tieA · ·'
  and (select i -> 'author' from jsonb_array_elements(pg_temp.page(null) -> 'items') i where (i ->> 'id')::bigint = (select id from bid where tag = 'i1')) = 'null'::jsonb);
rollback;
begin;
update public.counters set status = 'hidden' where status = 'approved';
select t.ok('공개 빌드가 없으면 total 0 · hidden 0 · page 1 · pages 1 · items [] (999쪽도 1쪽)',
  pg_temp.page(null) = '{"total": 0, "hidden": 0, "page": 1, "pages": 1, "size": 20, "items": []}'::jsonb
  and pg_temp.page(null, 'recent', 999) ->> 'page' = '1');
rollback;
reset request.jwt.claim.sub;

-- ===== 7. 되돌리기 블록 (085 파일 그대로) → 084 상태, 다시 실행하면 멈춤 =====
begin;
drop function if exists public.all_builds_page(text, integer, integer);
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 되돌리기: 함수 없음 · 쓰기 107/32/75 · 읽기 73 · 다른 함수 지문 그대로 (' || pg_temp.counts() || ')',
  to_regprocedure('public.all_builds_page(text, integer, integer)') is null and pg_temp.counts() = '114/35/79/77' and pg_temp.fn_fp() = :'fn0');
rollback;
select t.fails('085를 한 번 더 실행하면 멈춤 (085 파일의 실행 전 확인 그대로)', $q$do $chk$
begin
  if to_regprocedure('public.member_pages_open(text[])') is null then
    raise exception '084(member_pages_open)를 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'all_builds_page') then
    raise exception 'all_builds_page가 이미 있습니다(085를 이미 실행함). 실행을 멈춥니다.';
  end if;
end $chk$$q$, '이미 있습니다');
