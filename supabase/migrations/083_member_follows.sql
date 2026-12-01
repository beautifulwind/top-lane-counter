-- =====================================================================
-- 083: 개인 페이지가 열린 회원 팔로우 + 「페이지가 열렸다」 알림 - DB만 (2026-12-01, SPEC 6-129)
--      화면은 다음 단계(1.4). 기존 표·함수·정책·권한·데이터는 그대로 두고 더하기만 한다.
--      예외 둘(되돌리기에 원래 모양 있음): 알림 종류 검사(notifications_kind_check)에 새 종류 1개, push_group에 줄 1개.
--      (새 알림 종류를 넣고 「공지」 푸시 묶음에 맞추려면 이 둘은 꼭 바꿔야 한다 - 050·051·067·069·074와 같은 방식)
--
-- 1. 새 표 member_follows (팔로우한 사람, 회원, 팔로우한 때)
--    - 장인 팔로우 표 influencer_follows를 같이 쓰지 않는 이유: 옛 앱이 쓰는 my_following(063)은 표의 "모든 줄"을 세고 돌려주므로
--      일반 회원 줄이 섞이면 옛 앱의 반환이 바뀐다. 그래서 같은 모양의 표를 따로 둔다.
--    - 대상: 개인 페이지가 지금 열린 회원(member_page와 같은 조건 - 아래 member_page_open). 자기 자신은 안 됨(표 검사로도 막음).
--    - 장인 팔로우와 같은 규칙: 인원 제한 없음, 팔로우·취소를 합쳐 1분에 30번(같은 follow_rate 줄을 함께 센다 - 장인·회원 합쳐서 30번),
--      로그인한 모든 사용자(정식 회원·게스트)가 팔로우할 수 있다, 활동 제한 중에는 팔로우 불가·취소는 가능,
--      내가 차단하면 그 사람 팔로우가 지워진다(061 user_blocks_unfollow와 같은 트리거를 이 표에도).
--    - 표를 직접 읽거나 쓸 수 없다(RLS 켬, 정책 없음, 권한 회수). 모두 함수로만.
--    - 지워지는 때: 탈퇴·게스트 정리(프로필 삭제 → on delete cascade). 페이지가 닫혀도(빌드 5개 미만·정지) 줄은 남긴다(다시 열리면 그대로).
--    - 회원이 장인이 되면: 그 회원을 팔로우한 줄을 장인 팔로우(influencer_follows)로 옮긴다(팔로우한 때 그대로) - 장인 페이지로 바뀌므로.
--      장인이 해제되면 050 규칙대로 장인 팔로우가 지워지고 돌아오지 않는다(이 표로 되돌리지 않음).
-- 2. 함수 (068 규칙: 쓰기 함수는 첫 줄 assert_can_write, 취소는 허용 목록)
--    쓰기 follow_member(p_user uuid) → { following: true, follower_count }      첫 줄 검사 (follow_influencer와 같음)
--    쓰기 unfollow_member(p_user uuid) → { following: false, follower_count }   허용 목록 (unfollow_influencer와 같음)
--    읽기 member_follow_state(p_user text) → { follower_count, following } | null   비로그인·로그인
--         페이지가 닫혀 있으면 null(member_page와 같은 기준). following은 비로그인이면 false.
--    읽기 my_follows_page(p_page integer default 1) → { total, page, size: 20, items: [...] }   로그인(게스트 거부)
--         장인과 회원을 팔로우한 때 최신순으로 함께. items = { id, kind('influencer'|'member'), nickname, photo_path, influencer,
--         main_title, page_open, follower_count, build_count }
--         장인 줄 = my_following_cards(079)와 같은 조건(지금 장인 + 닉네임 있음 + 정지 아님).
--         회원 줄 = 닉네임 있음 + 정지 아님 + 지금 장인 아님. 페이지가 닫혔으면(공개 빌드 5개 미만 등) page_open false ·
--                  follower_count·build_count null로 보인다(취소할 수 있게 목록에는 남김). 정지 중이면 목록에서 빠진다(장인과 같음).
--         옛 앱이 쓰는 my_following·my_following_cards는 그대로(장인만).
--    내부 member_page_open(uuid) · member_page_notify(uuid) - 실행 권한 없음.
-- 3. 알림 member_page_opened (새 종류, 푸시 묶음 notice = 알림 설정 「공지」 - 끄면 푸시만 안 감, 알림함에는 쌓임)
--    문장: 「빌드 5개 이상 적어서 페이지가 생성됐습니다. 이제 다른 사람들이 팔로우해서 페이지를 확인할 수 있습니다.」
--    받는 사람 = 페이지가 열린 본인. 누르면 갈 곳 = 내 개인 페이지 /u/{내 id} (1.4 화면이 정함, DB 칸 추가 없음).
--    Edge Function(web-push)은 바꾸지 않는다: 모르는 종류는 제목 「탑신병자」, 본문 = 이 문장, 누르면 /notifications 로 이미 보낸다.
--    옛 앱 알림 목록은 모르는 종류를 종 그림 + 문장(누르면 이동 없음)으로 그린다.
-- 4. 평생 한 번: 표 member_page_notices(user_id 기본 키). 알림을 보낼 때 같은 트랜잭션에서 줄을 넣고, 이미 있으면 보내지 않는다.
--    빌드를 지웠다 다시 5개가 되거나 비공개로 바꿨다 되돌려도 줄이 남아 있어 다시 안 간다. 알림을 지워도 줄은 남는다.
--    자동 알림: 공개 빌드 수가 5 아래에서 5 이상으로 "넘어가는 순간"(빌드가 공개될 때·숨긴 상대법이 다시 공개될 때)에만,
--    그 순간 페이지가 열리는 사람(장인·운영자·비회원·닉네임 없음·정지 중 제외)에게만. 이미 5개 이상인 사람은 6·7번째에도 자동으로 안 가고
--    일괄 스크립트(supabase/scripts/backfill_member_page_notifications.sql)로 한 번 받는다.
--    넘어가는 순간 정지 중이었던 사람은 그때 안 가고 일괄 스크립트를 다시 돌릴 때 받는다(같은 표로 중복 없음).
--
-- 함수 수: 쓰기 105 → 107 / 첫 줄 검사 31 → 32 / 허용 목록 74 → 75(unfollow_member 1줄). 읽기 70 → 72. 정책 8줄 그대로.
-- 새 설정값·pg_cron·push_settings 칸 없음. push_wanted·push_on_notification·push_targets 그대로.
--
-- 실행 전 supabase/scripts/check_member_follows_before.sql, 실행 뒤 check_member_follows_after.sql.
-- 082까지 실행한 DB에서 SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다).
-- 실행하는 순간부터 5개를 넘는 회원에게 자동 알림이 가므로, 1.4 화면을 웹에 올릴 때 함께 실행한다.
--
-- >> 되돌리기 (rollback) - SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 082 상태로 돌아간다.
--    지워지는 데이터: 회원 팔로우 줄 전부, 「페이지가 열렸다」 알림 전부와 보낸 기록. 장인으로 옮겨진 팔로우(influencer_follows)는 남는다.
--    되돌린 뒤 check_member_follows_before.sql 1번이 「있음 · 없음」이면 정상.
--     begin;
--     drop trigger member_follows_to_influencer on public.profiles;
--     drop trigger counters_member_page_notice on public.counters;
--     drop trigger builds_member_page_notice on public.builds;
--     drop trigger user_blocks_unfollow_member on public.user_blocks;
--     drop function public.member_follows_to_influencer();
--     drop function public.counters_member_page_notice();
--     drop function public.builds_member_page_notice();
--     drop function public.user_blocks_unfollow_member();
--     drop function public.my_follows_page(integer);
--     drop function public.member_follow_state(text);
--     drop function public.unfollow_member(uuid);
--     drop function public.follow_member(uuid);
--     drop function public.member_page_notify(uuid);
--     drop function public.member_page_open(uuid);
--     delete from public.restriction_exemptions where kind = 'function' and name = 'unfollow_member(uuid)';
--     drop table public.member_page_notices;
--     drop table public.member_follows;
--     delete from public.notifications where kind = 'member_page_opened';
--     create or replace function public.push_group(p_kind text)
--     returns text language sql immutable set search_path = ''
--     as $$
--       select case
--         when p_kind in ('proposal_submitted', 'build_submitted', 'inquiry_received', 'matchup_created', 'build_created', 'post_created',
--                         'error_reported', 'report_received', 'influencer_applied') then 'staff_new'
--         when p_kind in ('proposal_approved', 'proposal_rejected', 'build_approved', 'build_rejected',
--                         'revision_request', 'counter_restored', 'build_restored',
--                         'influencer_received', 'influencer_expiring', 'influencer_approved', 'influencer_rejected',
--                         'influencer_expired', 'influencer_revoked', 'nickname_reset_soon', 'nickname_reset', 'link_removed',
--                         'profile_photo_removed',
--                         'warning_received') then 'my_results'  -- 062: 링크 삭제와 같은 묶음, 069: 운영자 경고도
--         when p_kind in ('followed_build_created') then 'follow_builds'
--         when p_kind in ('notice_posted') then 'notice'
--         when p_kind in ('new_followers') then 'new_followers'
--         when p_kind in ('build_edited') then 'build_edits'  -- 067 빌드 수정 알림
--         when p_kind in ('post_comment', 'doc_comment', 'comment_reply') then 'comments'  -- 074 댓글·답글
--       end;
--     $$;
--     alter table public.notifications drop constraint notifications_kind_check;
--     alter table public.notifications add constraint notifications_kind_check check (kind in (
--       'revision_request', 'revision_cancelled', 'proposal_approved', 'proposal_rejected', 'build_approved',
--       'build_rejected', 'build_hidden', 'build_restored', 'level_up', 'level_down', 'title_earned', 'title_revoked',
--       'post_comment', 'post_hidden', 'post_restored', 'comment_hidden', 'comment_restored', 'doc_comment',
--       'doc_comment_hidden', 'doc_comment_restored', 'moderator_granted', 'moderator_revoked', 'inquiry_answered',
--       'proposal_submitted', 'build_submitted', 'inquiry_received', 'counter_restored', 'matchup_created',
--       'build_created', 'post_deleted', 'comment_deleted', 'doc_comment_deleted', 'post_created', 'error_reported',
--       'error_report_handled', 'report_received', 'influencer_applied', 'influencer_received', 'influencer_expiring',
--       'influencer_approved', 'influencer_rejected', 'influencer_expired', 'influencer_revoked',
--       'nickname_reset_soon', 'nickname_reset', 'link_removed', 'followed_build_created', 'notice_posted',
--       'new_followers', 'comment_reply', 'profile_photo_removed',
--       'build_edited',
--       'warning_received'));
--     commit;
-- =====================================================================
begin;

do $chk$
begin
  if to_regprocedure('public.champion_counters_page(text, text[], integer, integer)') is null then
    raise exception '082(champion_counters_page)를 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  if to_regclass('public.member_follows') is not null or to_regprocedure('public.follow_member(uuid)') is not null then
    raise exception 'member_follows가 이미 있습니다(083을 이미 실행함). 실행을 멈춥니다.';
  end if;
end $chk$;

-- ---------------------------------------------------------------------
-- 1. 표
-- ---------------------------------------------------------------------
create table public.member_follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  member_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, member_id),
  constraint member_follows_not_self check (follower_id <> member_id)
);
comment on table public.member_follows is '개인 페이지가 열린 회원 팔로우 (083). 함수로만 읽고 씀. 회원이 장인이 되면 influencer_follows로 옮김';
create index member_follows_member on public.member_follows (member_id, created_at desc, follower_id);
create index member_follows_follower on public.member_follows (follower_id, created_at desc, member_id);
alter table public.member_follows enable row level security;
revoke all on public.member_follows from public, anon, authenticated;
-- 068: 활동 제한 중에는 팔로우(줄 넣기) 불가 - influencer_follows와 같은 트리거
create trigger a_restriction before insert on public.member_follows
  for each row execute function public.restriction_guard();

create table public.member_page_notices (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  notified_at timestamptz not null default now(),
  notification_id bigint references public.notifications (id) on delete set null
);
comment on table public.member_page_notices is '「개인 페이지가 열렸다」 알림을 보낸 사람 (083) - 한 사람에게 평생 한 번. 알림을 지워도 줄은 남음';
alter table public.member_page_notices enable row level security;
revoke all on public.member_page_notices from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 2. 알림 종류 + 푸시 묶음 (공지)
-- ---------------------------------------------------------------------
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check (kind in (
  'revision_request', 'revision_cancelled', 'proposal_approved', 'proposal_rejected', 'build_approved',
  'build_rejected', 'build_hidden', 'build_restored', 'level_up', 'level_down', 'title_earned', 'title_revoked',
  'post_comment', 'post_hidden', 'post_restored', 'comment_hidden', 'comment_restored', 'doc_comment',
  'doc_comment_hidden', 'doc_comment_restored', 'moderator_granted', 'moderator_revoked', 'inquiry_answered',
  'proposal_submitted', 'build_submitted', 'inquiry_received', 'counter_restored', 'matchup_created',
  'build_created', 'post_deleted', 'comment_deleted', 'doc_comment_deleted', 'post_created', 'error_reported',
  'error_report_handled', 'report_received', 'influencer_applied', 'influencer_received', 'influencer_expiring',
  'influencer_approved', 'influencer_rejected', 'influencer_expired', 'influencer_revoked',
  'nickname_reset_soon', 'nickname_reset', 'link_removed', 'followed_build_created', 'notice_posted',
  'new_followers', 'comment_reply', 'profile_photo_removed',
  'build_edited',
  'warning_received',
  'member_page_opened'));

-- 줄 하나 더함 (나머지는 074 본문 그대로)
create or replace function public.push_group(p_kind text)
returns text language sql immutable set search_path = ''
as $$
  select case
    when p_kind in ('proposal_submitted', 'build_submitted', 'inquiry_received', 'matchup_created', 'build_created', 'post_created',
                    'error_reported', 'report_received', 'influencer_applied') then 'staff_new'
    when p_kind in ('proposal_approved', 'proposal_rejected', 'build_approved', 'build_rejected',
                    'revision_request', 'counter_restored', 'build_restored',
                    'influencer_received', 'influencer_expiring', 'influencer_approved', 'influencer_rejected',
                    'influencer_expired', 'influencer_revoked', 'nickname_reset_soon', 'nickname_reset', 'link_removed',
                    'profile_photo_removed',
                    'warning_received') then 'my_results'  -- 062: 링크 삭제와 같은 묶음, 069: 운영자 경고도
    when p_kind in ('followed_build_created') then 'follow_builds'
    when p_kind in ('notice_posted') then 'notice'
    when p_kind in ('new_followers') then 'new_followers'
    when p_kind in ('build_edited') then 'build_edits'  -- 067 빌드 수정 알림
    when p_kind in ('post_comment', 'doc_comment', 'comment_reply') then 'comments'  -- 074 댓글·답글
    when p_kind in ('member_page_opened') then 'notice'  -- 083 개인 페이지 열림 (알림 설정 「공지」)
  end;
$$;

-- ---------------------------------------------------------------------
-- 3. 내부 함수 (실행 권한 없음)
-- ---------------------------------------------------------------------
-- member_page(075)가 null이 아닌 것과 같은 조건 (075 본문을 그대로 옮김)
create function public.member_page_open(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
     where p.id = p_user and p.nickname is not null and not p.is_guest and p.role <> 'admin' and p.influencer is null
       and public.active_restriction_id(p.id) is null
       and (select count(*) from public.builds b join public.counters c on c.id = b.counter_id
             where b.author_id = p.id and b.status = 'approved' and c.status = 'approved')
           >= coalesce(public.xp_rule('member_page_min_builds'), 5));
$$;
comment on function public.member_page_open(uuid) is '개인 페이지가 지금 열렸나 (083, member_page와 같은 조건). 내부용';
revoke execute on function public.member_page_open(uuid) from public, anon, authenticated;

-- 페이지가 열려 있고 아직 안 보냈으면 한 번 보낸다. 보냈으면 true
create function public.member_page_notify(p_user uuid)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  nid bigint;
begin
  if p_user is null or not public.member_page_open(p_user) then
    return false;
  end if;
  insert into public.member_page_notices (user_id) values (p_user) on conflict (user_id) do nothing;
  if not found then
    return false;  -- 이미 보냄 (평생 한 번)
  end if;
  insert into public.notifications (user_id, kind, message)
  values (p_user, 'member_page_opened',
          '빌드 5개 이상 적어서 페이지가 생성됐습니다. 이제 다른 사람들이 팔로우해서 페이지를 확인할 수 있습니다.')
  returning id into nid;
  update public.member_page_notices set notification_id = nid where user_id = p_user;
  return true;
end;
$$;
comment on function public.member_page_notify(uuid) is '「개인 페이지가 열렸다」 알림을 평생 한 번 (083, member_page_notices). 내부용 - 트리거와 일괄 스크립트가 부름';
revoke execute on function public.member_page_notify(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------
-- 4. 쓰기 함수
-- ---------------------------------------------------------------------
create function public.follow_member(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  _can_write constant boolean := public.assert_can_write();  -- 068 활동 제한: 다른 검사보다 먼저 (follow_influencer와 같음)
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception '로그인해 주세요.' using errcode = '42501';
  end if;
  if p_user is null or not public.member_page_open(p_user) then
    raise exception '개인 페이지가 열린 회원만 팔로우할 수 있습니다.' using errcode = 'P0002';
  end if;
  if p_user = me then
    raise exception '나 자신은 팔로우할 수 없습니다.' using errcode = '23514';
  end if;
  perform public.follow_throttle(me);
  insert into public.member_follows (follower_id, member_id) values (me, p_user)
  on conflict (follower_id, member_id) do nothing;
  return jsonb_build_object('following', true,
    'follower_count', (select count(*) from public.member_follows where member_id = p_user));
end;
$$;
comment on function public.follow_member(uuid) is '개인 페이지가 열린 회원 팔로우 (083). 자기 자신·닫힌 페이지 거부, 1분 30번(장인 팔로우와 합침), 활동 제한 중 불가';
revoke execute on function public.follow_member(uuid) from public, anon;
grant execute on function public.follow_member(uuid) to authenticated;

create function public.unfollow_member(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception '로그인해 주세요.' using errcode = '42501';
  end if;
  if p_user is null then
    raise exception '팔로우를 취소할 회원을 골라 주세요.' using errcode = '22023';
  end if;
  perform public.follow_throttle(me);
  -- 페이지가 닫혀도 취소할 수 있다
  delete from public.member_follows where follower_id = me and member_id = p_user;
  return jsonb_build_object('following', false,
    'follower_count', (select count(*) from public.member_follows where member_id = p_user));
end;
$$;
comment on function public.unfollow_member(uuid) is '회원 팔로우 취소 (083). 페이지가 닫혀도 가능, 활동 제한 중에도 가능(허용 목록)';
revoke execute on function public.unfollow_member(uuid) from public, anon;
grant execute on function public.unfollow_member(uuid) to authenticated;

insert into public.restriction_exemptions (kind, name, reason) values ('function', 'unfollow_member(uuid)', '팔로우 취소');

-- ---------------------------------------------------------------------
-- 5. 읽기 함수
-- ---------------------------------------------------------------------
create function public.member_follow_state(p_user text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  uid uuid;
begin
  if p_user is null or p_user !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  uid := p_user::uuid;
  if not public.member_page_open(uid) then
    return null;
  end if;
  return jsonb_build_object(
    'follower_count', (select count(*) from public.member_follows where member_id = uid),
    'following', me is not null and exists (select 1 from public.member_follows where follower_id = me and member_id = uid));
end;
$$;
comment on function public.member_follow_state(text) is '개인 페이지 팔로워 수·내 팔로우 여부 (083). 페이지가 닫혔으면 null. 비로그인·로그인';
revoke execute on function public.member_follow_state(text) from public;
grant execute on function public.member_follow_state(text) to anon, authenticated;

create function public.my_follows_page(p_page integer default 1)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
  pg integer := greatest(coalesce(p_page, 1), 1);
  sz constant integer := 20;
begin
  if me is null then
    raise exception '로그인해 주세요.' using errcode = '42501';
  end if;
  if public.is_guest(me) then
    raise exception '비회원은 팔로우한 사람 목록을 볼 수 없습니다. 마이페이지에서 구글·카카오를 연결해 주세요.' using errcode = '42501';
  end if;
  return (
    with f as (
      -- 장인: my_following_cards(079)와 같은 조건
      select x.influencer_id as id, x.created_at, 'influencer'::text as kind
        from public.influencer_follows x
        join public.profiles p on p.id = x.influencer_id
       where x.follower_id = me
         and p.influencer is not null and p.nickname is not null
         and public.active_restriction_id(p.id) is null
      union all
      -- 회원: 닉네임 있음 + 정지 아님 + 지금 장인 아님 (페이지가 닫혀도 남김)
      select x.member_id, x.created_at, 'member'
        from public.member_follows x
        join public.profiles p on p.id = x.member_id
       where x.follower_id = me
         and p.influencer is null and p.nickname is not null
         and public.active_restriction_id(p.id) is null
    ), pagef as (
      select f.*, case when f.kind = 'member' then public.member_page_open(f.id) else true end as page_open
        from f order by f.created_at desc, f.id limit sz offset (pg - 1) * sz
    )
    select jsonb_build_object(
      'total', (select count(*) from f),
      'page', pg, 'size', sz,
      'items', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'id', g.id, 'kind', g.kind, 'nickname', p.nickname, 'photo_path', p.photo_path, 'influencer', p.influencer,
                 'main_title', p.main_title, 'page_open', g.page_open,
                 'follower_count', case when not g.page_open then null
                                        when g.kind = 'influencer' then (select count(*) from public.influencer_follows h where h.influencer_id = g.id)
                                        else (select count(*) from public.member_follows h where h.member_id = g.id) end,
                 'build_count', case when not g.page_open then null
                                     else (select count(*) from public.builds b join public.counters c on c.id = b.counter_id
                                            where b.author_id = g.id and b.status = 'approved' and c.status = 'approved') end)
               order by g.created_at desc, g.id)
          from pagef g join public.profiles p on p.id = g.id
      ), '[]'::jsonb))
  );
end;
$$;
comment on function public.my_follows_page(integer) is '내가 팔로우한 장인 + 회원 (083, 1.4 화면). kind로 구분, 닫힌 회원 페이지는 page_open false. 게스트 거부. 옛 my_following·my_following_cards는 그대로';
revoke execute on function public.my_follows_page(integer) from public, anon;
grant execute on function public.my_follows_page(integer) to authenticated;

-- ---------------------------------------------------------------------
-- 6. 트리거
-- ---------------------------------------------------------------------
-- 차단하면 내가 그 회원을 팔로우한 줄을 지운다 (061 user_blocks_unfollow와 같은 규칙)
create function public.user_blocks_unfollow_member()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  delete from public.member_follows where follower_id = new.blocker_id and member_id = new.blocked_id;
  return null;
end;
$$;
revoke execute on function public.user_blocks_unfollow_member() from public, anon, authenticated;
create trigger user_blocks_unfollow_member after insert on public.user_blocks
  for each row execute function public.user_blocks_unfollow_member();

-- 회원이 장인이 되면 회원 팔로우를 장인 팔로우로 옮긴다 (팔로우한 때 그대로)
create function public.member_follows_to_influencer()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.influencer_follows (follower_id, influencer_id, created_at)
  select m.follower_id, m.member_id, m.created_at from public.member_follows m where m.member_id = new.id
  on conflict (follower_id, influencer_id) do nothing;
  delete from public.member_follows where member_id = new.id;
  return null;
end;
$$;
revoke execute on function public.member_follows_to_influencer() from public, anon, authenticated;
create trigger member_follows_to_influencer after update of influencer on public.profiles
  for each row when (old.influencer is null and new.influencer is not null)
  execute function public.member_follows_to_influencer();

-- 빌드가 공개될 때(새 공개 빌드 · 대기·숨김 → 공개): 그 사람 공개 빌드가 딱 기준 수가 되면(= 이번에 넘어감) 알림
create function public.builds_member_page_notice()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  n integer;
begin
  if new.author_id is null or new.status <> 'approved' then
    return null;
  end if;
  if tg_op = 'UPDATE' and old.status = 'approved' then
    return null;
  end if;
  if not exists (select 1 from public.counters c where c.id = new.counter_id and c.status = 'approved') then
    return null;
  end if;
  if exists (select 1 from public.member_page_notices where user_id = new.author_id) then
    return null;
  end if;
  select count(*) into n from public.builds b join public.counters c on c.id = b.counter_id
   where b.author_id = new.author_id and b.status = 'approved' and c.status = 'approved';
  if n = coalesce(public.xp_rule('member_page_min_builds'), 5) then
    perform public.member_page_notify(new.author_id);
  end if;
  return null;
end;
$$;
revoke execute on function public.builds_member_page_notice() from public, anon, authenticated;
create trigger builds_member_page_notice after insert or update of status on public.builds
  for each row execute function public.builds_member_page_notice();

-- 숨긴·대기 상대법이 공개될 때: 그 상대법에 공개 빌드가 있는 사람 중 이번에 기준 수를 넘은 사람에게 알림
create function public.counters_member_page_notice()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  r record;
  thr constant integer := coalesce(public.xp_rule('member_page_min_builds'), 5);
begin
  for r in
    select b.author_id, count(*) as here
      from public.builds b
     where b.counter_id = new.id and b.status = 'approved' and b.author_id is not null
       and not exists (select 1 from public.member_page_notices s where s.user_id = b.author_id)
     group by b.author_id
  loop
    if (select count(*) from public.builds b join public.counters c on c.id = b.counter_id
         where b.author_id = r.author_id and b.status = 'approved' and c.status = 'approved') - r.here < thr
       and (select count(*) from public.builds b join public.counters c on c.id = b.counter_id
             where b.author_id = r.author_id and b.status = 'approved' and c.status = 'approved') >= thr then
      perform public.member_page_notify(r.author_id);
    end if;
  end loop;
  return null;
end;
$$;
revoke execute on function public.counters_member_page_notice() from public, anon, authenticated;
create trigger counters_member_page_notice after update of status on public.counters
  for each row when (old.status is distinct from 'approved' and new.status = 'approved')
  execute function public.counters_member_page_notice();

commit;
