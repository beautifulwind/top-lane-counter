// SPEC 6-181: 원본 HTML에 제목·canonical·본문 넣기 (Cloudflare Pages Functions)
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { existsSync, readFileSync } from 'node:fs';
import { onRequest, route } from '../prerender/handler';
import { resetPause } from '../prerender/data';
import { esc, jsonForScript, pickBuild, SESSION_SCRIPT } from '../prerender/html';
import { CHAMPION_HUB_LINK, DEFAULT_DESCRIPTION, HOME_FAQ, HOME_H1, HOME_HUB_TITLE, HOME_LEAD, championSeo, matchupSeo, SITE_ORIGIN } from '../lib/seoText';
import { compareBuilds } from '../lib/buildContent';
import { dropPrerendered, prerenderedFor, takePrerendered } from '../lib/prerendered';
import { PageLoading } from '../components/Status';

const INDEX = readFileSync('index.html', 'utf8');
const ATTACK = `</script><script>alert(1)</script><img src=x onerror="alert('x')">$&$\`&amp;`;
const build = (extra = {}) => ({ id: 32, name: '정복자', seq: 1, summary: '짧게 교환합니다', level_notes: { 6: '여섯', 1: '하나' }, lane_cautions: '주의', up_count: 1, down_count: 0, created_at: '2026-11-01', author: null, ...extra });
const DB = {
  counts: () => [{ target_champion: 'Darius' }, { target_champion: 'Fiora' }, { target_champion: 'Fiora' }],
  champion: (id) => (id === 'Elise' ? { total: 0, items: [] } : { total: 2, items: [
    { id: 1, rank: 1, counter_champion: 'Sett', summary: '요약 하나', top_influencer: true },
    { id: 2, rank: 2, counter_champion: 'Gwen', summary: ATTACK, top_influencer: false }] }),
  // 6-186: 많이 찾는 상대법 — 추천 많은 순 빌드 (같은 상대법은 한 번, 대기 상대법은 뺀다)
  popular: () => [
    { id: 32, counter: { target_champion: 'Fiora', counter_champion: 'Sett', status: 'approved' } },
    { id: 33, counter: { target_champion: 'Fiora', counter_champion: 'Sett', status: 'approved' } },
    { id: 40, counter: { target_champion: 'Darius', counter_champion: 'Gwen', status: 'pending' } },
    { id: 41, counter: { target_champion: 'Darius', counter_champion: 'Fiora', status: 'approved' } }],
  matchup: (q) => (q.includes('counter_champion=eq.Sett') ? [{ id: 29, matchup_docs: null, builds: [build(), build({ id: 33, name: ATTACK, summary: ATTACK, lane_cautions: ATTACK, level_notes: { 1: ATTACK }, up_count: 0 })] }] : []),
};
function fakeCaches() {
  const m = new Map();
  return { m, open: async () => ({ match: async (k) => m.get(k)?.clone(), put: async (k, v) => { m.set(k, v); } }) };
}
const ok = (v) => ({ ok: true, status: 200, json: async () => v });
const dbFetch = () => vi.fn(async (url, init) => {
  if (url.includes('champion_counters_page')) return ok(DB.champion(JSON.parse(init.body).p_champion));
  if (url.includes('select=target_champion&')) return ok(DB.counts());
  if (url.includes('/rest/v1/builds?')) return ok(DB.popular());
  if (url.includes('/rest/v1/counters')) return ok(DB.matchup(url));
  if (url.includes('versions.json')) return ok(['99.1.1']);
  if (url.includes('champion.json')) return ok({ data: { Newbie: { id: 'Newbie', name: '새챔프', title: '새 얼굴' } } });
  throw new Error(url);
});
async function ask(path, { fetch = dbFetch(), caches = fakeCaches(), method = 'GET', headers, html = INDEX, host = SITE_ORIGIN, env = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' } } = {}) {
  const next = vi.fn(async () => new Response(html, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', ETag: 'W/"1"' } }));
  const res = await onRequest({ request: new Request(`${host}${path}`, { method, headers }), env, next, waitUntil: () => {} }, { fetch, caches });
  const text = await res.text();
  return { res, text, next, fetch, caches, doc: new DOMParser().parseFromString(text, 'text/html') };
}
const q = (doc, sel, attr = 'content') => doc.querySelector(sel)?.getAttribute(attr);

beforeEach(() => { resetPause(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); dropPrerendered('/없음'); document.documentElement.className = ''; document.body.innerHTML = ''; localStorage.clear(); });

test('챔피언: 제목·설명·canonical·og·JSON-LD·h1·상대법 링크가 원본 HTML에 있고 화면 문구와 같다', async () => {
  const { res, doc } = await ask('/champion/Fiora?q=x');
  expect(res.status).toBe(200);
  expect(res.headers.get('x-robots-tag')).toBeNull();
  expect(res.headers.get('etag')).toBeNull();
  const seo = championSeo('피오라', 2);
  expect(doc.title).toBe(`${seo.title} - 탑신병자`);
  expect(q(doc, 'meta[name="description"]')).toBe(seo.description);
  expect(q(doc, 'link[rel="canonical"]', 'href')).toBe(`${SITE_ORIGIN}/champion/Fiora`);
  expect(q(doc, 'meta[property="og:url"]')).toBe(`${SITE_ORIGIN}/champion/Fiora`);
  expect(q(doc, 'meta[property="og:image"]')).toBe(`${SITE_ORIGIN}/og/share.png`);
  expect(doc.querySelector('h1').textContent).toBe('피오라 상대법');
  expect([...doc.querySelectorAll('.counter-row')].map((a) => a.getAttribute('href'))).toEqual(['/champion/Fiora/counter/Sett', '/champion/Fiora/counter/Gwen']);
  expect(JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent)['@type']).toBe('BreadcrumbList');
  expect(doc.querySelectorAll('link[rel="canonical"], title, meta[name="description"]')).toHaveLength(3);
  // 6-186: 맨 아래 홈(허브) 링크
  const back = doc.querySelector('article > p.hub-back > a.hub-back-link');
  expect([back.getAttribute('href'), back.textContent]).toEqual(['/', CHAMPION_HUB_LINK]);
  expect(seo.description.startsWith('롤에서 피오라를 이기는 법을 정리했습니다.')).toBe(true);
});

test('홈: WebSite, 상대법이 있는 챔피언 링크 (많은 순)', async () => {
  const { doc } = await ask('/');
  expect(q(doc, 'link[rel="canonical"]', 'href')).toBe(`${SITE_ORIGIN}/`);
  expect(q(doc, 'meta[name="description"]')).toBe(DEFAULT_DESCRIPTION);
  expect(doc.title).toBe('탑신병자 - 롤 탑 상대법·라인전 공략'); // title은 그대로
  const ld = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent);
  expect(ld['@graph'][0]).toMatchObject({ '@type': 'WebSite', name: '탑신병자', url: `${SITE_ORIGIN}/`, description: DEFAULT_DESCRIPTION });
  expect(ld['@graph'][1]['@type']).toBe('FAQPage');
  expect(ld['@graph'][1].mainEntity.map((e) => [e.name, e.acceptedAnswer.text])).toEqual(HOME_FAQ);
  expect([...doc.querySelectorAll('.champ-cell')].map((a) => a.getAttribute('href'))).toEqual(['/champion/Fiora', '/champion/Darius']);
  expect([...doc.querySelectorAll('.champ-cell')].map((a) => a.textContent)).toEqual(['피오라', '다리우스']); // 격자는 이름만
  // 6-186·6-214: 화면과 같은 순서 — 허브(맨 위) → h1 → /builds 링크 줄(+ 알약 빈 자리) → 단골 칸 빈 자리(6-198: 인기 빌드 top3 없음) → 많이 찾는 상대법 → FAQ
  const main = doc.querySelector('main');
  expect([...main.children].map((e) => e.className)).toEqual(['section', 'doc-title home-title', 'home-title-row', 'section rg-regulars', 'section home-matchups', 'section home-faq']); // [6-214] 허브(section)가 h1보다 위
  expect(main.querySelector('h1').textContent).toBe(HOME_H1);
  expect(main.querySelector('.home-title-row a.home-title-link').getAttribute('href')).toBe('/builds');
  expect(main.querySelector('.home-pop')).toBeNull();
  expect(main.querySelector('.rg-regulars .rg-hold')).not.toBeNull();
  expect(main.querySelector('.home-title-row .build-count-hold')).not.toBeNull();
  expect(main.children[0].querySelector('h2').textContent).toBe(HOME_HUB_TITLE);
  expect(main.children[0].querySelector('.lead').textContent).toBe(HOME_LEAD);
  expect([...main.querySelectorAll('.home-matchups a.hub-link')].map((a) => [a.getAttribute('href'), a.textContent])).toEqual([
    ['/champion/Fiora/counter/Sett', '세트 vs 피오라 상대법'], ['/champion/Darius/counter/Fiora', '피오라 vs 다리우스 상대법']]);
  expect([...main.querySelectorAll('.faq-item')].map((e) => [e.querySelector('dt').textContent, e.querySelector('dd').textContent])).toEqual(HOME_FAQ);
});

test('6-186 상대법 아래: 같은 상대를 이기는 다른 챔피언(지금 챔피언 빼고, ?build= 없음) + 「{상대} 상대법 더 보기」, 미등록 상대법도 같다', async () => {
  for (const path of ['/champion/Fiora/counter/Sett?build=32', '/champion/Fiora/counter/Darius']) {
    const { doc } = await ask(path);
    const sec = doc.querySelector('article > section.related-matchups');
    expect(sec.querySelector('h2').textContent).toBe('피오라를 이기는 다른 챔피언');
    const links = [...sec.querySelectorAll('a.hub-link')].map((a) => [a.getAttribute('href'), a.textContent]);
    expect(links).toEqual(path.includes('Sett') ? [['/champion/Fiora/counter/Gwen', '그웬 vs 피오라 상대법']]
      : [['/champion/Fiora/counter/Sett', '세트 vs 피오라 상대법'], ['/champion/Fiora/counter/Gwen', '그웬 vs 피오라 상대법']]);
    const more = sec.querySelector('p.hub-back a');
    expect([more.getAttribute('href'), more.textContent]).toEqual(['/champion/Fiora', '피오라 상대법 더 보기']);
  }
});

test('상대법: h1·한 줄 결론·딜교법, ?build=는 그 빌드를 보여 주되 canonical에는 없다. 한 줄 결론은 설명에 없다', async () => {
  const { res, doc } = await ask('/champion/Fiora/counter/Sett?build=32', { host: 'https://top-lane-counter.pages.dev' });
  expect(res.headers.get('x-robots-tag')).toBeNull();
  expect(doc.title).toBe('세트 vs 피오라 상대법·룬·빌드 - 탑신병자');
  expect(q(doc, 'link[rel="canonical"]', 'href')).toBe(`${SITE_ORIGIN}/champion/Fiora/counter/Sett`); // 옛 주소로 와도 새 주소
  expect(q(doc, 'meta[name="description"]')).toBe(matchupSeo('세트', '피오라').description);
  expect(doc.querySelector('.doc-summary').textContent).toBe('짧게 교환합니다');
  expect(doc.head.textContent + q(doc, 'meta[name="description"]') + q(doc, 'meta[property="og:description"]')).not.toContain('짧게 교환합니다');
  expect([...doc.querySelectorAll('.level-list dt')].map((e) => e.textContent)).toEqual(['1레벨', '6레벨']);
});

test('공격 문자열: 회원이 쓴 글은 모두 글자로만 나온다', async () => {
  for (const path of ['/champion/Fiora', '/champion/Fiora/counter/Sett?build=33']) {
    const { doc, text } = await ask(path);
    expect(doc.querySelector('[onerror], img[src="x"]')).toBeNull();
    expect([...doc.scripts].some((s) => s.textContent.startsWith('alert'))).toBe(false);
    expect(doc.querySelector('main').textContent).toContain(ATTACK);
    expect(text).not.toContain('<script>alert');
  }
  const { doc } = await ask('/champion/Fiora/counter/Sett?build=33');
  for (const sel of ['.build-name', '.doc-summary', '.level-list dd', '.caution-box']) expect(doc.querySelector(sel).textContent).toBe(ATTACK);
  expect(esc(`<>&"'`)).toBe('&lt;&gt;&amp;&quot;&#39;');
  expect(jsonForScript({ a: '</script><!--\u2028' })).not.toMatch(/[<>\u2028]/);
  expect(JSON.parse(jsonForScript({ a: ATTACK }))).toEqual({ a: ATTACK });
});

test('상대법 없는 챔피언·미등록 상대법은 200 + noindex, 등록되면 noindex가 없다', async () => {
  const empty = await ask('/champion/Elise');
  expect([empty.res.status, empty.res.headers.get('x-robots-tag')]).toEqual([200, 'noindex']);
  expect(empty.doc.title).toBe('엘리스 상대법 - 탑신병자');
  const none = await ask('/champion/Fiora/counter/Lux');
  expect([none.res.status, none.res.headers.get('x-robots-tag')]).toEqual([200, 'noindex']);
  expect(none.doc.title).toBe('럭스 vs 피오라 상대법 - 탑신병자');
});

test('없는 챔피언·없는 조합·모르는 하위 주소는 404이고 DB를 부르지 않는다', async () => {
  for (const path of ['/champion/NoSuch', '/champion/fiora', '/champion/Fiora/counter/Nope', '/champion/Nope/counter/Sett', '/champion/constructor', '/champion/Fiora&status=eq.hidden', '/champion/%3Cscript%3E', '/champion/Fiora/abc', '/champion']) {
    const { res, doc, fetch } = await ask(path);
    expect([path, res.status]).toEqual([path, 404]);
    expect(doc.title).toBe('문서를 찾을 수 없습니다 - 탑신병자');
    expect(doc.querySelector('link[rel="canonical"]')).toBeNull();
    expect(fetch.mock.calls.filter(([u]) => u.includes('db.test'))).toEqual([]);
  }
});

test('새 챔피언: 요약본에 없으면 Data Dragon에서 확인하고, 확인하지 못하면 404로 단정하지 않는다', async () => {
  expect((await ask('/champion/Newbie')).doc.title).toBe('새챔프 상대법·카운터 챔피언 - 탑신병자');
  const down = await ask('/champion/Newbie', { fetch: vi.fn(async () => { throw new Error('끊김'); }) });
  // [6-207] 빈 껍데기 대신 최소 본문(사이트 제목·설명·링크), canonical 없음
  expect([down.res.status, down.res.headers.get('x-robots-tag'), down.text === INDEX]).toEqual([200, null, false]);
  expect(down.doc.querySelector('#root h1').textContent).toBe('탑신병자');
  expect(down.doc.querySelector('link[rel="canonical"]')).toBeNull();
  expect([...down.doc.querySelectorAll('#root main a')].map((a) => a.getAttribute('href'))).toEqual(['/', '/builds', '/guide', '/about']);
});

test('DB 장애: 제목·canonical은 그대로, 본문은 최소 본문, 404·noindex 없음. 잠깐 동안은 다시 묻지 않는다', async () => {
  const fetch = vi.fn(async () => ({ ok: false, status: 503 }));
  for (const [path, title] of [['/champion/Darius', '다리우스 상대법·카운터 챔피언'], ['/champion/Fiora/counter/Lux', '럭스 vs 피오라 상대법·룬·빌드'], ['/', null]]) {
    const { res, doc } = await ask(path, { fetch });
    expect([res.status, res.headers.get('x-robots-tag')]).toEqual([200, null]);
    if (title) expect(doc.title).toBe(`${title} - 탑신병자`);
    expect(q(doc, 'link[rel="canonical"]', 'href')).toBe(`${SITE_ORIGIN}${path}`);
    // [6-207] 예전 HTML(빈 껍데기) 대신 제목(h1)·설명·「불러오지 못했습니다」·길잡이 링크
    expect(doc.querySelector('#root main h1')?.textContent, path).toBeTruthy();
    expect(doc.querySelector('#root main').textContent).toContain('불러오지 못했습니다');
    expect([...doc.querySelectorAll('#root main a')].map((a) => a.getAttribute('href'))).toContain('/builds');
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await ask('/champion/Darius', { env: {} })).res.status).toBe(200); // 환경 변수가 없어도
});

test('함수 오류: index.html 모양이 달라도 받은 HTML을 그대로 보낸다', async () => {
  const odd = '<html><body>다른 모양</body></html>';
  const { res, text } = await ask('/champion/Darius', { html: odd });
  expect([res.status, text]).toEqual([200, odd]);
});

test('로그인 콜백·POST는 원래 요청 그대로 통과, HEAD는 본문 없이, 304 조건은 원본 요청에서 뺀다', async () => {
  for (const path of ['/?code=abc', '/?error=denied&state=1', '/champion/Fiora?code=abc']) {
    const { next, fetch, text } = await ask(path);
    expect(next).toHaveBeenCalledWith();
    expect(fetch).not.toHaveBeenCalled();
    expect(text).toBe(INDEX);
  }
  expect((await ask('/', { method: 'POST' })).next).toHaveBeenCalledWith();
  const head = await ask('/champion/NoSuch', { method: 'HEAD' });
  expect([head.res.status, head.text]).toEqual([404, '']);
  const { next } = await ask('/', { headers: { 'If-None-Match': 'W/"1"' } });
  expect(next.mock.calls[0][0].headers.get('if-none-match')).toBeNull();
});

test('조회 결과만 10분 저장한다: 두 번째는 DB를 부르지 않고, 실패는 저장하지 않는다', async () => {
  const caches = fakeCaches();
  const fetch = dbFetch();
  await ask('/champion/Fiora', { caches, fetch });
  await ask('/champion/Fiora?utm_source=x', { caches, fetch });
  expect(fetch).toHaveBeenCalledTimes(1);
  // [6-207] 10분이 지난 값은 새로 받되, 실패하면 하루 안의 예전 값을 쓰려고 하루 동안 남긴다 (새것 여부는 저장한 시각 at으로)
  expect([...caches.m.values()][0].headers.get('cache-control')).toBe('public, max-age=86400');
  const bad = fakeCaches();
  await ask('/champion/Darius', { caches: bad, fetch: vi.fn(async () => ({ ok: false, status: 500 })) });
  expect(bad.m.size).toBe(0);
});

test('실행 주소는 홈과 /champion/*만. 작성 화면은 noindex, /matchup/missing은 _headers로', async () => {
  const routes = JSON.parse(readFileSync('public/_routes.json', 'utf8'));
  // [6-207] 실행 주소는 /* 전체(exclude 빼고). /go·/version.json은 exclude라 함수까지 오지 않는다
  expect(routes.include).toEqual(['/*']);
  expect(routes.exclude).toEqual(expect.arrayContaining(['/go', '/go.html', '/version.json', '/assets/*', '/sw.js']));
  expect(existsSync('functions/_middleware.js')).toBe(false);
  const form = await ask('/champion/Fiora/counter/Sett/build/new');
  expect([form.res.status, form.res.headers.get('x-robots-tag'), form.text]).toEqual([200, 'noindex', INDEX]);
  expect(readFileSync('public/_headers', 'utf8')).toMatch(/\/matchup\/missing\n\s+X-Robots-Tag: noindex/);
});

test('첫 빌드 고르기는 화면의 정렬(compareBuilds)과 같다', () => {
  const rows = [build({ id: 1, up_count: 2, down_count: 2 }), build({ id: 2, up_count: 2 }), build({ id: 3, up_count: 2, created_at: '2026-12-01' }), build({ id: 4, up_count: 0 })];
  const screenFirst = rows.map((b) => ({ ...b, up: b.up_count, down: b.down_count })).sort(compareBuilds)[0].id;
  expect(pickBuild(rows, null).build.id).toBe(screenFirst);
  expect(pickBuild(rows, 4).build.id).toBe(4);
  expect(pickBuild([], null).build).toBeNull();
});

// ---------------- 화면이 이어받기 ----------------
const load = async () => { const { doc } = await ask('/champion/Fiora/counter/Sett?build=32'); document.body.innerHTML = doc.body.innerHTML; window.history.replaceState(null, '', '/champion/Fiora/counter/Sett'); };

test('첫 데이터를 기다리는 동안 원본 본문을 이어서 보여 주고, 다른 화면으로 가면 버린다', async () => {
  await load();
  takePrerendered();
  document.body.innerHTML = '';
  render(<PageLoading />);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('세트 vs 피오라 상대법');
  dropPrerendered('/champion/Fiora');
  expect(prerenderedFor('/champion/Fiora/counter/Sett')).toBeNull();
});

test('로그인 기록이 있으면 원본 본문을 숨기고 쓰지 않는다 (차단한 사람의 글)', async () => {
  const { text } = await ask('/champion/Fiora/counter/Sett');
  expect(text).toContain('.has-session [data-prerender]{display:none}');
  expect(text.indexOf(SESSION_SCRIPT)).toBeLessThan(text.indexOf('<div class="app" data-prerender>')); // 본문보다 먼저 실행
  const run = () => new Function(SESSION_SCRIPT)(); // eslint-disable-line no-new-func
  localStorage.setItem('sb-abc-auth-token-code-verifier', 'x');
  run();
  expect(document.documentElement.classList.contains('has-session')).toBe(false);
  localStorage.setItem('sb-abc-auth-token', '{}');
  run();
  expect(document.documentElement.classList.contains('has-session')).toBe(true);
  await load();
  takePrerendered();
  document.body.innerHTML = '';
  render(<PageLoading />);
  expect(document.body.textContent).toContain('불러오는 중');
  expect(document.body.textContent).not.toContain('짧게 교환합니다');
});
