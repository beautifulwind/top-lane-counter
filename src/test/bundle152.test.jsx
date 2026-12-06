// 6-152 첫 로딩 줄이기: 잘못 딸려 온 모듈 떼기 · 라이브러리 묶음 분리 · 챔피언/상대법 화면 지연 로딩 + 바로 들어올 때 미리 받기
import { readFileSync } from 'node:fs';
import { afterEach, expect, test, vi } from 'vitest';
import { mainPagePreload } from '../../vite.config.js';
import config from '../../vite.config.js';
import { CHAMPION_PATH, MATCHUP_PATH } from '../lib/mainPagePaths';

const read = (p) => readFileSync(p, 'utf8');
const loaded = vi.hoisted(() => []);
vi.mock('../pages/Champion', () => { loaded.push('Champion'); return { default: () => null }; });
vi.mock('../pages/Matchup', () => { loaded.push('Matchup'); return { default: () => null }; });

afterEach(() => { vi.restoreAllMocks(); document.head.querySelectorAll('link[rel=modulepreload]').forEach((l) => l.remove()); });

test('1. Welcome은 계정 설정 전체가 아니라 DeleteAccount만 가져온다', () => {
  const welcome = read('src/pages/Welcome.jsx');
  expect(welcome).not.toMatch(/from '..\/components\/AccountSettings'/);
  expect(welcome).toContain("import DeleteAccount from '../components/DeleteAccount';");
  expect(read('src/components/AccountSettings.jsx')).toContain("import DeleteAccount from './DeleteAccount';");
  expect(read('src/components/DeleteAccount.jsx')).toContain('export default function DeleteAccount');
});

test('1. 상대법·챔피언 화면은 승인 제도 API(api/proposals)를 숨기기 누를 때만 불러온다', () => {
  for (const page of ['Matchup', 'Champion']) {
    const src = read(`src/pages/${page}.jsx`);
    expect(src).not.toMatch(/^import .*from '..\/api\/proposals';/m);
    expect(src).toContain("const { hideCounter } = await safeImport(() => import('../api/proposals'));"); // 6-162: 조각 복구를 거친다
  }
});

test('2. 라이브러리 묶음: vendor-react(React·라우터), vendor-supabase', () => {
  const groups = config.build.rolldownOptions.output.codeSplitting.groups;
  const name = (id) => groups.filter((g) => g.test.test(id)).sort((a, b) => b.priority - a.priority)[0]?.name;
  expect(name('/x/node_modules/react/index.js')).toBe('vendor-react');
  expect(name('/x/node_modules/react-dom/client.js')).toBe('vendor-react');
  expect(name('/x/node_modules/scheduler/index.js')).toBe('vendor-react');
  expect(name('/x/node_modules/react-router-dom/dist/index.js')).toBe('vendor-react');
  expect(name('/x/node_modules/@remix-run/router/dist/router.js')).toBe('vendor-react');
  expect(name('/x/node_modules/@supabase/auth-js/dist/main.js')).toBe('vendor-supabase');
  expect(name('/x/node_modules/@supabase/phoenix/priv/static/phoenix.mjs')).toBe('vendor-supabase');
  expect(name('/x/node_modules/tslib/tslib.es6.mjs')).toBe('vendor-supabase');
  expect(name('/x/node_modules/@capacitor/core/dist/index.js')).toBeUndefined(); // 앱 전용 플러그인은 그대로 (웹 첫 로딩에 안 붙게)
  expect(name('/x/node_modules/react-is/index.js')).toBeUndefined(); // 이름이 react로 시작해도 다른 패키지는 아님
  expect(name('/x/src/lib/analytics.js')).toBeUndefined();
});

test('서비스 워커와 sw-build-id 플러그인은 그대로', () => {
  expect(read('public/sw.js')).toContain('__BUILD_ID__');
  expect(config.plugins.flat().map((p) => p.name)).toEqual(expect.arrayContaining(['sw-build-id', 'main-page-preload']));
});

test('3. App.jsx는 챔피언·상대법 화면을 lazyPage로만 가져온다', () => {
  const app = read('src/App.jsx');
  expect(app).toContain('const Champion = lazyPage(loadChampion);');
  expect(app).toContain('const Matchup = lazyPage(loadMatchup);');
  expect(app).not.toMatch(/^import .*from '.\/pages\/(Champion|Matchup)';/m);
  expect(read('src/index.jsx')).toMatch(/^preloadMainPages\(\);/m);
});

test('3. 주소 모양: 챔피언 화면 / 상대법 화면만 (작성·수정 화면은 아님)', () => {
  expect(CHAMPION_PATH.test('/champion/Garen')).toBe(true);
  expect(CHAMPION_PATH.test('/champion/Garen/')).toBe(true);
  expect(MATCHUP_PATH.test('/champion/Garen/counter/Darius')).toBe(true);
  expect(CHAMPION_PATH.test('/champion/Garen/counter/Darius')).toBe(false);
  expect(MATCHUP_PATH.test('/champion/Garen/counter/Darius/build/new')).toBe(false);
  expect(MATCHUP_PATH.test('/champion/Garen/counter/Darius/edit')).toBe(false);
  expect(CHAMPION_PATH.test('/')).toBe(false);
});

test('3. 상대법 주소로 바로 들어오면 시작하자마자 그 화면만 받고, 나머지는 한가할 때 받는다', async () => {
  const { preloadMainPages } = await import('../lib/mainPages');
  const idle = [];
  window.requestIdleCallback = (fn) => idle.push(fn);
  loaded.length = 0;
  preloadMainPages('/champion/Garen/counter/Darius');
  await vi.waitFor(() => expect(loaded).toEqual(['Matchup']));
  expect(idle).toHaveLength(1); // jsdom 문서는 이미 다 읽힘 → 바로 한가할 때 예약
  idle[0]();
  await vi.waitFor(() => expect(loaded).toEqual(['Matchup', 'Champion']));
  delete window.requestIdleCallback;
});

// 빌드 결과 흉내: 시작 파일 index → [vendor-react, shared], Matchup → [shared, board], Champion → [content]
const bundle = {
  'assets/index.js': { type: 'chunk', fileName: 'assets/index.js', imports: ['assets/vendor-react.js', 'assets/shared.js'], facadeModuleId: '/r/src/index.jsx' },
  'assets/vendor-react.js': { type: 'chunk', fileName: 'assets/vendor-react.js', imports: [] },
  'assets/shared.js': { type: 'chunk', fileName: 'assets/shared.js', imports: ['assets/vendor-react.js'] },
  'assets/Matchup.js': { type: 'chunk', fileName: 'assets/Matchup.js', imports: ['assets/shared.js', 'assets/board.js'], facadeModuleId: '/r/src/pages/Matchup.jsx' },
  'assets/board.js': { type: 'chunk', fileName: 'assets/board.js', imports: ['assets/shared.js'] },
  'assets/Champion.js': { type: 'chunk', fileName: 'assets/Champion.js', imports: ['assets/content.js'], facadeModuleId: '/r/src/pages/Champion.jsx' },
  'assets/content.js': { type: 'chunk', fileName: 'assets/content.js', imports: [] },
};
const HTML = '<html><head><title>t</title></head><body></body></html>';
function built() {
  const plugin = mainPagePreload();
  plugin.configResolved({ base: '/' });
  return plugin.transformIndexHtml.handler(HTML, { bundle, chunk: bundle['assets/index.js'] });
}
function runAt(path, html) {
  document.head.querySelectorAll('link[rel=modulepreload]').forEach((l) => l.remove());
  window.history.pushState({}, '', path);
  new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1])(); // eslint-disable-line no-new-func
  const hrefs = [...document.head.querySelectorAll('link[rel=modulepreload]')].map((l) => l.getAttribute('href'));
  window.history.pushState({}, '', '/');
  return hrefs;
}

test('3. index.html 미리 받기: 상대법 주소면 그 조각과 그 조각만 쓰는 파일을 앱 파일과 함께 받는다', () => {
  const html = built();
  expect(html.indexOf('<script>')).toBeGreaterThan(html.indexOf('</title>'));
  expect(runAt('/champion/Garen/counter/Darius', html)).toEqual(['/assets/Matchup.js', '/assets/board.js']); // shared·vendor는 index.html이 이미 받음
  expect(runAt('/champion/Garen', html)).toEqual(['/assets/Champion.js', '/assets/content.js']);
  expect(runAt('/', html)).toEqual([]);
  expect(runAt('/builds', html)).toEqual([]);
  expect(runAt('/champion/Garen/counter/Darius/build/new', html)).toEqual([]);
  const link = (() => { window.history.pushState({}, '', '/champion/Garen'); new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1])(); return document.head.querySelector('link[rel=modulepreload]'); })(); // eslint-disable-line no-new-func
  expect(link.crossOrigin).toBe(''); // Vite의 modulepreload와 같은 crossorigin → 받은 파일을 그대로 쓴다
  window.history.pushState({}, '', '/');
});

test('3. 화면 조각을 못 찾으면 빌드를 멈춘다 (조용히 미리 받기가 빠지지 않게)', () => {
  const plugin = mainPagePreload();
  plugin.configResolved({ base: '/' });
  const { 'assets/Matchup.js': _gone, ...rest } = bundle;
  expect(() => plugin.transformIndexHtml.handler(HTML, { bundle: rest, chunk: bundle['assets/index.js'] })).toThrow(/Matchup/);
});
