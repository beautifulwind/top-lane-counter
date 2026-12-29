-- =====================================================================
-- 090: 빌드 신뢰도 평가 v1 (2026-12-29, SPEC 6-198, 1.6 패치 ⑤) — 1단계: SQL만 (화면은 사용자 확인 뒤)
--   1. 새 표 build_ratings: 빌드 하나에 한 사람 한 점수(0~100), 고칠 수 있음, 지우는 기능 없음.
--      쓰기는 새 함수 rate_build로만 한다(표에 넣기·고치기·지우기 정책 없음). 읽기는 본인 줄만(RLS).
--   2. builds에 집계 칸 4개 (추천 수 up_count·down_count와 같은 방식 — build_ratings 트리거가 더하고 뺀다):
--        trust_count  평가 수 (화면에 보이지 않는다)
--        trust_sum    점수 합
--        trust_score  화면에 보이는 점수 = 단순 평균 반올림(0~100), 평가가 없으면 null(화면 「-」)  [자동 계산 칸]
--        trust_rank   정렬용 점수 = 베이즈 평균 (합 + 50 × 5) / (평가 수 + 5), 평가가 없으면 null(정렬 맨 뒤) [자동 계산 칸]
--      → 평가가 적은 빌드는 50(무난함) 쪽으로 당겨진다: 100점 1명 = 58.3, 75점 3명 = 59.4, 80점 10명 = 70.0, 0점 1명 = 41.7.
--      장인 여부·작성자·티어·운영자 여부는 점수에 넣지 않는다(운영자도 한 사람 한 표, 가중치 없음).
--   3. rate_build(빌드 id, 점수) - 새 쓰기 함수. 규칙은 기존 추천(vote_build)과 같다:
--      맨 앞 활동 제한 검사(068) · 로그인 · 비회원(guest) 불가 · 닉네임 필요 · 공개된 빌드(상대법도 공개)만 · 내 빌드 불가.
--      (차단: 기존 추천처럼 차단한 사람 빌드에도 평가할 수 있다 — 화면이 차단한 사람 빌드를 보여 주지 않을 뿐)
--   4. all_builds_page(/builds): 「추천순」(기본) 자리를 「신뢰도순」으로 — trust_rank 높은 순, 평가 없는 빌드는 맨 뒤(그 안에서 최신순).
--      장인 빌드 먼저 정렬은 뺀다(점수·정렬에 장인 여부를 넣지 않는다). 「최신순」(p_sort='recent')은 그대로.
--      돌려주는 칸에 trust(화면 점수) 추가. 옛 앱이 읽는 up 칸은 그대로 둔다.
--
-- 바꾸지 않는 것: build_votes·build_vote_log·up_count·down_count(데이터·표·트리거 그대로, 화면에서만 숨길 예정),
--   vote_build(옛 앱 1.5.x가 계속 부른다), 추천 경험치·칭호(장군), 089 추천 알림(build_voted), 다른 정렬 함수
--   (champion_counters_page · my_champion_builds 는 다음 단계에서 사용자 확인 뒤), push, pg_cron.
-- 기존 빌드는 평가 0명으로 시작한다(추천 데이터를 점수로 바꾸지 않는다).
-- 함수 수: 쓰기 107 → 108 / 첫 줄 검사 32 → 33 / 허용 목록 75 그대로 · 읽기 75 그대로.
-- 탈퇴: build_ratings.user_id는 비워지고(on delete set null) 점수는 남는다(추천과 같음). 빌드가 지워지면 평가도 지워진다.
--
-- 실행 전 supabase/scripts/check_trust_before.sql, 실행 뒤 check_trust_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 운영 본문이 저장소와 달라도 멈춘다).
-- ⚠️ 090만 적용하고 웹을 아직 안 바꾸면: /builds 기본 순서가 바로 「신뢰도순」이 된다 — 평가가 하나도 없으면 전부 맨 뒤 무리라
--    사실상 최신순으로 보이고 장인 빌드 먼저도 없어진다. 다른 화면(상대법 탭·홈 top3)은 웹을 바꿀 때까지 예전 추천순.
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 089 상태로 돌아간다.
--    지워지는 데이터: 모든 신뢰도 평가(build_ratings)와 빌드의 집계 칸.
-- begin;
-- create or replace function public.all_builds_page(p_sort text default 'recommended', p_page integer default 1, p_size integer default 20)
-- returns jsonb language plpgsql stable security definer set search_path = '' as $f$
-- declare
--   me uuid := (select auth.uid());
--   rec boolean := coalesce(p_sort, '') <> 'recent'; -- 추천순(기본)인가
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
--                'id', x.id, 'name', x.name, 'seq', x.seq, 'max_skill', x.max_skill, 'up', x.up, 'difficulty', x.difficulty,
--                'created_at', x.created_at, 'target', x.target, 'mine', x.mine,
--                'author', case when x.influencer is not null
--                               then jsonb_build_object('influencer', x.influencer, 'nickname', x.nickname, 'photo_path', x.photo_path) end)
--              order by x.ord)
--         from (
--           select b.id, b.name, b.seq, b.max_skill, b.up_count as up, b.difficulty, b.created_at,
--                  c.target_champion as target, c.counter_champion as mine,
--                  a.influencer, a.nickname, a.photo_path,
--                  row_number() over (order by
--                    (rec and a.influencer is not null) desc,       -- 추천순: 장인 빌드 먼저 (최신순이면 모두 false라 영향 없음)
--                    case when rec then b.up_count else 0 end desc, -- 추천순: 추천 많은 순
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
-- $f$;
-- drop function if exists public.rate_build(bigint, integer);
-- drop table if exists public.build_ratings;
-- drop function if exists public.apply_build_rating();
-- alter table public.builds drop column if exists trust_rank, drop column if exists trust_score,
--   drop column if exists trust_sum, drop column if exists trust_count;
-- commit;
-- =====================================================================

-- ---------- 0. 실행 전 확인 ----------
do $$
declare
  r record;
begin
  if to_regclass('public.build_ratings') is not null
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'builds' and column_name = 'trust_score') then
    raise exception '090이 이미 실행됐습니다. 다시 실행하지 않습니다.';
  end if;
  if to_regprocedure('public.notify_reaction(uuid, uuid, text, bigint, bigint)') is null then
    raise exception '089(추천 알림)가 아직 실행되지 않았습니다. 089를 먼저 실행해 주세요.';
  end if;
  for r in
    select f.sig, f.old_md5, md5(replace(p.prosrc, E'\r', '')) as now_md5
      from (values
        ('public.all_builds_page(text, integer, integer)', 'adb28a1d57a63bca215aecdec279600d')
      ) f(sig, old_md5)
      left join pg_proc p on p.oid = to_regprocedure(f.sig)
  loop
    if r.now_md5 is distinct from r.old_md5 then
      raise exception '운영 DB의 % 본문이 저장소와 다릅니다 (지문 %). 실행을 멈춥니다.', r.sig, coalesce(r.now_md5, '함수 없음');
    end if;
  end loop;
end $$;

-- ---------- 1. builds 집계 칸 ----------
alter table public.builds
  add column trust_count integer not null default 0 check (trust_count >= 0),
  add column trust_sum integer not null default 0 check (trust_sum >= 0),
  add column trust_score smallint generated always as (
    case when trust_count > 0 then round(trust_sum::numeric / trust_count)::smallint end) stored,
  add column trust_rank numeric generated always as (
    case when trust_count > 0 then round((trust_sum + 50 * 5)::numeric / (trust_count + 5), 4) end) stored;
comment on column public.builds.trust_count is '090 신뢰도 평가 수 (화면에 보이지 않음, build_ratings 트리거가 맞춘다)';
comment on column public.builds.trust_sum is '090 신뢰도 점수 합 (build_ratings 트리거가 맞춘다)';
comment on column public.builds.trust_score is '090 화면에 보이는 신뢰도 = 단순 평균 반올림 0~100, 평가 없으면 null';
comment on column public.builds.trust_rank is '090 정렬용 베이즈 평균 (합 + 50×5)/(수 + 5), 평가 없으면 null(맨 뒤)';

-- ---------- 2. 평가 표 ----------
create table public.build_ratings (
  id bigint generated always as identity primary key,
  build_id bigint not null references public.builds (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null, -- 탈퇴: 비워지고 점수는 남는다(추천과 같음)
  score smallint not null check (score between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint build_ratings_once unique (build_id, user_id)
);
comment on table public.build_ratings is '090 빌드 신뢰도 평가 (한 사람 한 빌드 한 점수 0~100). 쓰기는 rate_build로만';
create index build_ratings_user_idx on public.build_ratings (user_id);
alter table public.build_ratings enable row level security;
create policy "build_ratings: 내 평가 읽기" on public.build_ratings
  for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.build_ratings from anon, authenticated;
grant select on public.build_ratings to authenticated;

-- 집계: 추천 수(apply_build_vote)와 같은 방식으로 더하고 뺀다
create function public.apply_build_rating() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.build_id = old.build_id and new.score = old.score then
    return null;  -- 탈퇴로 user_id만 비워짐·시각만 바뀜: 그대로
  end if;
  if tg_op in ('UPDATE', 'DELETE') then
    update public.builds set trust_count = trust_count - 1, trust_sum = trust_sum - old.score where id = old.build_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update public.builds set trust_count = trust_count + 1, trust_sum = trust_sum + new.score where id = new.build_id;
  end if;
  return null;
end;
$$;
revoke all on function public.apply_build_rating() from public, anon, authenticated;
create trigger build_ratings_count after insert or update or delete on public.build_ratings
  for each row execute function public.apply_build_rating();

-- ---------- 3. 평가하기 ----------
create function public.rate_build(p_build_id bigint, p_score integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저
  me uuid := (select auth.uid());
  b public.builds%rowtype;
  cst text;
begin
  if me is null then
    raise exception '로그인이 필요합니다.' using errcode = '42501';
  end if;
  if public.is_guest(me) then
    raise exception '비회원은 평가할 수 없습니다. 구글·카카오를 연결하면 할 수 있습니다.' using errcode = '42501';
  end if;
  if not public.has_nickname() then
    raise exception '닉네임을 정한 뒤에 평가할 수 있습니다.' using errcode = '42501';
  end if;
  if p_score is null or p_score < 0 or p_score > 100 then
    raise exception '평가 점수는 0~100 사이여야 합니다.' using errcode = '23514';
  end if;
  select * into b from public.builds where id = p_build_id;
  select status into cst from public.counters where id = b.counter_id;
  if b.id is null or b.status <> 'approved' or cst is distinct from 'approved' then
    raise exception '공개된 빌드에만 평가할 수 있습니다.' using errcode = '23514';
  end if;
  if b.author_id = me then
    raise exception '내 빌드는 평가할 수 없습니다.' using errcode = '23514';
  end if;

  insert into public.build_ratings as r (build_id, user_id, score) values (b.id, me, p_score)
  on conflict (build_id, user_id) do update set score = excluded.score, updated_at = now()
    where r.score is distinct from excluded.score;

  -- 평가 수는 돌려주지 않는다(화면에 보이지 않음)
  return (select jsonb_build_object('trust', trust_score, 'mine', p_score) from public.builds where id = b.id);
end;
$$;
revoke all on function public.rate_build(bigint, integer) from public, anon;
grant execute on function public.rate_build(bigint, integer) to authenticated;

-- ---------- 4. /builds 정렬: 추천순 → 신뢰도순 ----------
create or replace function public.all_builds_page(p_sort text default 'recommended', p_page integer default 1, p_size integer default 20)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
                   case when rec then b.trust_rank end desc nulls last, -- 신뢰도순: 정렬 점수 높은 순, 평가 없는 빌드는 맨 뒤 (최신순이면 모두 null)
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
