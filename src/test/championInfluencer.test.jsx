// 챔피언 화면: 요약으로 올라온 빌드가 장인 빌드면 "장인 빌드" 칩 (해제·탈퇴·비공개는 장인으로 안 침)
// 090: 요약 빌드 = 신뢰도 정렬 1등(정렬 점수 → 평가 없음은 뒤 → 최신) — 장인 우선은 없앴다, 추천 수는 보지 않는다
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild } from './fakeSupabase';
import { clearScreenCache } from '../lib/screenCache';

const SAVED = [...TABLES.builds];
const PRO = { nickname: '장인A', level: 1, main_title: null, influencer: 'pro' };
const PRO2 = { nickname: '장인B', level: 1, main_title: null, influencer: 'creator' };
const EX = { nickname: '해제됨', level: 1, main_title: null, influencer: null };
const plain = { nickname: '일반', level: 1, main_title: null };

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); TABLES.builds = [...SAVED]; });

const show = async (builds) => {
  TABLES.builds = builds;
  render(<MemoryRouter initialEntries={['/champion/Darius']}><AppRoutes /></MemoryRouter>);
  return screen.findByRole('link', { name: /퀸/ });
};
const chip = () => screen.queryAllByText('장인 빌드');
/** 090 신뢰도 집계 — 정렬 점수 = (합 + 250) / (수 + 5) */
const tr = (score, count) => ({ trust_count: count, trust_sum: score * count, trust_score: score, trust_rank: (score * count + 250) / (count + 5) });

test('장인 빌드가 없으면 신뢰도 1등 빌드 요약, 칩 없음 (추천 수는 보지 않는다)', async () => {
  const row = await show([fakeBuild(101, plain, { up_count: 9, ...tr(60, 1), summary: '다른 요약' }), fakeBuild(102, plain, { up_count: 1, ...tr(90, 3), summary: '일반 요약' })]);
  expect(row.textContent).toContain('일반 요약');
  expect(chip()).toHaveLength(0);
});

test('신뢰도 1등이 장인 빌드면 칩이 붙는다', async () => {
  const row = await show([fakeBuild(101, plain, { ...tr(60, 2), summary: '일반 요약' }), fakeBuild(102, PRO, { ...tr(80, 2), summary: '장인 요약' })]);
  expect(row.textContent).toContain('장인 요약');
  expect(row.textContent).not.toContain('일반 요약');
  expect(chip()).toHaveLength(1);
});

test('장인 빌드라도 신뢰도가 낮으면 앞세우지 않는다 (090: 장인 우선 없음)', async () => {
  const row = await show([fakeBuild(101, plain, { ...tr(85, 4), summary: '일반 요약' }), fakeBuild(102, PRO, { ...tr(40, 4), summary: '장인 요약' })]);
  expect(row.textContent).toContain('일반 요약');
  expect(chip()).toHaveLength(0);
});

test('평가 없는 빌드는 평가 있는 빌드 뒤 — 모두 평가 없으면 최신 빌드', async () => {
  let row = await show([fakeBuild(101, plain, { ...tr(10, 1), summary: '낮아도 평가 있음' }), fakeBuild(102, PRO, { summary: '평가 없음' })]);
  expect(row.textContent).toContain('낮아도 평가 있음');
  cleanup(); clearScreenCache(); // 6-171: 다른 곳에서 바뀐 뒤 앱을 새로 연 것처럼 (화면 데이터 기억 없음)
  row = await show([
    fakeBuild(101, plain, { created_at: '2026-11-01T00:00:00Z', summary: '예전 빌드' }),
    fakeBuild(102, plain, { created_at: '2026-11-09T00:00:00Z', summary: '최신 빌드' }),
  ]);
  expect(row.textContent).toContain('최신 빌드');
});

test('장인 빌드에 한 줄 요약이 비어 있어도 칩이 붙는다 (요약은 문서 요약으로, 6-77)', async () => {
  const row = await show([fakeBuild(101, plain, { ...tr(60, 1), summary: '일반 요약' }), fakeBuild(102, PRO, { ...tr(90, 1), summary: null })]);
  expect(row.textContent).not.toContain('일반 요약');
  expect(chip()).toHaveLength(1);
  expect(row.getAttribute('href')).toBe('/champion/Darius/counter/Quinn?build=102');
});

test('인증이 해제된 작성자 빌드는 장인으로 치지 않는다', async () => {
  const row = await show([fakeBuild(101, plain, { ...tr(60, 1), summary: '일반 요약' }), fakeBuild(102, EX, { ...tr(90, 1), summary: '해제 요약' })]);
  expect(row.textContent).toContain('해제 요약');
  expect(chip()).toHaveLength(0);
});

test('탈퇴한 작성자(author 없음) 빌드는 장인으로 치지 않는다', async () => {
  const row = await show([fakeBuild(101, plain, { ...tr(60, 1), summary: '일반 요약' }), fakeBuild(102, null, { ...tr(90, 1), summary: '탈퇴 요약' })]);
  expect(row.textContent).toContain('탈퇴 요약');
  expect(chip()).toHaveLength(0);
});

test('비공개·숨김 상태의 장인 빌드는 고르지 않는다', async () => {
  const row = await show([
    fakeBuild(101, plain, { up_count: 1, summary: '일반 요약' }),
    fakeBuild(102, PRO, { up_count: 50, ...tr(100, 9), status: 'pending', summary: '대기 요약' }),
    fakeBuild(103, PRO, { up_count: 50, ...tr(100, 9), status: 'hidden', summary: '숨김 요약' }),
  ]);
  expect(row.textContent).toContain('일반 요약');
  expect(chip()).toHaveLength(0);
});

test('링크가 요약 빌드(신뢰도 1등)를 ?build=로 지정한다', async () => {
  let row = await show([fakeBuild(101, plain, { ...tr(60, 1), summary: '일반 요약' }), fakeBuild(102, PRO, { ...tr(90, 1), summary: '장인 요약' })]);
  expect(row.getAttribute('href')).toBe('/champion/Darius/counter/Quinn?build=102');
  cleanup(); clearScreenCache(); // 6-171: 다른 곳에서 바뀐 뒤 앱을 새로 연 것처럼 (화면 데이터 기억 없음)
  row = await show([fakeBuild(101, plain, { ...tr(90, 1), summary: '일반 요약' }), fakeBuild(102, plain, { ...tr(60, 1) })]);
  expect(row.getAttribute('href')).toBe('/champion/Darius/counter/Quinn?build=101');
  cleanup(); clearScreenCache(); // 6-171: 다른 곳에서 바뀐 뒤 앱을 새로 연 것처럼 (화면 데이터 기억 없음)
  row = await show([]);
  expect(row.getAttribute('href')).toBe('/champion/Darius/counter/Quinn');
});

test('링크로 들어가면 지정한 빌드가 먼저 보이고, 그 빌드가 사라졌으면 신뢰도 1등으로 돌아간다', async () => {
  TABLES.builds = [fakeBuild(101, plain, { ...tr(90, 3), name: '일등' }), fakeBuild(102, PRO, { ...tr(50, 1), name: '장인빌드' })];
  const go = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
  go('/champion/Darius/counter/Quinn?build=102');
  expect((await screen.findByRole('heading', { level: 3 })).textContent).toContain('장인빌드');
  cleanup();
  TABLES.builds[1].status = 'hidden'; // 다른 기기에서 숨김
  go('/champion/Darius/counter/Quinn?build=102');
  // 6-171: 같은 실행 안에서 다시 열면 저장된 화면을 먼저 그리고 뒤에서 받은 값으로 바꾼다 → 끝내 신뢰도 1등으로
  await waitFor(() => expect(screen.getByRole('heading', { level: 3 }).textContent).toContain('일등'));
});
