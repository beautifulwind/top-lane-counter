-- =====================================================================
-- 일반 사용자(비로그인·로그인)가 부를 수 있는 읽기 함수 목록 - 운영 DB와 코드(마이그레이션 001~082) 비교 (읽기만 - 아무것도 바꾸지 않는다).
-- SQL Editor에 통째로 붙여넣어 실행하면 표 하나가 나온다. 결과 표를 그대로 보여 주면 된다.
--
-- 세는 기준은 check_champion_counters_page_before.sql 3번·after.sql 4번과 같다:
--   public 스키마의 일반 함수(prokind 'f'), 트리거 함수 제외, stable 또는 immutable,
--   anon 또는 authenticated가 실행할 수 있음.
-- 코드 기준은 schema.sql + 마이그레이션 001~082를 차례로 실행한 로컬 DB에서 같은 기준으로 뽑은 70개다(081까지는 69개).
--
-- 표 읽는 법:
--   0번 줄: 요약 - 운영에서 센 수 / 코드 기준 수 / 코드에만 있는 수 / 운영에만 있는 수.
--   1번 묶음 「코드에만」: 코드에서는 세는데 운영에서는 안 세는 함수. 「운영 상태」 칸이 이유다
--     (없음 = 함수가 없음(적용 누락) / 있음 · volatile 등 = 있지만 휘발성·권한이 달라 안 셈 / 인자 다름 = 같은 이름이 다른 인자로 있음).
--   2번 묶음 「운영에만」: 운영에서는 세는데 코드에는 없는 함수(SQL Editor에서 직접 만든 것 등).
--   3번 묶음 「진단」: 어긋날 가능성이 높은 071·079의 부분별 상태.
--   4번 묶음 「같음」: 나머지 전부(확인용).
-- 이메일·닉네임 같은 데이터는 읽지 않는다(함수 정의 정보만).
-- =====================================================================
with
expected(sig, made_by) as (values
    ('admin_build_revisions(bigint, bigint, integer)', '043'),
    ('admin_deleted_writings(uuid)', '058'),
    ('admin_influencer_applications(text, integer, integer)', '046'),
    ('admin_influencer_list(integer, integer)', '050'),
    ('admin_link_reports(integer, integer)', '047'),
    ('admin_member_detail(uuid, integer)', '042'),
    ('admin_member_info(uuid)', '040 (마지막 정의 058)'),
    ('admin_member_list(text, text, integer, integer)', '042'),
    ('admin_member_restrictions(uuid)', '068'),
    ('admin_member_stats()', '036'),
    ('admin_member_warnings(uuid)', '069'),
    ('admin_new_members(integer, integer, integer)', '046'),
    ('admin_pending_counts()', '033 (마지막 정의 046)'),
    ('admin_profile_photo_reports(integer, integer)', '062'),
    ('admin_search_members(text)', '036'),
    ('approval_on()', '038'),
    ('board_page(text, integer, integer)', '015 (마지막 정의 051)'),
    ('build_contributors(bigint)', '038'),
    ('build_difficulties(bigint[])', '071'),
    ('build_editor_counts(bigint)', '046'),
    ('build_links(bigint)', '047'),
    ('can_see_hidden(uuid)', '030'),
    ('can_write()', '068'),
    ('champion_counters_page(text, text[], integer, integer)', '082'),
    ('check_core_items(text[])', '028 (마지막 정의 056)'),
    ('check_start_gold(text[])', '018'),
    ('follow_status(uuid[])', '050'),
    ('followed_builds(integer)', '050'),
    ('has_nickname()', '002'),
    ('hide_counts(uuid[])', '021'),
    ('influencer_builds(text, integer)', '050'),
    ('influencer_directory(text, text, integer, integer)', '070'),
    ('influencer_follower_count(text)', '050'),
    ('influencer_followers(uuid, integer)', '050 (마지막 정의 063)'),
    ('is_admin()', 'schema (마지막 정의 034)'),
    ('is_guest(uuid)', '020'),
    ('is_moderator()', '030'),
    ('is_staff()', '030 (마지막 정의 034)'),
    ('josa(text, text)', '017'),
    ('media_upload_problem()', '023'),
    ('media_usage()', '023'),
    ('media_visible(text)', '023'),
    ('member_page(text, integer)', '075'),
    ('moderatable_author(uuid)', '030'),
    ('my_blocked_ids()', '061'),
    ('my_champion_builds(text, integer)', '080'),
    ('my_champions()', '080'),
    ('my_following(integer)', '050 (마지막 정의 063)'),
    ('my_following_cards(integer)', '079'),
    ('my_influencer_status()', '046 (마지막 정의 064)'),
    ('my_links()', '047'),
    ('my_restriction()', '068'),
    ('my_saved_builds()', '066'),
    ('my_title_book()', '053'),
    ('my_warnings()', '069'),
    ('nickname_key(text)', '046'),
    ('open_reports_for_moderator()', '030 (마지막 정의 058)'),
    ('operator_mode_off()', '034'),
    ('post_live(bigint)', '040'),
    ('profile_photo_deletable(text)', '064'),
    ('profile_photo_reviewable(text)', '064'),
    ('profile_photo_upload_problem()', '062 (마지막 정의 064)'),
    ('profile_photo_visible(text)', '062'),
    ('proposal_reviewers(bigint[])', '031'),
    ('public_profile(text)', '047'),
    ('public_title_info()', '054'),
    ('push_group(text)', '037 (마지막 정의 074)'),
    ('save_build_limit()', '066'),
    ('search_influencers(text, integer)', '050'),
    ('staff_wiki_reports(text, integer, integer)', '043')
),
allp as (
  select p.oid, p.proname, p.proname || '(' || oidvectortypes(p.proargtypes) || ')' as sig, p.provolatile, p.prosecdef,
         has_function_privilege('anon', p.oid, 'execute') as anon_x,
         has_function_privilege('authenticated', p.oid, 'execute') as auth_x
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype
),
counted as (
  select * from allp where provolatile in ('s', 'i') and (anon_x or auth_x)
),
diff as (
  select e.sig, e.made_by, c.sig is not null as in_db from expected e left join counted c on c.sig = e.sig
),
extra as (
  select c.sig from counted c where not exists (select 1 from expected e where e.sig = c.sig)
),
state as (
  -- 운영에 그 이름의 함수가 어떤 상태로 있는가
  select d.sig,
         coalesce(
           (select '있음 · ' || case a.provolatile when 'v' then 'volatile(읽기 함수로 안 셈)' when 's' then 'stable' else 'immutable' end
                   || ' · 비로그인 실행 ' || a.anon_x::text || ' · 로그인 실행 ' || a.auth_x::text
              from allp a where a.sig = d.sig),
           (select '인자 다름: ' || string_agg(a.sig, ', ') from allp a where a.proname = split_part(d.sig, '(', 1)),
           '없음') as db_state
    from diff d
)
select ord as "순서", status as "상태", fn as "함수(이름·인자)", made_by as "만든 마이그레이션", db_state as "운영 상태", memo as "메모"
from (
  select 0 as ord, '요약' as status,
         '운영 ' || (select count(*) from counted) || ' / 코드 ' || (select count(*) from expected)
           || ' / 코드에만 ' || (select count(*) from diff where not in_db) || ' / 운영에만 ' || (select count(*) from extra) as fn,
         null as made_by, null as db_state,
         '코드에만·운영에만이 0이면 같음. 운영 수는 check 스크립트 3번(082 뒤 4번)과 같은 기준' as memo
  union all
  select 1, '코드에만', d.sig, d.made_by, s.db_state,
         case when s.db_state = '없음' then '적용 누락 가능성' when s.db_state like '인자 다름%' then '다른 판의 파일을 실행했을 가능성' else '권한·휘발성이 코드와 다름' end
    from diff d join state s on s.sig = d.sig where not d.in_db
  union all
  select 2, '운영에만', x.sig, null, '있음', '코드에 없는 함수'
    from extra x
  union all
  select 3, '진단', '071: builds.difficulty 칸 · set_build_difficulty(쓰기) · build_difficulties(읽기)', '071',
         case when exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'builds' and column_name = 'difficulty') then '있음' else '없음' end
           || ' · ' || case when to_regprocedure('public.set_build_difficulty(bigint, numeric)') is null then '없음' else '있음' end
           || ' · ' || case when to_regprocedure('public.build_difficulties(bigint[])') is null then '없음' else '있음' end,
         '「있음 · 있음 · 없음」이면 build_difficulties를 더하기 전의 071(첫 판)을 실행한 것'
  union all
  select 3, '진단', '079: my_following_cards(integer)', '079',
         case when to_regprocedure('public.my_following_cards(integer)') is null then '없음' else '있음' end,
         '「없음」이면 079를 실행하지 않은 것'
  union all
  select 4, '같음', d.sig, d.made_by, '있음', null
    from diff d where d.in_db
) x
order by ord, fn;
