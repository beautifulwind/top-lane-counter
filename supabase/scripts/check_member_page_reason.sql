-- =====================================================================
-- 한 회원의 /u/:id가 왜 「문서를 찾을 수 없습니다」인지 보는 조회 (읽기만 - 아무것도 바꾸지 않는다). SPEC 6-131
-- 084 실행 전·후 어느 때나 돌릴 수 있다(075 member_page·083 member_page_open만 씀).
-- 다른 회원을 보려면 맨 아래 「여기」 줄의 id만 바꾼다.
-- 닉네임 글자·이메일은 출력하지 않는다(닉네임은 있음/없음만).
-- 열리는 조건(075·083): 프로필 있음 · 닉네임 있음 · 비회원 아님 · 운영자(admin) 아님 · 장인 아님 · 지금 정지 아님 · 공개 빌드 ≥ 기준(5)
--   (장인이면 개인 페이지가 아니라 장인 페이지 - public_profile 칸을 본다)
-- =====================================================================
with target as (
  select '4d5eb179-b703-4b3a-b603-4742259dfbb8'::uuid as id   -- ← 여기
),
p as (select pr.* from public.profiles pr join target t on t.id = pr.id),
b as (
  select count(*) filter (where true) as all_builds,
         count(*) filter (where bd.status = 'approved' and c.status = 'approved') as public_builds,
         count(*) filter (where bd.status = 'approved' and c.status <> 'approved') as approved_on_closed_counter,
         count(*) filter (where bd.status = 'pending') as pending,
         count(*) filter (where bd.status = 'hidden') as hidden,
         count(*) filter (where bd.status = 'rejected') as rejected,
         count(*) filter (where bd.status = 'revision_requested') as revision,
         count(*) filter (where bd.status not in ('approved', 'pending', 'hidden', 'rejected', 'revision_requested')) as other
    from public.builds bd join public.counters c on c.id = bd.counter_id join target t on t.id = bd.author_id
),
need as (select coalesce(public.xp_rule('member_page_min_builds'), 5) as n)
select
  (select count(*) from p) = 1                                                      as "프로필 있음",
  (select role from p)                                                              as "role",
  (select influencer from p)                                                        as "influencer(장인 유형)",
  (select case when nickname is null then '없음' else '있음' end from p)            as "닉네임",
  (select is_guest from p)                                                          as "is_guest",
  (select public.active_restriction_id(id) from p)                                  as "active_restriction_id",
  b.all_builds                                                                      as "작성 빌드 전체",
  b.public_builds                                                                   as "공개 빌드(승인 빌드+승인 상대법)",
  need.n                                                                            as "기준 수",
  b.approved_on_closed_counter                                                      as "승인됐지만 상대법이 숨김·대기",
  b.pending || ' / ' || b.hidden || ' / ' || b.rejected || ' / ' || b.revision || ' / ' || b.other
                                                                                    as "대기 / 숨김 / 거절 / 재검토 / 기타",
  public.member_page((select id::text from target), 1) is not null                  as "member_page 열림",
  public.member_page_open((select id from target))                                  as "member_page_open 열림",
  public.public_profile((select id::text from target)) is not null                  as "장인 페이지(public_profile) 있음",
  case
    when not exists (select 1 from p)                                 then '프로필 없음 (없는 id 또는 탈퇴)'
    when (select influencer from p) is not null                       then '장인 - 개인 페이지가 아니라 장인 페이지 대상(장인 페이지 칸 확인)'
    when (select role from p) = 'admin'                               then '운영자(role admin) - 개인 페이지 대상 아님'
    when (select is_guest from p)                                     then '비회원'
    when (select nickname from p) is null                             then '닉네임 없음'
    when (select public.active_restriction_id(id) from p) is not null then '지금 활동 제한(정지) 중'
    when b.public_builds < need.n                                     then '공개 빌드 ' || b.public_builds || '개 < 기준 ' || need.n || '개'
    else '조건 충족 - 열려 있어야 함 (「member_page 열림」이 false면 알려 주세요)'
  end                                                                               as "판정"
from b, need;
