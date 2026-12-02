-- =====================================================================
-- 084: 개인 페이지가 열린 회원 id만 골라 주는 읽기 함수 member_pages_open (2026-12-02, SPEC 6-131) - 새 읽기 함수 1개만.
--
-- >> 되돌리기 (rollback) - 문제가 생기면 SQL Editor에서 아래를 한 번에 실행한다(맨 앞 "-- "는 빼고). 083 상태로 돌아간다.
--    (084는 기존 함수·표·정책·데이터를 고치지 않았으므로 "변경 전 본문"이 없다 - 새로 만든 함수 1개만 지운다.)
--    되돌린 뒤 check_member_page_open_before.sql 1번이 「있음 · 없음」이면 정상.
--     begin;
--     drop function if exists public.member_pages_open(text[]);
--     commit;
--    ※ 083을 되돌려야 할 때는 084를 먼저 되돌린다(084가 083의 member_page_open을 부르므로, 083만 되돌리면 이 함수가 부를 때마다 오류).
--
-- 왜: 일반 회원 닉네임에 개인 페이지(/u/:id) 링크를 걸려면, 화면이 "이 사람의 페이지가 지금 열려 있는지"를 알아야 한다.
--   모르고 걸면 공개 빌드 5개 미만인 사람의 링크가 「문서를 찾을 수 없습니다」로 간다.
--   빌드·댓글·글 읽기 함수마다 작성자 칸을 더하는 대신(기존 함수 여러 개 수정), 화면이 한 쪽에 보이는 작성자 id를 모아
--   이 함수로 한 번에 묻는다. 기존 함수는 하나도 바꾸지 않는다.
--
-- 새 읽기 함수 member_pages_open(p_users text[]) returns jsonb
--   - stable, security definer, search_path '', anon·authenticated 실행(public 회수) - member_page(075)와 같은 권한 방식.
--   - 돌려주는 값: 받은 id 중 개인 페이지가 지금 열린 회원의 id만, 문자열 배열(받은 순서, 중복 없음). 예: ["4d5e...", ...]
--     id 말고는 아무것도 돌려주지 않는다(닉네임·빌드 수·이유 없음 - "닫힌 이유"도 알 수 없다).
--   - 열림 판단은 083의 내부 함수 member_page_open(uuid)를 그대로 부른다(조건을 새로 쓰지 않음).
--     member_page_open = member_page(075)와 같은 조건: 닉네임 있음 · 비회원 아님 · 운영자(role admin) 아님 · 장인 아님 ·
--     지금 활동 제한(정지) 중 아님 · 공개 빌드(승인 빌드 + 승인 상대법) xp_rules.member_page_min_builds(5)개 이상.
--     숨김·대기·거절·재검토 빌드, 숨기거나 대기 중인 상대법의 빌드는 세지 않는다.
--     장인은 여기서 빠진다(장인은 예전처럼 장인 링크) - 둘이 겹치지 않는다.
--   - 모양이 틀린 id·null·없는 사람·탈퇴는 조용히 빠진다(오류 없음). null·빈 배열이면 [].
--   - 한 번에 최대 100개(중복·모양 틀린 것 포함 받은 칸 수 기준). 넘으면 오류(22023) - 화면은 한 쪽(20개 안팎)씩 묻는다.
--   - 부른 사람(비로그인·로그인·본인·운영자)과 관계없이 같은 응답.
--
-- 바꾸지 않는 것: 기존 함수(member_page·member_page_open 포함)·표·트리거·정책·권한·허용 목록·데이터 전부.
--   새 함수는 stable이라 068 쓰기 함수 검사 대상이 아니다 → 쓰기 함수 107 / 첫 줄 검사 32 / 허용 목록 75 그대로, 읽기 함수 72 → 73.
-- 옛 앱 1.1·1.2·1.3: 이 함수를 부르지 않으므로 달라지는 것 없음. 웹 화면도 이번에는 부르지 않는다(다음 단계에서 연결).
--
-- 실행 전 supabase/scripts/check_member_page_open_before.sql, 실행 뒤 check_member_page_open_after.sql.
-- 083까지 실행한 DB에서 SQL Editor에 통째로 붙여넣어 "한 번" 실행한다(두 번째는 맨 앞 확인에서 멈춘다).
-- =====================================================================
begin;

do $chk$
begin
  if to_regprocedure('public.member_page_open(uuid)') is null or to_regprocedure('public.member_page(text, integer)') is null then
    raise exception '083(member_page_open)·075(member_page)를 먼저 실행해야 합니다. 실행을 멈춥니다.';
  end if;
  if to_regprocedure('public.member_pages_open(text[])') is not null then
    raise exception 'member_pages_open이 이미 있습니다(084를 이미 실행함). 실행을 멈춥니다.';
  end if;
end $chk$;

create function public.member_pages_open(p_users text[])
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_users is null or cardinality(p_users) = 0 then
    return '[]'::jsonb;
  end if;
  if cardinality(p_users) > 100 then
    raise exception '한 번에 100명까지만 확인할 수 있습니다.' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(x.id::text order by x.n)
      from (select u.id, min(u.n) as n
              from (select case when v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then v::uuid end as id, o as n
                      from unnest(p_users) with ordinality as t(v, o)) u
             where u.id is not null
             group by u.id) x
     where public.member_page_open(x.id)
  ), '[]'::jsonb);
end;
$$;
comment on function public.member_pages_open(text[]) is
  '084 개인 페이지가 열린 회원 id만 (SPEC 6-131): 받은 id(최대 100개) 중 member_page_open이 참인 것만 문자열 배열로. id 말고는 돌려주지 않음';
revoke all on function public.member_pages_open(text[]) from public;
grant execute on function public.member_pages_open(text[]) to anon, authenticated;

commit;
