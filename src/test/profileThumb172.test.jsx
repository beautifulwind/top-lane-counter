// 6-172 장인 프로필 사진 썸네일: 작은 표시는 썸네일(없으면 원본), 큰 표시는 원본, 한 번에 서명(일부 실패해도 나머지는 보임),
// 바꾸기·지우기 때 썸네일도 지움, 신청 사진은 썸네일 없음, 서명 주소는 메모리에만(기기 저장·화면 데이터 기억에 없음).
// 장인 해제·탈퇴·운영자 삭제 때 썸네일 정리는 DB 트리거가 한다 → supabase/tests/profile_thumb_test.sql
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import ProfilePhoto from '../components/ProfilePhoto';
import {
  changeApplicationPhoto, changeProfilePhoto, deleteMyProfilePhoto, isThumbPath, peekProfilePhotoUrl,
  profileThumbUrl, removeProfilePhoto, thumbPathOf,
} from '../api/profilePhoto';
import { PROFILE_THUMB_SIDE } from '../lib/imageCompress';
import { readScreenCache, screenCacheKeys } from '../lib/screenCache';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeLogin, fakeState } from './fakeSupabase';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const B = 'profile-photos';
const src = (el) => el?.getAttribute('src') ?? '';
const imgs = () => [...document.querySelectorAll('img')];
const allSigned = () => fakeState.signCalls.flat();
// jsdom에는 canvas가 없어서 줄이기만 흉내 (형식은 mime대로)
const stubCanvas = ({ thumbType } = {}) => {
  vi.spyOn(globalThis, 'createImageBitmap').mockImplementation(async () => ({ width: 800, height: 600 }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ({ fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' }));
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(function toBlob(cb, type) {
    const small = this.width <= PROFILE_THUMB_SIDE;
    cb(new Blob(['x'], { type: small && thumbType ? thumbType : type }));
  });
};
if (typeof globalThis.createImageBitmap !== 'function') globalThis.createImageBitmap = async () => ({ width: 1, height: 1 });
const jpg = () => new File([new Uint8Array(10)], 'me.jpg', { type: 'image/jpeg' });
const INF = 'u-inf';
const asInfluencer = (extra = {}) => fakeLogin(INF, { nickname: '장인님', level: 3, main_title: null, influencer: 'creator', photo_path: null, ...extra });

// ---------------- 경로 규칙 ----------------

test('썸네일 경로 규칙: 사용자id/이름.webp → 사용자id/이름_thumb.webp (jpg는 jpg), 썸네일·다른 형식은 null', () => {
  expect(thumbPathOf('u1/abc.webp')).toBe('u1/abc_thumb.webp');
  expect(thumbPathOf('u1/abc.jpg')).toBe('u1/abc_thumb.jpg');
  expect(thumbPathOf('u1/abc_thumb.webp')).toBeNull();
  expect(thumbPathOf('u1/abc.png')).toBeNull();
  expect(thumbPathOf(null)).toBeNull();
  expect(isThumbPath('u1/abc_thumb.jpg')).toBe(true);
  expect(isThumbPath('u1/abc.jpg')).toBe(false);
});

// ---------------- 읽기: 썸네일 있으면 썸네일, 없으면 원본 ----------------

test('작은 표시: 썸네일이 있으면 썸네일, 없으면 원본 — 썸네일과 원본은 한 번에 서명', async () => {
  fakeState.thumbs.add('a/1_thumb.webp');
  render(<><ProfilePhoto small path="a/1.webp" alt="있음" /><ProfilePhoto small path="b/2.webp" alt="없음" /></>);
  await waitFor(() => expect(src(screen.getByAltText('있음'))).toContain(`${B}/a/1_thumb.webp`));
  await waitFor(() => expect(src(screen.getByAltText('없음'))).toContain(`${B}/b/2.webp`));
  expect(screen.getByAltText('있음').getAttribute('width')).toBe('160');
  expect(screen.getByAltText('없음').getAttribute('width')).toBe('512');
  expect(fakeState.signCalls).toHaveLength(1); // 왕복 한 번
  expect(fakeState.signCalls[0].sort()).toEqual(['a/1.webp', 'a/1_thumb.webp', 'b/2.webp', 'b/2_thumb.webp']);
});

test('없는 썸네일은 잠깐 기억해 다음 화면에서는 원본만 묻는다', async () => {
  expect(await profileThumbUrl('b/2.webp')).toEqual({ url: expect.stringContaining('b/2.webp'), path: 'b/2.webp' });
  expect(await profileThumbUrl('b/2.webp')).toEqual({ url: expect.stringContaining('b/2.webp'), path: 'b/2.webp' });
  expect(allSigned().filter((p) => p === 'b/2_thumb.webp')).toHaveLength(1);
});

test('요청 자체가 실패하면 「썸네일 없음」으로 기억하지 않는다 (다음에 다시 물음)', async () => {
  fakeState.thumbs.add('a/1_thumb.webp');
  fakeState.signError = 'network';
  expect((await profileThumbUrl('a/1.webp')).url).toBeNull();
  fakeState.signError = null;
  expect(await profileThumbUrl('a/1.webp')).toEqual({ url: expect.stringContaining('a/1_thumb.webp'), path: 'a/1_thumb.webp' });
});

test('썸네일 그림이 깨지면 원본으로 바꾼다', async () => {
  fakeState.thumbs.add('a/1_thumb.webp');
  render(<ProfilePhoto small path="a/1.webp" alt="사진" fallback={<span>기본</span>} />);
  await waitFor(() => expect(src(screen.getByAltText('사진'))).toContain('a/1_thumb.webp'));
  fireEvent.error(screen.getByAltText('사진'));
  await waitFor(() => expect(src(screen.getByAltText('사진'))).toContain(`${B}/a/1.webp`));
  expect(screen.queryByText('기본')).toBeNull();
});

test('큰 표시(small 없음)는 썸네일이 있어도 원본만 (썸네일은 묻지도 않음)', async () => {
  fakeState.thumbs.add('a/1_thumb.webp');
  render(<ProfilePhoto path="a/1.webp" alt="큰" className="inf-hero-photo" />);
  await waitFor(() => expect(src(screen.getByAltText('큰'))).toContain(`${B}/a/1.webp`));
  expect(allSigned()).toEqual(['a/1.webp']);
});

test('작은 표시만 small: 홈 장인(56px)·장인 목록(44px)·빌드 작성자(24px). 프로필(64px)·마이페이지·운영자 화면은 원본', () => {
  const read = (f) => readFileSync(`src/${f}`, 'utf8');
  for (const f of ['components/HomeInfluencers.jsx', 'components/InfluencerRow.jsx', 'components/BuildAuthorName.jsx']) {
    expect(read(f)).toMatch(/<ProfilePhoto small\b/);
  }
  for (const f of ['components/MemberProfile.jsx', 'pages/PublicProfile.jsx', 'pages/Me.jsx', 'pages/admin/AdminMember.jsx',
    'pages/admin/AdminInfluencers.jsx', 'components/ProfilePhotoReportAdmin.jsx', 'components/ProfilePhoto.jsx']) {
    expect(read(f)).not.toMatch(/<ProfilePhoto small\b/);
  }
});

test('/builds 장인 카드(작은 사진): 썸네일이 있으면 썸네일, 없는 장인은 원본', async () => {
  const GD = { id: 11, target_champion: 'Darius', counter_champion: 'Garen', status: 'approved' };
  const inf = (nickname, photo_path) => ({ nickname, level: 5, main_title: null, influencer: 'streamer', photo_path });
  TABLES.builds = [
    fakeBuild(201, inf('썸있음', 'u-1/p.webp'), { up_count: 3, counter: GD, counter_id: 11 }),
    fakeBuild(202, inf('썸없음', 'u-2/p.jpg'), { up_count: 2, counter: GD, counter_id: 11 }),
  ];
  fakeState.thumbs.add('u-1/p_thumb.webp');
  render(<MemoryRouter initialEntries={['/builds']}><AppRoutes /></MemoryRouter>);
  await waitFor(() => expect(document.querySelectorAll('img.author-photo')).toHaveLength(2));
  const photos = [...document.querySelectorAll('img.author-photo')].map(src);
  expect(photos.some((s) => s.includes('u-1/p_thumb.webp'))).toBe(true);
  expect(photos.some((s) => s.includes('u-2/p.jpg') && !s.includes('_thumb'))).toBe(true);
  // 서명 주소는 화면 데이터 기억(6-171)에 들어가지 않는다 (경로만)
  const cached = JSON.stringify(screenCacheKeys().map((k) => readScreenCache(k, Infinity)));
  expect(cached).toContain('u-1/p.webp');
  expect(cached).not.toContain('token=');
  expect(cached).not.toContain('fake.storage');
});

// ---------------- 한 번에 서명: 일부 실패 ----------------

test('한 번에 서명할 때 일부가 실패해도 나머지 사진은 보인다 (실패한 것만 기본 모양)', async () => {
  fakeState.thumbs.add('a/1_thumb.webp');
  fakeState.thumbs.add('c/3_thumb.webp');
  fakeState.signFail.add('b/2.webp'); // 원본도 썸네일도 못 받음
  fakeState.signFail.add('c/3_thumb.webp'); // 썸네일만 못 받음 → 원본
  render(
    <>
      <ProfilePhoto small path="a/1.webp" alt="하나" fallback={<span>하나없음</span>} />
      <ProfilePhoto small path="b/2.webp" alt="둘" fallback={<span>둘없음</span>} />
      <ProfilePhoto small path="c/3.webp" alt="셋" fallback={<span>셋없음</span>} />
    </>,
  );
  await waitFor(() => expect(src(screen.getByAltText('하나'))).toContain('a/1_thumb.webp'));
  await waitFor(() => expect(src(screen.getByAltText('셋'))).toContain(`${B}/c/3.webp`));
  expect(screen.getByText('둘없음')).toBeDefined();
  expect(screen.queryByAltText('둘')).toBeNull();
  expect(fakeState.signCalls).toHaveLength(1);
});

// ---------------- 올리기·바꾸기·지우기 ----------------

test('장인 사진 바꾸기: 원본 다음에 같은 이름_thumb로 160px 썸네일(같은 형식)을 올리고, 옛 사진·옛 썸네일을 지운다', async () => {
  stubCanvas();
  asInfluencer({ photo_path: `${INF}/old.webp` });
  const path = await changeProfilePhoto(INF, jpg(), `${INF}/old.webp`);
  expect(fakeState.uploads.map((u) => u.path)).toEqual([path, thumbPathOf(path)]);
  expect(fakeState.uploads[1].mime).toBe(fakeState.uploads[0].mime);
  const order = fakeState.rpcCalls.map((c) => c.name);
  expect(order).toContain('set_profile_photo'); // 정하기가 성공한 뒤 썸네일 (파일 수 검사는 원본이 먼저)
  expect(fakeState.removed.map((r) => r.path)).toEqual([`${INF}/old.webp`, `${INF}/old_thumb.webp`]);
});

test('썸네일을 같은 형식으로 못 만들면 썸네일 없이 바꾸기만 성공 (화면은 원본)', async () => {
  stubCanvas({ thumbType: 'image/png' });
  asInfluencer();
  const path = await changeProfilePhoto(INF, jpg(), null);
  expect(fakeState.uploads.map((u) => u.path)).toEqual([path]);
});

test('정하기가 실패하면 썸네일은 올리지 않는다', async () => {
  stubCanvas();
  asInfluencer();
  fakeState.rpcError = '프로필 사진은 하루에 10번까지 바꿀 수 있습니다. 내일 다시 해 주세요.';
  await expect(changeProfilePhoto(INF, jpg(), null)).rejects.toThrow('하루에 10번까지');
  expect(fakeState.uploads.filter((u) => isThumbPath(u.path))).toHaveLength(0);
});

test('내 사진 지우기: 사진과 썸네일을 함께 지운다', async () => {
  asInfluencer({ photo_path: `${INF}/old.jpg` });
  await deleteMyProfilePhoto(`${INF}/old.jpg`);
  expect(fakeState.removed.map((r) => r.path)).toEqual([`${INF}/old.jpg`, `${INF}/old_thumb.jpg`]);
});

test('운영자 삭제 뒤에는 그 사람의 원본·썸네일 주소를 모두 버린다 (파일 정리는 DB 트리거 → 대기열)', async () => {
  fakeState.thumbs.add('u-x/p_thumb.webp');
  await profileThumbUrl('u-x/p.webp');
  expect(peekProfilePhotoUrl('u-x/p_thumb.webp')).not.toBeNull();
  fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });
  TABLES.profiles.push({ id: 'u-x', nickname: '엑스', role: 'user', influencer: 'creator', photo_path: 'u-x/p.webp' });
  await removeProfilePhoto('u-x', '부적절');
  expect(peekProfilePhotoUrl('u-x/p_thumb.webp')).toBeNull();
  expect(peekProfilePhotoUrl('u-x/p.webp')).toBeNull();
});

test('신청 사진(심사 중 비공개)은 썸네일을 만들지 않는다', async () => {
  stubCanvas();
  fakeLogin('u-app', { nickname: '신청자', level: 1, main_title: null, influencer: null, photo_path: null });
  TABLES.influencer_applications.push({ id: 1, user_id: 'u-app', status: 'pending', photo_path: 'u-app/old.webp' });
  const path = await changeApplicationPhoto('u-app', jpg(), 'u-app/old.webp');
  expect(fakeState.uploads.map((u) => u.path)).toEqual([path]);
  expect(fakeState.uploads.some((u) => isThumbPath(u.path))).toBe(false);
  expect(fakeState.removed.map((r) => r.path)).toEqual(['u-app/old.webp']); // 신청 사진은 썸네일 경로를 건드리지 않음
});

// ---------------- 서명 주소는 기기에 저장하지 않는다 ----------------

test('서명 주소는 localStorage·sessionStorage에 쓰지 않는다', async () => {
  const writes = [];
  const orig = Storage.prototype.setItem;
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function setItem(k, v) { writes.push(`${k}=${v}`); return orig.call(this, k, v); });
  fakeState.thumbs.add('a/1_thumb.webp');
  render(<><ProfilePhoto small path="a/1.webp" alt="작은" /><ProfilePhoto path="a/1.webp" alt="큰" /></>);
  await waitFor(() => expect(src(screen.getByAltText('작은'))).toContain('token='));
  await waitFor(() => expect(src(screen.getByAltText('큰'))).toContain('token='));
  expect(writes.filter((w) => /token=|fake\.storage/.test(w))).toEqual([]);
  const stored = [localStorage, sessionStorage].flatMap((s) => Object.keys(s).map((k) => s.getItem(k))).join('\n');
  expect(stored).not.toMatch(/token=|fake\.storage/);
  expect(imgs()).toHaveLength(2);
});

// ---------------- 일괄 스크립트 (scripts/make-profile-thumbs.mjs) — 순수 함수만 (운영에는 연결하지 않음) ----------------

test('일괄 스크립트: 기본은 점검(쓰기 없음), --write·--limit만 받음, 키는 환경 변수로만', async () => {
  const script = await import('../../scripts/make-profile-thumbs.mjs');
  expect(script.parseArgs([])).toEqual({ write: false, limit: Infinity });
  expect(script.parseArgs(['--write', '--limit', '3'])).toEqual({ write: true, limit: 3 });
  expect(() => script.parseArgs(['--limit', '0'])).toThrow();
  expect(() => script.parseArgs(['--force'])).toThrow('모르는 옵션');
  expect(() => script.readEnv({})).toThrow('SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY');
  expect(script.readEnv({ SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k' })).toEqual({ url: 'u', key: 'k' });
  const text = readFileSync('scripts/make-profile-thumbs.mjs', 'utf8');
  expect(text).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // 키(JWT)가 코드에 없음
  expect(text).not.toMatch(/dotenv|\.env['"]/); // .env 파일을 읽지 않음
});

test('일괄 스크립트: 화면과 같은 경로 규칙, 썸네일이 이미 있으면 건너뜀, 남의 폴더·규칙 밖 이름은 대상 아님', async () => {
  const script = await import('../../scripts/make-profile-thumbs.mjs');
  for (const p of ['u1/a.webp', 'u1/a.jpg', 'u1/a_thumb.webp', 'u1/a.png']) expect(script.thumbPathOf(p)).toBe(thumbPathOf(p));
  expect(script.THUMB_SIDE).toBe(PROFILE_THUMB_SIDE);
  const { targets, skipped } = script.planThumbs(
    [{ id: 'u1', photo_path: 'u1/a.webp' }, { id: 'u2', photo_path: 'u2/b.jpg' }, { id: 'u3', photo_path: 'u9/c.webp' }, { id: 'u4', photo_path: 'u4/d.png' }],
    new Set(['u2/b_thumb.jpg']),
  );
  expect(targets).toEqual([{ id: 'u1', path: 'u1/a.webp', thumb: 'u1/a_thumb.webp' }]);
  expect(skipped).toEqual({ hasThumb: 1, badName: 2 });
});
