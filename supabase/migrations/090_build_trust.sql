-- =====================================================================
-- 090: 빌드 신뢰도 평가 v1 (2026-12-29, SPEC 6-198, 1.6 패치 ⑤). 질문 Q1~Q12 답변 반영판, 화면은 SQL 확인 뒤.
-- ⚠️ 운영 DB 적용은 2단계 웹 배포와 "같은 날" (Q12). 090만 먼저 적용하면 웹 배포 전까지 /builds·챔피언 화면·내 챔피언 순서가
--    신뢰도순(처음엔 평가가 없어 사실상 최신순)이 되고, 장인 빌드 먼저도 없어진다.
--
-- 생기는 것
--   1. 표 build_ratings: 빌드 하나에 한 사람 한 점수(0~100). 고치기만 되고 취소(지우기)는 없다(Q10).
--      쓰기는 rate_build로만(표에 넣기·고치기·지우기 정책·권한 없음). 읽기는 본인 줄만(RLS, 운영자도 남의 평가는 못 봄).
--   2. builds 칸 4개 (추천 수 up_count와 같은 방식 — build_ratings 트리거가 더하고 뺀다):
--        trust_count 평가 수(화면에 안 보임, API에서는 숨기지 않음 Q8) · trust_sum 점수 합
--        trust_score 화면 점수 = 단순 평균 반올림(0~100), 평가 없으면 null(화면 「-」)        [자동 계산 칸]
--        trust_rank  정렬 점수 = (합 + 50 × 5) / (평가 수 + 5), 평가 없으면 null(맨 뒤) (Q1) [자동 계산 칸]
--      예: 100점 1명 = 58.3, 75점 3명 = 59.4, 80점 10명 = 70.0, 0점 1명 = 41.7. 장인 여부·작성자·티어·운영자 여부는 넣지 않는다.
--   3. rate_build(빌드 id, 점수): 맨 앞 활동 제한 검사(068) · 로그인 · 비회원 불가 · 닉네임 필요 · 공개 빌드(상대법도 공개)만 ·
--      내 빌드 불가. {trust, mine}만 돌려준다. 알림 없음(Q4) · 경험치 없음(Q5).
--   4. 평가가 바뀌면 그 빌드 작성자의 칭호를 다시 계산한다(트리거 build_ratings_rewards → sync_rewards, 추천 때와 같은 방식).
--   5. 표 general_title_backup_090: 090이 기준 변경으로 회수한 「장군」 보유자 기록(되돌리기용, 아무도 못 읽음).
--
-- 바뀌는 것 (모두 실행 전 본문 지문 확인)
--   - 순서를 신뢰도순으로 (정렬 점수 높은 순 → 평가 없는 빌드는 맨 뒤 → 최신 → id, 장인 먼저 없음) (Q2):
--       all_builds_page(/builds 「추천순」 자리, 「최신순」은 그대로) · champion_counters_page(챔피언 화면 상대법 줄의 대표 빌드) ·
--       my_champion_builds(내 챔피언 빌드 목록)
--   - 화면이 추천 숫자 대신 신뢰도를 그리도록 칸 추가: 위 3개 + my_saved_builds(trust) · follow_build_card(trust · trust_rank).
--     옛 앱(1.5.x)이 읽는 up · up_count · down_count 칸은 그대로 둔다.
--   - 칭호 「장군」(Q6): 「공개 빌드 추천 합 100」 → 「내 공개 빌드에 평가한 사람 수(같은 사람 1명, 탈퇴한 사람 제외) 100명 이상 +
--     그 평가 평균 70 이상」. xp_rules title_general(100) 그대로 + 새 title_general_avg(70). 칭호 설명: 「평균 신뢰도 70 이상, 평가 {n}명 이상」.
--     지금 「장군」을 가진 사람은 090 실행 때 새 기준으로 다시 계산 → (평가가 아직 없으니) 모두 회수 + 알림 한 줄
--     「칭호 '장군'의 기준이 바뀌어 회수됐습니다…」(휴대폰 알림 없음). 대표 칭호였으면 비워진다. 실행 전 확인 스크립트 6번에 몇 명인지 나온다.
--   - 옛 앱에서 누른 추천의 부작용 정리 (추천 표·vote_build·트리거는 지우지 않는다):
--       경험치: 090 뒤 새 추천은 경험치 없음(stamp_first_up). 이미 받은 추천 경험치는 그대로(빼앗지 않음).
--       알림: build_votes_notify 트리거는 남기고 새 추천 알림은 만들지 않는다. 이미 온 알림은 그대로.
--       칭호: 장군이 추천을 보지 않으므로 영향 없음. 점수·정렬: 추천을 보지 않음.
--
-- 바뀌지 않는 것: build_votes · build_vote_log · up_count · down_count 데이터와 vote_build(옛 앱이 계속 부른다 — 오류 없이 동작),
--   post_votes(글 추천), 089 reaction_notices, 다른 칭호·경험치 규칙, push, pg_cron. 기존 빌드는 평가 0명으로 시작(추천을 점수로 안 바꿈).
--   홈 「라인전 100프로 보장 빌드 top3」 삭제(Q3)는 웹만 바꾸면 된다(DB 함수 없음 — 웹이 builds 표를 직접 읽음).
-- 함수 수: 쓰기 107 → 108 (rate_build) / 첫 줄 검사 32 → 33 / 허용 목록 75 그대로 · 읽기 75 그대로. 트리거 함수 +2 (apply_build_rating · rewards_on_rating).
-- 탈퇴: build_ratings.user_id는 비워지고 점수는 남는다(화면 점수에는 들어가고, 장군 계산에서는 뺀다). 빌드가 지워지면 평가도 지워진다.
-- 나중에(앱 1.6.0이 충분히 보급된 뒤, 별도 작업): 추천 표·vote_build·추천 알림 트리거·up/down 칸 완전 삭제 (docs/trust-bar-v1.md 6장).
--
-- 실행 전 supabase/scripts/check_trust_before.sql, 실행 뒤 check_trust_after.sql.
-- SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다. 운영 본문이 저장소와 달라도 멈춘다).
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 089 상태로 돌아간다.
--    지워지는 데이터: 모든 신뢰도 평가(build_ratings)와 빌드의 집계 칸. 회수했던 「장군」은 돌려주고 회수 알림은 지운다.
--    되돌릴 수 없는 것: 090 동안 옛 앱에서 누른 추천에 경험치·알림이 없었던 것(뒤늦게 주지 않는다), 평가로 새로 얻은 「장군」의 획득 알림.
-- begin;
-- CREATE OR REPLACE FUNCTION public.all_builds_page(p_sort text DEFAULT 'recommended'::text, p_page integer DEFAULT 1, p_size integer DEFAULT 20)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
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
-- $function$;
-- CREATE OR REPLACE FUNCTION public.champion_counters_page(p_champion text, p_counters text[] DEFAULT NULL::text[], p_page integer DEFAULT 1, p_size integer DEFAULT 20)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- declare
--   me uuid := (select auth.uid());
--   pg integer := greatest(coalesce(p_page, 1), 1);
--   sz integer := least(greatest(coalesce(p_size, 20), 1), 100);
-- begin
--   return (
--     with ranked as (
--       -- 화면과 같은 순서: 운영자가 정한 sort_order → id
--       select c.id, c.counter_champion, c.sort_order,
--              row_number() over (order by c.sort_order, c.id) as rank
--         from public.counters c
--        where c.target_champion = p_champion and c.status = 'approved'
--     ), hit as (
--       select r.* from ranked r
--        where p_counters is null or r.counter_champion = any (p_counters)
--     ), pagex as (
--       select h.* from hit h
--        order by h.sort_order, h.id
--        limit sz offset (pg - 1) * sz
--     ), lst as (
--       select x.id, x.counter_champion, x.rank, t.id as top_id, t.summary as top_summary, t.influencer as top_inf, d.summary as doc_summary
--         from pagex x
--         left join public.matchup_docs d on d.counter_id = x.id
--         left join lateral (
--           -- 맨 앞 빌드: 장인 빌드 먼저 → 추천 → 점수 → 최신 → id (차단한 사람 빌드 제외)
--           select b.id, b.summary, a.influencer
--             from public.builds b
--             left join public.profiles a on a.id = b.author_id
--            where b.counter_id = x.id and b.status = 'approved'
--              and not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id)
--            order by (a.influencer is not null) desc, b.up_count desc, (b.up_count - b.down_count) desc, b.created_at desc, b.id desc
--            limit 1
--         ) t on true
--     )
--     select jsonb_build_object(
--       'total', (select count(*) from hit),
--       'page', pg, 'size', sz,
--       'items', coalesce((
--         select jsonb_agg(jsonb_build_object(
--                  'id', r.id, 'counter_champion', r.counter_champion, 'rank', r.rank,
--                  'summary', coalesce(nullif(r.top_summary, ''), nullif(r.doc_summary, ''), ''),
--                  'top_build_id', r.top_id, 'top_influencer', r.top_inf is not null)
--                order by r.rank)
--           from lst r
--       ), '[]'::jsonb))
--   );
-- end;
-- $function$;
-- CREATE OR REPLACE FUNCTION public.my_champion_builds(p_champion text DEFAULT NULL::text, p_page integer DEFAULT 1)
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- declare
--   me uuid := (select auth.uid());
--   pg integer := greatest(coalesce(p_page, 1), 1);
--   sz constant integer := 20;
-- begin
--   if me is null then
--     raise exception '로그인해 주세요.' using errcode = '42501';
--   end if;
--   return (
--     with mine as (
--       select u.champion from public.user_champions u
--        where u.user_id = me and (p_champion is null or u.champion = p_champion)
--     ), pub as (
--       select b.id, b.name, b.seq, b.max_skill, b.up_count, b.created_at, b.author_id,
--              c.target_champion, c.counter_champion, a.id as a_id, a.influencer, a.nickname, a.photo_path,
--              exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id) as is_blocked
--         from public.builds b
--         join public.counters c on c.id = b.counter_id
--         left join public.profiles a on a.id = b.author_id
--        where b.status = 'approved' and c.status = 'approved'
--          and c.counter_champion in (select champion from mine)
--     ), shown as (
--       select * from pub where not is_blocked
--     ), pagex as (
--       select * from shown
--        order by (influencer is not null) desc, up_count desc, created_at desc, id desc
--        limit sz offset (pg - 1) * sz
--     )
--     select jsonb_build_object(
--       'total', (select count(*) from shown),
--       'blocked', (select count(*) from pub where is_blocked),
--       'page', pg, 'size', sz,
--       'items', coalesce((
--         select jsonb_agg(jsonb_build_object(
--                  'id', x.id, 'name', x.name, 'seq', x.seq, 'max_skill', x.max_skill, 'up', x.up_count, 'created_at', x.created_at,
--                  'author_id', x.author_id,
--                  'author', case when x.a_id is null then null
--                                 else jsonb_build_object('influencer', x.influencer, 'nickname', x.nickname, 'photo_path', x.photo_path) end,
--                  'target', x.target_champion, 'mine', x.counter_champion)
--                order by (x.influencer is not null) desc, x.up_count desc, x.created_at desc, x.id desc)
--           from pagex x
--       ), '[]'::jsonb))
--   );
-- end;
-- $function$;
-- CREATE OR REPLACE FUNCTION public.my_saved_builds()
--  RETURNS jsonb
--  LANGUAGE plpgsql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- declare
--   me uuid := (select auth.uid());
--   all_n integer;
--   shown jsonb;
-- begin
--   if me is null then
--     raise exception '로그인이 필요합니다.' using errcode = '42501';
--   end if;
--   select count(*) into all_n from public.build_bookmarks where user_id = me;
--   select coalesce(jsonb_agg(jsonb_build_object(
--            'id', b.id, 'name', b.name, 'seq', b.seq, 'max_skill', b.max_skill, 'up', b.up_count, 'created_at', b.created_at,
--            'author_id', b.author_id, 'influencer', a.influencer,
--            'target', c.target_champion, 'mine', c.counter_champion, 'saved_at', k.created_at)
--          order by k.created_at desc, b.id desc), '[]'::jsonb)
--     into shown
--     from public.build_bookmarks k
--     join public.builds b on b.id = k.build_id
--     join public.counters c on c.id = b.counter_id
--     left join public.profiles a on a.id = b.author_id
--    where k.user_id = me and b.status = 'approved' and c.status = 'approved';
--   return jsonb_build_object('total', all_n, 'hidden', all_n - jsonb_array_length(shown),
--                             'limit', public.save_build_limit(), 'items', shown);
-- end;
-- $function$;
-- CREATE OR REPLACE FUNCTION public.follow_build_card(p_build bigint)
--  RETURNS jsonb
--  LANGUAGE sql
--  STABLE SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
--   select jsonb_build_object(
--     'id', b.id, 'counter_id', b.counter_id, 'seq', b.seq, 'name', b.name, 'patch', b.patch, 'summary', b.summary,
--     'target_champion', c.target_champion, 'counter_champion', c.counter_champion,
--     'runes', b.runes, 'summoner_spells', to_jsonb(b.summoner_spells), 'core_items', to_jsonb(b.core_items), 'max_skill', b.max_skill,
--     'up_count', b.up_count, 'down_count', b.down_count,
--     'created_at', b.created_at, 'updated_at', coalesce(b.updated_at, b.created_at),
--     'editor_count', (select count(*) from public.build_editors e where e.build_id = b.id and e.user_id is distinct from b.author_id),
--     'author', (select jsonb_build_object('id', p.id, 'nickname', p.nickname, 'influencer', p.influencer)
--                  from public.profiles p where p.id = b.author_id),
--     'link', (select public.ext_link_json(l.id) from public.ext_links l where l.build_id = b.id and public.ext_link_visible(l.id)))
--     from public.builds b join public.counters c on c.id = b.counter_id
--    where b.id = p_build;
-- $function$;
-- CREATE OR REPLACE FUNCTION public.build_votes_notify()
--  RETURNS trigger
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- begin
--   -- 추천(1)이 새로 생겼을 때만 (비추천 → 추천으로 바꿈 포함). 비추천·취소·탈퇴로 user_id만 비워짐은 알리지 않는다
--   if new.value <> 1 or new.user_id is null or (tg_op = 'UPDATE' and old.value = 1) then
--     return null;
--   end if;
--   begin
--     perform public.notify_reaction((select author_id from public.builds where id = new.build_id), new.user_id, 'build_voted', null, new.build_id);
--   exception when others then
--     raise warning '추천 알림을 만들지 못했습니다: %', sqlerrm;
--   end;
--   return null;
-- end;
-- $function$;
-- CREATE OR REPLACE FUNCTION public.stamp_first_up()
--  RETURNS trigger
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- begin
--   new.first_up := new.new_value = 1 and new.voter_id is not null and not exists (
--     select 1 from public.build_vote_log l where l.build_id = new.build_id and l.voter_id = new.voter_id and l.first_up
--   );
--   return new;
-- end;
-- $function$;
-- CREATE OR REPLACE FUNCTION public.sync_rewards(p_user uuid, p_quiet boolean DEFAULT false)
--  RETURNS void
--  LANGUAGE plpgsql
--  SECURITY DEFINER
--  SET search_path TO ''
-- AS $function$
-- declare
--   prof public.profiles%rowtype;
--   r record;
--   total integer;
--   lv integer;
--   counter_cnt integer;
--   contrib_cnt integer;
--   offmeta_cnt integer;
--   board_cnt integer;
--   ups integer;
--   want text[];
--   t text;
-- begin
--   if p_user is null then
--     return;
--   end if;
--   select * into prof from public.profiles where id = p_user for update;
--   if not found or prof.role = 'admin' then
--     return;  -- 탈퇴했거나 운영자 (항상 Lv.0, 경험치·칭호 없음)
--   end if;
--
--   -- 경험치: 키마다 (받아야 할 양 − 이미 받은 양)만 기록
--   for r in
--     with should as (select * from public.xp_should_have(p_user)),
--     got as (
--       select e.source_key, sum(e.amount)::integer as amount, max(e.type) as kind, max(e.ref_id) as ref_id,
--              max(e.target_champion) as target_champion, max(e.counter_champion) as counter_champion
--       from public.xp_events e where e.user_id = p_user and e.source_key is not null group by e.source_key
--     )
--     select coalesce(w.source_key, h.source_key) as source_key, coalesce(w.kind, h.kind) as kind,
--            coalesce(w.ref_id, h.ref_id) as ref_id, coalesce(w.amount, 0) as want, coalesce(h.amount, 0) as have,
--            h.source_key is not null as seen, w.at,
--            coalesce(w.target_champion, h.target_champion) as target_champion,
--            coalesce(w.counter_champion, h.counter_champion) as counter_champion
--     from should w full join got h on h.source_key = w.source_key
--     where coalesce(w.amount, 0) <> coalesce(h.amount, 0)
--     order by coalesce(w.at, now())
--   loop
--     insert into public.xp_events
--       (user_id, type, amount, ref_id, source_key, change, reason, target_champion, counter_champion, created_at)
--     values (
--       p_user, r.kind, r.want - r.have, r.ref_id, r.source_key,
--       case when r.want = 0 then 'revoke' when r.have = 0 then 'grant' else 'adjust' end,
--       public.xp_reason(r.kind, r.ref_id, r.want, r.have, r.seen),
--       r.target_champion, r.counter_champion,
--       case when p_quiet and r.have = 0 and r.at is not null then r.at else now() end
--     );
--   end loop;
--
--   select greatest(coalesce(sum(amount), 0), 0) into total from public.xp_events where user_id = p_user;
--   lv := public.level_for(total);
--   if prof.xp is distinct from total or prof.level is distinct from lv then
--     update public.profiles set xp = total, level = lv where id = p_user;
--     if not p_quiet and lv > prof.level then
--       insert into public.notifications (user_id, kind, message) values (p_user, 'level_up', format('레벨이 올랐습니다: Lv.%s', lv));
--     elsif not p_quiet and lv < prof.level then
--       insert into public.notifications (user_id, kind, message)
--       values (p_user, 'level_down', format('승인 취소·삭제로 경험치가 줄어 레벨이 내려갔습니다: Lv.%s', lv));
--     end if;
--   end if;
--
--   -- 칭호: 지금 유효한 기여만 센다 (경험치와 같은 기준, 새 상대법의 첫 빌드는 상대법과 함께 1개)
--   with contrib as (
--     select p.type as kind, p.offmeta
--     from public.edit_proposals p join public.counters c on c.id = p.counter_id
--     where p.proposer_id = p_user and p.status = 'approved' and (p.type = 'doc_edit' or c.status = 'approved')
--     union all
--     select 'build', b.offmeta
--     from public.builds b join public.counters c on c.id = b.counter_id
--     where b.author_id = p_user and b.status = 'approved' and b.proposal_id is null and b.id is distinct from c.first_build_id
--     union all
--     -- 038: 위키로 등록한 상대법 (비주류 여부는 첫 빌드가 공개될 때 고정한 값)
--     select 'new_matchup', coalesce(fb.offmeta, false)
--     from public.counters c left join public.builds fb on fb.id = c.first_build_id
--     where c.proposed_by = p_user and c.wiki and c.status = 'approved'
--   )
--   select count(*) filter (where kind in ('new_counter', 'doc_edit', 'new_matchup', 'build')), count(*), count(*) filter (where offmeta)
--     into counter_cnt, contrib_cnt, offmeta_cnt
--   from contrib;
--   board_cnt := case when public.has_visible_writing(p_user) then 1 else 0 end;
--   -- 장군: 공개 중인 내 빌드(상대법도 공개)의 지금 추천 수 합계
--   select coalesce(sum(b.up_count), 0) into ups
--   from public.builds b join public.counters c on c.id = b.counter_id
--   where b.author_id = p_user and b.status = 'approved' and c.status = 'approved';
--
--   want := array_remove(array[
--     case when contrib_cnt + board_cnt >= public.xp_rule('title_top_addict') then 'top_addict' end,
--     case when counter_cnt >= public.xp_rule('title_tool_hater') then 'tool_hater' end,
--     case when counter_cnt >= public.xp_rule('title_solid_heavy') then 'solid_heavy' end,
--     case when counter_cnt >= public.xp_rule('title_butcher_owner') then 'butcher_owner' end,
--     case when ups >= public.xp_rule('title_general') then 'general' end,
--     case when offmeta_cnt >= public.xp_rule('title_offmeta') then 'offmeta' end
--   ], null);
--
--   for t in select ut.title_key from public.user_titles ut join public.title_catalog c on c.key = ut.title_key where ut.user_id = p_user and c.kind = 'activity' and not c.permanent and not (ut.title_key = any (want)) loop  -- 053: 활동 칭호만 회수, 076: 유지 칭호 제외
--     delete from public.user_titles where user_id = p_user and title_key = t;  -- 대표 칭호였으면 FK가 비운다
--     if not p_quiet then
--       insert into public.notifications (user_id, kind, message)
--       values (p_user, 'title_revoked', format('칭호 ''%s''%s 회수됐습니다. (승인 취소·삭제 등으로 조건이 깨졌습니다)', public.title_name(t), public.title_josa(public.title_name(t), '이', '가')));
--     end if;
--   end loop;
--   foreach t in array want loop
--     if not exists (select 1 from public.user_titles where user_id = p_user and title_key = t) then
--       insert into public.user_titles (user_id, title_key) values (p_user, t);
--       if not p_quiet then
--         insert into public.notifications (user_id, kind, message)
--         values (p_user, 'title_earned', format('칭호 ''%s''%s 얻었습니다. [마이페이지]에서 대표 칭호로 고를 수 있습니다.', public.title_name(t), public.title_josa(public.title_name(t), '을', '를')));
--       end if;
--     end if;
--   end loop;
-- end;
-- $function$;
-- -- 칭호 「장군」: 090이 기준 변경으로 회수한 사람에게 되돌려 준다(090 실행 때 적어 둔 표에서). 회수 알림도 지운다.
-- insert into public.user_titles (user_id, title_key, earned_at)
-- select k.user_id, 'general', k.earned_at from public.general_title_backup_090 k
--  where exists (select 1 from public.profiles p where p.id = k.user_id)
-- on conflict do nothing;
-- update public.profiles p set main_title = 'general'
--   from public.general_title_backup_090 k where k.user_id = p.id and k.was_main and p.main_title is null;
-- delete from public.notifications where kind = 'title_revoked' and message like '%기준이 바뀌어 회수됐습니다.%';
-- update public.title_catalog set how_to = '공개 중인 내 빌드들의 추천 합계 {n}' where key = 'general';
-- update public.xp_rules set note = '장군: 공개 중인 내 빌드들의 추천 합계' where key = 'title_general';
-- delete from public.xp_rules where key = 'title_general_avg';
-- drop table if exists public.general_title_backup_090;
-- drop function if exists public.rate_build(bigint, integer);
-- drop table if exists public.build_ratings;
-- drop function if exists public.apply_build_rating();
-- drop function if exists public.rewards_on_rating();
-- alter table public.builds drop column if exists trust_rank, drop column if exists trust_score,
--   drop column if exists trust_sum, drop column if exists trust_count;
-- commit;
-- =====================================================================

-- ---------- 0. 실행 전 확인 ----------
do $$
declare
  r record;
begin
  if to_regclass('public.build_ratings') is not null or to_regclass('public.general_title_backup_090') is not null
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'builds' and column_name = 'trust_score') then
    raise exception '090이 이미 실행됐습니다. 다시 실행하지 않습니다.';
  end if;
  if to_regprocedure('public.notify_reaction(uuid, uuid, text, bigint, bigint)') is null then
    raise exception '089(추천 알림)가 아직 실행되지 않았습니다. 089를 먼저 실행해 주세요.';
  end if;
  if not exists (select 1 from public.title_catalog where key = 'general') or not exists (select 1 from public.xp_rules where key = 'title_general') then
    raise exception '칭호 「장군」(title_catalog general · xp_rules title_general)이 없습니다. 실행을 멈춥니다.';
  end if;
  for r in
    select f.sig, f.old_md5, md5(replace(p.prosrc, E'\r', '')) as now_md5
      from (values
        ('public.all_builds_page(text, integer, integer)', 'adb28a1d57a63bca215aecdec279600d'),
        ('public.champion_counters_page(text, text[], integer, integer)', 'f91996c05f3b5d36cff60ded798890e5'),
        ('public.my_champion_builds(text, integer)', '374c81af8b230a0be3d2befdd520eae4'),
        ('public.my_saved_builds()', '51f0fd1eeeaf4473d1b650777a590148'),
        ('public.follow_build_card(bigint)', '0207f059b6f9f5c41cd1a51107ac8eaa'),
        ('public.build_votes_notify()', '064884d2df226128f5b3b2d1d1a7035f'),
        ('public.stamp_first_up()', '4af376958b760029c05e950d1f0fe048'),
        ('public.sync_rewards(uuid, boolean)', 'd31e09d02d8344c09ec4adc3a2a00992')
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

-- ---------- 2. 평가 표 + 집계·칭호 트리거 ----------
create table public.build_ratings (
  id bigint generated always as identity primary key,
  build_id bigint not null references public.builds (id) on delete cascade,
  user_id uuid references public.profiles (id) on delete set null, -- 탈퇴: 비워지고 점수는 남는다(추천과 같음)
  score smallint not null check (score between 0 and 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint build_ratings_once unique (build_id, user_id)
);
comment on table public.build_ratings is '090 빌드 신뢰도 평가 (한 사람 한 빌드 한 점수 0~100, 취소 없음). 쓰기는 rate_build로만';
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

-- 칭호: 평가가 바뀌면 그 빌드 작성자의 칭호(장군)를 다시 계산 (추천 때의 rewards_on_vote와 같은 방식, 트랜잭션 끝에)
create function public.rewards_on_rating() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.sync_rewards((select b.author_id from public.builds b
                                where b.id = case when tg_op = 'DELETE' then old.build_id else new.build_id end));
  return null;
end;
$$;
revoke all on function public.rewards_on_rating() from public, anon, authenticated;
create constraint trigger build_ratings_rewards after insert or update of score or delete on public.build_ratings
  deferrable initially deferred for each row execute function public.rewards_on_rating();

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

-- ---------- 4. 순서·칸·칭호·옛 추천 부작용 (기존 함수 8개, 바꾼 줄에 「090」 주석) ----------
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

CREATE OR REPLACE FUNCTION public.champion_counters_page(p_champion text, p_counters text[] DEFAULT NULL::text[], p_page integer DEFAULT 1, p_size integer DEFAULT 20)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
          -- 맨 앞 빌드 (090): 신뢰도 정렬 점수 높은 순 → 평가 없는 빌드는 뒤 → 최신 → id (차단한 사람 빌드 제외, 장인 먼저 없음)
          select b.id, b.summary, a.influencer
            from public.builds b
            left join public.profiles a on a.id = b.author_id
           where b.counter_id = x.id and b.status = 'approved'
             and not exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id)
           order by b.trust_rank desc nulls last, b.created_at desc, b.id desc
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
$function$;

CREATE OR REPLACE FUNCTION public.my_champion_builds(p_champion text DEFAULT NULL::text, p_page integer DEFAULT 1)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  pg integer := greatest(coalesce(p_page, 1), 1);
  sz constant integer := 20;
begin
  if me is null then
    raise exception '로그인해 주세요.' using errcode = '42501';
  end if;
  return (
    with mine as (
      select u.champion from public.user_champions u
       where u.user_id = me and (p_champion is null or u.champion = p_champion)
    ), pub as (
      select b.id, b.name, b.seq, b.max_skill, b.up_count, b.trust_score, b.trust_rank, b.created_at, b.author_id,
             c.target_champion, c.counter_champion, a.id as a_id, a.influencer, a.nickname, a.photo_path,
             exists (select 1 from public.user_blocks k where k.blocker_id = me and k.blocked_id = b.author_id) as is_blocked
        from public.builds b
        join public.counters c on c.id = b.counter_id
        left join public.profiles a on a.id = b.author_id
       where b.status = 'approved' and c.status = 'approved'
         and c.counter_champion in (select champion from mine)
    ), shown as (
      select * from pub where not is_blocked
    ), pagex as (
      select * from shown
       order by trust_rank desc nulls last, created_at desc, id desc -- 090 신뢰도순 (장인 먼저 없음)
       limit sz offset (pg - 1) * sz
    )
    select jsonb_build_object(
      'total', (select count(*) from shown),
      'blocked', (select count(*) from pub where is_blocked),
      'page', pg, 'size', sz,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', x.id, 'name', x.name, 'seq', x.seq, 'max_skill', x.max_skill, 'up', x.up_count, 'trust', x.trust_score, 'created_at', x.created_at,
                 'author_id', x.author_id,
                 'author', case when x.a_id is null then null
                                else jsonb_build_object('influencer', x.influencer, 'nickname', x.nickname, 'photo_path', x.photo_path) end,
                 'target', x.target_champion, 'mine', x.counter_champion)
               order by x.trust_rank desc nulls last, x.created_at desc, x.id desc)
          from pagex x
      ), '[]'::jsonb))
  );
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_saved_builds()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  me uuid := (select auth.uid());
  all_n integer;
  shown jsonb;
begin
  if me is null then
    raise exception '로그인이 필요합니다.' using errcode = '42501';
  end if;
  select count(*) into all_n from public.build_bookmarks where user_id = me;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', b.id, 'name', b.name, 'seq', b.seq, 'max_skill', b.max_skill, 'up', b.up_count, 'trust', b.trust_score, 'created_at', b.created_at,
           'author_id', b.author_id, 'influencer', a.influencer,
           'target', c.target_champion, 'mine', c.counter_champion, 'saved_at', k.created_at)
         order by k.created_at desc, b.id desc), '[]'::jsonb)
    into shown
    from public.build_bookmarks k
    join public.builds b on b.id = k.build_id
    join public.counters c on c.id = b.counter_id
    left join public.profiles a on a.id = b.author_id
   where k.user_id = me and b.status = 'approved' and c.status = 'approved';
  return jsonb_build_object('total', all_n, 'hidden', all_n - jsonb_array_length(shown),
                            'limit', public.save_build_limit(), 'items', shown);
end;
$function$;

CREATE OR REPLACE FUNCTION public.follow_build_card(p_build bigint)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select jsonb_build_object(
    'id', b.id, 'counter_id', b.counter_id, 'seq', b.seq, 'name', b.name, 'patch', b.patch, 'summary', b.summary,
    'target_champion', c.target_champion, 'counter_champion', c.counter_champion,
    'runes', b.runes, 'summoner_spells', to_jsonb(b.summoner_spells), 'core_items', to_jsonb(b.core_items), 'max_skill', b.max_skill,
    'up_count', b.up_count, 'down_count', b.down_count, 'trust', b.trust_score, 'trust_rank', b.trust_rank,
    'created_at', b.created_at, 'updated_at', coalesce(b.updated_at, b.created_at),
    'editor_count', (select count(*) from public.build_editors e where e.build_id = b.id and e.user_id is distinct from b.author_id),
    'author', (select jsonb_build_object('id', p.id, 'nickname', p.nickname, 'influencer', p.influencer)
                 from public.profiles p where p.id = b.author_id),
    'link', (select public.ext_link_json(l.id) from public.ext_links l where l.build_id = b.id and public.ext_link_visible(l.id)))
    from public.builds b join public.counters c on c.id = b.counter_id
   where b.id = p_build;
$function$;

CREATE OR REPLACE FUNCTION public.build_votes_notify()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- 090: 추천은 화면에서 사라졌다(옛 앱 1.5.x만 누를 수 있음) → 추천 알림은 더 만들지 않는다. 트리거·아래 본문은 그대로 둔다.
  if true then
    return null;
  end if;
  -- 추천(1)이 새로 생겼을 때만 (비추천 → 추천으로 바꿈 포함). 비추천·취소·탈퇴로 user_id만 비워짐은 알리지 않는다
  if new.value <> 1 or new.user_id is null or (tg_op = 'UPDATE' and old.value = 1) then
    return null;
  end if;
  begin
    perform public.notify_reaction((select author_id from public.builds where id = new.build_id), new.user_id, 'build_voted', null, new.build_id);
  exception when others then
    raise warning '추천 알림을 만들지 못했습니다: %', sqlerrm;
  end;
  return null;
end;
$function$;

CREATE OR REPLACE FUNCTION public.stamp_first_up()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  -- 090: 추천 경험치는 090 전에 누른 추천까지만. 새 기록은 「처음 추천」으로 표시하지 않는다 → 경험치 계산(xp_should_have)에 안 들어감.
  --   이미 표시된 예전 기록은 그대로라 이미 받은 경험치는 줄지 않는다.
  if true then
    new.first_up := false;
    return new;
  end if;
  new.first_up := new.new_value = 1 and new.voter_id is not null and not exists (
    select 1 from public.build_vote_log l where l.build_id = new.build_id and l.voter_id = new.voter_id and l.first_up
  );
  return new;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sync_rewards(p_user uuid, p_quiet boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  prof public.profiles%rowtype;
  r record;
  total integer;
  lv integer;
  counter_cnt integer;
  contrib_cnt integer;
  offmeta_cnt integer;
  board_cnt integer;
  raters integer;   -- 090 장군: 내 공개 빌드에 평가한 사람 수 (같은 사람은 1명)
  rate_avg numeric; -- 090 장군: 그 평가들의 평균 점수
  want text[];
  t text;
begin
  if p_user is null then
    return;
  end if;
  select * into prof from public.profiles where id = p_user for update;
  if not found or prof.role = 'admin' then
    return;  -- 탈퇴했거나 운영자 (항상 Lv.0, 경험치·칭호 없음)
  end if;

  -- 경험치: 키마다 (받아야 할 양 − 이미 받은 양)만 기록
  for r in
    with should as (select * from public.xp_should_have(p_user)),
    got as (
      select e.source_key, sum(e.amount)::integer as amount, max(e.type) as kind, max(e.ref_id) as ref_id,
             max(e.target_champion) as target_champion, max(e.counter_champion) as counter_champion
      from public.xp_events e where e.user_id = p_user and e.source_key is not null group by e.source_key
    )
    select coalesce(w.source_key, h.source_key) as source_key, coalesce(w.kind, h.kind) as kind,
           coalesce(w.ref_id, h.ref_id) as ref_id, coalesce(w.amount, 0) as want, coalesce(h.amount, 0) as have,
           h.source_key is not null as seen, w.at,
           coalesce(w.target_champion, h.target_champion) as target_champion,
           coalesce(w.counter_champion, h.counter_champion) as counter_champion
    from should w full join got h on h.source_key = w.source_key
    where coalesce(w.amount, 0) <> coalesce(h.amount, 0)
    order by coalesce(w.at, now())
  loop
    insert into public.xp_events
      (user_id, type, amount, ref_id, source_key, change, reason, target_champion, counter_champion, created_at)
    values (
      p_user, r.kind, r.want - r.have, r.ref_id, r.source_key,
      case when r.want = 0 then 'revoke' when r.have = 0 then 'grant' else 'adjust' end,
      public.xp_reason(r.kind, r.ref_id, r.want, r.have, r.seen),
      r.target_champion, r.counter_champion,
      case when p_quiet and r.have = 0 and r.at is not null then r.at else now() end
    );
  end loop;

  select greatest(coalesce(sum(amount), 0), 0) into total from public.xp_events where user_id = p_user;
  lv := public.level_for(total);
  if prof.xp is distinct from total or prof.level is distinct from lv then
    update public.profiles set xp = total, level = lv where id = p_user;
    if not p_quiet and lv > prof.level then
      insert into public.notifications (user_id, kind, message) values (p_user, 'level_up', format('레벨이 올랐습니다: Lv.%s', lv));
    elsif not p_quiet and lv < prof.level then
      insert into public.notifications (user_id, kind, message)
      values (p_user, 'level_down', format('승인 취소·삭제로 경험치가 줄어 레벨이 내려갔습니다: Lv.%s', lv));
    end if;
  end if;

  -- 칭호: 지금 유효한 기여만 센다 (경험치와 같은 기준, 새 상대법의 첫 빌드는 상대법과 함께 1개)
  with contrib as (
    select p.type as kind, p.offmeta
    from public.edit_proposals p join public.counters c on c.id = p.counter_id
    where p.proposer_id = p_user and p.status = 'approved' and (p.type = 'doc_edit' or c.status = 'approved')
    union all
    select 'build', b.offmeta
    from public.builds b join public.counters c on c.id = b.counter_id
    where b.author_id = p_user and b.status = 'approved' and b.proposal_id is null and b.id is distinct from c.first_build_id
    union all
    -- 038: 위키로 등록한 상대법 (비주류 여부는 첫 빌드가 공개될 때 고정한 값)
    select 'new_matchup', coalesce(fb.offmeta, false)
    from public.counters c left join public.builds fb on fb.id = c.first_build_id
    where c.proposed_by = p_user and c.wiki and c.status = 'approved'
  )
  select count(*) filter (where kind in ('new_counter', 'doc_edit', 'new_matchup', 'build')), count(*), count(*) filter (where offmeta)
    into counter_cnt, contrib_cnt, offmeta_cnt
  from contrib;
  board_cnt := case when public.has_visible_writing(p_user) then 1 else 0 end;
  -- 장군 (090): 공개 중인 내 빌드(상대법도 공개)에 평가한 사람 수(같은 사람은 1명, 탈퇴한 사람의 평가는 뺌)가 title_general 이상이고
  --   그 평가들의 평균 점수가 title_general_avg 이상. 빌드 수 조건 없음. 내 빌드는 내가 평가할 수 없다(rate_build). 추천 수는 보지 않는다.
  select count(distinct br.user_id), avg(br.score) into raters, rate_avg
  from public.build_ratings br
  join public.builds b on b.id = br.build_id
  join public.counters c on c.id = b.counter_id
  where b.author_id = p_user and b.status = 'approved' and c.status = 'approved' and br.user_id is not null;

  want := array_remove(array[
    case when contrib_cnt + board_cnt >= public.xp_rule('title_top_addict') then 'top_addict' end,
    case when counter_cnt >= public.xp_rule('title_tool_hater') then 'tool_hater' end,
    case when counter_cnt >= public.xp_rule('title_solid_heavy') then 'solid_heavy' end,
    case when counter_cnt >= public.xp_rule('title_butcher_owner') then 'butcher_owner' end,
    case when raters >= public.xp_rule('title_general') and rate_avg >= public.xp_rule('title_general_avg') then 'general' end,
    case when offmeta_cnt >= public.xp_rule('title_offmeta') then 'offmeta' end
  ], null);

  for t in select ut.title_key from public.user_titles ut join public.title_catalog c on c.key = ut.title_key where ut.user_id = p_user and c.kind = 'activity' and not c.permanent and not (ut.title_key = any (want)) loop  -- 053: 활동 칭호만 회수, 076: 유지 칭호 제외
    delete from public.user_titles where user_id = p_user and title_key = t;  -- 대표 칭호였으면 FK가 비운다
    if not p_quiet then
      insert into public.notifications (user_id, kind, message)
      values (p_user, 'title_revoked', format('칭호 ''%s''%s 회수됐습니다. (승인 취소·삭제 등으로 조건이 깨졌습니다)', public.title_name(t), public.title_josa(public.title_name(t), '이', '가')));
    end if;
  end loop;
  foreach t in array want loop
    if not exists (select 1 from public.user_titles where user_id = p_user and title_key = t) then
      insert into public.user_titles (user_id, title_key) values (p_user, t);
      if not p_quiet then
        insert into public.notifications (user_id, kind, message)
        values (p_user, 'title_earned', format('칭호 ''%s''%s 얻었습니다. [마이페이지]에서 대표 칭호로 고를 수 있습니다.', public.title_name(t), public.title_josa(public.title_name(t), '을', '를')));
      end if;
    end if;
  end loop;
end;
$function$;
-- ---------- 5. 칭호 「장군」 규칙·설명 ----------
update public.xp_rules set note = '장군: 공개 중인 내 빌드에 평가한 사람 수 (같은 사람은 1명, 090)' where key = 'title_general';
insert into public.xp_rules (key, value, note) values ('title_general_avg', 70, '장군: 그 평가들의 평균 점수 이상 (090, 바꾸면 title_catalog general 설명의 70도 고칠 것)');
update public.title_catalog set how_to = '평균 신뢰도 70 이상, 평가 {n}명 이상' where key = 'general';

-- ---------- 6. 지금 「장군」을 가진 사람: 새 기준으로 다시 계산 (조용히 + 안내 알림 한 줄) ----------
create table public.general_title_backup_090 (
  user_id uuid primary key,
  earned_at timestamptz,
  was_main boolean not null
);
comment on table public.general_title_backup_090 is '090이 기준 변경으로 다시 계산하기 전 「장군」 보유자 (되돌리기용). 아무도 읽지 못함';
alter table public.general_title_backup_090 enable row level security;
revoke all on public.general_title_backup_090 from anon, authenticated;
insert into public.general_title_backup_090 (user_id, earned_at, was_main)
select ut.user_id, ut.earned_at, coalesce(p.main_title = 'general', false)
  from public.user_titles ut join public.profiles p on p.id = ut.user_id
 where ut.title_key = 'general';
do $$
declare
  u uuid;
begin
  for u in select user_id from public.general_title_backup_090 order by user_id loop
    perform public.sync_rewards(u, true);  -- 조용히(획득·회수 알림 없이) 다시 계산
    if not exists (select 1 from public.user_titles where user_id = u and title_key = 'general') then
      insert into public.notifications (user_id, kind, message)
      values (u, 'title_revoked', format('칭호 ''장군''의 기준이 바뀌어 회수됐습니다. 새 기준: 평균 신뢰도 %s 이상, 평가 %s명 이상',
                                         public.xp_rule('title_general_avg'), public.xp_rule('title_general')));
    end if;
  end loop;
end $$;
