-- =====================================================================
-- 이미 공개 빌드 5개 이상인 회원에게 「개인 페이지가 열렸다」 알림을 한 번 보내기 (083 뒤, SPEC 6-129)
--   마이그레이션이 아니다. 1.4 화면이 웹에 올라간 뒤 원하는 때에 SQL Editor에서 직접 실행한다.
--
--   쓰는 법
--   (1) 이 파일을 그대로 통째로 실행 → 대상 인원 표만 나오고 아무것도 보내지 않는다(아래 보내기 = false).
--       맨 위 0번 확인용 조회만 골라 실행해도 같은 표가 나온다.
--   (2) 숫자가 맞으면 아래 「보내기」 줄의 false를 true로 바꿔 다시 통째로 실행 → 최대 300명에게 보낸다.
--   (3) 표 3번 「아직 안 받은 사람」이 0이 될 때까지 (2)를 반복한다(한 번에 300명 = 휴대폰 알림 요청이 한꺼번에 몰리지 않게).
--
--   중복 없음: 083의 member_page_notify가 member_page_notices(한 사람 한 줄)에 먼저 줄을 넣고, 이미 있으면 보내지 않는다.
--   자동 알림(빌드가 5개를 넘는 순간)과 같은 표·같은 함수를 쓰므로, 여러 번 실행하거나 자동 알림을 이미 받은 사람이 있어도 한 번뿐이다.
--   대상 = 지금 개인 페이지가 열린 회원(member_page와 같은 조건: 공개 빌드 5개 이상, 닉네임 있음, 장인·운영자·비회원·정지 중 제외)
--          중 아직 받지 않은 사람. 정지가 끝난 뒤 다시 실행하면 그때 열린 사람이 받는다.
--   푸시: 알림 설정 「공지」가 켜져 있고 웹 구독이나 앱 기기 토큰이 있는 사람에게만 간다(push_wanted). 끈 사람은 알림함에만.
--   이메일·닉네임은 출력하지 않는다(숫자만).
-- =====================================================================
do $chk$
begin
  if to_regprocedure('public.member_page_notify(uuid)') is null then
    raise exception '083(member_follows)을 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
end $chk$;

-- 0. 확인용 조회 (먼저): 대상 인원. 이 부분만 골라(드래그) 실행해도 된다 - 읽기만 한다
with open_m as (
  select p.id from public.profiles p where public.member_page_open(p.id)
), todo as (
  select o.id from open_m o where not exists (select 1 from public.member_page_notices s where s.user_id = o.id)
)
select ord as "순서", what as "항목", val as "값"
from (
  select 1 as ord, '지금 개인 페이지가 열린 회원' as what, (select count(*) from open_m)::text as val
  union all select 2, '이미 받은 사람 (자동 알림 + 일괄, 평생 한 번 기록)', (select count(*) from public.member_page_notices)::text
  union all select 3, '아직 안 받은 사람 = 보낼 대상', (select count(*) from todo)::text
  union all select 4, '그중 휴대폰 알림도 갈 사람 (공지 켜짐 + 웹 구독·앱 토큰)',
    (select count(*) from todo t where public.push_wanted(t.id, 'member_page_opened'))::text
  union all select 5, '한 번 실행에 보내는 최대 인원 / 다 보내려면 실행할 횟수',
    '300 / ' || ceil((select count(*) from todo) / 300.0)::text
) x
order by ord;

-- 보내기: false = 세기만, true = 보냄
do $send$
declare
  send constant boolean := false;
  batch constant integer := 300;
  n integer := 0;
  u uuid;
begin
  if not send then
    raise notice '보내기가 false라 아무것도 보내지 않았습니다. 아래 표를 확인한 뒤 true로 바꿔 실행해 주세요.';
    return;
  end if;
  for u in
    select p.id from public.profiles p
     where public.member_page_open(p.id)
       and not exists (select 1 from public.member_page_notices s where s.user_id = p.id)
     order by p.id
     limit batch
  loop
    if public.member_page_notify(u) then
      n := n + 1;
    end if;
  end loop;
  raise notice '이번에 보낸 사람: %명', n;
end $send$;

-- 1. 결과: 위와 같은 표 (SQL Editor는 마지막 표만 보여 준다. 보낸 뒤면 「아직 안 받은 사람」이 줄어 있다)
with open_m as (
  select p.id from public.profiles p where public.member_page_open(p.id)
), todo as (
  select o.id from open_m o where not exists (select 1 from public.member_page_notices s where s.user_id = o.id)
)
select ord as "순서", what as "항목", val as "값"
from (
  select 1 as ord, '지금 개인 페이지가 열린 회원' as what, (select count(*) from open_m)::text as val
  union all select 2, '이미 받은 사람 (자동 알림 + 일괄, 평생 한 번 기록)', (select count(*) from public.member_page_notices)::text
  union all select 3, '아직 안 받은 사람 = 보낼 대상', (select count(*) from todo)::text
  union all select 4, '그중 휴대폰 알림도 갈 사람 (공지 켜짐 + 웹 구독·앱 토큰)',
    (select count(*) from todo t where public.push_wanted(t.id, 'member_page_opened'))::text
  union all select 5, '한 번 실행에 보내는 최대 인원 / 다 보내려면 실행할 횟수',
    '300 / ' || ceil((select count(*) from todo) / 300.0)::text
) x
order by ord;
