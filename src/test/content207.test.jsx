// SPEC 6-207: 정보 페이지(소개·가이드·문의) · 푸터 링크 5개 · 목록/방침/약관 원본 HTML · 없는 주소 404 · 프리렌더 안정화
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { AppRoutes } from '../App';
import { APP_PATHS, STATIC_PATHS, onRequest, route } from '../prerender/handler';
import { STALE_SECONDS, TTL_SECONDS, dataSource, resetPause } from '../prerender/data';
import { FOOTER_HTML, LOAD_FAILED, fallbackPage } from '../prerender/html';
import { FOOTER_LINKS, INFO_PAGES, LIST_PAGES } from '../lib/infoPages';
import { LEGAL, RIOT_NOTICE } from '../lib/legal';
import { RIOT_NOTICE as LAYOUT_RIOT_NOTICE } from '../components/Layout';
import { SITE_ORIGIN } from '../lib/seoText';
import About from '../pages/About';
import Guide from '../pages/Guide';
import Contact from '../pages/Contact';
import GuideArticle from '../pages/GuideArticle';
import { GUIDES, guideDescription, guidePath } from '../data/guides';
import { STATIC_PAGES } from '../../scripts/prerender-static.mjs';
import { INFO_PATHS } from '../../scripts/sitemap.mjs';
import { bodyText, checkPrerenderedText, pickFromSitemap } from '../../scripts/check-prerendered-text.mjs';

const INDEX = readFileSync('index.html', 'utf8');
const ENV = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' };
const PAGES = { about: About, guide: Guide, contact: Contact };
const staticHtml = (Page, path) => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><Page /></MemoryRouter>);
const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&[a-z#0-9]+;/gi, 'x');
const STATIC_JSON = Object.fromEntries(Object.entries(PAGES).map(([k, Page]) => [INFO_PAGES[k].path, { ...INFO_PAGES[k], body: staticHtml(Page, INFO_PAGES[k].path) }]));
for (const g of GUIDES) STATIC_JSON[guidePath(g.slug)] = { title: g.title, description: guideDescription(g), body: staticHtml(GuideArticle, guidePath(g.slug)) }; // [6-208]
STATIC_JSON['/privacy'] = { title: '개인정보처리방침', description: '방침 설명', body: '<article class="legal"><h1 class="doc-title">개인정보처리방침</h1><p>본문</p></article>' };
STATIC_JSON['/terms'] = { title: '이용약관', description: '약관 설명', body: '<article class="legal"><h1 class="doc-title">이용약관</h1><p>본문</p></article>' };

function fakeCaches() {
  const m = new Map();
  return { m, open: async () => ({ match: async (k) => m.get(k)?.clone(), put: async (k, v) => { m.set(k, v); } }) };
}
const ok = (v) => ({ ok: true, status: 200, json: async () => v });
const DB = {
  builds: [
    { id: 114, seq: 1, mine: 'Akali', target: 'Sylas', name: '감전 점화 아칼리', author: { nickname: '별', influencer: 'creator' } },
    { id: 7, seq: 2, mine: 'Gwen', target: 'Fiora', name: '<b>공격</b>', author: null },
    { id: 8, seq: 1, mine: 'NotAChamp', target: 'Fiora', name: '없는 챔피언', author: null },
  ],
  influencers: { total: 2, items: [{ id: 'u1', nickname: '주파라', influencer: 'creator', build_count: 3 }, { id: 'u2', nickname: '탑장인', influencer: 'pro', build_count: 0 }] },
  board: [
    { id: 51, title: '아트하시는분들중에 팁좀요', status: 'visible', deleted: false, is_notice: false, comment_count: 4 },
    { id: 50, title: '숨긴 글', status: 'hidden', deleted: false, is_notice: false, comment_count: 0 },
    { id: 49, title: '공지입니다', status: 'visible', deleted: false, is_notice: true, comment_count: 0 },
  ],
};
const dbFetch = (fail = []) => vi.fn(async (url, init) => {
  const body = init?.body ? JSON.parse(init.body) : {};
  for (const f of fail) if (url.includes(f)) return { ok: false, status: 503 };
  if (url.includes('all_builds_page')) return ok({ page: body.p_page, size: body.p_size, items: DB.builds });
  if (url.includes('influencer_directory')) return ok(DB.influencers);
  if (url.includes('board_page')) return ok({ rows: DB.board });
  if (url.includes('versions.json')) return ok(['99.1.1']);
  if (url.includes('champion.json')) return ok({ data: {} });
  throw new Error(url);
});
const assets = (json = STATIC_JSON) => ({
  fetch: vi.fn(async (u) => (String(u).endsWith('/__prerender/static.json') && json
    ? new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json' } })
    : new Response(INDEX, { headers: { 'Content-Type': 'text/html' } }))),
});
async function ask(path, { fetch = dbFetch(), caches = fakeCaches(), html = INDEX, type = 'text/html; charset=utf-8', env = { ...ENV, ASSETS: assets() } } = {}) {
  const next = vi.fn(async () => new Response(html, { status: 200, headers: { 'Content-Type': type } }));
  const res = await onRequest({ request: new Request(`${SITE_ORIGIN}${path}`), env, next, waitUntil: () => {} }, { fetch, caches });
  const out = await res.text();
  return { res, text: out, next, fetch, doc: new DOMParser().parseFromString(out, 'text/html') };
}

beforeEach(() => { resetPause(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); document.documentElement.className = ''; document.body.innerHTML = ''; localStorage.clear(); });

// ---------------- 정보 페이지 ----------------

test('정보 페이지 3개: h1 하나·h2 여러 개, 공백 뺀 본문 800자 이상, 합니다체 제목·설명', () => {
  for (const [key, Page] of Object.entries(PAGES)) {
    const page = INFO_PAGES[key];
    const html = staticHtml(Page, page.path);
    expect(html.match(/<h1/g), key).toHaveLength(1);
    expect((html.match(/<h2/g) ?? []).length, key).toBeGreaterThanOrEqual(3);
    expect(text(html).replace(/\s/g, '').length, key).toBeGreaterThanOrEqual(800);
    expect(html).toContain(`data-page-title="${page.title}"`);
    expect(page.description.length).toBeGreaterThan(40);
    expect(page.description).toMatch(/니다\.$/);
  }
});

test('문의·소개의 연락처는 방침 제12조의 운영자 이메일 하나뿐 (다른 이메일·전화번호 없음)', () => {
  for (const [key, Page] of Object.entries(PAGES)) {
    const t = text(staticHtml(Page, INFO_PAGES[key].path));
    const mails = [...new Set(t.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) ?? [])];
    expect(mails, key).toEqual(key === 'guide' ? [] : [LEGAL.contactEmail]);
    expect(t, key).not.toMatch(/\d{2,4}-\d{3,4}-\d{4}/);
  }
  const privacy = readFileSync('src/pages/Privacy.jsx', 'utf8');
  expect(privacy).toContain('LEGAL.contactEmail'); // 제12조가 이미 공개한 값
  const contact = text(staticHtml(Contact, '/contact'));
  expect(contact).toContain('로그인'); // 로그인 없이 이메일, 로그인 뒤 [문의하기]
  expect(contact).toContain('[문의하기]');
});

test('주소로 바로 열면 로그인 없이 정보 페이지가 보인다', async () => {
  for (const key of Object.keys(PAGES)) {
    const page = INFO_PAGES[key];
    render(<MemoryRouter initialEntries={[page.path]}><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('heading', { level: 1, name: page.heading })).toBeDefined();
    cleanup();
  }
});

// ---------------- 푸터 ----------------

function Where() { return <span data-testid="where">{useLocation().pathname}</span>; }

test('푸터: 서비스 소개·이용 가이드·문의·개인정보처리방침·이용약관 5개 링크와 Riot 고지', async () => {
  render(<MemoryRouter initialEntries={['/']}><AppRoutes /><Where /></MemoryRouter>);
  const footer = screen.getByRole('contentinfo');
  const nav = within(footer).getByRole('navigation', { name: '사이트 정보' });
  expect(within(nav).getAllByRole('link').map((a) => [a.getAttribute('href'), a.textContent])).toEqual(FOOTER_LINKS);
  expect(FOOTER_LINKS.map(([, l]) => l)).toEqual(['서비스 소개', '이용 가이드', '문의', '개인정보처리방침', '이용약관']);
  expect(within(footer).getByText(RIOT_NOTICE)).toBeDefined();
  expect(LAYOUT_RIOT_NOTICE).toBe(RIOT_NOTICE);
  fireEvent.click(within(nav).getByRole('link', { name: '이용 가이드' }));
  expect(await screen.findByRole('heading', { level: 1, name: '이용 가이드' })).toBeDefined();
  expect(screen.getByTestId('where').textContent).toBe('/guide');
});

test('푸터는 좁은 화면(360px)에서 줄을 바꾸고 링크 낱말은 끊지 않는다', () => {
  const css = readFileSync('src/index.css', 'utf8');
  const rule = (sel) => css.match(new RegExp(`^${sel.replace('.', '\\.')} \\{([^}]*)\\}`, 'm'))?.[1] ?? '';
  expect(rule('.footer-links')).toMatch(/flex-wrap: wrap/);
  expect(rule('.footer-links a')).toMatch(/white-space: nowrap/);
  expect(rule('.footer-links a')).toMatch(/min-height: 44px/);
  // 원본 HTML 푸터도 같은 링크·같은 class
  const doc = new DOMParser().parseFromString(FOOTER_HTML, 'text/html');
  expect([...doc.querySelectorAll('.footer-links a')].map((a) => [a.getAttribute('href'), a.textContent])).toEqual(FOOTER_LINKS);
  expect(doc.querySelector('footer p').textContent).toBe(RIOT_NOTICE);
});

// ---------------- 라우트 · 404 ----------------

test('App.jsx의 모든 주소는 404가 되지 않는다 (APP_PATHS와 App.jsx Route가 같다)', () => {
  const app = readFileSync('src/App.jsx', 'utf8');
  const paths = [...app.matchAll(/<Route path="([^"]+)"/g)].map((m) => m[1]).filter((p) => p !== '*');
  const nonChampion = paths.filter((p) => !p.startsWith('champion/'));
  const norm = (list) => list.map((p) => p.replace(/:[A-Za-z]+/g, ':x')).sort();
  expect(norm(APP_PATHS)).toEqual(norm(nonChampion));
  for (const p of paths) {
    const url = `/${p.replace(/:[A-Za-z]+/g, 'abc12')}`;
    expect(route(url).kind, url).not.toBe('unknown');
    expect(route(url).kind, url).not.toBe('missing');
  }
  // 대소문자·끝 빗금도 앱이 열어 주는 주소는 그대로
  for (const url of ['/Builds', '/builds/', '/ME/settings', '/Champion/Darius', '/board/51', '/u/abc', '/admin/members/x']) {
    expect(['unknown', 'missing']).not.toContain(route(url).kind);
  }
});

test('없는 주소는 404 (앱 index.html이 대신 나온 경우만), 정적 파일·텍스트는 그대로', async () => {
  for (const url of ['/faq', '/ads.txt', '/about/x', '/builds/3', '/guide/', '/x/y/z', '/wp-login.php']) {
    const kind = route(url).kind;
    if (url === '/guide/') { expect(kind).toBe('static'); continue; }
    expect(kind, url).toBe('unknown');
    const { res, doc } = await ask(url);
    expect(res.status, url).toBe(404);
    expect(doc.querySelector('#root h1').textContent).toBe('문서를 찾을 수 없습니다');
    expect(res.headers.get('x-robots-tag')).toBeNull();
  }
  // 따로 있는 HTML 파일(offline.html 등 — #root 없음)과 HTML이 아닌 파일은 손대지 않는다
  const page = '<!doctype html><html><body><p>오프라인</p></body></html>';
  const offline = await ask('/somefile.html', { html: page });
  expect([offline.res.status, offline.text]).toEqual([200, page]);
  const txt = await ask('/riot.txt', { html: 'abc', type: 'text/plain' });
  expect([txt.res.status, txt.text]).toEqual([200, 'abc']);
});

test('앱 화면(로그인 필요 화면 포함)은 함수가 손대지 않는다 — 원래 응답 그대로', async () => {
  for (const url of ['/me', '/lists', '/notifications', '/board/51', '/u/abc', '/requests', '/admin/reports', '/login']) {
    const { res, next, text: out } = await ask(url);
    expect(next, url).toHaveBeenCalledWith();
    expect([res.status, out]).toEqual([200, INDEX]);
  }
});

test('/board/글/edit은 함수를 거치지만 noindex를 붙여 원래 응답 그대로 보낸다', async () => {
  const { res, text: out } = await ask('/board/12/edit');
  expect([res.status, res.headers.get('x-robots-tag'), out]).toEqual([200, 'noindex', INDEX]);
  expect((await ask('/board/12')).res.headers.get('x-robots-tag')).toBeNull();
});

test('_routes.json: /* 전체 + 정적 파일·비공개 화면 exclude (규칙 100개 이하)', () => {
  const routes = JSON.parse(readFileSync('public/_routes.json', 'utf8'));
  expect(routes.include).toEqual(['/*']);
  expect(routes.include.length + routes.exclude.length).toBeLessThanOrEqual(100);
  for (const f of ['/assets/*', '/icons/*', '/og/*', '/titles/*', '/__prerender/*', '/sw.js', '/manifest.json', '/version.json', '/favicon.ico',
    '/robots.txt', '/sitemap.xml', '/riot.txt', '/offline.html', '/go.html', '/go', '/index.html']) expect(routes.exclude).toContain(f);
  // 공개 페이지는 exclude에 없다 (원본 HTML에 본문이 들어가야 한다)
  for (const p of ['/', '/about', '/guide', '/contact', '/builds', '/influencers', '/board', '/privacy', '/terms']) expect(routes.exclude).not.toContain(p);
  expect(readFileSync('functions/[[path]].js', 'utf8')).toContain("from '../src/prerender/handler.js'");
});

// ---------------- 정보 페이지 · 방침 · 약관 원본 HTML ----------------

test('정보 페이지·방침·약관: 빌드 때 그린 글이 원본 HTML에 들어간다 (제목·설명·canonical·본문·푸터)', async () => {
  expect(Object.keys(STATIC_PAGES)).toEqual(STATIC_PATHS);
  for (const path of STATIC_PATHS) {
    const { res, doc } = await ask(path);
    expect(res.status, path).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBeNull();
    expect(doc.title).toBe(`${STATIC_JSON[path].title} - 탑신병자`);
    expect(doc.querySelector('meta[name="description"]').getAttribute('content')).toBe(STATIC_JSON[path].description);
    expect(doc.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${SITE_ORIGIN}${path}`);
    expect(doc.querySelectorAll('#root main h1')).toHaveLength(1);
    expect(doc.querySelectorAll('#root .footer-links a')).toHaveLength(5);
  }
  const about = (await ask('/about')).doc.querySelector('#root main').textContent;
  expect(about).toContain(LEGAL.contactEmail);
  expect(about.replace(/\s/g, '').length).toBeGreaterThan(800);
});

test('미리 그린 글(static.json)을 못 읽으면 빈 껍데기 대신 제목·설명·링크 (로그를 남긴다)', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  const { res, doc } = await ask('/privacy', { env: { ...ENV, ASSETS: assets(null) } });
  expect(res.status).toBe(200);
  expect(doc.title).toBe('개인정보처리방침 - 탑신병자');
  expect(doc.querySelector('#root main h1').textContent).toBe('개인정보처리방침');
  expect([...doc.querySelectorAll('#root main a')].map((a) => a.getAttribute('href'))).toEqual(['/', '/builds', '/guide', '/about']);
  expect(err).toHaveBeenCalledWith('prerender', '/privacy', expect.any(String));
  expect(fallbackPage('/nothing')).toMatchObject({ path: undefined, title: '탑신병자 - 롤 탑 상대법·라인전 공략' });
});

test('sitemap에 /about·/guide·/contact가 있고 noindex가 없다', () => {
  expect(INFO_PATHS).toEqual(['/about', '/guide', '/contact']);
  const xml = readFileSync('public/sitemap.xml', 'utf8');
  for (const p of INFO_PATHS) expect(xml).toContain(`<loc>${SITE_ORIGIN}${p}</loc>`);
  const headers = readFileSync('public/_headers', 'utf8');
  for (const p of [...INFO_PATHS, '/builds', '/influencers', '/board', '/privacy', '/terms']) expect(headers).not.toMatch(new RegExp(`^${p}$`, 'm'));
});

// ---------------- 목록 원본 HTML ----------------

test('/builds: 안내 문구와 추천순 첫 쪽(장인 빌드 표시, 회원 글은 esc), 없는 챔피언은 뺀다', async () => {
  const { res, doc, fetch } = await ask('/builds?sort=recent');
  expect(res.status).toBe(200);
  expect(doc.querySelector('#root main h1').textContent).toBe(LIST_PAGES.builds.heading);
  expect(doc.querySelector('#root main .lead').textContent).toBe(LIST_PAGES.builds.lead);
  expect(doc.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${SITE_ORIGIN}/builds`);
  const links = [...doc.querySelectorAll('#root main .hub-links')[0].querySelectorAll('a')];
  expect(links.map((a) => a.getAttribute('href'))).toEqual(['/champion/Sylas/counter/Akali?build=114', '/champion/Fiora/counter/Gwen?build=7']);
  expect(links[0].textContent).toContain('장인 빌드');
  expect(links[1].textContent).toContain('<b>공격</b>');
  const call = fetch.mock.calls.find(([u]) => u.includes('all_builds_page'));
  expect(JSON.parse(call[1].body)).toEqual({ p_sort: 'recommended', p_page: 1, p_size: 20 });
});

test('/influencers·/board: 첫 쪽 목록, 숨긴 글은 넣지 않는다', async () => {
  const inf = (await ask('/influencers')).doc;
  expect([...inf.querySelectorAll('#root main .hub-links')[0].querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/u/u1', '/u/u2']);
  expect(inf.querySelector('#root main').textContent).toContain('크리에이터 · 빌드 3개');
  const board = (await ask('/board')).doc;
  const posts = [...board.querySelectorAll('#root main .hub-links')[0].querySelectorAll('a')];
  expect(posts.map((a) => a.getAttribute('href'))).toEqual(['/board/51', '/board/49']);
  expect(posts[1].textContent).toBe('[공지] 공지입니다');
  expect(board.querySelector('#root main').textContent).not.toContain('숨긴 글');
});

test('목록을 못 받으면 제목·안내·「불러오지 못했습니다」·링크 (200, noindex 없음, 로그)', async () => {
  const err = vi.spyOn(console, 'error').mockImplementation(() => {});
  for (const [path, rpc] of [['/builds', 'all_builds_page'], ['/influencers', 'influencer_directory'], ['/board', 'board_page']]) {
    resetPause();
    const { res, doc } = await ask(path, { fetch: dbFetch([rpc]) });
    expect([res.status, res.headers.get('x-robots-tag')]).toEqual([200, null]);
    expect(doc.querySelector('#root main h1')).not.toBeNull();
    expect(doc.querySelector('#root main').textContent).toContain(LOAD_FAILED);
  }
  expect(err).toHaveBeenCalledWith('prerender data', expect.any(String), expect.any(String));
});

// ---------------- 안정화: 실패하면 예전 값 ----------------

test('조회 결과는 10분 동안 새것, 그 뒤 받기에 실패하면 하루 안의 예전 값을 쓰고 로그를 남긴다', async () => {
  const caches = fakeCaches();
  let t = 1_000_000;
  const log = vi.fn();
  const good = dbFetch();
  const make = (fetch) => dataSource({ env: ENV, origin: SITE_ORIGIN, waitUntil: () => {}, fetch, caches, log, now: () => t });
  expect(await make(good).board()).toHaveLength(3);
  expect([...caches.m.values()][0].headers.get('cache-control')).toBe(`public, max-age=${STALE_SECONDS}`);
  t += (TTL_SECONDS - 1) * 1000;
  const bad = vi.fn(async () => ({ ok: false, status: 503 }));
  expect(await make(bad).board()).toHaveLength(3); // 아직 새것: 묻지 않는다
  expect(bad).not.toHaveBeenCalled();
  t += 2000; // 10분 지남 → 새로 받다가 실패 → 예전 값
  resetPause();
  expect(await make(bad).board()).toHaveLength(3);
  expect(bad).toHaveBeenCalled();
  expect(log).toHaveBeenCalledWith('prerender stale', 'board', expect.any(String));
  // 예전 값이 없으면 던진다 (부른 쪽이 최소 본문으로)
  resetPause();
  await expect(dataSource({ env: ENV, origin: SITE_ORIGIN, waitUntil: () => {}, fetch: bad, caches: fakeCaches(), log }).board()).rejects.toThrow();
});

// ---------------- 배포 뒤 점검 스크립트 ----------------

test('배포 뒤 점검: 대표 20개 주소를 차례로 받아 <main> 글자 수를 보고, 없는 주소는 404인지 본다', async () => {
  expect(bodyText(INDEX)).toBe(''); // 빈 껍데기 = 0자
  expect(bodyText('<main><h1>가 나</h1><script>x</script><p>다&amp;</p></main><footer>푸터</footer>')).toBe('가나다x');
  const sitemap = ['/', '/about', ...['A', 'B', 'C', 'D', 'E', 'F'].map((c) => `/champion/${c}`), ...['A', 'B', 'C', 'D', 'E', 'F'].map((c) => `/champion/${c}/counter/Z`)]
    .map((p) => `<url><loc>${SITE_ORIGIN}${p}</loc></url>`).join('');
  expect(pickFromSitemap(sitemap)).toHaveLength(10);
  let inFlight = 0;
  let maxInFlight = 0;
  const seen = [];
  const fetch = vi.fn(async (url) => {
    inFlight += 1; maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 1));
    inFlight -= 1;
    const path = new URL(url).pathname;
    seen.push(path);
    if (path === '/sitemap.xml') return new Response(sitemap);
    if (path.startsWith('/this-page')) return new Response('', { status: 404 });
    return new Response(`<main>${'가'.repeat(path === '/terms' ? 10 : 6000)}</main>`);
  });
  const result = await checkPrerenderedText(SITE_ORIGIN, { fetch, log: () => {}, wait: async () => {} });
  expect(result.checked).toBe(23); // [6-208] /guide/laning-basics, [6-213] /guide/gank-response·/guide/champion-pool 추가
  expect(maxInFlight).toBe(1); // 하나씩 차례로
  expect(result.failures).toEqual(['/terms: 200 10자 (기준 3000자), 4번 시도, 폴백 아님']);
  expect(seen.filter((p) => p === '/terms')).toHaveLength(1 + 1 + 3); // 워밍업 1 + 첫 시도 1 + 다시 받기 3
  expect(readFileSync('.github/workflows/post-deploy-check.yml', 'utf8')).toContain('node scripts/check-prerendered-text.mjs https://topsinbyeongja.com');
});

test('배포 뒤 점검: 워밍업 뒤에도 폴백이면 10초 간격으로 다시 받고, 몇 번째에 통과했는지·폴백이었는지 남긴다', async () => {
  const waits = [];
  const lines = [];
  const hits = {};
  const fetch = vi.fn(async (url) => {
    const path = new URL(url).pathname;
    if (path === '/sitemap.xml') return new Response('<url><loc>' + SITE_ORIGIN + '/about</loc></url>');
    if (path.startsWith('/this-page')) return new Response('', { status: 404 });
    hits[path] = (hits[path] ?? 0) + 1;
    if (path === '/builds' && hits[path] <= 2) return new Response('<main><p>내용을 잠시 불러오지 못했습니다. 화면</p></main>'); // 워밍업·점검 첫 시도는 폴백
    return new Response(`<main>${'가'.repeat(6000)}</main>`);
  });
  const result = await checkPrerenderedText(SITE_ORIGIN, { fetch, log: (l) => lines.push(l), wait: async (ms) => { waits.push(ms); } });
  expect(result.failures).toEqual([]);
  expect(waits).toEqual([10000]);
  expect(result.warnings[0]).toContain('/builds: 2번째 시도에 통과');
  expect(lines.some((l) => l.includes('/builds') && l.includes('2번째 시도에 통과') && l.includes('폴백(최소 본문) 응답 있었음'))).toBe(true);
  expect(lines.some((l) => l.startsWith('워밍업'))).toBe(true);
});
