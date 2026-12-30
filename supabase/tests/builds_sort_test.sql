-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것. (운영 DB 확인은 scripts/check_sort_after.sql)
-- 091 all_builds_page 「추천순」(SPEC 6-200): ① 장인 빌드 묶음이 무조건 앞 ② 그다음 일반 빌드 ③ 각 묶음 안은 정렬 점수(trust_rank) 높은 순,
--   평가 없음은 묶음 뒤(그끼리 최신순), 점수가 같으면 최신 → id ④ 평가가 하나도 없으면 장인 먼저 + 최신순.
--   쪽 크기를 바꿔 모든 쪽을 이어 붙여도 같은 한 줄(중복·누락 없음), 비로그인 = 로그인(차단 없는 사람) = 운영자, 「최신순」 그대로,
--   장인 해제·탈퇴 작성자는 일반 묶음, 함수 수 그대로, 되돌리기 블록으로 090판(지문), 다시 실행하면 멈춤.
\set ON_ERROR_STOP 1
\set QUIET 1
\set A    '00000000-0000-0000-0000-0000000009a1'
\set OP   '00000000-0000-0000-0000-0000000009a2'
\set INF  '00000000-0000-0000-0000-0000000009a3'
\set INF2 '00000000-0000-0000-0000-0000000009a4'
\set X    '00000000-0000-0000-0000-0000000009a5'
\set Y    '00000000-0000-0000-0000-0000000009a6'
insert into auth.users (id, email) values (:'A', 'sa@x.com'), (:'OP', 'sop@x.com'), (:'INF', 'sinf@x.com'), (:'INF2', 'sinf2@x.com'),
  (:'X', 'sx@x.com'), (:'Y', 'sy@x.com');
update public.profiles set nickname = '정렬보는이' where id = :'A';
update public.profiles set nickname = '정렬운영', role = 'admin' where id = :'OP';
update public.profiles set nickname = '정렬장인', influencer = 'pro', influencer_at = now() where id = :'INF';
update public.profiles set nickname = '정렬장인둘', influencer = 'creator', influencer_at = now() where id = :'INF2';
update public.profiles set nickname = '정렬일반' where id = :'X';
update public.profiles set nickname = '정렬일반둘' where id = :'Y';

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
create function pg_temp.fn_fp() returns text language sql stable as $$
  select count(*) || '/' || md5(string_agg(p.proname || '(' || oidvectortypes(p.proargtypes) || ')' || pg_get_function_result(p.oid) || p.provolatile::text
           || replace(p.prosrc, E'\r', '') || p.prosecdef::text || coalesce(array_to_string(p.proconfig, ','), '') || coalesce(array_to_string(p.proacl, ','), ''),
           '|' order by p.proname, oidvectortypes(p.proargtypes)))
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind in ('f', 'p') and p.proname <> 'all_builds_page' $$;
create function pg_temp.abp_md5() returns text language sql stable as $$
  select md5(replace(prosrc, E'\r', '')) from pg_proc where oid = to_regprocedure('public.all_builds_page(text, integer, integer)') $$;
-- u로 부른 모든 쪽(sz개씩)을 이어 붙인 이름표 (u = null이면 비로그인). 검사 데이터가 아닌 빌드(fixtures)는 '·'
create function pg_temp.walk(u uuid, srt text default 'recommended', sz integer default 20) returns text language plpgsql as $$
declare
  n int;
  out text := '';
  g int;
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), true);
  n := (public.all_builds_page(srt, 1, sz) ->> 'pages')::int;
  for g in 1..n loop
    out := out || coalesce((select string_agg(coalesce((select tag from sbid where sbid.id = (i ->> 'id')::bigint), '·'), ' ' order by k)
                              from jsonb_array_elements(public.all_builds_page(srt, g, sz) -> 'items') with ordinality t(i, k)), '') || ' ';
  end loop;
  return trim(out);
end $$;
-- 규칙대로 정렬한 기대값 (표를 직접 읽어서)
create function pg_temp.want(srt text default 'recommended') returns text language sql stable as $$
  with v as (
    select b.id, b.trust_rank, b.created_at, (a.influencer is not null) as inf
      from public.builds b join public.counters c on c.id = b.counter_id left join public.profiles a on a.id = b.author_id
     where b.status = 'approved' and c.status = 'approved')
  select string_agg(coalesce((select tag from sbid where sbid.id = v.id), '·'), ' ' order by
           case when srt = 'recent' then false else inf end desc,
           case when srt = 'recent' then null else trust_rank end desc nulls last,
           created_at desc nulls last, id desc)
    from v $$;
grant execute on all functions in schema pg_temp to anon, authenticated;

-- ===== 0. 검사 데이터 =====
-- 공개 상대법 Garen←SoA, Garen←SoB. fixtures의 공개 빌드 2개(작성자 없음 = 일반, 평가 없음, 오늘 만든 것)는 '·'.
begin;
alter table public.builds disable trigger builds_check_new;
insert into public.counters (target_champion, counter_champion, sort_order, status) values ('Garen', 'SoA', 0, 'approved'), ('Garen', 'SoB', 1, 'approved');
create temp table src as select * from public.builds where status = 'approved' order by id limit 1;
create temp table splan (n int, tag text, cnt text, author uuid, score int, raters int, made timestamptz);
insert into splan values
  -- 장인 빌드: 점수가 일반보다 낮아도 앞. 장인끼리는 정렬 점수 → 평가 없음 뒤(그끼리 최신순)
  (1, 'iLow', 'SoA', :'INF', 30, 1, '2026-11-01'),     -- 정렬 점수 46.7
  (2, 'iMid', 'SoB', :'INF2', 70, 2, '2026-11-02'),    -- 55.7
  (3, 'iNone1', 'SoA', :'INF', null, 0, '2026-11-03'), -- 평가 없음 (예전)
  (4, 'iNone2', 'SoB', :'INF2', null, 0, '2026-11-09'),-- 평가 없음 (최신)
  -- 일반: 정렬 점수 높은 순, 같으면 최신, 시각까지 같으면 id 큰 것
  (5, 'xTop', 'SoA', :'X', 100, 9, '2026-11-01'),      -- 82.1 (장인 iLow보다 높아도 뒤)
  (6, 'xEqOld', 'SoA', :'X', 80, 1, '2026-11-02'),     -- 55
  (7, 'xEqNew', 'SoB', :'Y', 80, 1, '2026-11-06'),     -- 55 (같은 점수, 최신이 앞)
  (8, 'tieA', 'SoA', :'X', 60, 1, '2026-11-04'),       -- 51.7
  (9, 'tieB', 'SoB', :'Y', 60, 1, '2026-11-04'),       -- 51.7 (시각까지 같음 → id 큰 tieB가 앞)
  (10, 'gone', 'SoA', null, 90, 3, '2026-11-05'),      -- 탈퇴한 작성자 = 일반 묶음, 65
  (11, 'xNone', 'SoB', :'X', null, 0, '2026-11-08');   -- 일반 평가 없음
insert into public.builds (counter_id, author_id, runes, summoner_spells, starting_items, core_items, max_skill, patch, status, created_at, name, trust_count, trust_sum)
select c.id, p.author, s.runes, s.summoner_spells, s.starting_items, s.core_items, s.max_skill, s.patch, 'approved', p.made, 's-' || p.tag,
       p.raters, coalesce(p.score, 0) * p.raters
  from splan p join public.counters c on c.target_champion = 'Garen' and c.counter_champion = p.cnt, src s
 order by p.n;
commit;
alter table public.builds enable trigger builds_check_new;
create temp table sbid as select p.tag, b.id from splan p join public.builds b on b.name = 's-' || p.tag;
grant select on sbid to anon, authenticated;
select t.ok('검사 데이터: 빌드 11개(장인 4 · 일반 6 · 탈퇴 1) + fixtures 공개 빌드 2개',
  (select count(*) from sbid) = 11
  and (select count(*) from public.builds b join public.counters c on c.id = b.counter_id
        where b.status = 'approved' and c.status = 'approved' and b.id not in (select id from sbid)) = 2);
select t.ok('정렬 점수(090 집계 칸): xTop 82.1 · gone 65 · iMid 55.7 · xEq 55 · tie 51.7 · iLow 46.7 · 평가 없음 null',
  (select string_agg(tag || '=' || coalesce(b.trust_rank::text, 'null'), ' ' order by tag) from sbid join public.builds b on b.id = sbid.id)
  = 'gone=65.0000 iLow=46.6667 iMid=55.7143 iNone1=null iNone2=null tieA=51.6667 tieB=51.6667 xEqNew=55.0000 xEqOld=55.0000 xNone=null xTop=82.1429');

-- ===== 1. 모양·함수 수 =====
select t.ok('all_builds_page(text, integer, integer): 같은 이름 하나 · stable · security definer · search_path 빈 값 · 인자 그대로 · 비로그인·로그인 실행',
  (select count(*) from pg_proc where proname = 'all_builds_page') = 1
  and (select provolatile = 's' and prosecdef and proconfig = array['search_path=""'] and prorettype = 'jsonb'::regtype
          and pg_get_function_arguments(oid) = 'p_sort text DEFAULT ''recommended''::text, p_page integer DEFAULT 1, p_size integer DEFAULT 20'
     from pg_proc where oid = 'public.all_builds_page(text, integer, integer)'::regprocedure)
  and has_function_privilege('anon', 'public.all_builds_page(text, integer, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.all_builds_page(text, integer, integer)', 'execute'));
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 함수 수 그대로: 쓰기 108 / 첫 줄 검사 33 / 허용 목록 75 · 읽기 75 (' || pg_temp.counts() || ')', pg_temp.counts() = '114/35/79/78');
select t.ok('091 지문 f2cef50d… (check_sort_after.sql 1번과 같은 값)', pg_temp.abp_md5() = 'f2cef50d183c3b657005da498fd0dc0b');
select pg_temp.fn_fp() as fn0 \gset

-- ===== 2. 규칙 ① ② ③ =====
set role anon;
select pg_temp.walk(null) as w20, pg_temp.walk(null, 'recommended', 1) as w1, pg_temp.walk(null, 'recommended', 3) as w3,
       pg_temp.walk(null, 'recommended', 7) as w7, pg_temp.walk(null, 'recommended', 100) as w100,
       pg_temp.walk(null, 'recent') as r20, pg_temp.walk(null, null) as wnull, pg_temp.walk(null, 'zzz') as wzzz, pg_temp.want() as want0 \gset
reset role;
select t.ok('[①②③] 장인 묶음(정렬 점수 iMid → iLow, 평가 없음 iNone2 → iNone1 최신순) → 일반 묶음(xTop → gone → 같은 점수는 최신 xEqNew → xEqOld → 시각까지 같으면 id 큰 tieB → tieA → 평가 없음 · · xNone 최신순) (' || :'w20' || ')',
  :'w20' = 'iMid iLow iNone2 iNone1 xTop gone xEqNew xEqOld tieB tieA · · xNone');
select t.ok('[①] 장인 빌드는 점수가 일반보다 낮아도(iLow 46.7 < xTop 82.1) 앞, 장인 빌드 다음에 일반이 나오면 다시 장인이 나오지 않음',
  position('iLow' in :'w20') < position('xTop' in :'w20')
  and split_part(:'w20', ' ', 4) = 'iNone1' and split_part(:'w20', ' ', 5) = 'xTop');
select t.ok('[③] 탈퇴한 작성자 빌드(gone)는 일반 묶음에서 점수대로', position('xTop' in :'w20') < position('gone' in :'w20') and position('gone' in :'w20') < position('xEqNew' in :'w20'));
select t.ok('규칙을 표에서 직접 계산한 기대값과 같음', :'w20' = :'want0');
select t.ok('정렬 값 null·이상한 값 → 추천순 (기본)', :'wnull' = :'w20' and :'wzzz' = :'w20');

-- ===== 3. 쪽 넘김 안정성 =====
select t.ok('쪽 크기 1 · 3 · 7 · 20 · 100으로 모든 쪽을 이어 붙여도 같은 한 줄 (중복·누락 없음, 13개)',
  :'w1' = :'w20' and :'w3' = :'w20' and :'w7' = :'w20' and :'w100' = :'w20'
  and array_length(string_to_array(:'w20', ' '), 1) = 13
  and (select count(distinct x) from unnest(string_to_array(replace(:'w20', '·', ''), ' ')) x where x <> '') = 11);
select t.ok('같은 쪽을 두 번 불러도 같은 결과 (2쪽, 5개씩)',
  public.all_builds_page('recommended', 2, 5) = public.all_builds_page('recommended', 2, 5));

-- ===== 4. 비로그인 = 로그인 =====
set role authenticated;
select pg_temp.walk(:'A') as wa, pg_temp.walk(:'OP') as wop, pg_temp.walk(:'INF') as winf, pg_temp.walk(:'X', 'recommended', 4) as wx \gset
reset role;
reset request.jwt.claim.sub;
select t.ok('비로그인 = 로그인 회원 A = 운영자 = 장인 본인 = 작성자 X(4개씩) — 부른 사람은 순서에 안 들어감',
  :'wa' = :'w20' and :'wop' = :'w20' and :'winf' = :'w20' and :'wx' = :'w20');
set role anon;
select set_config('request.jwt.claim.sub', '', false) is not null as z1, public.all_builds_page('recommended', 1, 20) as j_anon \gset
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', :'A', false) is not null as z2, public.all_builds_page('recommended', 1, 20) as j_a \gset
reset role;
reset request.jwt.claim.sub;
select t.ok('첫 쪽 전체(jsonb, 칸 값까지)도 비로그인과 로그인 A가 같음', :'j_anon'::jsonb = :'j_a'::jsonb);

-- ===== 5. 「최신순」 그대로 =====
select t.ok('[최신순] 장인 먼저 없이 최신 → id (' || :'r20' || ')', :'r20' = pg_temp.want('recent') and :'r20' like '· · iNone2 xNone %');

-- ===== 6. 규칙 ④ 평가가 하나도 없으면 =====
begin;
update public.builds set trust_count = 0, trust_sum = 0;
select t.ok('[④] 평가가 하나도 없으면: 장인 먼저는 그대로, 각 묶음 안은 최신순 (' || pg_temp.walk(null) || ')',
  pg_temp.walk(null) = 'iNone2 iNone1 iMid iLow · · xNone xEqNew gone tieB tieA xEqOld xTop' and pg_temp.walk(null) = pg_temp.want());
rollback;

-- ===== 7. 장인 해제 =====
begin;
update public.profiles set influencer = null, influencer_at = null where id = :'INF';
select t.ok('장인을 해제하면 그 사람 빌드(iLow · iNone1)는 일반 묶음으로 (' || pg_temp.walk(null) || ')',
  pg_temp.walk(null) = 'iMid iNone2 xTop gone xEqNew xEqOld tieB tieA iLow · · xNone iNone1' and pg_temp.walk(null) = pg_temp.want());
rollback;
reset request.jwt.claim.sub;

-- ===== 8. 되돌리기 블록 (091 파일 맨 위 주석 그대로) → 090판, 다시 실행하면 멈춤 =====
begin;
CREATE OR REPLACE FUNCTION public.all_builds_page(p_sort text DEFAULT 'recommended'::text, p_page integer DEFAULT 1, p_size integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  rec boolean := coalesce(p_sort, '') <> 'recent'; -- 신뢰도순(기본, 옛 이름 'recommended')인가 (090)
  sz integer := least(greatest(coalesce(p_size, 20), 1), 100);
  pg integer := greatest(coalesce(p_page, 1), 1);
  n_all integer;
  n_shown integer;
  last_pg integer;
begin
  -- 공개 빌드 수 / 그중 내가 차단하지 않은 사람의 빌드 수 (지금 화면과 같은 공개 조건)
  select count(*),
         count(*) filter (where not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id))
    into n_all, n_shown
    from public.builds b
    join public.counters c on c.id = b.counter_id
   where b.status = 'approved' and c.status = 'approved';

  last_pg := greatest(ceil(n_shown::numeric / sz)::integer, 1);
  pg := least(pg, last_pg); -- 너무 큰 쪽은 마지막 쪽

  return jsonb_build_object(
    'total', n_all, 'hidden', n_all - n_shown, 'page', pg, 'pages', last_pg, 'size', sz,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', x.id, 'name', x.name, 'seq', x.seq, 'max_skill', x.max_skill, 'up', x.up, 'trust', x.trust, 'difficulty', x.difficulty,
               'created_at', x.created_at, 'target', x.target, 'mine', x.mine,
               'author', case when x.influencer is not null
                              then jsonb_build_object('influencer', x.influencer, 'nickname', x.nickname, 'photo_path', x.photo_path) end)
             order by x.ord)
        from (
          select b.id, b.name, b.seq, b.max_skill, b.up_count as up, b.trust_score as trust, b.difficulty, b.created_at,
                 c.target_champion as target, c.counter_champion as mine,
                 a.influencer, a.nickname, a.photo_path,
                 row_number() over (order by
                   case when rec then b.trust_rank end desc nulls last, -- 090 신뢰도순: 정렬 점수 높은 순, 평가 없는 빌드는 맨 뒤 (최신순이면 모두 null)
                   b.created_at desc nulls last, b.id desc) as ord
            from public.builds b
            join public.counters c on c.id = b.counter_id
            left join public.profiles a on a.id = b.author_id
           where b.status = 'approved' and c.status = 'approved'
             and not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id)
           order by ord
           limit sz offset (pg - 1) * sz
        ) x
    ), '[]'::jsonb));
end;
$function$;
select t.ok('[092 상대법 요청: 쓰기 +6 · 검사 +2 · 허용 목록 +4 · 읽기 +3] 되돌리기: 090판 지문(3d08031f…) · 함수 수·다른 함수 지문 그대로 · 090 신뢰도순(장인 먼저 없음)으로 (' || pg_temp.walk(null) || ')',
  pg_temp.abp_md5() = '3d08031f3144518a7fbb498d1cabe678' and pg_temp.counts() = '114/35/79/78' and pg_temp.fn_fp() = :'fn0'
  and pg_temp.walk(null) = 'xTop gone iMid xEqNew xEqOld tieB tieA iLow · · iNone2 xNone iNone1');
rollback;
select t.fails('091을 한 번 더 실행하면 멈춤 (091 파일의 실행 전 확인 그대로)', $q$do $chk$
declare
  src text := (select replace(p.prosrc, E'\r', '') from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'));
begin
  if to_regclass('public.build_ratings') is null or to_regprocedure('public.rate_build(bigint, integer)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'builds' and column_name = 'trust_rank') then
    raise exception '090(빌드 신뢰도)이 아직 실행되지 않았습니다. 090을 먼저 실행해 주세요.';
  end if;
  if src is null then
    raise exception 'all_builds_page가 없습니다(085 전 DB). 실행을 멈춥니다.';
  end if;
  if position('091 추천순' in src) > 0 then
    raise exception '091이 이미 실행됐습니다. 다시 실행하지 않습니다.';
  end if;
  if md5(src) <> '3d08031f3144518a7fbb498d1cabe678' then
    raise exception '운영 DB의 all_builds_page 본문이 저장소의 090판과 다릅니다 (지문 %). 실행을 멈춥니다.', md5(src);
  end if;
end $chk$$q$, '이미 실행됐습니다');
begin;
alter table public.builds rename column trust_rank to trust_rank_x;
select t.fails('090 전 DB(trust_rank 없음)에서는 멈춤', $q$do $chk$
declare
  src text := (select replace(p.prosrc, E'\r', '') from pg_proc p where p.oid = to_regprocedure('public.all_builds_page(text, integer, integer)'));
begin
  if to_regclass('public.build_ratings') is null or to_regprocedure('public.rate_build(bigint, integer)') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'builds' and column_name = 'trust_rank') then
    raise exception '090(빌드 신뢰도)이 아직 실행되지 않았습니다. 090을 먼저 실행해 주세요.';
  end if;
  if src is null then
    raise exception 'all_builds_page가 없습니다(085 전 DB). 실행을 멈춥니다.';
  end if;
  if position('091 추천순' in src) > 0 then
    raise exception '091이 이미 실행됐습니다. 다시 실행하지 않습니다.';
  end if;
  if md5(src) <> '3d08031f3144518a7fbb498d1cabe678' then
    raise exception '운영 DB의 all_builds_page 본문이 저장소의 090판과 다릅니다 (지문 %). 실행을 멈춥니다.', md5(src);
  end if;
end $chk$$q$, '090(빌드 신뢰도)이 아직 실행되지 않았습니다');
rollback;
