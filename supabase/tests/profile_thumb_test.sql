-- 로컬 검사 전용 (supabase/tests/run.sh). 실제 Supabase SQL Editor에서 실행하지 말 것.
-- 088: 장인 프로필 사진 썸네일(이름_thumb.webp|jpg) - 지금 장인 사진의 썸네일만 누구나 보임(원본과 같은 범위),
--      신청 사진·옛 사진·장인 해제 뒤 썸네일은 본인만, 지금 사진의 썸네일은 못 지움, 파일 수는 원본·썸네일 따로,
--      바꾸기·지우기·장인 해제·탈퇴 때 썸네일도 정리 대기열에, 정리 목록에서 지금 사진의 썸네일은 빠짐
\set ON_ERROR_STOP 1
\set QUIET 1
\set W '00000000-0000-0000-0000-000000000012'
\set X '00000000-0000-0000-0000-000000000013'
\set C '00000000-0000-0000-0000-000000000022'
insert into auth.users (id, email) values (:'W', 'w@x.com'), (:'X', 'x@x.com'), (:'C', 'c@x.com');
update public.profiles set nickname = 'Faker', influencer = 'pro', influencer_at = now() where id = :'W';
update public.profiles set nickname = '장인둘', influencer = 'creator', influencer_at = now() where id = :'X';
update public.profiles set nickname = '신청자' where id = :'C';

create function pg_temp.up(p_name text, p_mime text default 'image/webp', p_kb integer default 60) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
  values ('profile-photos', p_name, auth.uid(), auth.uid()::text, jsonb_build_object('mimetype', p_mime, 'size', p_kb * 1024));
$$;
create function pg_temp.seen(p text) returns integer language sql as $$
  select count(*)::integer from storage.objects where bucket_id = 'profile-photos' and name = p $$;
create function pg_temp.trash() returns text[] language sql security definer as $$
  select coalesce(array_agg(path order by path), '{}') from public.profile_photo_trash $$;
grant execute on all functions in schema pg_temp to anon, authenticated, service_role;

-- 1. 장인 W: 원본과 썸네일을 올리고 원본을 사진으로 정한다
set role authenticated;
set request.jwt.claim.sub = :'W';
select pg_temp.up(:'W' || '/p1.webp');
select pg_temp.up(:'W' || '/p1_thumb.webp', 'image/webp', 6);
select set_profile_photo(:'W' || '/p1.webp');
reset role;

set role anon;
set request.jwt.claim.sub = '';
select t.ok('비로그인: 지금 장인 사진과 그 썸네일 모두 보임', pg_temp.seen(:'W' || '/p1.webp') = 1 and pg_temp.seen(:'W' || '/p1_thumb.webp') = 1);
reset role;
set role authenticated;
set request.jwt.claim.sub = :'X';
select t.ok('다른 회원: 썸네일 보임', pg_temp.seen(:'W' || '/p1_thumb.webp') = 1);
set request.jwt.claim.sub = :'W';
select t.ok('지금 사진의 썸네일은 본인도 못 지움', not profile_photo_deletable(:'W' || '/p1_thumb.webp')
  and not profile_photo_deletable(:'W' || '/p1.webp'));
select t.ok('다른 이름은 그대로 지울 수 있음', profile_photo_deletable(:'W' || '/p2_thumb.webp'));
reset role;

-- 2. 썸네일 이름 규칙: 확장자가 다르거나 이름이 다르면 공개 아님
set role authenticated;
set request.jwt.claim.sub = :'W';
select pg_temp.up(:'W' || '/p1_thumb.jpg', 'image/jpeg', 6);
select pg_temp.up(:'W' || '/p1x_thumb.webp', 'image/webp', 6);
reset role;
set role anon;
set request.jwt.claim.sub = '';
select t.ok('확장자가 다른 썸네일·다른 이름은 비공개', pg_temp.seen(:'W' || '/p1_thumb.jpg') = 0 and pg_temp.seen(:'W' || '/p1x_thumb.webp') = 0);
reset role;
delete from storage.objects where name in (:'W' || '/p1_thumb.jpg', :'W' || '/p1x_thumb.webp');

-- 3. 파일 수: 원본·썸네일 따로 5개
set role authenticated;
set request.jwt.claim.sub = :'W';
select pg_temp.up(:'W' || '/p2.webp');
select pg_temp.up(:'W' || '/p2_thumb.webp', 'image/webp', 6);
select pg_temp.up(:'W' || '/p3.webp');
select pg_temp.up(:'W' || '/p3_thumb.webp', 'image/webp', 6);
select t.ok('원본 3 + 썸네일 3 = 6개여도 더 올릴 수 있음', profile_photo_upload_problem() is null);
select pg_temp.up(:'W' || '/p4.webp');
select pg_temp.up(:'W' || '/p5.webp');
select t.ok('원본이 5개면 멈춤 (예전과 같음)', profile_photo_upload_problem() like '올려 두고 쓰지 않은 사진이 많습니다%');
reset role;
delete from storage.objects where name in (:'W' || '/p4.webp', :'W' || '/p5.webp', :'W' || '/p3.webp', :'W' || '/p3_thumb.webp');

-- 4. 바꾸기: 옛 사진과 그 썸네일이 대기열에, 새 썸네일은 공개, 옛 썸네일은 비공개
set role authenticated;
set request.jwt.claim.sub = :'W';
select set_profile_photo(:'W' || '/p2.webp');
reset role;
select t.ok('바꾸면 옛 사진·옛 썸네일 대기열', pg_temp.trash() = array[:'W' || '/p1.webp', :'W' || '/p1_thumb.webp']);
set role anon;
set request.jwt.claim.sub = '';
select t.ok('새 썸네일 공개, 옛 썸네일 비공개', pg_temp.seen(:'W' || '/p2_thumb.webp') = 1 and pg_temp.seen(:'W' || '/p1_thumb.webp') = 0);
reset role;

-- 5. 정리 목록: 지금 사진의 썸네일은 빠지고, 옛 것·주인 없는 썸네일은 들어감
update storage.objects set created_at = now() - interval '25 hours' where bucket_id = 'profile-photos';
set role service_role;
select t.ok('정리 목록: 옛 사진·옛 썸네일 있음, 지금 사진·지금 썸네일 없음',
  (select :'W' || '/p1.webp' = any(l) and :'W' || '/p1_thumb.webp' = any(l)
          and not (:'W' || '/p2.webp' = any(l)) and not (:'W' || '/p2_thumb.webp' = any(l))
     from (select profile_photo_cleanup_list(100) l) x));
select t.ok('정리 끝: 옛 줄만 빠짐', profile_photo_cleanup_done(array[:'W' || '/p1.webp', :'W' || '/p1_thumb.webp', :'W' || '/p2_thumb.webp']) = 2);
reset role;
delete from storage.objects where name in (:'W' || '/p1.webp', :'W' || '/p1_thumb.webp');

-- 6. 신청 사진: 썸네일 이름 파일이 있어도 본인 말고는 못 봄
set role authenticated;
set request.jwt.claim.sub = :'C';
select apply_influencer('creator', '신청자', 'https://youtube.com/@c', 'c@mail.com');
select pg_temp.up(:'C' || '/a1.webp');
select pg_temp.up(:'C' || '/a1_thumb.webp', 'image/webp', 6);
select set_application_photo(:'C' || '/a1.webp');
select t.ok('신청자 본인은 자기 파일을 봄', pg_temp.seen(:'C' || '/a1_thumb.webp') = 1);
set request.jwt.claim.sub = :'X';
select t.ok('다른 회원: 신청 사진·그 썸네일 이름 파일 못 봄', pg_temp.seen(:'C' || '/a1.webp') = 0 and pg_temp.seen(:'C' || '/a1_thumb.webp') = 0);
reset role;
set role anon;
set request.jwt.claim.sub = '';
select t.ok('비로그인: 신청 사진 썸네일 이름 파일 못 봄', pg_temp.seen(:'C' || '/a1_thumb.webp') = 0);
reset role;

-- 7. 장인 해제: 사진·썸네일 대기열 + 비공개
truncate public.profile_photo_trash;
update public.profiles set influencer = null, influencer_at = null where id = :'W';
select t.ok('장인 해제: 사진·썸네일 대기열', pg_temp.trash() = array[:'W' || '/p2.webp', :'W' || '/p2_thumb.webp']);
set role anon;
set request.jwt.claim.sub = '';
select t.ok('장인 해제 뒤 썸네일 비공개', pg_temp.seen(:'W' || '/p2_thumb.webp') = 0);
reset role;

-- 8. 탈퇴: 사진·썸네일 대기열 (jpg 원본은 jpg 썸네일)
truncate public.profile_photo_trash;
set role authenticated;
set request.jwt.claim.sub = :'X';
select pg_temp.up(:'X' || '/q.jpg', 'image/jpeg');
select set_profile_photo(:'X' || '/q.jpg');
reset role;
delete from public.profiles where id = :'X';
select t.ok('탈퇴: jpg 사진·jpg 썸네일 대기열', pg_temp.trash() = array[:'X' || '/q.jpg', :'X' || '/q_thumb.jpg']);
