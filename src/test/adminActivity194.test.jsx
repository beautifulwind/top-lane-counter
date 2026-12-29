// 6-194~6-196: 운영자 회원 정보의 활동 숫자 → 펼치는 목록(089 admin_member_activity), 커뮤니티 목록 줄 닉네임 빼기,
// 알림 새 종류(글·빌드 추천, 회원 팔로우)와 댓글 알림의 댓글 자리 이동(#comment-번호)
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { fakeFetch } from './fakeDdragon';
import { TABLES, fakeBuild, fakeComment, fakeLogin, fakePost, fakeState } from './fakeSupabase';
import { activityLine } from '../components/MemberActivity';
import { commentHash, describeNotification } from '../lib/notifications';

beforeAll(async () => {
  await Promise.all([import('../pages/admin/AdminMember'), import('../pages/Board'), import('../pages/Notifications')]);
}, 60000);
beforeEach(() => {
  vi.spyOn(globalThis, 'fetch').mockImplementation(fakeFetch());
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const asOp = () => fakeLogin('u-op', { nickname: '영자', role: 'admin', level: 0, main_title: null });

// ---------------- 6-194 운영자 회원 활동 목록 ----------------

const INFO = {
  id: 'u-9', nickname: '활동회원', role: 'user', level: 3, main_title: null, is_guest: false, created_at: '2026-11-01T00:00:00Z',
  providers: ['google'], titles: [], proposals: 0, posts: 22, comments: 3, matchups: 2, builds: 3, xp: 10,
};
const posts = Array.from({ length: 22 }, (_, i) => ({
  id: 100 + i, title: `글 ${22 - i}`, created_at: `2026-12-${String(28 - i).padStart(2, '0')}T00:00:00Z`, is_notice: false,
  state: i === 0 ? 'hidden' : i === 1 ? 'deleted' : 'visible',
}));
function setup() {
  fakeState.memberDetail = { 'u-9': { info: INFO, posts: [], comments: [], edited_builds: [], moderation: [] } };
  fakeState.memberActivity = {
    'u-9': {
      posts,
      comments: [
        { kind: 'post', id: 5, created_at: '2026-12-20T00:00:00Z', excerpt: '숨긴 댓글', state: 'hidden', post_id: 31, post_title: '질문', parent_state: 'visible' },
        { kind: 'post', id: 6, created_at: '2026-12-19T00:00:00Z', excerpt: '지운 글 댓글', state: 'visible', post_id: 32, post_title: '지운 글', parent_state: 'deleted' },
        { kind: 'doc', id: 7, created_at: '2026-12-18T00:00:00Z', excerpt: '문서 댓글', state: 'visible', post_id: null, post_title: null, parent_state: 'approved', target_champion: 'Darius', counter_champion: 'Quinn' },
      ],
      matchups: [
        { id: 40, target_champion: 'Darius', counter_champion: 'Teemo', created_at: '2026-12-10T00:00:00Z', state: 'pending' },
        { id: 41, target_champion: 'Darius', counter_champion: 'Garen', created_at: '2026-12-09T00:00:00Z', state: 'deleted' },
      ],
      builds: [
        { id: 70, seq: 2, name: '라인전', created_at: '2026-12-08T00:00:00Z', state: 'approved', target_champion: 'Darius', counter_champion: 'Quinn', parent_state: 'approved' },
        { id: 71, seq: null, name: null, created_at: '2026-12-07T00:00:00Z', state: 'pending', target_champion: 'Darius', counter_champion: 'Quinn', parent_state: 'approved' },
      ],
    },
  };
}

test('운영자 회원 정보: 「글 22개」를 누르면 아래에 최근순 20개 + [더 보기], 다시 누르면 접힘', async () => {
  setup();
  asOp();
  start('/admin/members/u-9');
  const btn = await screen.findByRole('button', { name: '글 22개' });
  expect(btn.getAttribute('aria-expanded')).toBe('false');
  fireEvent.click(btn);
  const list = await screen.findByRole('list', { name: '쓴 글' });
  expect(btn.getAttribute('aria-expanded')).toBe('true');
  expect(within(list).getAllByRole('listitem')).toHaveLength(20);
  // 숨김·삭제는 라벨, 삭제된 글은 링크 없음
  const [hidden, deleted, open] = within(list).getAllByRole('listitem');
  expect(within(hidden).getByRole('link', { name: '글 22' }).getAttribute('href')).toBe('/board/100');
  expect(hidden.textContent).toContain('숨김');
  expect(within(deleted).queryByRole('link')).toBeNull();
  expect(deleted.textContent).toContain('글 21');
  expect(deleted.textContent).toContain('삭제됨');
  expect(within(open).getByRole('link', { name: '글 20' })).toBeDefined();
  expect(open.querySelector('.act-state')).toBeNull(); // 공개는 라벨 없음
  // 더 보기 → 20부터 2개 더, 버튼 사라짐
  fireEvent.click(screen.getByRole('button', { name: '더 보기' }));
  expect(await within(list).findByRole('link', { name: '글 1' })).toBeDefined();
  expect(within(list).getAllByRole('listitem')).toHaveLength(22);
  expect(screen.queryByRole('button', { name: '더 보기' })).toBeNull();
  const calls = fakeState.memberCalls.filter((c) => c.name === 'admin_member_activity');
  expect(calls.map((c) => c.args)).toEqual([
    { p_user: 'u-9', p_kind: 'posts', p_offset: 0, p_limit: 20 },
    { p_user: 'u-9', p_kind: 'posts', p_offset: 20, p_limit: 20 },
  ]);
  // 다시 누르면 접힘
  fireEvent.click(btn);
  expect(screen.queryByRole('list', { name: '쓴 글' })).toBeNull();
  expect(btn.getAttribute('aria-expanded')).toBe('false');
});

test('운영자 회원 정보: 댓글·상대법·빌드 목록 — 상태 라벨, 댓글 자리 링크, 지워진 것은 링크 없이', async () => {
  setup();
  asOp();
  start('/admin/members/u-9');
  fireEvent.click(await screen.findByRole('button', { name: '댓글 3개' }));
  const cm = await screen.findByRole('list', { name: '쓴 댓글' });
  const [c1, c2, c3] = within(cm).getAllByRole('listitem');
  expect(within(c1).getByRole('link').getAttribute('href')).toBe('/board/31#comment-5');
  expect(c1.textContent).toContain('숨김');
  expect(within(c2).queryByRole('link')).toBeNull();
  expect(c2.textContent).toContain('글 삭제됨');
  expect(within(c3).getByRole('link').getAttribute('href')).toBe('/champion/Darius/counter/Quinn#comment-7');
  expect(c3.textContent).toContain('퀸으로 다리우스 이기는 법');
  // 상대법 (한 번에 하나만 펼침)
  fireEvent.click(screen.getByRole('button', { name: '상대법 2개' }));
  expect(screen.queryByRole('list', { name: '쓴 댓글' })).toBeNull();
  const mt = await screen.findByRole('list', { name: '쓴 상대법' });
  const [m1, m2] = within(mt).getAllByRole('listitem');
  expect(m1.textContent).toContain('승인 대기');
  expect(within(m1).getByRole('link').getAttribute('href')).toBe('/champion/Darius/counter/Teemo');
  expect(within(m2).queryByRole('link')).toBeNull();
  expect(m2.textContent).toContain('삭제됨');
  // 빌드: 공개는 상대법 화면의 그 빌드, 대기는 운영자 검토 화면
  fireEvent.click(screen.getByRole('button', { name: '빌드 3개' }));
  const bd = await screen.findByRole('list', { name: '쓴 빌드' });
  const [b1, b2] = within(bd).getAllByRole('listitem');
  expect(within(b1).getByRole('link').getAttribute('href')).toBe('/champion/Darius/counter/Quinn?build=70');
  expect(b1.textContent).toContain('빌드 2 (라인전)');
  expect(within(b2).getByRole('link').getAttribute('href')).toBe('/admin/builds/71');
  expect(b2.textContent).toContain('승인 대기');
});

test('운영자 회원 정보: 089 전 DB(함수 없음)면 목록 칸만 오류, 나머지 화면은 그대로', async () => {
  setup();
  fakeState.memberActivity = 'missing';
  asOp();
  start('/admin/members/u-9');
  fireEvent.click(await screen.findByRole('button', { name: '글 22개' }));
  expect(await screen.findByText(/목록을 불러오지 못했습니다/)).toBeDefined();
  expect(screen.getByRole('heading', { name: '기본 정보' })).toBeDefined();
});

test('activityLine: 상대법이 숨겨진 공개 빌드는 운영자 검토 화면 + 「상대법 숨김」', () => {
  const l = activityLine('builds', { id: 9, seq: 1, state: 'approved', parent_state: 'hidden', target_champion: 'A', counter_champion: 'B', created_at: 'x' });
  expect(l.to).toBe('/admin/builds/9');
  expect(l.state).toBe('상대법 숨김');
});

test('일반 회원은 운영자 회원 정보를 열 수 없고 활동 목록도 부르지 않는다', async () => {
  setup();
  fakeLogin('u-x', { nickname: '일반', role: 'user', level: 1, main_title: null });
  start('/admin/members/u-9');
  expect(await screen.findByText(/운영자만/)).toBeDefined();
  expect(fakeState.memberCalls.filter((c) => c.name === 'admin_member_activity')).toEqual([]);
});

// ---------------- 6-195 커뮤니티 목록 닉네임 ----------------

test('커뮤니티 목록: 일반·공지 줄 모두 작성자 정보(레벨·칭호·닉네임) 없음, 제목·날짜·공지 배지는 그대로, 글 상세에는 닉네임·레벨·칭호', async () => {
  TABLES.posts.push(
    fakePost(1, { author_id: 'u-x', author: { nickname: '숨길닉네임', level: 7, main_title: 'tool_hater' } }),
    fakePost(2, { author_id: 'u-op', author: { nickname: '공지쓴이', level: 0, main_title: null, role: 'admin' }, is_notice: true }),
  );
  start('/board');
  const list = await screen.findByRole('list', { name: '글 목록' });
  const row = within(list).getByText('글 1').closest('li');
  expect(row.textContent).not.toContain('숨길닉네임');
  expect(row.querySelector('.user-name, .user-lv, .title-badge')).toBeNull();
  expect(row.textContent).not.toMatch(/Lv\./);
  expect(row.querySelector('.post-meta').textContent).toMatch(/2026/);
  const notice = screen.getByText('글 2').closest('li');
  expect(notice.querySelector('.notice-badge').textContent).toBe('공지');
  expect(notice.querySelector('.post-meta').textContent).toMatch(/2026/);
  expect(notice.textContent).not.toContain('공지쓴이');
  expect(notice.textContent).not.toMatch(/Lv\./);
  expect(notice.querySelector('.user-name')).toBeNull();
  cleanup();
  start('/board/1');
  expect(await screen.findByText('숨길닉네임')).toBeDefined();
  expect(document.querySelector('.user-lv').textContent).toBe('Lv.7');
  expect(document.querySelector('.title-badge')).not.toBeNull();
});

// ---------------- 6-196 알림 ----------------

const ME = 'u-old';
let nid = 9000;
const noti = (kind, extra = {}) => ({
  id: nid++, user_id: ME, kind, message: null, proposal_id: null, build_id: null, post_id: null, counter_id: null, comment_id: null,
  created_at: '2026-12-02T00:00:00Z', read_at: null, ...extra,
});

test('알림: 글 추천 · 빌드 추천 · 회원 팔로우 — 종류별 아이콘·문구·이동', async () => {
  TABLES.posts.push(fakePost(5, { author_id: ME }));
  TABLES.builds.push(fakeBuild(111, { nickname: '기존유저', level: 1, main_title: null }, { author_id: ME }));
  TABLES.notifications.push(
    noti('post_voted', { post_id: 5, message: '내 글 「글 5」에 2명이 추천했습니다.' }),
    noti('build_voted', { build_id: 111, message: '내 빌드에 1명이 추천했습니다.' }),
    noti('member_followed', { message: '새 팔로워 3명이 생겼습니다.' }),
  );
  fakeLogin(ME);
  start('/notifications');
  const row = async (t) => (await screen.findByText(t)).closest('li');
  const href = (li) => within(li).queryByRole('link')?.getAttribute('href') ?? null;
  const pv = await row('내 글 「글 5」에 2명이 추천했습니다');
  expect(href(pv)).toBe('/board/5');
  expect(pv.querySelector('.noti-icon.thumb svg')).not.toBeNull();
  const bv = await row('내 빌드에 1명이 추천했습니다');
  expect(bv.textContent).toContain('[빌드] 퀸으로 다리우스 이기는 법');
  expect(href(bv)).toBe('/champion/Darius/counter/Quinn?build=111');
  const mf = await row('새 팔로워 3명이 생겼습니다');
  expect(href(mf)).toBe('/me/page');
  expect(mf.querySelector('.noti-icon.follow svg')).not.toBeNull();
  // 안 읽은 새 종류도 「새」 표시 + 누르면 그 줄만 읽음 처리
  expect(pv.className).toBe('noti-row new');
  fireEvent.click(within(pv).getByRole('link'));
  expect(fakeState.rpcCalls).toContainEqual({ name: 'mark_notifications_read', args: { p_ids: [TABLES.notifications.find((n) => n.kind === 'post_voted').id] } });
});

test('알림: 댓글·답글은 그 댓글 자리(#comment-번호)로, 댓글 번호 없는 예전 알림은 댓글 칸으로, 답글 아이콘은 댓글과 다름', () => {
  const post = { title: '글' };
  const counter = { target_champion: 'Darius', counter_champion: 'Quinn', status: 'approved' };
  expect(describeNotification({ kind: 'post_comment', post_id: 5, post, comment_id: 77, message: 'm' }).to).toBe('/board/5#comment-77');
  expect(describeNotification({ kind: 'comment_reply', post_id: 5, post, comment_id: 78, message: 'm' }).to).toBe('/board/5#comment-78');
  expect(describeNotification({ kind: 'doc_comment', counter_id: 1, counter, comment_id: 79, message: 'm' }).to).toBe('/champion/Darius/counter/Quinn#comment-79');
  expect(describeNotification({ kind: 'comment_reply', counter_id: 1, post_id: null, counter, comment_id: 80, message: 'm' }).to).toBe('/champion/Darius/counter/Quinn#comment-80');
  expect(describeNotification({ kind: 'post_comment', post_id: 5, post, message: 'm' }).to).toBe('/board/5#comments');
  expect(describeNotification({ kind: 'comment_hidden', post_id: 5, post, message: 'm' }).to).toBe('/board/5'); // 숨김 알림은 예전 그대로
  expect(describeNotification({ kind: 'comment_reply', post_id: 5, message: 'm' }).icon).toBe('reply');
  expect(describeNotification({ kind: 'post_comment', post_id: 5, message: 'm' }).icon).toBe('comment');
  expect(commentHash({ comment_id: null })).toBe('#comments');
});

test('글 상세: #comment-번호로 오면 그 댓글로 옮긴다 (없으면 댓글 칸)', async () => {
  const seen = [];
  const orig = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function scroll() { seen.push(this.id); };
  try {
    TABLES.posts.push(fakePost(1));
    TABLES.post_comments.push(fakeComment(11, 1), fakeComment(12, 1));
    start('/board/1#comment-12');
    await screen.findByText('댓글 12');
    expect(seen).toContain('comment-12');
    cleanup();
    seen.length = 0;
    start('/board/1#comment-999');
    await screen.findByText('댓글 12');
    expect(seen).toContain('comments');
  } finally {
    Element.prototype.scrollIntoView = orig;
  }
});
