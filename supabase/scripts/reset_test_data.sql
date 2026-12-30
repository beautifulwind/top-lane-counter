-- =====================================================================
-- 테스트 데이터 비우기 (정식 공개 직전에 다시 쓸 수 있음 — 마이그레이션이 아니라 필요할 때 손으로 돌리는 스크립트)
--
-- 남김: 계정(auth.users)·프로필(닉네임·역할)·닉네임 변경 기록, 휴대폰 알림을 켠 기기·알림 종류 설정(037), 설정값(xp_rules·xp_levels·item_prices·offmeta_champions),
--       트린다미어 상대 말파이트 카운터 1개 — 지금 문서, 공개 빌드, 그 카운터를 만든 처음 제안 1개.
-- (045: 새 표는 없다 — 게시판 신고 알림 report_received는 알림 표에 있어 아래 "알림"에서 함께 지워지고, 신고(reports)도 전부 지운다. 비우는 동안 웹 푸시 트리거를 꺼 두므로 휴대폰으로 안 나간다.
--  신고를 지울 때는 알림 트리거가 돌지 않는다(insert에만 반응).)
-- (046: 장인 인증 신청(influencer_applications)을 전부 지운다. 그 전에 처리 전 신청은 취소 처리하며 신청 전 닉네임으로 되돌리고
--  (이전 닉네임을 아무도 안 쓰면 이전 것, 아니면 임시 닉네임), "닉네임 변경 예정"인 회원은 임시 닉네임 탑신병자#xxxxxx로 바꾸며,
--  프로필의 장인 표시(influencer)를 지운다. 그 밖의 닉네임은 그대로다.)
-- (047: 장인 외부 링크(ext_links)와 링크 신고(link_reports)를 전부 지운다. 허용 사이트 표(link_domains)는 설정이라 남긴다.)
-- (050: 장인 팔로우(influencer_follows)·팔로우 호출 횟수(follow_rate)·새 빌드 알림 대기 줄(follow_notify_queue)을 전부 지운다.
--  푸시 설정의 follow_builds 칸은 계정 설정이라 그대로다.)
-- (051: 공지 알림 대기 줄(notice_notify_queue)을 전부 지운다. 공지 글은 자유게시판 글과 함께, 공지 알림은 알림과 함께 지워진다.
--  052: 새 팔로워 알림에서 센 기록(new_follower_counted)을 전부 지운다. 푸시 설정의 notice·new_followers 칸은 계정 설정이라 그대로다.)
-- (053: 운영자가 준 한정판 칭호(user_titles 중 title_catalog.kind = 'limited')를 전부 지운다. 칭호 도감 표(title_catalog)는 설정이라 남긴다.
--  활동 칭호는 끝의 다시 계산이 정하고, 장인 칭호는 장인 표시(influencer)를 따른다.)
-- (076: 한 번 얻으면 유지하는 칭호(title_catalog.permanent - 빌드 설계자, 077에서 첫 발자국 삭제)는 다시 계산이 회수하지 않으므로 먼저 전부 지우고,
--  끝의 다시 계산 뒤에 남은 데이터(남기는 카운터의 빌드 등)로 조용히(알림 없이) 다시 준다.)
-- (055: 탈퇴한 장인의 닉네임 예약(nickname_holds)을 전부 지운다 - 테스트 중 탈퇴한 장인의 닉네임을 다시 쓸 수 있게.
--  탈퇴로 누른 사람만 비운 익명 추천/비추천은 아래 "빌드 추천·비추천"과 "자유게시판 추천"에서 다른 추천과 함께 지워진다.)
-- (058·059: 탑신병자 커뮤니티 답글·문서 댓글 답글은 댓글과 함께 지워진다. 058의 빌드 댓글은 060에서 표째 없앴다.)
-- (061: 사용자 차단 목록(user_blocks)을 전부 지운다 - 테스트 계정끼리 걸어 둔 차단이 공개 뒤까지 남지 않게.)
-- (066: 빌드 저장(북마크, build_bookmarks)을 전부 지운다 - 테스트 계정이 저장한 빌드가 공개 뒤까지 남지 않게. 빌드를 지우면 함께 지워지지만 남는 빌드의 저장도 지운다.)
-- (080: 내 챔피언 등록(user_champions)을 전부 지운다 - 테스트 계정의 등록이 공개 뒤까지 남지 않게. 챔피언 목록(champion_catalog)은 설정이라 그대로 둔다.)
-- (083: 회원 팔로우(member_follows)와 「개인 페이지가 열렸다」 알림을 보낸 기록(member_page_notices)을 전부 지운다 - 공개 뒤 실제로 5개를 넘는 회원이 다시 한 번 받게.)
-- (089: 추천·회원 팔로우 알림을 보낸 기록(reaction_notices)을 전부 지운다 - 테스트 계정끼리 누른 추천·팔로우가 공개 뒤에 "이미 알림"으로 남지 않게.)
-- (067: 빌드 수정 알림의 짝 표(build_edit_notices)는 알림과 함께 전부 지운다. 남는 말파 빌드의 '이전(migrate)' 기록 1줄은 수정 알림을 만들지 않는다.)
-- (068: 활동 제한 기록(user_restrictions)을 전부 지운다 - 테스트로 건 제한이 공개 뒤에 띠로 남지 않게. 이의 제기 문의는 문의와 함께 지워진다.)
-- (069: 경고 기록(user_warnings)을 전부 지운다 - 테스트로 보낸 경고가 공개 뒤에 안내 상자로 남지 않게. 경고 알림은 알림과 함께 지워진다.)
-- (062: 장인 프로필 사진은 장인 표시와 함께 비워지고 파일은 다음 사진 정리 때 지워진다. 사진 신고·바꾼 기록도 지운다.)
-- 지움: 그 밖의 카운터·문서·제안·빌드 전부, 빌드 추천·비추천과 그 기록, 자유게시판 글·댓글·추천, 문서 댓글, 신고, 오류 신고(043), 알림, 문의하기 문의·답변(032),
--       빌드 수정 기록·기여자·등록 간격(038 — 남는 말파 공개 빌드마다 지금 내용으로 "이전" 기록 1줄을 새로 남김),
--       경험치 기록, 숨김 기록, 운영진 처리 기록(moderation_log, 감독관 지정·해제 기록 포함 전부), 빌드·카운터 상태 기록, 완전 삭제 기록, 도배 방지 시각, 018 백업 표의 내용,
--       자유게시판 사진(023): 붙은 사진 줄은 지우고 파일 경로는 정리 대기열(storage_trash)로 — SQL은 Storage 파일을 못 지우므로
--       실제 파일은 다음 사진 정리(Edge Function media-cleanup, 매일)가 지운다. 바로 지우려면 Storage → board-media에서 직접.
-- 계정은 하나도 지우지 않는다: 운영자 계정(role = 'admin')과 운영자 모드(켜짐/꺼짐) 상태는 그대로이고,
--   테스트용 구글 계정도 지우지 않고 데이터만 비운다. profiles의 role·operator_mode는 이 스크립트가 바꾸지 않으며,
--   끝에서 시작 때와 같은지 확인해 다르면 전부 되돌리고 멈춘다. (감독관 role도 그대로 — 필요하면 따로 해제)
-- 말파 카운터의 기록 정리:
--   - 수정 기록은 지우고 지금 문서를 "처음 버전" 1줄로 새로 남긴다 (되돌리기 기준점, 문서의 "최근 수정" 날짜는 그대로).
--   - 제안은 카운터를 만든 처음 제안만 남긴다 (카운터 제안자 경험치·칭호, 문서 댓글 알림 받는 사람, 첫 빌드 연결에 쓰임).
--     문서 수정 제안·거절·대기 제안은 지운다. 공개 빌드 중 대기·거절·숨김 빌드도 지운다.
-- 마지막에 모든 사람의 경험치·레벨·칭호를 남은 데이터로 다시 계산한다 (알림 없음, 원래 날짜로 다시 기록).
-- 비우는 동안에는 웹 푸시 트리거(037 notifications_push)를 꺼 두어 휴대폰으로 알림이 나가지 않게 하고, 끝에서 다시 켠다.
--
-- 실행 전: reset_test_data_preview.sql로 개수를 확인한다. 실행: SQL Editor에 통째로 붙여넣어 한 번.
-- SQL Editor가 "Run and enable RLS"를 물어보면 반드시 "Run without RLS"로 실행한다.
--   "Run and enable RLS"는 새로 만드는 표(여기서는 임시 표 reset_keep)에 RLS를 켜려다 에러가 난다.
--   (임시 표는 끝나면 사라지고, 실제 표의 RLS는 이 스크립트가 바꾸지 않는다.)
-- 중간에 오류가 나면 전부 되돌려진다 (begin … commit). 말파 카운터를 못 찾으면 아무것도 지우지 않고 멈춘다.
-- 되돌릴 수 없다 — 실행 전에 Supabase 백업(Database → Backups)을 확인한다. 한 번 commit되면 복구 방법은 백업뿐이다.
-- 순서: ① 백업 확인 → ② reset_test_data_preview.sql로 개수 확인(운영자 1명·말파 카운터 1개) → ③ 이 파일 실행
--       → ④ 맨 아래 결과 표 확인 → ⑤ Storage board-media의 사진 파일은 다음 사진 정리(매일 새벽 4:40)가 지운다.
-- =====================================================================

begin;

-- 비우는 동안 휴대폰 알림(웹 푸시)을 보내지 않는다 (037 실행 전이면 건너뜀). 맨 아래에서 다시 켠다
do $$ begin if exists (select 1 from pg_trigger where tgname = 'notifications_push') then execute 'alter table public.notifications disable trigger notifications_push'; end if; end $$;

-- ---------------------------------------------------------------------
-- 0. 남길 카운터 찾기 (없거나 여러 개면 멈춤)
-- ---------------------------------------------------------------------
create temp table reset_keep on commit drop as
select c.id as counter_id, public.origin_proposal_id(c.id) as proposal_id
from public.counters c
where c.target_champion = 'Tryndamere' and c.counter_champion = 'Malphite';

do $$
begin
  if (select count(*) from reset_keep) <> 1 then
    raise exception '트린다미어 상대 말파이트 카운터를 찾지 못했습니다. 아무것도 지우지 않았습니다.';
  end if;
end;
$$;

-- 운영자 계정·운영자 모드 상태 기록 (끝에서 그대로인지 확인). 운영자가 없으면 멈춘다
create temp table reset_admins on commit drop as
select id, role, operator_mode from public.profiles where role = 'admin';

do $$
begin
  if (select count(*) from reset_admins) = 0 then
    raise exception '운영자 계정(role = admin)을 찾지 못했습니다. 아무것도 지우지 않았습니다.';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 1. 자유게시판·문서 댓글·신고
-- ---------------------------------------------------------------------
delete from public.reports;
do $$ begin if to_regclass('public.wiki_reports') is not null then execute 'delete from public.wiki_reports'; end if; end $$; -- 043 오류 신고 (말파 것 포함 전부)
delete from public.post_votes;
delete from public.board_attachments; -- 트리거가 파일 경로를 storage_trash에 넣는다 (023)
delete from public.post_comments;
delete from public.posts;
delete from public.doc_comments;
delete from public.board_last_write;

-- 1.1 (046) 장인 인증: 처리 전 신청 취소(신청 전 닉네임으로 되돌림) → 변경 예정 닉네임은 임시 닉네임 → 장인 표시 지움 → 신청 기록 비움 (046 실행 전이면 건너뜀)
--     (047) 장인 외부 링크·링크 신고 비움 (047 실행 전이면 건너뜀, 허용 사이트는 남김)
--     (050) 장인 팔로우·호출 횟수·알림 대기 줄 비움 (050 실행 전이면 건너뜀)
--     (062) 장인 표시를 지우면 프로필 사진도 트리거가 비우고 파일 경로를 profile_photo_trash에 넣는다(다음 사진 정리 때 파일 삭제).
--           사진 신고·사진 바꾼 기록은 비운다 (062 실행 전이면 건너뜀)
--     (064) 처리 전 신청을 취소할 때 신청 사진도 트리거가 비우고 profile_photo_trash에 넣는다(다음 사진 정리 때 파일 삭제)
do $$
begin
  if to_regclass('public.influencer_applications') is not null then
    perform public.influencer_close(id, 'cancelled', null, true, false) from public.influencer_applications where status = 'pending';
    perform public.system_set_nickname(id, public.influencer_temp_nickname(), null, null, 'reset') from public.profiles where nickname_state = 'yielding';
    update public.profiles set influencer = null, influencer_at = null where influencer is not null;
    delete from public.influencer_applications;
  end if;
  if to_regclass('public.ext_links') is not null then
    delete from public.link_reports;
    delete from public.ext_links;
  end if;
  if to_regclass('public.profile_photo_reports') is not null then
    update public.profiles set photo_path = null, photo_updated_at = null where photo_path is not null;  -- 장인 표시를 지울 때 이미 비워짐 (혹시 남은 것)
    delete from public.profile_photo_reports;
    delete from public.profile_photo_changes;
  end if;
  if to_regclass('public.influencer_follows') is not null then
    delete from public.follow_notify_queue;
    delete from public.influencer_follows;
    delete from public.follow_rate;
  end if;
  if to_regclass('public.notice_notify_queue') is not null then
    delete from public.notice_notify_queue;
  end if;
  if to_regclass('public.new_follower_counted') is not null then
    delete from public.new_follower_counted;
  end if;
  if to_regclass('public.title_catalog') is not null then  -- 053: 한정판 칭호 (도감 표는 남김)
    delete from public.user_titles t using public.title_catalog c where c.key = t.title_key and c.kind = 'limited';
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'title_catalog' and column_name = 'permanent') then
    -- 076: 유지 칭호 (끝에서 남은 데이터로 다시 준다)
    execute 'delete from public.user_titles t using public.title_catalog c where c.key = t.title_key and c.permanent';
  end if;
  if to_regclass('public.nickname_holds') is not null then  -- 055: 탈퇴한 장인의 닉네임 예약
    delete from public.nickname_holds;
  end if;
  if to_regclass('public.user_blocks') is not null then  -- 061: 사용자 차단
    delete from public.user_blocks;
  end if;
  if to_regclass('public.build_bookmarks') is not null then  -- 066: 빌드 저장(북마크)
    delete from public.build_bookmarks;
  end if;
  if to_regclass('public.user_champions') is not null then  -- 080: 내 챔피언 등록
    delete from public.user_champions;
  end if;
  if to_regclass('public.member_follows') is not null then  -- 083: 회원 팔로우 · 페이지 열림 알림 보낸 기록
    delete from public.member_follows;
    delete from public.member_page_notices;
  end if;
  if to_regclass('public.reaction_notices') is not null then  -- 089: 추천·회원 팔로우 알림 보낸 기록
    delete from public.reaction_notices;
  end if;
  if to_regclass('public.build_ratings') is not null then  -- 090: 빌드 신뢰도 평가 (지우면 트리거가 남는 빌드의 집계 칸도 0으로)
    delete from public.build_ratings;
  end if;
  if to_regclass('public.build_requests') is not null then  -- 092: 상대법 요청 (요청한 사람·신고·요청 알림은 함께 지워진다)
    delete from public.build_requests;
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 2. 빌드 추천·비추천 (남는 빌드도 0표로)
-- ---------------------------------------------------------------------
delete from public.build_votes;
delete from public.build_vote_log;

-- ---------------------------------------------------------------------
-- 3. 빌드: 말파 카운터의 공개 빌드만 남김
-- ---------------------------------------------------------------------
delete from public.builds b
 where not (b.counter_id = (select counter_id from reset_keep) and b.status = 'approved');
update public.builds set up_count = 0, down_count = 0 where up_count <> 0 or down_count <> 0;
delete from public.build_status_log;

-- ---------------------------------------------------------------------
-- 4. 제안: 말파 카운터를 만든 처음 제안만 남김
-- ---------------------------------------------------------------------
delete from public.edit_proposals where id is distinct from (select proposal_id from reset_keep);

-- ---------------------------------------------------------------------
-- 5. 카운터: 말파 카운터만 남김 (문서·수정 기록·상태 기록은 같이 지워짐)
-- ---------------------------------------------------------------------
delete from public.counters where id <> (select counter_id from reset_keep);
delete from public.counter_status_log;
delete from public.counter_deletions;

-- ---------------------------------------------------------------------
-- 6. 말파 문서의 수정 기록 → 지금 내용 1줄(처음 버전)
--    문서의 "최근 수정" 날짜가 오늘로 바뀌지 않게 updated_at 자동 갱신 트리거를 잠깐 끈다
-- ---------------------------------------------------------------------
delete from public.doc_revisions;
alter table public.matchup_docs disable trigger matchup_docs_touch;
with r as (
  insert into public.doc_revisions (counter_id, proposal_id, content, edited_by, approved_by, kind, created_at)
  select d.counter_id, k.proposal_id,
         jsonb_build_object('summary', d.summary, 'level_notes', d.level_notes, 'lane_cautions', d.lane_cautions),
         coalesce(p.proposer_id, d.updated_by), p.reviewed_by, 'create', d.updated_at
  from public.matchup_docs d
  join reset_keep k on k.counter_id = d.counter_id
  left join public.edit_proposals p on p.id = k.proposal_id
  returning id, counter_id
)
update public.matchup_docs d set revision_id = r.id from r where d.counter_id = r.counter_id;
alter table public.matchup_docs enable trigger matchup_docs_touch;
update public.edit_proposals set base_revision_id = null where base_revision_id is not null;

-- 6.1 (038) 빌드 수정 기록·기여자·등록 간격: 비우고, 남은 말파 공개 빌드마다 지금 내용으로 "이전(migrate)" 1줄 (038 실행 전이면 건너뜀)
do $$
begin
  if to_regclass('public.build_revisions') is not null then
    execute 'delete from public.build_revisions';
    execute 'delete from public.build_editors';
    execute 'delete from public.wiki_last_write';
    perform public.wiki_backfill_matchups();
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 7. 위에서 지운 것 때문에 트랜잭션 끝에 돌 경험치 계산을 지금 끝내 두고, 경험치 기록·알림·숨김 기록을 비운다
-- ---------------------------------------------------------------------
set constraints all immediate;
delete from public.xp_events;
do $$ begin if to_regclass('public.build_edit_notices') is not null then execute 'delete from public.build_edit_notices'; end if; end $$; -- 067 빌드 수정 알림 짝 (알림을 지우면 함께 지워지지만 먼저 비움)
delete from public.notifications;
delete from public.hide_log;
do $$ begin if to_regclass('public.proposal_reviewing') is not null then execute 'delete from public.proposal_reviewing'; end if; end $$; -- 031 "검토 중" 표시
do $$ begin if to_regclass('public.user_warnings') is not null then execute 'delete from public.user_warnings'; end if; end $$; -- 069 경고 기록 (제한 기록보다 먼저 - 제한을 가리킨다)
do $$ begin if to_regclass('public.user_restrictions') is not null then execute 'delete from public.user_restrictions'; end if; end $$; -- 068 활동 제한 기록
delete from public.moderation_log; -- 운영진 처리 기록 전부 (감독관 지정·해제 기록 포함 — 1년 보관 삭제(035)와 같은 성격의 기록)
do $$ begin if to_regclass('public.inquiries') is not null then execute 'delete from public.inquiries'; execute 'delete from public.inquiry_quota'; end if; end $$; -- 032 문의하기

-- 018 백업 표 (지운 빌드의 예전 스킬 순서가 남아 있음): 있으면 비운다
do $$
begin
  if to_regclass('public.builds_skill_backup_018') is not null then
    execute 'delete from public.builds_skill_backup_018';
  end if;
  if to_regclass('public.proposal_build_backup_018') is not null then
    execute 'delete from public.proposal_build_backup_018';
  end if;
end;
$$;

-- ---------------------------------------------------------------------
-- 8. 경험치·레벨·칭호 다시 계산 (운영자는 빼고, 알림 없음, 원래 날짜로)
-- ---------------------------------------------------------------------
select public.recalc_all_xp(true);
-- 076: 유지 칭호를 남은 데이터로 다시 준다 (알림 없음, 운영자 제외 - 076 전 DB면 건너뜀)
do $$
begin
  if to_regprocedure('public.grant_kept_titles(uuid, boolean)') is not null then
    perform public.grant_kept_titles(p.id, true) from public.profiles p where p.role <> 'admin';
  end if;
end $$;
set constraints all immediate;
delete from public.notifications;

-- 운영자 계정·운영자 모드가 시작 때와 같은지 확인 (다르면 전체 되돌림)
do $$
begin
  if exists (
    select 1 from reset_admins a
    left join public.profiles p on p.id = a.id
    where p.id is null or p.role is distinct from a.role or p.operator_mode is distinct from a.operator_mode
  ) or (select count(*) from public.profiles where role = 'admin') <> (select count(*) from reset_admins) then
    raise exception '운영자 계정 또는 운영자 모드가 바뀌었습니다. 전부 되돌렸습니다.';
  end if;
end;
$$;

do $$ begin if exists (select 1 from pg_trigger where tgname = 'notifications_push') then execute 'alter table public.notifications enable trigger notifications_push'; end if; end $$;

-- ---------------------------------------------------------------------
-- 9. 결과 (이 표가 보이면 끝까지 실행된 것)
-- ---------------------------------------------------------------------
select '카운터' as "표", count(*) as "남은 개수" from public.counters
union all select '매치업 문서', count(*) from public.matchup_docs
union all select '문서 수정 기록', count(*) from public.doc_revisions
union all select '제안', count(*) from public.edit_proposals
union all select '빌드', count(*) from public.builds
union all select '빌드 추천·비추천', count(*) from public.build_votes
union all select '빌드 수정 기록 (038, 남은 공개 빌드마다 1줄 · 실행 전이면 0)', case when to_regclass('public.build_revisions') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.build_revisions', false, true, '')))[1]::text::integer end
union all select '빌드 기여자 (038, 실행 전이면 0)', case when to_regclass('public.build_editors') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.build_editors', false, true, '')))[1]::text::integer end
union all select '자유게시판 글', count(*) from public.posts
union all select '붙은 사진', count(*) from public.board_attachments
union all select '사진 정리 대기열 (다음 정리 때 파일 삭제)', count(*) from public.storage_trash
union all select '문서 댓글·답글', count(*) from public.doc_comments
union all select '오류 신고 (043 실행 전이면 0)', case when to_regclass('public.wiki_reports') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.wiki_reports', false, true, '')))[1]::text::integer end
union all select '장인 인증 신청 (046 실행 전이면 0)', case when to_regclass('public.influencer_applications') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.influencer_applications', false, true, '')))[1]::text::integer end
union all select '  └ 장인 표시·인증 대기·변경 예정이 남은 프로필 (046, 0이어야 함)', case when not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'influencer') then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.profiles where influencer is not null or nickname_state is not null', false, true, '')))[1]::text::integer end
union all select '장인 외부 링크 / 링크 신고 (047 실행 전이면 0)', case when to_regclass('public.ext_links') is null then 0 else (xpath('/row/c/text()', query_to_xml('select (select count(*) from public.ext_links) + (select count(*) from public.link_reports) as c', false, true, '')))[1]::text::integer end
union all select '장인 프로필 사진 / 사진 신고 / 바꾼 기록 (062 실행 전이면 0)', case when to_regclass('public.profile_photo_reports') is null then 0 else (xpath('/row/c/text()', query_to_xml('select (select count(*) from public.profiles where photo_path is not null) + (select count(*) from public.profile_photo_reports) + (select count(*) from public.profile_photo_changes) as c', false, true, '')))[1]::text::integer end
union all select '  └ 프로필 사진 정리 대기열 (062, 다음 정리 때 파일 삭제)', case when to_regclass('public.profile_photo_trash') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.profile_photo_trash', false, true, '')))[1]::text::integer end
union all select '장인 팔로우 / 호출 횟수 / 알림 대기 줄 (050 실행 전이면 0)', case when to_regclass('public.influencer_follows') is null then 0 else (xpath('/row/c/text()', query_to_xml('select (select count(*) from public.influencer_follows) + (select count(*) from public.follow_rate) + (select count(*) from public.follow_notify_queue) as c', false, true, '')))[1]::text::integer end
union all select '공지 알림 대기 줄 / 새 팔로워 센 기록 (051·052 실행 전이면 0)', (case when to_regclass('public.notice_notify_queue') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.notice_notify_queue', false, true, '')))[1]::text::integer end) + (case when to_regclass('public.new_follower_counted') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.new_follower_counted', false, true, '')))[1]::text::integer end)
union all select '빌드 저장·북마크 (066 실행 전이면 0)', case when to_regclass('public.build_bookmarks') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.build_bookmarks', false, true, '')))[1]::text::integer end
union all select '내 챔피언 등록 (080 실행 전이면 0)', case when to_regclass('public.user_champions') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.user_champions', false, true, '')))[1]::text::integer end
union all select '회원 팔로우 / 페이지 열림 알림 보낸 기록 (083 실행 전이면 0)', case when to_regclass('public.member_follows') is null then 0 else (xpath('/row/c/text()', query_to_xml('select (select count(*) from public.member_follows) + (select count(*) from public.member_page_notices) as c', false, true, '')))[1]::text::integer end
union all select '빌드 신뢰도 평가 (090 실행 전이면 0)', case when to_regclass('public.build_ratings') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.build_ratings', false, true, '')))[1]::text::integer end
union all select '상대법 요청 / 요청한 사람 / 요청 신고 (092 실행 전이면 0)', case when to_regclass('public.build_requests') is null then 0 else (xpath('/row/c/text()', query_to_xml('select (select count(*) from public.build_requests) + (select count(*) from public.build_request_members) + (select count(*) from public.build_request_reports) as c', false, true, '')))[1]::text::integer end
union all select '추천·회원 팔로우 알림 보낸 기록 (089 실행 전이면 0)', case when to_regclass('public.reaction_notices') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.reaction_notices', false, true, '')))[1]::text::integer end
union all select '탈퇴한 장인 닉네임 예약 (055 실행 전이면 0)', case when to_regclass('public.nickname_holds') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.nickname_holds', false, true, '')))[1]::text::integer end
union all select '알림', count(*) from public.notifications
union all select '  └ 게시판 신고 알림 report_received (045, 0이어야 함)', count(*) from public.notifications where kind = 'report_received'
union all select '문의 (032 실행 전이면 0)', case when to_regclass('public.inquiries') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.inquiries', false, true, '')))[1]::text::integer end
union all select '경험치 기록 (다시 계산)', count(*) from public.xp_events
union all select '칭호 (다시 계산)', count(*) from public.user_titles
union all select '경험치가 있는 사람', count(*) from public.profiles where xp > 0
union all select '경고 기록 (069 실행 전이면 0)', case when to_regclass('public.user_warnings') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.user_warnings', false, true, '')))[1]::text::integer end
union all select '활동 제한 기록 (068 실행 전이면 0)', case when to_regclass('public.user_restrictions') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.user_restrictions', false, true, '')))[1]::text::integer end
union all select '처리 기록 (moderation_log)', count(*) from public.moderation_log
union all select '휴대폰 알림을 켠 기기 (그대로, 037 실행 전이면 0)', case when to_regclass('public.push_subscriptions') is null then 0 else (xpath('/row/c/text()', query_to_xml('select count(*) as c from public.push_subscriptions', false, true, '')))[1]::text::integer end
union all select '웹 푸시 트리거 켜짐 (037 실행 전이면 0)', count(*) from pg_trigger where tgname = 'notifications_push' and tgenabled <> 'D'
union all select '프로필 (그대로)', count(*) from public.profiles
union all select '운영자 계정 (그대로)', count(*) from public.profiles where role = 'admin'
union all select '운영자 모드 켜짐 (그대로)', count(*) from public.profiles where role = 'admin' and operator_mode;

commit;
