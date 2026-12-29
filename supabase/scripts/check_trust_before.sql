-- =====================================================================
-- 090(빌드 신뢰도 평가) 실행 "전" 확인 조회 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다.
--   - 1번 「8 / 8」, 2번 「1」, 3번 「0」, 4번 「107 / 32 / 75 · 75」이면 실행해도 된다.
--     1번이 8보다 작으면 운영 DB의 함수 본문이 저장소(089까지)와 다르다 → 090은 실행 전 확인에서 멈춘다. 실행하지 말고 알려 주기.
--   - 5번·6번은 적어 둔다(090 뒤 after 스크립트와 비교).
--     6번 = 지금 칭호 「장군」을 가진 사람 수: 090이 새 기준(평가 100명 + 평균 70)으로 다시 계산해 모두 회수하고 알림 한 줄을 보낸다.
--   - 이메일·닉네임·내용은 출력하지 않는다(개수·지문만).
-- =====================================================================
with
fp(sig, old_md5) as (values
  ('all_builds_page(text, integer, integer)', 'adb28a1d57a63bca215aecdec279600d'),
  ('champion_counters_page(text, text[], integer, integer)', 'f91996c05f3b5d36cff60ded798890e5'),
  ('my_champion_builds(text, integer)', '374c81af8b230a0be3d2befdd520eae4'),
  ('my_saved_builds()', '51f0fd1eeeaf4473d1b650777a590148'),
  ('follow_build_card(bigint)', '0207f059b6f9f5c41cd1a51107ac8eaa'),
  ('build_votes_notify()', '064884d2df226128f5b3b2d1d1a7035f'),
  ('stamp_first_up()', '4af376958b760029c05e950d1f0fe048'),
  ('sync_rewards(uuid, boolean)', 'd31e09d02d8344c09ec4adc3a2a00992')
),
uf as (
  select p.oid, p.provolatile, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.prosrc
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
     and (has_function_privilege('authenticated', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
),
wf as (select * from uf where provolatile = 'v')
select ord as "순서", what as "항목", now_value as "지금 값", ok_value as "정상 값", memo as "메모"
from (
  select 1 as ord, '바꿀 함수 8개: 089 본문(저장소)과 같은 수 / 있는 수' as what,
    ((select count(*) from fp join pg_proc p on p.oid = to_regprocedure('public.' || fp.sig) where md5(replace(p.prosrc, E'\r', '')) = fp.old_md5)
      || ' / ' || (select count(*) from fp where to_regprocedure('public.' || fp.sig) is not null)) as now_value,
    '8 / 8' as ok_value, '8보다 작으면 실행하지 말고 알려 주기 (090이 멈춘다)' as memo
  union all select 2, '089가 실행됨 (notify_reaction 있음)',
    (to_regprocedure('public.notify_reaction(uuid, uuid, text, bigint, bigint)') is not null)::int::text, '1', '0이면 089를 먼저'
  union all select 3, '090이 만드는 것이 이미 있는 수 (표·함수·builds 칸)',
    ((to_regclass('public.build_ratings') is not null)::int + (to_regprocedure('public.rate_build(bigint, integer)') is not null)::int
     + (to_regprocedure('public.apply_build_rating()') is not null)::int + (to_regprocedure('public.rewards_on_rating()') is not null)::int
     + (to_regclass('public.general_title_backup_090') is not null)::int + (select count(*) from public.xp_rules where key = 'title_general_avg')
     + (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'builds'
         and column_name in ('trust_count', 'trust_sum', 'trust_score', 'trust_rank')))::text,
    '0', '1 이상이면 이미 실행함'
  union all select 4, '쓰기 함수 수 (전체 / 첫 줄 검사 / 허용 목록) · 읽기 함수 수',
    (select count(*) from uf where provolatile = 'v') || ' / '
      || (select count(*) from wf where wf.prosrc ~ '^\s*declare\s*\n\s*_can_write constant boolean := public\.assert_can_write\(\);'
                                     or wf.prosrc ~ '^\s*begin\s*\n\s*perform public\.assert_can_write\(\);')
      || ' / ' || (select count(*) from wf where exists (select 1 from public.restriction_exemptions e where e.kind = 'function' and e.name = wf.sig))
      || ' · ' || (select count(*) from uf where provolatile in ('s', 'i')),
    '107 / 32 / 75 · 75', '090 뒤에는 108 / 33 / 75 · 75'
  union all select 5, '적어 둘 값: 공개 빌드 · 추천 합(up_count) · 비추천 합(down_count) · build_votes 줄',
    (select count(*) from public.builds b join public.counters c on c.id = b.counter_id where b.status = 'approved' and c.status = 'approved') || ' · '
      || (select coalesce(sum(up_count), 0) from public.builds) || ' · ' || (select coalesce(sum(down_count), 0) from public.builds) || ' · '
      || (select count(*) from public.build_votes),
    '(이 값을 적어 둠)', '090은 추천 데이터를 바꾸지 않는다 (after 7번과 같아야 함. 그 사이 새 추천이 생기면 늘 수 있음)'
  union all select 6, '적어 둘 값: 칭호 「장군」을 가진 사람 · 그중 대표 칭호로 단 사람',
    (select count(*) from public.user_titles where title_key = 'general') || ' · '
      || (select count(*) from public.profiles where main_title = 'general'),
    '(이 값을 적어 둠)', '090이 새 기준으로 다시 계산 → 모두 회수(대표 칭호도 비워짐) + 알림 한 줄. 되돌리기로 돌려줄 수 있음'
) x
order by ord;
