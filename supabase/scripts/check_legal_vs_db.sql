-- =====================================================================
-- 방침·약관 ↔ 운영 DB 대조 (SPEC 6-155) - 읽기만 하고 아무것도 바꾸지 않는다.
-- 개수·참거짓·날짜·규칙 값만 나온다. 닉네임·이메일·글 내용·계정 id는 출력하지 않는다.
-- [가] [나] [다]를 각각 따로 골라 SQL Editor에서 실행한다(SQL Editor는 마지막 결과만 보여 준다). 어느 순서로 해도 된다.
--
-- 정상 값 기준
--   [가] 보관 기간을 넘긴 줄: 모두 0. 매일 정리(한국 04:00~05:00 = UTC 19:00~20:00, 장인 작업은 한국 12:00 = UTC 03:00) 직전이면
--        경계에 걸친 몇 줄이 남을 수 있다 → 다음 날 다시 보면 0이어야 한다. 0이 아닌 줄이 계속 남으면 [나]에서 그 작업을 본다.
--        12번(사진 바꾼 시각)은 086 전에는 0이 아닐 수 있다(086 + 다음 장인 작업 뒤 0).
--        16번(탈퇴 장인 닉네임이 든 팔로워 알림)·17번(껍데기 글 숨김 사유)은 086 전에 탈퇴한 사람 몫이면 남는다(16번은 90일 안에 자연히 0).
--        16번은 「지금 장인이 아닌 닉네임」을 세므로 장인 인증이 해제된 사람의 알림도 함께 센다(참고 값).
--   [나] 정리 작업 12개: active 모두 t, fail_7d 모두 0, last_ok가 하루 안(매분 작업 2개는 몇 분 안).
--        목록: cleanup-guests, follow-notify, influencer-daily, media-cleanup, new-follower-digest, notice-notify,
--              purge-deleted-writings, purge-old-build-revisions, purge-old-inquiries, purge-old-moderation-log, purge-old-notifications,
--              purge-wiki-reports. 빠진 작업이 있으면 그 보관 기간 약속이 지켜지지 않는 것 - 알려 주기.
--   [다] 규칙 값: 방침과 같아야 한다 - build_revision_keep_days 365, deleted_writing_keep_days 365, error_report_keep_days 365,
--        guest_empty_days 30, guest_idle_days 90, influencer_keep_days 365, influencer_nickname_hold_days 30, inquiry_keep_days 180,
--        member_page_min_builds 5, moderation_log_keep_days 365, nickname_change_days 30, notification_keep_days 90.
-- =====================================================================

-- [가] [나] [다]를 각각 따로 골라 SQL Editor에서 실행한다 (SQL Editor는 마지막 결과만 보여 준다).
-- =====================================================================

-- [가] 보관 기간을 넘긴 기록이 남아 있는지 (모두 0이어야 정상. 매일 정리 직전이면 1일치 정도는 남을 수 있다)
select * from (values
  ('01 알림 90일 초과',            (select count(*) from public.notifications where created_at < now() - interval '91 days')),
  ('02 운영진 처리 기록 1년 초과',   (select count(*) from public.moderation_log where created_at < now() - interval '366 days')),
  ('03 문의 180일 초과',           (select count(*) from public.inquiries where coalesce(answered_at, created_at) < now() - interval '181 days')),
  ('04 지운 글 1년 초과',          (select count(*) from public.posts where deleted_at < now() - interval '366 days')),
  ('05 지운 댓글 1년 초과(답글 없는 것)', (select count(*) from public.post_comments c where c.deleted_at < now() - interval '366 days'
                                         and not exists (select 1 from public.post_comments r where r.parent_id = c.id and r.deleted_at is null))),
  ('06 지운 문서 댓글 1년 초과(답글 없는 것)', (select count(*) from public.doc_comments c where c.deleted_at < now() - interval '366 days'
                                         and not exists (select 1 from public.doc_comments r where r.parent_id = c.id and r.deleted_at is null))),
  ('07 빌드 수정 기록 1년 초과',     (select count(*) from public.build_revisions where created_at < now() - interval '366 days')),
  ('08 처리한 오류 신고 1년 초과',   (select count(*) from public.wiki_reports where status <> 'open' and handled_at < now() - interval '366 days')),
  ('09 끝난 장인 신청 1년 초과',     (select count(*) from public.influencer_applications where status not in ('pending','approved')
                                         and coalesce(revoked_at, ended_at) < now() - interval '366 days')),
  ('10 탈퇴 장인 닉네임 예약 기한 지남', (select count(*) from public.nickname_holds where hold_until < now() - interval '1 day')),
  ('11 새 팔로워 센 기록 30일 초과',  (select count(*) from public.new_follower_counted where counted_at < now() - interval '31 days')),
  ('12 사진 바꾼 시각 2일 초과 (방침: 이틀)', (select count(*) from public.profile_photo_changes where created_at < now() - interval '2 days')),
  ('13 정리 기한 지난 비회원 계정',   (select count(*) from public.profiles p join auth.users u on u.id = p.id
                                         where u.is_anonymous and p.is_guest and p.role <> 'admin'
                                           and p.last_seen_at < now() - make_interval(days =>
                                               case when public.guest_has_records(p.id) then 91 else 31 end))),
  ('14 끝난 장인 신청에 남은 공식 이메일·라이엇 닉네임', (select count(*) from public.influencer_applications
                                         where status <> 'pending' and (official_email is not null or riot_id is not null))),
  ('15 해제·탈퇴된 신청에 남은 중복 방지 해시', (select count(*) from public.influencer_applications
                                         where status not in ('pending','approved') and riot_key is not null)),
  ('16 [탈퇴 장인] 닉네임이 든 팔로워 알림 (지금 장인이 아닌 닉네임)', (select count(*) from public.notifications n
                                         where n.kind = 'followed_build_created'
                                           and not exists (select 1 from public.profiles p where p.influencer is not null
                                                            and n.message like '%장인 ' || p.nickname || '의 %'))),
  ('17 탈퇴 등으로 작성자가 비고 본문만 지운 글에 남은 숨김 사유', (select count(*) from public.posts
                                         where author_id is null and title = '' and hidden_note is not null))
) t(item, n) order by 1;

-- [나] 매일 정리 작업이 등록·동작하는지 (pg_cron). active가 모두 t, 최근 7일 실패 0이어야 정상
select j.jobname, j.schedule, j.active,
       (select count(*) from cron.job_run_details d where d.jobid = j.jobid and d.start_time > now() - interval '7 days' and d.status <> 'succeeded') as fail_7d,
       (select max(d.start_time) from cron.job_run_details d where d.jobid = j.jobid and d.status = 'succeeded') as last_ok
  from cron.job j order by j.jobname;

-- [다] 보관 기간 값 (방침과 같은지: 90·365·180·365·365·365·365·30·30·90)
select key, value from public.xp_rules
 where key in ('notification_keep_days','moderation_log_keep_days','inquiry_keep_days','deleted_writing_keep_days',
               'build_revision_keep_days','error_report_keep_days','influencer_keep_days','influencer_nickname_hold_days',
               'guest_empty_days','guest_idle_days','nickname_change_days','member_page_min_builds')
 order by key;
