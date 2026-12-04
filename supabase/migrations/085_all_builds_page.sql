-- =====================================================================
-- 085: 전체 빌드 목록(/builds)을 서버에서 쪽 나눠 주는 읽기 함수 all_builds_page (2026-12-04, SPEC 6-154) - 새 읽기 함수 1개만.
--
-- >> 되돌리기 (rollback) - 문제가 생기면 SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 084 상태로 돌아간다.
--    (085는 기존 함수·표·정책·인덱스·데이터를 고치지 않았으므로 "변경 전 본문"이 없다 - 새로 만든 함수 1개만 지운다.)
--    웹은 함수가 없으면(PGRST202) 예전 방식(공개 빌드를 전부 받아 화면에서 정렬·쪽 나누기)으로 돌아가므로 웹을 되돌리지 않아도 된다.
--    되돌린 뒤 check_all_builds_page_before.sql 1번이 「있음 · 없음」이면 정상.
--     begin;
--     drop function if exists public.all_builds_page(text, integer, integer);
--     commit;
--
-- 왜: /builds(src/pages/AllBuilds.jsx)는 지금 getAllPublicBuilds(src/api/allBuilds.js)로 공개 빌드를 1000줄씩 "전부" 받은 뒤
--   화면에서 정렬·차단 숨김·20개씩 쪽 나누기를 한다. 빌드가 늘수록 받는 양이 늘고, 1000개를 넘으면 요청이 차례로 늘어난다.
--   이 함수는 한 쪽(기본 20개)에 보일 줄만 돌려준다.
--
-- 읽기 함수 all_builds_page(p_sort text default 'recommended', p_page integer default 1, p_size integer default 20)
--   → { total, hidden, page, pages, size, items: [{ id, name, seq, max_skill, up, difficulty, created_at, target, mine, author }] }
--   - p_sort: 'recent'면 최신순, 그 밖(null·이상한 값 포함)은 추천순 - 화면의 ?sort= 처리와 같다.
--       추천순 = 지금 화면 compareAllBuilds: 장인 빌드 먼저(작성자 profiles.influencer가 있음) → 추천(up_count) 많은 순 → 최신(created_at) → id 큰 순
--       최신순 = 지금 화면 compareRecentBuilds: 최신(created_at) → id 큰 순 (장인을 따로 앞세우지 않음)
--   - p_page: 1부터(null·0 이하 = 1). 마지막 쪽보다 크면 마지막 쪽으로 맞추고 그 쪽 번호를 page로 돌려준다(화면이 주소를 고친다).
--     p_size: 기본 20, 1~100으로 맞춘다(null = 20).
--   - total = 공개 빌드 전체 수(차단한 사람 빌드 포함 - 첫 화면 「N개의 빌드」 배지와 같은 수),
--     hidden = 그중 부른 사람이 차단한 사람의 빌드 수(화면 「차단한 사용자의 빌드 k개는 숨겼습니다.」), pages = 보이는 빌드(total − hidden) 기준 쪽 수(최소 1).
--   - items 한 줄 = 지금 화면 BuildRow가 쓰는 값만:
--       id, name, seq, max_skill, up(= up_count), difficulty(071 별점, null 가능), created_at,
--       target(= 상대법 target_champion), mine(= counter_champion),
--       author = 작성자가 지금 장인이면 { influencer, nickname, photo_path }, 아니면 null(일반 회원·탈퇴).
--     지금 화면 쿼리는 모든 작성자의 author_id·닉네임을 받았지만, 화면은 장인 카드에서만 닉네임·사진을 그리고
--     차단 숨김은 이 함수가 하므로 author_id와 일반 회원 닉네임은 돌려주지 않는다(나가는 정보가 줄어든다).
--   - 보이는 범위(지금 화면과 같게, 넓히지 않음):
--       빌드 status = 'approved' + 상대법(counters) status = 'approved'만 - 지금 쿼리(publicBuilds)의 조건을 본문에 직접 적는다.
--       운영자·감독관·작성자 본인이어도 숨김·대기·거절·재검토 빌드, 숨긴 상대법 밑 빌드는 이 목록에 없다(지금 화면도 같은 조건으로 거른다).
--       차단(061): 부른 사람(auth.uid())이 차단한(user_blocks.blocker_id = 나) 사람이 만든 빌드는 items에서 빼고 hidden에 센다. 비로그인은 차단 없음.
--       탈퇴(055): builds.author_id가 null → 일반 빌드로 남는다(장인 아님).
--   - security definer + search_path '' (082 champion_counters_page와 같은 방식). 위 조건을 본문에 직접 적는다.
--     비로그인·로그인 모두 실행 가능(/builds는 로그인 없이 보인다). public 실행 권한은 회수.
--
-- 함수 수: 쓰기 함수 107 / 첫 줄 검사 32 / 허용 목록 75 그대로(읽기 함수라 068 쓰기 함수 검사·허용 목록 대상 아님).
--          일반 사용자가 부를 수 있는 읽기 함수 73 → 74.
-- 옛 앱 1.1~1.4·이 변경 전 웹: 새 함수를 더하기만 하므로 달라지는 것 없음(getAllPublicBuilds가 쓰는 표·정책은 그대로).
-- 새 알림 종류·설정값·pg_cron·Edge Function·표·정책·인덱스 변경 없음.
--   새 인덱스를 만들지 않는 이유: 공개 빌드 100개(2026-12-04) - 수천 개까지는 전체 정렬도 몇 ms. 1만 개쯤에서
--   (created_at desc, id desc) where status = 'approved' 인덱스를 다시 본다(check_all_builds_page_after.sql 맨 아래 [나] EXPLAIN으로 확인).
--
-- 순서: 1) check_all_builds_page_before.sql → 2) 이 파일 → 3) check_all_builds_page_after.sql → 4) 웹 배포(푸시).
-- 084까지 실행한 DB에서 SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다).
-- =====================================================================
begin;

do $chk$
begin
  if to_regprocedure('public.member_pages_open(text[])') is null then
    raise exception '084(member_pages_open)를 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'all_builds_page') then
    raise exception 'all_builds_page가 이미 있습니다(085를 이미 실행함). 실행을 멈춥니다.';
  end if;
end $chk$;

create function public.all_builds_page(p_sort text default 'recommended', p_page integer default 1, p_size integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  rec boolean := coalesce(p_sort, '') <> 'recent'; -- 추천순(기본)인가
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
               'id', x.id, 'name', x.name, 'seq', x.seq, 'max_skill', x.max_skill, 'up', x.up, 'difficulty', x.difficulty,
               'created_at', x.created_at, 'target', x.target, 'mine', x.mine,
               'author', case when x.influencer is not null
                              then jsonb_build_object('influencer', x.influencer, 'nickname', x.nickname, 'photo_path', x.photo_path) end)
             order by x.ord)
        from (
          select b.id, b.name, b.seq, b.max_skill, b.up_count as up, b.difficulty, b.created_at,
                 c.target_champion as target, c.counter_champion as mine,
                 a.influencer, a.nickname, a.photo_path,
                 row_number() over (order by
                   (rec and a.influencer is not null) desc,       -- 추천순: 장인 빌드 먼저 (최신순이면 모두 false라 영향 없음)
                   case when rec then b.up_count else 0 end desc, -- 추천순: 추천 많은 순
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
$$;
comment on function public.all_builds_page(text, integer, integer) is
  '전체 빌드 목록 쪽 (085, /builds): 공개 빌드(빌드·상대법 approved)를 추천순(장인 → 추천 → 최신 → id) 또는 최신순으로, 기본 20개씩. 차단한 사람 빌드는 빼고 hidden에 센다. 작성자는 장인일 때만 닉네임·사진. 비로그인·로그인';

revoke execute on function public.all_builds_page(text, integer, integer) from public;
grant execute on function public.all_builds_page(text, integer, integer) to anon, authenticated;

commit;
