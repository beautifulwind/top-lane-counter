// SPEC 6-136(이어서): push_open·build_vote·build_save/unsave·share_click·build_open·my_champion_add/remove·contact_submit
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import { GA_EVENTS, deps, pushKindFromPath, reportPageView, resetAnalyticsForTest, setAnalyticsOn, startAnalytics, trackEvent } from '../lib/analytics';

const prod = () => { deps.prod = () => true; deps.host = () => 'top-lane-counter.pages.dev'; deps.origin = () => 'https://top-lane-counter.pages.dev'; };
const sent = (name) => (window.dataLayer ?? []).map((a) => [...a]).filter((e) => e[0] === 'event' && (!name || e[1] === name)).map((e) => ({ name: e[1], ...e[2] }));
const ready = () => { prod(); startAnalytics(); reportPageView({ pathname: '/builds', known: true, operator: false }); };

beforeEach(() => { resetAnalyticsForTest(); window.localStorage.clear(); });
afterEach(() => { cleanup(); document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove()); resetAnalyticsForTest(); window.localStorage.clear(); vi.restoreAllMocks(); });

const NEW = ['push_open', 'build_vote', 'build_save', 'build_unsave', 'share_click', 'build_open', 'my_champion_add', 'my_champion_remove', 'contact_submit'];

test('새 이벤트는 허용 목록에 있고 이름·변수 개수 규칙을 지킨다 (id·글 변수 없음)', () => {
  NEW.forEach((n) => {
    expect(GA_EVENTS[n]).toBeTruthy();
    expect(n).toMatch(/^[a-z]+(_[a-z]+)*$/);
    expect(n.length).toBeLessThanOrEqual(40);
    expect(GA_EVENTS[n].length).toBeLessThanOrEqual(4);
  });
  const vars = NEW.flatMap((n) => GA_EVENTS[n]);
  expect(vars.filter((v) => /id|user|nick|mail|text|body|query|title|name/.test(v))).toEqual([]);
});

test('값 검사·id 차단: build_vote에 id를 넣어도, push_open에 알림 내용을 넣어도 나가지 않는다', () => {
  ready();
  trackEvent('build_vote', { vote: 'up', build_id: 123, author_id: 'u-1', user_id: 'x' });
  trackEvent('push_open', { kind: 'build', channel: 'web_push', title: '홍길동님이 올린 빌드', body: '본문', url: '/me' });
  trackEvent('contact_submit', { kind: 'bug', body: '문의 내용', email: 'a@b.com' });
  trackEvent('my_champion_add', { champion: '4d5eb179-b703-4b3a-b603-4742259dfbb8' });
  trackEvent('my_champion_add', { champion: 'Garen', nickname: 'x' });
  expect(sent('build_vote')[0]).toEqual({ name: 'build_vote', vote: 'up', screen: '/builds', access_env: 'web' });
  expect(sent('push_open')[0]).toEqual({ name: 'push_open', kind: 'build', channel: 'web_push', access_env: 'web' });
  expect(sent('contact_submit')[0]).toEqual({ name: 'contact_submit', kind: 'bug', screen: '/builds', access_env: 'web' });
  expect(sent('my_champion_add')[0]).toEqual({ name: 'my_champion_add', screen: '/builds', access_env: 'web' });
  expect(sent('my_champion_add')[1]).toMatchObject({ champion: 'Garen' });
  expect(JSON.stringify(sent())).not.toMatch(/123|u-1|홍길동|본문|문의 내용|a@b|4d5eb179|nickname/);
});

test('push_open 종류는 가는 화면으로만 짐작한다', () => {
  expect(pushKindFromPath('/me/page')).toBe('member_page_open');
  expect(pushKindFromPath('/me/followers')).toBe('new_followers');
  expect(pushKindFromPath('/board/12')).toBe('notice');
  expect(pushKindFromPath('/champion/Garen/counter/Aatrox?build=7')).toBe('build');
  expect(pushKindFromPath('/me/proposals/3')).toBe('review_result');
  expect(pushKindFromPath('/notifications')).toBe('list');
  expect(pushKindFromPath('/foo@bar.com')).toBe('other');
});

test('끄면·운영자 모드·/admin·개발 환경에서는 새 이벤트도 안 나간다', () => {
  expect(trackEvent('build_vote', { vote: 'up' })).toBe(false); // 개발
  ready();
  expect(trackEvent('build_vote', { vote: 'up' })).toBe(true);
  reportPageView({ pathname: '/admin', known: true, operator: false });
  expect(trackEvent('build_vote', { vote: 'up' })).toBe(false);
  reportPageView({ pathname: '/', known: true, operator: true });
  expect(trackEvent('share_click', { kind: 'copy' })).toBe(false);
  reportPageView({ pathname: '/', known: true, operator: false });
  setAnalyticsOn(false);
  expect(trackEvent('contact_submit', { kind: 'bug' })).toBe(false);
  expect(sent().filter((e) => NEW.includes(e.name))).toHaveLength(1);
});

test('빌드 상세 링크: build_open은 click과 카드 종류(card_kind)·챔피언만 (빌드 id·작성자 없음), matchup_open도 함께', () => {
  ready();
  document.body.insertAdjacentHTML('beforeend', `<ul id="t">
    <li class="build-card is-influencer"><a id="a" href="/champion/Garen/counter/Aatrox?build=77">장인</a></li>
    <li class="build-card"><a id="b" href="/champion/Garen/counter/Aatrox?build=78">회원</a></li>
    <li><a id="c" class="counter-row" href="/champion/Garen/counter/Aatrox?build=79">목록</a></li>
    <li><a id="d" href="/champion/Garen/counter/Aatrox">빌드 없음</a></li></ul>`);
  document.querySelectorAll('#t a').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
  ['a', 'b', 'c', 'd'].forEach((id) => fireEvent.click(document.getElementById(id)));
  expect(sent('build_open').map((e) => e.card_kind)).toEqual(['influencer', 'member', 'counter_list']); // 6-147: 카드 종류는 card_kind로
  expect(sent('build_open').map((e) => e.build_type)).toEqual(['click', 'click', 'click']);
  expect(sent('build_open')[0].champion).toBe('Garen');
  expect(sent('matchup_open')).toHaveLength(4);
  expect(JSON.stringify(sent('build_open'))).not.toMatch(/77|78|79/);
  document.getElementById('t').remove();
});
