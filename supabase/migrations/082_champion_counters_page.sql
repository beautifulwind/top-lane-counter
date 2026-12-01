-- =====================================================================
-- 082: 챔피언 화면 상대법 목록을 서버에서 쪽 나눠 주는 읽기 함수 champion_counters_page (2026-12-01, SPEC 6-126)
--      새 읽기 함수 1개만 더한다. 기존 함수·표·정책·트리거·권한·데이터는 바꾸지 않는다.
--
-- 왜: 챔피언 화면(/champion/:id, src/pages/Champion.jsx)은 지금 getCountersFor(api/content.js)로
--   counters + matchup_docs(summary) + 그 상대법의 "모든" 빌드(id·작성자·요약·상태·추천·비추천·만든 시각·작성자 장인 여부)를 한 번에 받고,
--   맨 앞 빌드 하나(topBuild)를 화면에서 고른다. 상대법이 많은 챔피언(예: 가렌)은 빌드 전부를 받느라 느리고, 검색·쪽 나누기가 없다.
--   이 함수는 쪽마다 "화면에 보이는 값"만 돌려준다. 이번 단계는 DB만 - 화면은 아직 getCountersFor를 그대로 쓴다.
--
-- 읽기 함수 champion_counters_page(p_champion text, p_counters text[] default null, p_page integer default 1, p_size integer default 20)
--   → { total, page, size, items: [{ id, counter_champion, rank, summary, top_build_id, top_influencer }] }
--   - p_champion: 이 챔피언을 이기는 상대법 목록(counters.target_champion). null·없는 챔피언이면 total 0.
--   - p_counters: 상대 챔피언(counters.counter_champion) id 목록. null이면 전체, 주면 그 상대만(빈 배열이면 total 0, 없는 id는 무시).
--     챔피언 이름·초성 검색은 화면이 Data Dragon으로 이미 하고 있으므로, 일치한 챔피언 id들을 넘기면 서버는 그 상대만 쪽 나눈다.
--   - p_page: 1부터(null·0 이하 = 1). p_size: 기본 20, 1~100으로 맞춘다(null = 20). 마지막 쪽 뒤는 빈 items(total은 그대로).
--   - 정렬: 지금 화면과 같이 운영자가 정한 순서 sort_order → id. rank = 검색과 상관없이 전체 목록에서의 순위(화면의 1·2·3 번호).
--   - summary / top_build_id / top_influencer = 지금 화면의 withTopBuild와 같다:
--       맨 앞 빌드 = 공개 빌드(빌드 approved) 중 지금 장인(profiles.influencer 있음)이 만든 빌드가 있으면 그중, 없으면 전부에서
--       추천(up_count) 많은 순 → 점수(up − down) 높은 순 → 최신(created_at) → (같으면 id 큰 순 - 화면은 정해져 있지 않던 마지막 동점).
--       summary = 맨 앞 빌드 요약, 비었으면 상대법 문서(matchup_docs) 요약, 둘 다 없으면 ''(화면이 「공략 문서가 아직 비어 있습니다.」).
--       top_influencer = 맨 앞 빌드 작성자가 지금 장인인가(요약이 비어도). 맨 앞 빌드가 없으면 top_build_id null · false.
--   - 보이는 범위(지금 화면과 똑같이, 넓히지도 좁히지도 않음):
--       상대법: status = 'approved'만(숨김·대기·거절 제외 - 운영자·감독관도 화면은 approved만 받으므로 같다).
--       빌드: status = 'approved'만(숨김·대기·거절·재검토 제외 - 화면 topBuild의 조건. 내 대기 빌드·운영자 RLS로 더 보이던 줄도 화면에서 뺐다).
--       차단: 부른 사람이 차단한(user_blocks.blocker_id = 나) 사람이 만든 빌드는 맨 앞 빌드로 쓰지 않는다(061, 화면 auth.blocked와 같음).
--             상대법 줄 자체는 빼지 않는다. 비로그인은 차단 없음.
--       탈퇴: 작성자가 탈퇴하면 builds.author_id가 null(055) → 빌드는 그대로 후보, 장인 아님.
--       활동 제한(정지)·경고·팔로우 목록 비공개: 지금 화면은 이것으로 빼지 않는다 → 이 함수도 빼지 않는다.
--       이메일·닉네임·작성자 id·추천 수 같은 다른 값은 돌려주지 않는다.
--   - security definer + search_path '' (기존 쪽 함수 member_page·my_champion_builds와 같은 방식). 위 조건을 본문에 직접 적는다.
--     비로그인·로그인 모두 실행 가능(챔피언 화면은 로그인 없이 보인다). public 실행 권한은 회수.
--   - 화면은 지금처럼 Data Dragon에 없는 상대 챔피언 id를 목록에서 뺀다. 서버는 Data Dragon을 모르므로 그런 줄도 total·rank에 센다.
--
-- 함수 수: 쓰기 함수 105 / 첫 줄 검사 31 / 허용 목록 74 그대로(읽기 함수라 068 쓰기 함수 검사·허용 목록 대상 아님).
--          일반 사용자가 부를 수 있는 읽기 함수 69 → 70.
-- 옛 앱 1.1~1.3·지금 웹: 새 함수를 더하기만 하므로 달라지는 것 없음(getCountersFor가 쓰는 표·정책은 그대로).
-- 새 알림 종류·설정값·pg_cron·Edge Function·표 변경 없음. 새 인덱스도 없음(counters_target_idx(target_champion, sort_order)와
--   builds_counter_idx(counter_id) where status = 'approved'를 그대로 쓴다).
--
-- 실행 전 supabase/scripts/check_champion_counters_page_before.sql, 실행 뒤 check_champion_counters_page_after.sql.
-- 081까지 실행한 DB에서 SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다).
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 081 상태로 돌아간다.
--    변경 전 상태: 이 함수가 없었다. 082는 기존 함수·표·데이터를 고치지 않았으므로 "변경 전 본문"이 없다. 데이터는 그대로.
--    되돌린 뒤 check_champion_counters_page_before.sql 1번이 「있음 · 없음」이면 정상.
--     begin;
--     drop function public.champion_counters_page(text, text[], integer, integer);
--     commit;
-- =====================================================================
begin;

do $chk$
begin
  if to_regprocedure('public.unselect_my_champion(text)') is null then
    raise exception '081(unselect_my_champion)을 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
              where n.nspname = 'public' and p.proname = 'champion_counters_page') then
    raise exception 'champion_counters_page가 이미 있습니다(082를 이미 실행함). 실행을 멈춥니다.';
  end if;
end $chk$;

create function public.champion_counters_page(p_champion text, p_counters text[] default null,
                                              p_page integer default 1, p_size integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  pg integer := greatest(coalesce(p_page, 1), 1);
  sz integer := least(greatest(coalesce(p_size, 20), 1), 100);
begin
  return (
    with ranked as (
      -- 화면과 같은 순서: 운영자가 정한 sort_order → id
      select c.id, c.counter_champion, c.sort_order,
             row_number() over (order by c.sort_order, c.id) as rank
        from public.counters c
       where c.target_champion = p_champion and c.status = 'approved'
    ), hit as (
      select r.* from ranked r
       where p_counters is null or r.counter_champion = any (p_counters)
    ), pagex as (
      select h.* from hit h
       order by h.sort_order, h.id
       limit sz offset (pg - 1) * sz
    ), lst as (
      select x.id, x.counter_champion, x.rank, t.id as top_id, t.summary as top_summary, t.influencer as top_inf, d.summary as doc_summary
        from pagex x
        left join public.matchup_docs d on d.counter_id = x.id
        left join lateral (
          -- 맨 앞 빌드: 장인 빌드 먼저 → 추천 → 점수 → 최신 → id (차단한 사람 빌드 제외)
          select b.id, b.summary, a.influencer
            from public.builds b
            left join public.profiles a on a.id = b.author_id
           where b.counter_id = x.id and b.status = 'approved'
             and not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id)
           order by (a.influencer is not null) desc, b.up_count desc, (b.up_count - b.down_count) desc, b.created_at desc, b.id desc
           limit 1
        ) t on true
    )
    select jsonb_build_object(
      'total', (select count(*) from hit),
      'page', pg, 'size', sz,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', r.id, 'counter_champion', r.counter_champion, 'rank', r.rank,
                 'summary', coalesce(nullif(r.top_summary, ''), nullif(r.doc_summary, ''), ''),
                 'top_build_id', r.top_id, 'top_influencer', r.top_inf is not null)
               order by r.rank)
          from lst r
      ), '[]'::jsonb))
  );
end;
$$;
comment on function public.champion_counters_page(text, text[], integer, integer) is
  '챔피언 화면 상대법 목록 쪽 (082): 공개 상대법을 sort_order → id 순으로, 상대 챔피언 필터(p_counters), 기본 20개씩. 줄마다 맨 앞 빌드 요약·id·장인 여부만(차단한 사람 빌드 제외). 비로그인·로그인';

revoke execute on function public.champion_counters_page(text, text[], integer, integer) from public;
grant execute on function public.champion_counters_page(text, text[], integer, integer) to anon, authenticated;

commit;
