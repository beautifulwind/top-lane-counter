// SPEC 6-133: 마이페이지 개인 페이지 「잠금 카드」 — 공개 빌드가 기준(xp_rules member_page_min_builds) 미만이면 자물쇠·문구·지금 n/기준·진행 막대·[빌드 쓰러 가기]
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeLogin, fakeState } from './fakeSupabase';

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  TABLES.xp_rules = TABLES.xp_rules.filter((r) => r.key !== 'member_page_min_builds'); // 기준 값을 바꾸는 검사가 다른 검사에 남지 않게
});

const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const ME = 'u-old';
const profileOf = (id) => TABLES.profiles.find((p) => p.id === id);
function addBuilds(n, extra = {}) {
  const base = TABLES.builds.find((b) => b.id === 102);
  for (let i = 0; i < n; i++) {
    TABLES.builds.push({
      ...structuredClone(base), id: 3000 + TABLES.builds.length, author_id: ME, author: { nickname: '기존유저', level: 1, main_title: null },
      status: 'approved', counter: { ...base.counter, status: 'approved' }, ...extra,
    });
  }
}
const lock = () => screen.findByRole('region', { name: /개인 페이지는 빌드 \d+개를 작성하면 열립니다/ });
const noLock = () => screen.queryByRole('region', { name: /개인 페이지는 빌드/ });

test('잠금 카드: 자물쇠·문구·지금 2/5·진행 막대·[빌드 쓰러 가기]·세는 기준 안내', async () => {
  addBuilds(2);
  fakeLogin(ME);
  start('/me');
  const card = await lock();
  expect(card.querySelector('svg')).toBeTruthy(); // 자물쇠
  expect(within(card).getByRole('heading').textContent).toContain('내 개인 페이지는 빌드 5개를 작성하면 열립니다');
  expect(card.textContent).toContain('지금 2/5');
  const bar = within(card).getByRole('progressbar', { name: '개인 페이지 열림까지' });
  expect([bar.getAttribute('aria-valuenow'), bar.getAttribute('aria-valuemax'), bar.getAttribute('aria-valuetext')]).toEqual(['2', '5', '2/5']);
  expect(bar.firstChild.style.width).toBe('40%');
  expect(card.textContent).toContain('승인된 빌드만 셉니다. 승인 대기·숨김·거절된 빌드는 세지 않습니다.');
  expect(within(card).getByRole('link', { name: '빌드 쓰러 가기' }).getAttribute('href')).toBe('/');
  expect(screen.queryByRole('link', { name: '내 개인 페이지 보기' })).toBeNull();
});

test('빌드가 하나도 없어도 0/5로 잠금 카드가 보인다', async () => {
  fakeLogin(ME);
  start('/me');
  const card = await lock();
  expect(card.textContent).toContain('지금 0/5');
  expect(within(card).getByRole('progressbar').firstChild.style.width).toBe('0%');
});

test('세는 것은 승인된 빌드(상대법도 승인)뿐 — 숨김·대기·거절·숨긴 상대법의 빌드는 안 센다', async () => {
  addBuilds(1);
  addBuilds(1, { status: 'hidden' });
  addBuilds(1, { status: 'pending' });
  addBuilds(1, { status: 'rejected' });
  addBuilds(1, { counter: { ...TABLES.builds.find((b) => b.id === 102).counter, status: 'hidden' } });
  fakeLogin(ME);
  start('/me');
  expect((await lock()).textContent).toContain('지금 1/5');
});

test('기준 숫자는 xp_rules member_page_min_builds에서 읽는다 (6으로 바꾸면 6)', async () => {
  TABLES.xp_rules.push({ key: 'member_page_min_builds', value: 6 });
  addBuilds(3);
  fakeLogin(ME);
  start('/me');
  const card = await lock();
  expect(card.textContent).toContain('빌드 6개를 작성하면 열립니다');
  expect(card.textContent).toContain('지금 3/6');
  expect(within(card).getByRole('progressbar').firstChild.style.width).toBe('50%');
});

test('기준 이상(5개)이면 잠금 카드는 없고 예전처럼 「내 개인 페이지 보기」', async () => {
  addBuilds(5);
  fakeLogin(ME);
  start('/me');
  const box = await screen.findByRole('region', { name: '공개 빌드 진행 안내' });
  expect(within(box).getByRole('link', { name: '내 개인 페이지 보기' }).getAttribute('href')).toBe(`/u/${ME}`);
  expect(box.textContent).toContain('공개 빌드 5/5 — 달성했습니다');
  expect(noLock()).toBeNull();
});

test('활동 제한 중: 5개 미만이면 5개 안내만(제한 이유는 말하지 않음), 5개 이상이면 기존 제한 안내', async () => {
  fakeState.restriction = { id: 1, reason: '검사', ends_at: '2999-01-01T00:00:00Z' };
  addBuilds(2);
  fakeLogin(ME);
  start('/me');
  const card = await lock();
  expect(card.textContent).not.toMatch(/제한/);
  cleanup();
  addBuilds(3);
  start('/me');
  const box = await screen.findByRole('region', { name: '공개 빌드 진행 안내' });
  expect(await within(box).findByText('활동 제한 중에는 개인 페이지가 공개되지 않습니다.')).toBeTruthy();
  expect(noLock()).toBeNull();
});

test('장인·비회원·닉네임 없는 회원·운영자에게는 잠금 카드가 없다', async () => {
  addBuilds(2);
  profileOf(ME).influencer = 'creator';
  fakeLogin(ME);
  start('/me');
  await screen.findByRole('heading', { level: 1 });
  expect(noLock()).toBeNull();
  cleanup();
  profileOf(ME).influencer = null;
  profileOf(ME).nickname = null;
  start('/me');
  await screen.findByRole('heading', { level: 1 });
  expect(noLock()).toBeNull();
  cleanup();
  fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });
  start('/me');
  await screen.findByRole('heading', { level: 1 });
  expect(noLock()).toBeNull();
});
