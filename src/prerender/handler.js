// Cloudflare Pages Functions 본체 (SPEC 6-181): 홈·챔피언·상대법의 원본 HTML에 제목·canonical·본문을 넣는다. 입구는 functions/.
// 6-207: 정보 페이지(소개·가이드·문의)·방침·약관(빌드 때 미리 그린 글)과 /builds·/influencers·/board(첫 쪽)도 넣고,
//   앱에 없는 주소는 진짜 404로 답한다. 조회에 실패해도 빈 껍데기 대신 제목·설명·링크가 든 최소 본문을 넣고 로그를 남긴다.
// 방문자와 검색엔진을 구분하지 않는다. 무엇이 잘못돼도 예전 HTML(index.html)은 나간다.
import { hasAuthParams } from '../lib/authParams.js';
import { dataSource } from './data.js';
import {
  ROOT_MARK, boardPage, buildsPage, championPage, fallbackPage, fillHtml, homePage, influencersPage, matchupPage, notFoundPage, staticPage,
} from './html.js';
import { relatedIds } from '../lib/seoText.js';
import { GUIDE_PATHS } from '../data/guides.js';

/** 6-207 빌드 때 미리 그린 글이 있는 주소 (scripts/prerender-static.mjs STATIC_PAGES와 같다) */
export const STATIC_PATHS = ['/about', '/guide', '/contact', '/privacy', '/terms', ...GUIDE_PATHS]; // 6-208: 가이드 글 5편(src/data/guides.js)
export const STATIC_JSON_PATH = '/__prerender/static.json';
const LISTS = { builds: 'builds', influencers: 'influencers', board: 'board' };

/**
 * 6-207 앱 화면 주소 (App.jsx의 Route와 같다 — src/test/content207.test.jsx가 맞춰 본다). 여기 없는 주소만 404가 된다.
 * 로그인 필요·작성 화면 대부분은 public/_routes.json exclude로 이 함수까지 오지 않는다(_headers의 noindex가 그대로 붙게). 여기 목록은 그 겉의 안전망이다.
 * :p = 낱말 한 칸. 대소문자는 가리지 않는다(React Router와 같다).
 */
export const APP_PATHS = [
  'login', 'welcome', 'privacy', 'terms', 'about', 'guide', 'contact', 'builds', 'influencers', 'board', 'board/new', 'board/:p', 'board/:p/edit',
  'matchup/new', 'matchup/missing', 'me', 'me/settings', 'me/influencer', 'me/links', 'me/followers', 'me/page', 'u/:p', 'following', 'lists', 'requests',
  'notifications', 'inquiries', 'me/proposals/:p', 'me/proposals/:p/edit', 'me/builds/:p', 'me/builds/:p/edit', 'me/resubmit/:p', 'me/builds/:p/resubmit',
  'admin', 'admin/proposals/:p', 'admin/order/:p', 'admin/history/:p/:p', 'admin/preview/:p/:p', 'admin/delete/:p/:p', 'admin/builds/:p', 'admin/builds/:p/history',
  'admin/reports', 'admin/inquiries', 'admin/members', 'admin/members/:p', 'admin/influencers', 'admin/rate', 'admin/moderators',
];
const pattern = (p) => new RegExp(`^${p.split('/').map((s) => (s === ':p' ? '[^/]+' : s)).join('/')}$`, 'i');
const APP_PATTERNS = APP_PATHS.map(pattern);
/**
 * 6-207 함수를 거치는 앱 화면 중 noindex인 곳 — _headers와 같은 값을 함수가 직접 붙인다.
 * (/board는 원본 HTML에 본문을 넣어야 해서 /board/*를 통째로 exclude할 수 없다 — Cloudflare의 /board/*는 /board도 잡는다)
 */
const NOINDEX_PATTERNS = ['board/:p/edit'].map(pattern);

/** 주소 → 화면 종류 */
export function route(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return { kind: 'home' };
  if (parts[0] !== 'champion') {
    const path = parts.join('/');
    if (parts.length <= 2 && STATIC_PATHS.includes(`/${path}`)) return { kind: 'static', path: `/${path}` }; // 가이드 글은 두 칸(/guide/slug). 없는 slug는 아래에서 unknown(404)
    if (parts.length === 1 && LISTS[path]) return { kind: 'list', list: LISTS[path] };
    // 대문자가 섞인 /Champion/… 등도 앱이 열어 주므로 그대로 둔다 (6-181 전과 같다)
    if (NOINDEX_PATTERNS.some((re) => re.test(path))) return { kind: 'spa', noindex: true };
    if (parts[0].toLowerCase() === 'champion' || APP_PATTERNS.some((re) => re.test(path))) return { kind: 'spa' };
    return { kind: 'unknown' };
  }
  const [, id, counter, mine, ...rest] = parts;
  if (parts.length === 2) return { kind: 'champion', id };
  if (counter === 'counter' && parts.length === 4) return { kind: 'matchup', id, mine };
  const tail = rest.join('/');
  if ((parts.length === 3 && counter === 'propose') || (counter === 'counter' && /^(edit|build\/new|build\/[^/]+\/edit)$/.test(tail))) return { kind: 'form' };
  return { kind: 'missing' };
}

/** 실패하면 null — 6-207: 무엇이 실패했는지 로그에 남긴다 (주소의 쿼리는 남기지 않는다) */
const orNull = (p, what) => p.catch((e) => {
  console.error('prerender data', what, e?.message);
  return null;
});

/** 6-207 빌드 때 미리 그린 글 (dist/__prerender/static.json). 정적 파일 그대로 받는다 — 이 함수를 다시 거치지 않는다 */
async function staticEntry(context, url, path) {
  const res = await context.env.ASSETS.fetch(new URL(STATIC_JSON_PATH, url.origin));
  if (!res.ok || !(res.headers.get('Content-Type') ?? '').includes('json')) throw new Error(`static.json ${res.status}`);
  const entry = (await res.json())[path];
  if (!entry?.body) throw new Error(`static.json에 ${path}가 없습니다`);
  return entry;
}

async function pageFor(r, url, data, context) {
  if (r.kind === 'missing' || r.kind === 'unknown') return notFoundPage();
  if (r.kind === 'static') return staticPage(r.path, await staticEntry(context, url, r.path));
  if (r.kind === 'list') {
    if (r.list === 'influencers') return influencersPage(await orNull(data.influencers(), 'influencers'));
    if (r.list === 'board') return boardPage(await orNull(data.board(), 'board'));
    const items = await orNull(data.allBuilds(), 'builds');
    const champs = items?.length ? await orNull(data.champions([...new Set(items.flatMap((b) => [b.target, b.mine]))]), 'champions') : null;
    return buildsPage(champs ? items : items && [], champs ?? new Map());
  }
  if (r.kind === 'home') {
    const [counts, popular] = await Promise.all([orNull(data.counts(), 'counts'), orNull(data.popularMatchups(), 'popular')]);
    const ids = [...(counts ?? []).map(([id]) => id), ...(popular ?? []).flatMap((m) => [m.target, m.mine])];
    const champs = ids.length ? await orNull(data.champions([...new Set(ids)]), 'champions') : null;
    return homePage(champs && counts, champs ?? new Map(), champs && popular);
  }
  // 있는 챔피언인지 먼저 본다 (보통 내장 목록이라 기다리지 않는다) → 아무 글자나 넣은 주소로는 DB를 부르지 않는다
  const ids = r.kind === 'champion' ? [r.id] : [r.id, r.mine];
  const champs = await data.champions(ids);
  if (!ids.every((id) => champs.has(id))) return notFoundPage();
  if (r.kind === 'champion') {
    const champ = champs.get(r.id);
    const list = await orNull(data.counters(r.id), 'counters');
    const others = list ? await orNull(data.champions(list.items.map((c) => c.counter_champion)), 'champions') : null;
    return championPage(champ, others && list, others ?? new Map());
  }
  // 6-186: 같은 상대를 이기는 다른 챔피언(챔피언 화면 첫 쪽, 엣지 10분 저장)도 함께 — 실패하면 목록 없이 링크만
  const [row, list] = await Promise.all([
    data.matchup(r.id, r.mine).catch((e) => console.error('prerender data', 'matchup', e?.message)), // 실패 = undefined (최소 본문)
    orNull(data.counters(r.id), 'counters'),
  ]);
  const others = list ? await orNull(data.champions(list.items.map((c) => c.counter_champion)), 'champions') : null;
  const related = others ? relatedIds(list.items, r.mine, (id) => others.has(id)).map((id) => others.get(id)) : [];
  return matchupPage(champs.get(r.id), champs.get(r.mine), row, Number(url.searchParams.get('build')) || null, related);
}

export async function onRequest(context, deps = {}) {
  const { request, env } = context;
  const url = new URL(request.url);
  const r = route(url.pathname);
  // 로그인에서 돌아온 주소(?code= 등)와 GET이 아닌 요청, 앱 화면(글을 넣지 않는 곳)은 손대지 않는다
  if (r.kind === 'spa' && r.noindex) {
    const res = await context.next();
    const out = new Headers(res.headers);
    out.set('X-Robots-Tag', 'noindex');
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: out });
  }
  if (r.kind === 'spa' || (request.method !== 'GET' && request.method !== 'HEAD') || hasAuthParams(url.searchParams)) return context.next();

  // 내용이 바뀌므로 「안 바뀌었으면 304」 조건은 빼고 원본을 받는다
  const headers = new Headers(request.headers);
  for (const h of ['If-None-Match', 'If-Modified-Since', 'Range']) headers.delete(h);
  const base = await context.next(new Request(request.url, { headers }));
  if (base.status !== 200 || !(base.headers.get('Content-Type') ?? '').includes('text/html')) return base;
  const html = await base.text();
  // 6-207: 404는 앱의 index.html이 대신 나온 경우에만 (정적 HTML 파일이 따로 있는 주소는 그 파일을 그대로 보낸다)
  if (r.kind === 'unknown' && !html.includes(ROOT_MARK)) return new Response(request.method === 'HEAD' ? null : html, base);

  const reply = (text, { status = 200, noindex = false, noStore = false } = {}) => {
    const out = new Headers(base.headers);
    for (const h of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding']) out.delete(h);
    if (noindex) out.set('X-Robots-Tag', 'noindex');
    if (noStore) out.set('Cache-Control', 'no-store');
    return new Response(request.method === 'HEAD' ? null : text, { status, headers: out });
  };
  if (r.kind === 'form') return reply(html, { noindex: true }); // 작성·수정 화면
  try {
    const data = dataSource({ env, origin: url.origin, waitUntil: (p) => context.waitUntil(p), ...deps });
    const page = await pageFor(r, url, data, context);
    return reply(fillHtml(html, page), page);
  } catch (e) {
    console.error('prerender', url.pathname, e?.message); // 주소의 쿼리는 남기지 않는다
    // 6-207: 빈 껍데기 대신 제목·설명·링크만 든 최소 본문 (그것도 안 되면 예전 HTML 그대로)
    try {
      // 6-208: 최소 본문은 임시 응답이라 CDN·브라우저에 저장되지 않게 한다 (다음 요청에서 바로 제대로 된 본문을 받도록)
      return reply(fillHtml(html, fallbackPage(url.pathname)), { noStore: true });
    } catch {
      return reply(html);
    }
  }
}
