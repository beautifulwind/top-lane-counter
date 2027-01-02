// SPEC 6-208: 가이드 글 5편 (/guide/:slug) — 원문 그대로, 화면·원본 HTML·sitemap·404·폴백 no-store
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import { onRequest, route } from '../prerender/handler';
import { resetPause } from '../prerender/data';
import { SITE_ORIGIN } from '../lib/seoText';
import Guide from '../pages/Guide';
import GuideArticle from '../pages/GuideArticle';
import { GUIDES, GUIDE_DATE, GUIDE_PATHS, guideDescription, guideIntro, guideNeighbors, guidePath, parseGuide } from '../data/guides';
import { articleJsonLd } from '../../scripts/prerender-static.mjs';
import { buildSitemap } from '../../scripts/sitemap.mjs';
import { FIXED } from '../../scripts/check-prerendered-text.mjs';

const INDEX = readFileSync('index.html', 'utf8');
const ENV = { VITE_SUPABASE_URL: 'https://db.test', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_x' };
const html = (path) => renderToStaticMarkup(<MemoryRouter initialEntries={[path]}><GuideArticle /></MemoryRouter>);
const STATIC_JSON = Object.fromEntries(GUIDES.map((g) => [guidePath(g.slug), {
  title: g.title, description: guideDescription(g), body: html(guidePath(g.slug)), jsonLd: articleJsonLd(g),
}]));
const assets = (json = STATIC_JSON) => ({
  fetch: vi.fn(async (u) => (String(u).endsWith('/__prerender/static.json') && json
    ? new Response(JSON.stringify(json), { headers: { 'Content-Type': 'application/json' } })
    : new Response(INDEX, { headers: { 'Content-Type': 'text/html' } }))),
});
async function ask(path, env = { ...ENV, ASSETS: assets() }) {
  const next = vi.fn(async () => new Response(INDEX, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  const res = await onRequest({ request: new Request(`${SITE_ORIGIN}${path}`), env, next, waitUntil: () => {} });
  const text = await res.text();
  return { res, doc: new DOMParser().parseFromString(text, 'text/html') };
}
const plain = (s) => s.replace(/\*\*/g, '').replace(/^- /gm, '');

beforeEach(() => { resetPause(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const SHORT = new Set(['gank-response', 'teleport-usage', 'solo-kill-tempo', 'when-behind']); // 6-213
// 운영자가 확정한 원문의 지문 — 글을 고치면 이 시험이 알려 준다 (의도한 수정이면 값을 같이 고친다)
const SOURCE_SHA = {
  'laning-basics': '75057ea78e8847a9cdb0df394f4cd18f456bddb71b56201c4187ee0e93fff330',
  'rune-item-basics': 'a6bc898f4c0435bd39edbdf0f6a8f69f62c9c109f24bf7472f6d868a86da1eec',
  'matchup-criteria': '43d45c93e537593c1a898c12877d81656040443310015290486dbb2ef7b37260',
  'wave-hp-recall': 'a1b72ebbf2fa85253cc142aae97213ac6b4b7f920562678a309481b43fbebe5e',
  'after-laning': '2548b52bdcdb9c6c75d7f4fce55a1b50b7bbb8f705a26edfcc31703aa7f2430a',
  'gank-response': 'bfe4372ffe883baf68df67f83d2697c1cff431311b7684dbbd9cb181f47732a4',
  'teleport-usage': '7aa313e550088f088d3c936043a3ac766519d56ca1bff01e2864328347b910fa',
  'solo-kill-tempo': 'c4d2da44f7c4279bddb93eaec490f95d7ae81aaee6a55a4d12f349a6d5f21f07',
  'when-behind': 'd22da7d6c0eb0f323288a5ebd7f189e7d039a15279c3c510ab714670583e0122',
};

test('글 9편(6-213: 6~9편 추가): 슬러그 순서·제목, 원문 지문, 글 데이터는 한 파일에서 읽는다', () => {
  expect(GUIDES.map((g) => g.slug)).toEqual(['laning-basics', 'rune-item-basics', 'matchup-criteria', 'wave-hp-recall', 'after-laning', 'gank-response', 'teleport-usage', 'solo-kill-tempo', 'when-behind']);
  expect(GUIDES.map((g) => g.title)).toEqual([
    '탑 라인 라인전 기본 원칙, 상대를 알면 절반은 이깁니다',
    '룬과 아이템, 많이 가는 걸 고르지 말고 상대에 맞게 고르세요',
    '상성은 알아보면 되고, 중요한 건 그다음입니다',
    '웨이브는 정해 놓고 밀고 당기세요',
    '라인전이 끝나면 탑의 진짜 역할이 시작됩니다',
    '갱이 오면 피하기만 하지 말고, 둘 다 잡아서 주인공이 되세요',
    '탑 텔레포트는 합류보다 라인 복귀에 쓰세요',
    '솔킬은 계산보다 기세에서 나옵니다',
    '크게 밀렸을 때는 혼자 버티지 말고 정글을 부르세요',
  ]);
  for (const g of GUIDES) {
    if (SOURCE_SHA[g.slug]) expect(createHash('sha256').update(g.source).digest('hex'), g.slug).toBe(SOURCE_SHA[g.slug]);
  }
  expect(GUIDE_DATE).toBe('2026-12-31');
});

test('화면 본문 = 원문 (굵은 줄은 h2, 「- 」 줄은 ul, 나머지는 p, 글자 하나도 빠지거나 바뀌지 않는다)', () => {
  for (const g of GUIDES) {
    const doc = new DOMParser().parseFromString(html(guidePath(g.slug)), 'text/html');
    const article = doc.querySelector('article');
    expect(article.querySelector('h1').textContent).toBe(g.title);
    expect(article.querySelectorAll('h1')).toHaveLength(1);
    const lines = g.source.split('\n').map((l) => l.trim()).filter(Boolean);
    const bold = lines.filter((l) => /^\*\*.+\*\*$/.test(l)).map(plain);
    const items = lines.filter((l) => l.startsWith('- ')).map(plain);
    const paras = lines.filter((l) => !l.startsWith('- ') && !/^\*\*.+\*\*$/.test(l));
    expect([...article.querySelectorAll('h2')].map((e) => e.textContent), g.slug).toEqual(bold);
    expect([...article.querySelectorAll('ul:not(.hub-links) li')].map((e) => e.textContent), g.slug).toEqual(items);
    expect([...article.querySelectorAll(':scope > p')].map((e) => e.textContent).filter((t) => !t.startsWith('작성일') && !t.includes('다른 가이드 글') && t !== '상대법 보러 가기'), g.slug).toEqual(paras);
    // 순서까지 포함해 원문 글자가 그대로 이어지는지
    const body = [...article.children].filter((e) => e.tagName !== 'H1' && !e.matches('.doc-sub, nav')).map((e) => e.textContent).join('');
    expect(body, g.slug).toBe(lines.map(plain).join(''));
    expect(article.querySelector('.doc-sub').textContent).toBe('작성일: 2026-12-31');
  }
});

test('원문의 몇몇 문장이 그대로 있다 (띄어쓰기·낫표·문장부호)', () => {
  const all = Object.fromEntries(GUIDES.map((g) => [g.slug, g.source]));
  expect(all['laning-basics']).toContain('라인전의 승패는 「상대를 얼마나 아는가」에서 갈립니다.');
  expect(all['laning-basics']).toContain('딜교(체력 교환)를 걸 타이밍의 기준은 하나입니다.');
  expect(all['rune-item-basics']).toContain('**1. 기준은 두 가지입니다: 상성과 내 플레이스타일**');
  expect(all['matchup-criteria']).toContain('**같은 상성인데 결과가 달라지는 이유는 공략을 알고 하느냐 모르고 하느냐입니다.**');
  expect(all['wave-hp-recall']).toContain('- 미니언을 박아 뒀을 때');
  expect(all['after-laning']).toContain('사이드에서의 무리한 오버파밍');
});

test('글 끝: 상대법 보러 가기(홈의 챔피언 목록) + 이전/다음 글 + 목록', () => {
  const doc = new DOMParser().parseFromString(html('/guide/rune-item-basics'), 'text/html');
  const links = [...doc.querySelectorAll('nav.guide-end a')].map((a) => [a.textContent, a.getAttribute('href')]);
  expect(links).toEqual([
    ['상대법 보러 가기', '/'],
    ['이전 글 — 탑 라인 라인전 기본 원칙, 상대를 알면 절반은 이깁니다', '/guide/laning-basics'],
    ['다음 글 — 상성은 알아보면 되고, 중요한 건 그다음입니다', '/guide/matchup-criteria'],
    ['가이드 글 목록', '/guide'],
  ]);
  expect(guideNeighbors('laning-basics').prev).toBeNull();
  expect(guideNeighbors('after-laning').next.slug).toBe('gank-response'); // 6-213: 5편 다음에 6편
  expect(guideNeighbors('when-behind').next).toBeNull();
  expect(guideNeighbors('gank-response').prev.slug).toBe('after-laning');
});

test('/guide 목록: 이용 가이드 본문은 그대로, 아래에 가이드 글 9편의 제목(링크)과 첫 문장', () => {
  const doc = new DOMParser().parseFromString(renderToStaticMarkup(<MemoryRouter initialEntries={['/guide']}><Guide /></MemoryRouter>), 'text/html');
  const h2s = [...doc.querySelectorAll('h2')].map((h) => h.textContent);
  expect(h2s.at(-1)).toBe('가이드 글');
  expect(h2s[0]).toBe('1. 상대법 찾기');
  const items = [...doc.querySelectorAll('section:last-of-type li')];
  expect(items).toHaveLength(9);
  GUIDES.forEach((g, i) => {
    expect(items[i].querySelector('a').getAttribute('href')).toBe(guidePath(g.slug));
    expect(items[i].querySelector('a').textContent).toBe(g.title);
    expect(items[i].textContent).toContain(guideIntro(g));
  });
  expect(guideIntro(GUIDES[0])).toBe('탑 라인은 팀원의 도움 없이 혼자 싸우는 시간이 긴 라인입니다.');
});

test('원본 HTML: h1·본문·고유 title/description·canonical·Article JSON-LD가 JS 없이 들어간다', async () => {
  for (const g of GUIDES) {
    const path = guidePath(g.slug);
    const { res, doc } = await ask(path);
    expect(res.status, path).toBe(200);
    expect(res.headers.get('x-robots-tag')).toBeNull();
    expect(res.headers.get('cache-control')).not.toBe('no-store'); // 제대로 된 응답은 폴백이 아니다
    expect(doc.title).toBe(`${g.title} - 탑신병자`);
    const desc = doc.querySelector('meta[name="description"]').getAttribute('content');
    expect(desc).toBe(guideDescription(g));
    expect(desc.length).toBeGreaterThanOrEqual(80); // 6-213: 7편(teleport-usage)은 첫 두 문장이 150자를 넘어 83자
    expect(desc.length).toBeLessThanOrEqual(150);
    expect(doc.querySelector('link[rel="canonical"]').getAttribute('href')).toBe(`${SITE_ORIGIN}${path}`);
    expect(doc.querySelector('#root main h1').textContent).toBe(g.title);
    const main = doc.querySelector('#root main').textContent;
    for (const b of parseGuide(g.source)) {
      for (const t of b.t === 'ul' ? b.items : [b.text]) expect(main, `${g.slug}: ${t.slice(0, 12)}`).toContain(t);
    }
    expect(main.replace(/\s/g, '').length).toBeGreaterThan(SHORT.has(g.slug) ? 400 : 500); // 6-213: 6~9편은 원문이 짧아 400자 넘게
    const ld = JSON.parse(doc.querySelector('script[type="application/ld+json"]').textContent);
    expect(ld).toMatchObject({ '@type': 'Article', headline: g.title, datePublished: '2026-12-31', mainEntityOfPage: `${SITE_ORIGIN}${path}` });
    expect(new Set(GUIDES.map((x) => guideDescription(x))).size).toBe(9); // 설명이 서로 다르다
  }
});

test('sitemap: 홈 · 정보 페이지 3개 다음에 가이드 글 9개, 글 주소는 모두 한 번씩', () => {
  const { xml } = buildSitemap([{ target_champion: 'Aatrox', counter_champion: 'Jax' }]);
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(locs.slice(4, 13)).toEqual(GUIDE_PATHS.map((p) => `${SITE_ORIGIN}${p}`));
  expect(GUIDE_PATHS).toHaveLength(9);
  const file = readFileSync('public/sitemap.xml', 'utf8');
  for (const p of GUIDE_PATHS) expect(file).toContain(`<loc>${SITE_ORIGIN}${p}</loc>`);
});

test('크롤러가 닿는 길: 푸터 → /guide → 글 9편 → 서로·목록', () => {
  const footer = readFileSync('src/components/Layout.jsx', 'utf8') + readFileSync('src/lib/infoPages.js', 'utf8');
  expect(footer).toContain("['/guide', '이용 가이드']");
  const list = renderToStaticMarkup(<MemoryRouter initialEntries={['/guide']}><Guide /></MemoryRouter>);
  for (const p of GUIDE_PATHS) expect(list).toContain(`href="${p}"`);
  for (const p of GUIDE_PATHS) expect(html(p)).toContain('href="/guide"');
});

test('없는 슬러그(/guide/xxx)는 진짜 404, 글 주소의 대소문자·끝 칸 변형도 404 (서버) / 화면은 NotFound', async () => {
  for (const url of ['/guide/xxx', '/guide/laning-basics/extra', '/guide/Laning-Basics', '/guide/laning-basic']) {
    expect(route(url).kind, url).toBe('unknown');
    const { res, doc } = await ask(url);
    expect(res.status, url).toBe(404);
    expect(doc.querySelector('#root h1').textContent).toBe('문서를 찾을 수 없습니다');
  }
  expect(route('/guide/').kind).toBe('static');
  for (const p of GUIDE_PATHS) expect(route(p)).toEqual({ kind: 'static', path: p });
  render(<MemoryRouter initialEntries={['/guide/xxx']}><AppRoutes /></MemoryRouter>);
  expect(await screen.findByRole('heading', { level: 1, name: '문서를 찾을 수 없습니다' })).toBeDefined();
});

test('앱·웹 화면: 주소로 바로 열면 로그인 없이 글이 보이고 내부 링크로 오간다', async () => {
  render(<MemoryRouter initialEntries={['/guide/after-laning']}><AppRoutes /></MemoryRouter>);
  expect(await screen.findByRole('heading', { level: 1, name: '라인전이 끝나면 탑의 진짜 역할이 시작됩니다' })).toBeDefined();
  const article = screen.getByRole('article');
  expect(within(article).getByRole('link', { name: '상대법 보러 가기' }).getAttribute('href')).toBe('/');
  expect(within(article).getByRole('link', { name: /이전 글/ }).getAttribute('href')).toBe('/guide/wave-hp-recall');
  const app = readFileSync('src/App.jsx', 'utf8');
  expect(app).toContain('GUIDE_SLUGS.map');
});

test('폴백(조회 실패 때 최소 본문) 응답은 Cache-Control: no-store, 정상 응답에는 붙이지 않는다', async () => {
  const { res, doc } = await ask('/guide/laning-basics', { ...ENV, ASSETS: assets(null) });
  expect(res.status).toBe(200);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(doc.querySelector('#root main h1')).not.toBeNull();
  const ok = await ask('/guide/laning-basics');
  expect(ok.res.headers.get('cache-control')).not.toBe('no-store');
  // 다른 서버 동작은 그대로: 폴백이 아닌 응답에는 손대지 않는다
  expect(readFileSync('src/prerender/handler.js', 'utf8').match(/noStore/g)).toHaveLength(3);
});

test('배포 뒤 점검: /guide/laning-basics(500자)·/guide/gank-response(6-213, 500자, 실측 592자)가 대표 주소에 들어 있다', () => {
  expect(FIXED).toContainEqual(['/guide/laning-basics', 500]);
  expect(FIXED).toContainEqual(['/guide/gank-response', 500]);
  for (const path of GUIDE_PATHS) expect(html(path).replace(/<[^>]+>/g, '').replace(/\s/g, '').length, path).toBeGreaterThan(SHORT.has(path.split('/').pop()) ? 400 : 500);
});
