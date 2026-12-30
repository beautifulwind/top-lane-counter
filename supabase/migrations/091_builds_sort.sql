-- =====================================================================
-- 091: /builds(빌드 모두 보기) 「추천순」 정렬 — 장인 빌드 먼저 + 신뢰도순 (2026-12-30, SPEC 6-200). 1단계: SQL 초안 (운영 DB 미적용)
-- ⚠️ 운영 DB 적용 순서: 이 091 실행 → check_sort_after.sql 확인 → 그다음 웹(trust-sort-1, 칩 이름 「추천순」) 배포.
--    091만 먼저 적용해도 화면은 깨지지 않는다(칩 이름만 아직 「신뢰도순」). 웹만 먼저 배포하면 「추천순」인데 장인 먼저가 아닌 상태가 된다.
--
-- 바뀌는 것: all_builds_page(text, integer, integer) 하나 — 기본 정렬(p_sort ≠ 'recent', 값 이름 'recommended' 그대로)의 순서만.
--   1. 장인 빌드 묶음이 무조건 앞 (장인 = 작성자 profiles.influencer가 있음 — 085와 같은 판정. 해제·탈퇴 작성자는 일반 묶음)
--   2. 그다음 일반 빌드 묶음
--   3. 각 묶음 안: 090 정렬 점수(trust_rank, 베이즈 보정) 높은 순 → 평가 없는 빌드는 묶음 맨 뒤 → 같으면 최신(created_at) → id 큰 것
--      (id가 마지막 고정 기준이라 20개씩 쪽을 넘겨도 순서가 한 줄로 정해진다 — 중복·누락 없음)
--   4. 평가가 하나도 없으면: 장인 먼저는 그대로, 각 묶음 안은 최신순
--   「최신순」(p_sort = 'recent')은 그대로(최신 → id, 장인 먼저 없음). 돌려주는 칸·쪽 나누기·차단 숨김·공개 조건·권한은 그대로.
--   비로그인과 로그인의 순서는 같다(정렬에 부른 사람이 안 들어간다. 차단한 사람의 빌드를 빼는 것만 090 그대로).
-- 바뀌지 않는 것: 상대법 빌드 탭·챔피언 대표 빌드(champion_counters_page)·내 챔피언(my_champion_builds)·장인 페이지(influencer_builds) 순서,
--   build_ratings·trust_* 칸·rate_build·build_votes·vote_build·칭호(장군) 계산, 다른 모든 함수. 표·칸·트리거·권한을 만들거나 지우지 않는다.
-- 함수 수: 쓰기 108 / 첫 줄 검사 33 / 허용 목록 75 / 읽기 75 그대로.
-- 옛 앱(1.5.x)도 같은 함수를 'recommended'로 부르므로 같은 순서를 받는다(칩 이름은 그 앱 화면 그대로).
--
-- 실행 전 supabase/scripts/check_sort_before.sql, 실행 뒤 check_sort_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 090이 없거나 운영 본문이 저장소의 090과 달라도 멈춘다).
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 090 상태(신뢰도순, 장인 먼저 없음)로 돌아간다.
--    지워지는 데이터: 없음 (함수 본문만 090판으로 되돌린다).
-- begin;
-- CREATE OR REPLACE FUNCTION public.all_builds_page(p_sort text DEFAULT 'recommended'::text, p_page integer DEFAULT 1, p_size integer DEFAULT 20)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- declare
--   me uuid := (select auth.uid());
--   rec boolean := coalesce(p_sort, '') <> 'recent'; -- 신뢰도순(기본, 옛 이름 'recommended')인가 (090)
--   sz integer := least(greatest(coalesce(p_size, 20), 1), 100);
--   pg integer := greatest(coalesce(p_page, 1), 1);
--   n_all integer;
--   n_shown integer;
--   last_pg integer;
-- begin
--   -- 공개 빌드 수 / 그중 내가 차단하지 않은 사람의 빌드 수 (지금 화면과 같은 공개 조건)
--   select count(*),
--          count(*) filter (where not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id))
--     into n_all, n_shown
--     from public.builds b
--     join public.counters c on c.id = b.counter_id
--    where b.status = 'approved' and c.status = 'approved';
--
--   last_pg := greatest(ceil(n_shown::numeric / sz)::integer, 1);
--   pg := least(pg, last_pg); -- 너무 큰 쪽은 마지막 쪽
--
--   return jsonb_build_object(
--     'total', n_all, 'hidden', n_all - n_shown, 'page', pg, 'pages', last_pg, 'size', sz,
--     'items', coalesce((
--       select jsonb_agg(jsonb_build_object(
--                'id', x.id, 'name', x.name, 'seq', x.seq, 'max_skill', x.max_skill, 'up', x.up, 'trust', x.trust, 'difficulty', x.difficulty,
--                'created_at', x.created_at, 'target', x.target, 'mine', x.mine,
--                'author', case when x.influencer is not null
--                               then jsonb_build_object('influencer', x.influencer, 'nickname', x.nickname, 'photo_path', x.photo_path) end)
--              order by x.ord)
--         from (
--           select b.id, b.name, b.seq, b.max_skill, b.up_count as up, b.trust_score as trust, b.difficulty, b.created_at,
--                  c.target_champion as target, c.counter_champion as mine,
--                  a.influencer, a.nickname, a.photo_path,
--                  row_number() over (order by
--                    case when rec then b.trust_rank end desc nulls last, -- 090 신뢰도순: 정렬 점수 높은 순, 평가 없는 빌드는 맨 뒤 (최신순이면 모두 null)
--                    b.created_at desc nulls last, b.id desc) as ord
--             from public.builds b
--             join public.counters c on c.id = b.counter_id
--             left join public.profiles a on a.id = b.author_id
--            where b.status = 'approved' and c.status = 'approved'
--              and not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id)
--            order by ord
--            limit sz offset (pg - 1) * sz
--         ) x
--     ), '[]'::jsonb));
-- end;
-- $function$;
-- commit;
-- =====================================================================

-- ---------- 0. 실행 전 확인 ----------
do $$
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
end $$;

-- ---------- 1. all_builds_page: 추천순 = 장인 먼저 + 신뢰도순 (바꾼 줄에 「091」 주석) ----------
CREATE OR REPLACE FUNCTION public.all_builds_page(p_sort text DEFAULT 'recommended'::text, p_page integer DEFAULT 1, p_size integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  rec boolean := coalesce(p_sort, '') <> 'recent'; -- 추천순(기본, 값 이름 'recommended' 그대로 — 화면 이름 「추천순」, 091)인가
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
                   (rec and a.influencer is not null) desc,              -- 091 추천순: 장인 빌드 묶음이 무조건 앞 (최신순이면 모두 false라 영향 없음)
                   case when rec then b.trust_rank end desc nulls last, -- 090 신뢰도순: 각 묶음 안에서 정렬 점수 높은 순, 평가 없는 빌드는 묶음 맨 뒤 (최신순이면 모두 null)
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
