// 6-201: 빌드 목록·요약 줄에서 선마·신뢰도 점수·난이도 별을 뺐다 (보이는 것만 — 데이터는 그대로 받는다).
// 빌드 목록 줄은 두 컴포넌트(BuildRow: /builds·/lists·내 챔피언, InfluencerBuildCard: 장인 페이지·회원 페이지·/following)가 모든 화면을 맡는다.
import { afterEach, expect, test } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { readFileSync } from 'node:fs';
import BuildRow from '../components/BuildRow';
import InfluencerBuildCard from '../components/InfluencerBuildCard';

afterEach(cleanup);
const champs = { Garen: { id: 'Garen', name: '가렌', icon: '/g.png' }, Darius: { id: 'Darius', name: '다리우스', icon: '/d.png' } };
const META = /선마|신뢰도|★|난이도/;
const inRouter = (ui) => render(<MemoryRouter><ul>{ui}</ul></MemoryRouter>);

const rowBuild = (extra = {}) => ({ id: 1, name: '정석', seq: 1, max_skill: 'Q', trust: { score: 88, count: 12 }, difficulty: 4.5, author: { influencer: 'pro', nickname: '고수', photo_path: null }, target: 'Darius', mine: 'Garen', ...extra });

test('BuildRow: 장인 빌드도 일반 빌드도 메타 줄 없음 — 선마·신뢰도·별 없음, 작성자·제목·챔피언은 그대로', () => {
  const { container, rerender } = inRouter(<BuildRow b={rowBuild()} champs={champs} />);
  const li = container.querySelector('li');
  expect(li.textContent).not.toMatch(META);
  expect(li.querySelector('.skill-key, .skill-group, .trust-score, .author-rating, .all-build-meta, small')).toBeNull();
  expect(li.classList.contains('is-influencer')).toBe(true);
  expect(li.querySelector('.inf-build-author').textContent).toContain('고수'); // 작성자 줄 유지
  expect(li.querySelector('.inf-build-matchup').textContent).toBe('가렌 vs 다리우스');
  expect(li.textContent).toContain('정석');
  expect(li.querySelectorAll('.inf-build-champs img, .inf-build-champs svg, .inf-build-champs span').length).toBeGreaterThan(0);
  // 일반 빌드 (닉네임 없음)
  rerender(<MemoryRouter><ul><BuildRow b={rowBuild({ author: { influencer: null, nickname: '일반' } })} champs={champs} /></ul></MemoryRouter>);
  const li2 = container.querySelector('li');
  expect(li2.textContent).not.toMatch(META);
  expect(li2.classList.contains('is-influencer')).toBe(false);
});

test('BuildRow: 카드 전체 링크의 읽기 이름 — 선마·신뢰도 말이 없고 「가렌 vs 다리우스 정석」처럼 읽힌다', () => {
  inRouter(<BuildRow b={rowBuild({ author: { influencer: null } })} champs={champs} />);
  const link = screen.getByRole('link');
  expect(link.textContent).not.toMatch(META);
  expect(link.getAttribute('href')).toBe('/champion/Darius/counter/Garen?build=1');
  expect(screen.getByRole('link', { name: /가렌 vs 다리우스/ })).toBeTruthy();
});

const infBuild = (extra = {}) => ({ id: 2, name: '장인빌드', seq: 1, target_champion: 'Darius', counter_champion: 'Garen', patch: '14.5.1', updated_at: '2026-12-01T00:00:00Z', created_at: '2026-11-01T00:00:00Z', trust: { score: 90, count: 5 }, difficulty: 3.5, max_skill: 'E', author: { influencer: 'creator', nickname: '크리' }, ...extra });

test('InfluencerBuildCard: 장인 페이지(작성자 없음)·모아보기(작성자 있음) 모두 신뢰도·난이도 없음, 패치·최근 수정·작성자는 그대로', () => {
  const { container, rerender } = inRouter(<InfluencerBuildCard b={infBuild()} champs={champs} />);
  let li = container.querySelector('li');
  expect(li.textContent).not.toMatch(META);
  expect(li.querySelector('.trust-score, .author-rating')).toBeNull();
  expect(li.querySelector('small').textContent).toMatch(/^패치 14\.5 · 최근 수정 /); // 남는 메타: 패치·최근 수정만
  rerender(<MemoryRouter><ul><InfluencerBuildCard b={infBuild()} champs={champs} showAuthor /></ul></MemoryRouter>);
  li = container.querySelector('li');
  expect(li.textContent).not.toMatch(META);
  expect(li.querySelector('.inf-build-author').textContent).toContain('크리');
  expect(li.querySelector('.trust-score, .author-rating')).toBeNull();
});

// 지켜야 하는 곳: 상대법 빌드 탭 점수, 빌드 상세 신뢰도 막대, 작성·수정 입력의 선마·난이도
const src = (p) => readFileSync(`${process.cwd()}/src/${p}`, 'utf8');
test('유지: 상대법 빌드 탭 점수·빌드 고르기 창 점수·상세 신뢰도 막대·입력 화면의 선마/난이도는 그대로', () => {
  expect(src('pages/Matchup.jsx')).toMatch(/<TrustScore value=\{b\.trust\} compact className="build-tab-ups" \/>/);
  expect(src('components/BuildPicker.jsx')).toMatch(/<TrustScore value=\{b\.trust\} compact/);
  expect(src('components/BuildFields.jsx')).toMatch(/label">선마</);
  expect(src('components/WikiBuildForm.jsx')).toMatch(/<DifficultyField /);
  expect(src('components/BuildCard.jsx')).toMatch(/선마/); // 빌드 상세 본문(룬·주문·아이템·선마)
  expect(src('pages/MyBuild.jsx')).toMatch(/<DifficultyEditor /);
});

// 6-202: 정렬 칩 이름 — 장인 페이지 칩도 「추천순」(내부 값 trust 그대로). 어느 칩에도 「신뢰도순」이 없다.
test('정렬 칩 이름: 장인 페이지 「추천순」·「최신순」(내부 값 trust·recent 그대로), 칩 정의 어디에도 「신뢰도순」 없음', async () => {
  const { PROFILE_SORTS } = await import('../components/ProfileBuilds');
  expect(PROFILE_SORTS).toEqual([{ key: 'recent', label: '최신순' }, { key: 'trust', label: '추천순' }]);
  for (const f of ['pages/AllBuilds.jsx', 'components/ProfileBuilds.jsx']) {
    expect(src(f)).not.toMatch(/label:\s*['"`]신뢰도순/);
  }
});
