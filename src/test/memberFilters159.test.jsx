// SPEC 6-159 (087): 운영자 회원 관리 — 운영진·비회원 빼고 보기 + 일반 회원 수. 계정 데이터는 바꾸지 않는다(표시·거르기만).
// 087 전 DB(통계에 general_members 없음)에서는 검색의 「빼고 보기」와 새 통계 줄이 나오지 않고 예전 그대로 동작한다.
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { GENERAL_ROLE, hasMemberFilters } from '../components/MemberAdmin';
import { fakeFetch } from './fakeDdragon';
import { fakeLogin, fakeState } from './fakeSupabase';

beforeAll(async () => { await import('../pages/admin/AdminMembers'); }, 60000);

const OLD_STATS = { total: 12, members: 9, guests: 3, google: 6, kakao: 4, both: 1, new_7d: 5, new_7d_members: 2 };
const NEW_STATS = { ...OLD_STATS, general_members: 6, staff: 3, no_nickname: 2, no_nickname_members: 1, new_7d_general: 1 };
const row = (id, nickname, role, is_guest, day) => ({ id, nickname, role, level: 1, main_title: null, is_guest, created_at: `2026-11-${day}T00:00:00Z` });

beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  fakeState.memberStats = NEW_STATS;
  fakeState.members = [
    row('a-1', '탑운영', 'admin', false, '01'), row('m-1', '탑감독', 'moderator', false, '02'),
    row('u-1', '탑고수', 'user', false, '03'), row('g-1', '탑손님', 'user', true, '04'),
  ];
  fakeState.newMembers = [
    { id: 'n-1', nickname: '새회원', created_at: '2026-12-05T01:00:00Z', role: 'user', providers: ['google'] },
    { id: 'n-2', nickname: '새감독', created_at: '2026-12-05T02:00:00Z', role: 'moderator', providers: ['kakao'] },
    { id: 'n-3', nickname: null, created_at: '2026-12-05T03:00:00Z', role: 'user', providers: ['kakao'] },
  ];
  fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const start = () => render(<MemoryRouter initialEntries={['/admin/members']}><AppRoutes /></MemoryRouter>);
const listCalls = () => fakeState.memberCalls.filter((c) => c.name === 'admin_member_list');
const search = async (q) => {
  fireEvent.change(await screen.findByLabelText('닉네임으로 회원 검색'), { target: { value: q } });
  fireEvent.click(screen.getByRole('button', { name: '검색' }));
};
const names = (label) => within(screen.getByRole('list', { name: label })).getAllByRole('listitem').map((li) => li.getAttribute('aria-label'));

test('hasMemberFilters: 087 통계 값이 있을 때만', () => {
  expect(GENERAL_ROLE).toBe('general');
  expect(hasMemberFilters(null)).toBe(false);
  expect(hasMemberFilters(OLD_STATS)).toBe(false);
  expect(hasMemberFilters(NEW_STATS)).toBe(true);
  expect(hasMemberFilters({ ...OLD_STATS, general_members: 0 })).toBe(true);
});

test('가입자 수: 일반 회원(운영진·비회원 제외)·운영진·닉네임 정하기 전·7일 일반 회원 줄, 있던 줄은 그대로', async () => {
  start();
  const list = await screen.findByRole('list', { name: '가입자 수' });
  expect(list.textContent).toContain('총 가입자 12명 (정식 회원 9명 · 비회원 3명)');
  expect(list.textContent).toContain('최근 7일 신규 가입 5명 (정식 회원 2명 · 일반 회원 1명)');
  expect(list.textContent).toContain('일반 회원 6명 (운영자·감독관·비회원 제외) · 운영진 3명');
  expect(list.textContent).toContain('닉네임 정하기 전 2명 (정식 회원 1명)');
});

test('검색: 처음에는 꺼져 있어 예전과 같고(p_role null), 「운영진·비회원 빼고 보기」를 켜면 general로 다시 찾는다', async () => {
  start();
  await search('탑');
  await screen.findByRole('list', { name: '검색 결과' });
  const box = screen.getByLabelText('운영진·비회원 빼고 보기');
  expect(box.checked).toBe(false);
  expect(names('검색 결과')).toEqual(['탑손님', '탑고수', '탑감독', '탑운영']);
  expect(listCalls().at(-1).args.p_role).toBeNull();
  fireEvent.click(box);
  await vi.waitFor(() => expect(names('검색 결과')).toEqual(['탑고수']));
  expect(listCalls().at(-1).args).toMatchObject({ p_query: '탑', p_role: 'general', p_page: 1 });
  expect(screen.getByText('「탑」 검색 결과 1명 · 최근 가입 순 · 운영진·비회원 제외')).toBeDefined();
  fireEvent.click(box);
  await vi.waitFor(() => expect(names('검색 결과')).toHaveLength(4));
});

test('087 전 DB: 「운영진·비회원 빼고 보기」와 새 통계 줄이 없고, general을 보내지 않는다', async () => {
  fakeState.memberStats = OLD_STATS;
  start();
  const list = await screen.findByRole('list', { name: '가입자 수' });
  expect(list.textContent).not.toMatch(/일반 회원|운영진|닉네임 정하기 전/);
  await search('탑');
  await screen.findByRole('list', { name: '검색 결과' });
  expect(screen.queryByLabelText('운영진·비회원 빼고 보기')).toBeNull();
  expect(listCalls().every((c) => c.args.p_role !== 'general')).toBe(true);
});

test('신규 가입자: 「운영진 빼고 보기」는 화면에서 거르고 숫자도 바뀐다(087 전 DB에서도 동작), 닉네임 없는 계정은 그대로 「(닉네임 정하기 전)」', async () => {
  fakeState.memberStats = OLD_STATS;
  start();
  await screen.findByRole('list', { name: '신규 가입자 목록' });
  const sec = screen.getByRole('region', { name: '신규 가입자 (24시간)' });
  expect(names('신규 가입자 목록')).toEqual(['(닉네임 정하기 전)', '새감독', '새회원']);
  expect(within(sec).getByText('3명')).toBeDefined();
  fireEvent.click(within(sec).getByLabelText('운영진 빼고 보기'));
  expect(names('신규 가입자 목록')).toEqual(['(닉네임 정하기 전)', '새회원']);
  expect(within(sec).getByText('2명')).toBeDefined();
  expect(fakeState.memberCalls.filter((c) => c.name === 'admin_new_members')).toHaveLength(1); // 다시 부르지 않는다
});

test('087 SQL: 함수 2개 본문만 바꾸고(새 함수·권한·표 없음) 맨 위에 되돌리기, 실행 전 본문 확인, 확인 스크립트 before/after', () => {
  const sql = readFileSync('supabase/migrations/087_member_admin_filters.sql', 'utf8');
  const body = sql.slice(sql.indexOf('\nbegin;'));
  expect(sql.indexOf('>> 되돌리기')).toBeLessThan(sql.indexOf('\nbegin;'));
  expect(body.match(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)).toEqual([
    'CREATE OR REPLACE FUNCTION public.admin_member_stats', 'CREATE OR REPLACE FUNCTION public.admin_member_list_unchecked',
  ]);
  expect(body).not.toMatch(/\b(grant|revoke|create table|alter table|create policy|create index|create trigger|drop |delete |update |insert )/i);
  expect(body).toMatch(/raise exception '087이 바꿀 함수/);
  for (const f of ['before', 'after']) {
    const chk = readFileSync(`supabase/scripts/check_member_filters_${f}.sql`, 'utf8');
    expect(chk.trim().endsWith('order by ord;')).toBe(true);
    expect(chk).not.toMatch(/\b(email|insert|update|delete|drop|grant|revoke)\b/i);
  }
});
