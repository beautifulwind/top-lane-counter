// SPEC 6-169: GA 이벤트 정비 — cta_click에 destination·card_rank·matchup_pair·app_version, 홈 page_view에 app_version. 기존 이벤트·변수 이름은 그대로
import { afterEach, beforeEach, expect, test } from 'vitest';
import { fireEvent } from '@testing-library/react';
import {
  APP_VERSION_EVENTS, APP_VERSION_SCREENS, GA_EVENTS, appVersion, deps, destinationPath, reportPageView, resetAnalyticsForTest, startAnalytics, trackEvent,
} from '../lib/analytics';

const prod = () => { deps.prod = () => true; deps.host = () => 'topsinbyeongja.com'; deps.origin = () => 'https://topsinbyeongja.com'; };
const calls = () => (window.dataLayer ?? []).map((a) => [...a]);
const sent = (name) => calls().filter((e) => e[0] === 'event' && e[1] === name).map((e) => e[2]);
const sets = () => calls().filter((e) => e[0] === 'set' && typeof e[1] === 'object').map((e) => e[1]);
const ready = (path = '/builds') => { prod(); startAnalytics(); reportPageView({ pathname: path, known: true, operator: false }); };
const go = (path) => reportPageView({ pathname: path, known: true, operator: false });
const webBuild = () => { deps.entryScript = () => '/assets/index-CP_yGtxd.js'; };

beforeEach(() => { resetAnalyticsForTest(); window.localStorage.clear(); window.sessionStorage.clear(); });
afterEach(() => { document.head.querySelectorAll('script[src*="googletagmanager"]').forEach((s) => s.remove()); document.body.innerHTML = ''; resetAnalyticsForTest(); });

// ---------------- 이름은 그대로, 변수만 추가 ----------------
test('cta_click: 기존 cta·screen 그대로 + destination·card_rank·matchup_pair 추가. 다른 이벤트의 변수는 그대로', () => {
  expect(GA_EVENTS.cta_click.slice(0, 2)).toEqual(['cta', 'screen']);
  expect(GA_EVENTS.cta_click).toEqual(['cta', 'screen', 'destination', 'card_rank', 'matchup_pair']);
  expect(GA_EVENTS.login_start).toEqual(['method', 'screen', 'in_app']);
  expect(GA_EVENTS.login_wall_view).toEqual(['screen', 'in_app']);
  expect(GA_EVENTS.build_open).toEqual(['build_type', 'card_kind', 'champion', 'screen']);
  expect(GA_EVENTS.push_prompt).toEqual(['step', 'trigger', 'screen']);
  expect(Object.keys(GA_EVENTS)).toHaveLength(52); // [6-206] build_submit_invalid 1개. [6-203] request_click·request_done 2개. 6-177: popular_* 7개가 더해졌다. 6-168까지 41개. 6-185: chunk_poisoned 1개
  expect(Object.keys(GA_EVENTS)).not.toContain('cta_id');
  expect(JSON.stringify(GA_EVENTS)).not.toMatch(/cta_id/);
  expect([...APP_VERSION_EVENTS]).toEqual(['cta_click', 'build_submit_fail', 'api_error']); // [6-206] 저장 실패·불러오기 오류에도
  expect([...APP_VERSION_SCREENS]).toEqual(['/']);
});

// ---------------- destination ----------------
test.each([
  ['/login?code=abc&access_token=zzz#refresh_token=yyy', '/login'],
  ['/matchup/new?target=Garen', '/matchup/new'],
  ['https://topsinbyeongja.com/champion/Garen/counter/Olaf?build=77#x', '/champion/Garen/counter/Olaf'],
  ['/u/3f2b1c4d-1234-4abc-9def-0123456789ab', '/u/:id'],
  ['/builds#access_token=abc', '/builds'],
])('destinationPath(%s) → %s (경로만)', (raw, want) => {
  expect(destinationPath(raw)).toBe(want);
});

test('destinationPath: 모르는 값·http(s) 아닌 주소는 비운다', () => {
  expect(destinationPath(undefined)).toBeUndefined();
  expect(destinationPath('')).toBeUndefined();
  expect(destinationPath('javascript:alert(1)')).toBeUndefined();
  expect(destinationPath('mailto:a@b.com')).toBeUndefined();
});

test('cta_click destination: 쿼리·해시·토큰이 섞이지 않는다 (직접 줄 때)', () => {
  ready('/');
  trackEvent('cta_click', { cta: 'home_grid_champion', destination: '/champion/Garen?token=secret#access_token=abc' });
  const [ev] = sent('cta_click');
  expect(ev.destination).toBe('/champion/Garen');
  expect(JSON.stringify(sent('cta_click'))).not.toMatch(/secret|token|abc/);
});

test('data-ga-click 링크: href의 경로만 destination, 버튼처럼 가는 곳을 모르면 비운다', () => {
  ready('/builds');
  document.body.insertAdjacentHTML('beforeend', '<a id="w" href="/matchup/new?target=Garen&code=xyz#t" data-ga-click="cta_click" data-ga-cta="builds_write">쓰기</a><button id="b" data-ga-click="cta_click" data-ga-cta="old_domain_close">x</button>');
  document.getElementById('w').addEventListener('click', (e) => e.preventDefault());
  fireEvent.click(document.getElementById('w'));
  fireEvent.click(document.getElementById('b'));
  const [a, b] = sent('cta_click');
  expect(a).toMatchObject({ cta: 'builds_write', screen: '/builds', destination: '/matchup/new' });
  expect(b.cta).toBe('old_domain_close');
  expect(b).not.toHaveProperty('destination');
  expect(JSON.stringify(sent('cta_click'))).not.toMatch(/xyz|target|code/);
});

// ---------------- card_rank·matchup_pair ----------------
test('홈 top3 카드: cta=home_popular_card 그대로 + card_rank·matchup_pair(한글 이름, 못 구하면 id)', () => {
  ready('/');
  trackEvent('cta_click', { cta: 'home_popular_card', card_rank: 2, matchup_pair: '올라프_가렌', destination: '/champion/Garen/counter/Olaf' });
  trackEvent('cta_click', { cta: 'home_popular_card', card_rank: 3, matchup_pair: '누누와 윌럼프_Garen' });
  const [a, b] = sent('cta_click');
  expect(a).toMatchObject({ cta: 'home_popular_card', card_rank: 2, matchup_pair: '올라프_가렌', destination: '/champion/Garen/counter/Olaf' });
  expect(b).toMatchObject({ card_rank: 3, matchup_pair: '누누와 윌럼프_Garen' });
});

test('matchup_pair: 쌍 모양이 아니거나 개인정보 모양이면 버린다', () => {
  ready('/');
  for (const bad of ['올라프', '<b>x</b>_가렌', 'a_b_c', 'me@mail.com_가렌', `${'가'.repeat(31)}_가렌`]) trackEvent('cta_click', { cta: 'home_popular_card', matchup_pair: bad });
  expect(sent('cta_click').every((e) => !('matchup_pair' in e))).toBe(true);
});

// ---------------- app_version ----------------
test('app_version(웹): 시작 파일의 빌드 해시 → web-<해시>, 못 읽으면 unknown', () => {
  webBuild();
  expect(appVersion()).toBe('web-CP_yGtxd');
  resetAnalyticsForTest();
  deps.entryScript = () => null;
  expect(appVersion()).toBe('unknown');
  resetAnalyticsForTest();
  deps.entryScript = () => '/src/index.jsx'; // 개발 서버
  expect(appVersion()).toBe('unknown');
});

test('app_version(앱): 설치된 앱 버전 → app-<버전>, 받기 전·실패·이상한 값은 unknown', async () => {
  deps.native = () => true;
  deps.nativeVersion = async () => '1.5.0';
  expect(appVersion()).toBe('unknown'); // 아직 받는 중
  await Promise.resolve(); await Promise.resolve();
  expect(appVersion()).toBe('app-1.5.0');

  resetAnalyticsForTest();
  deps.native = () => true;
  deps.nativeVersion = async () => { throw new Error('no plugin'); };
  appVersion(); await Promise.resolve(); await Promise.resolve();
  expect(appVersion()).toBe('unknown');

  resetAnalyticsForTest();
  deps.native = () => true;
  deps.nativeVersion = async () => '1.5.0<script>';
  appVersion(); await Promise.resolve(); await Promise.resolve();
  expect(appVersion()).toBe('unknown');
});

test('app_version(앱): 시작할 때 미리 받아 cta_click에 app-<버전>', async () => {
  deps.native = () => true; deps.ios = () => false;
  deps.nativeVersion = async () => '1.5.0';
  ready('/');
  await Promise.resolve(); await Promise.resolve();
  trackEvent('cta_click', { cta: 'home_title' });
  expect(sent('cta_click')[0]).toMatchObject({ app_version: 'app-1.5.0', access_env: 'android' });
});

test('app_version은 cta_click·build_submit_fail·api_error에만 (6-206) — 다른 이벤트에는 없다', () => {
  webBuild();
  ready('/');
  trackEvent('cta_click', { cta: 'home_title', destination: '/builds' });
  trackEvent('build_vote', { vote: 'up' });
  trackEvent('login_start', { method: 'kakao', in_app: 'false' });
  expect(sent('cta_click')[0]).toEqual({ cta: 'home_title', screen: '/', destination: '/builds', access_env: 'web', app_version: 'web-CP_yGtxd' });
  expect(sent('build_vote')[0]).not.toHaveProperty('app_version');
  expect(sent('login_start')[0]).toEqual({ method: 'kakao', screen: '/', in_app: 'false', access_env: 'web' }); // 기존 로그인 이벤트 변수 그대로
});

test('홈 조회: 첫 화면은 GA 자동 page_view라 app_version을 깔지 않는다(set 맞춤 변수는 GA가 안 실음 — 실측), 다른 화면 page_view·set에도 없다', () => {
  webBuild();
  ready('/');
  expect(sent('page_view')).toHaveLength(0); // 첫 page_view는 GA 자동 (두 번 보내지 않는다)
  expect(sets().some((x) => 'app_version' in x)).toBe(false);
  go('/builds');
  expect(sent('page_view').at(-1)).not.toHaveProperty('app_version');
  expect(sent('page_view').at(-1)).toMatchObject({ page_path: '/builds', access_env: 'web' });
  expect(sets().some((x) => 'app_version' in x)).toBe(false);
});

test('홈 조회: 다른 화면에서 홈으로 오면 page_view에 app_version (기존 변수는 그대로)', () => {
  webBuild();
  ready('/builds');
  go('/');
  const pv = sent('page_view').at(-1);
  expect(pv).toEqual({ page_location: 'https://topsinbyeongja.com/', page_title: '/', page_referrer: 'https://topsinbyeongja.com/builds', page_path: '/', access_env: 'web', app_version: 'web-CP_yGtxd' });
  expect(sets().some((x) => 'app_version' in x)).toBe(false); // page_view에만
});
