// Cloudflare Pages Functions 본체 (SPEC 6-181): 홈·챔피언·상대법의 원본 HTML에 제목·canonical·본문을 넣는다. 입구는 functions/.
// 방문자와 검색엔진을 구분하지 않는다. 무엇이 잘못돼도 예전 HTML(index.html)은 나간다.
import { hasAuthParams } from '../lib/authParams.js';
import { dataSource } from './data.js';
import { championPage, fillHtml, homePage, matchupPage, notFoundPage } from './html.js';
import { relatedIds } from '../lib/seoText.js';

/** 주소 → 화면 종류 */
export function route(pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts.length === 0) return { kind: 'home' };
  if (parts[0] !== 'champion') return null;
  const [, id, counter, mine, ...rest] = parts;
  if (parts.length === 2) return { kind: 'champion', id };
  if (counter === 'counter' && parts.length === 4) return { kind: 'matchup', id, mine };
  const tail = rest.join('/');
  if ((parts.length === 3 && counter === 'propose') || (counter === 'counter' && /^(edit|build\/new|build\/[^/]+\/edit)$/.test(tail))) return { kind: 'form' };
  return { kind: 'missing' };
}

const orNull = (p) => p.catch(() => null);

async function pageFor(r, url, data) {
  if (r.kind === 'missing') return notFoundPage();
  if (r.kind === 'home') {
    const [counts, popular] = await Promise.all([orNull(data.counts()), orNull(data.popularMatchups())]);
    const ids = [...(counts ?? []).map(([id]) => id), ...(popular ?? []).flatMap((m) => [m.target, m.mine])];
    const champs = ids.length ? await orNull(data.champions([...new Set(ids)])) : null;
    return homePage(champs && counts, champs ?? new Map(), champs && popular);
  }
  // 있는 챔피언인지 먼저 본다 (보통 내장 목록이라 기다리지 않는다) → 아무 글자나 넣은 주소로는 DB를 부르지 않는다
  const ids = r.kind === 'champion' ? [r.id] : [r.id, r.mine];
  const champs = await data.champions(ids);
  if (!ids.every((id) => champs.has(id))) return notFoundPage();
  if (r.kind === 'champion') {
    const champ = champs.get(r.id);
    const list = await orNull(data.counters(r.id));
    const others = list ? await orNull(data.champions(list.items.map((c) => c.counter_champion))) : null;
    return championPage(champ, others && list, others ?? new Map());
  }
  // 6-186: 같은 상대를 이기는 다른 챔피언(챔피언 화면 첫 쪽, 엣지 10분 저장)도 함께 — 실패하면 목록 없이 링크만
  const [row, list] = await Promise.all([data.matchup(r.id, r.mine).catch(() => undefined), orNull(data.counters(r.id))]);
  const others = list ? await orNull(data.champions(list.items.map((c) => c.counter_champion))) : null;
  const related = others ? relatedIds(list.items, r.mine, (id) => others.has(id)).map((id) => others.get(id)) : [];
  return matchupPage(champs.get(r.id), champs.get(r.mine), row, Number(url.searchParams.get('build')) || null, related);
}

export async function onRequest(context, deps = {}) {
  const { request, env } = context;
  const url = new URL(request.url);
  const r = route(url.pathname);
  // 로그인에서 돌아온 주소(?code= 등)와 GET이 아닌 요청은 손대지 않는다
  if (!r || (request.method !== 'GET' && request.method !== 'HEAD') || hasAuthParams(url.searchParams)) return context.next();

  // 내용이 바뀌므로 「안 바뀌었으면 304」 조건은 빼고 원본을 받는다
  const headers = new Headers(request.headers);
  for (const h of ['If-None-Match', 'If-Modified-Since', 'Range']) headers.delete(h);
  const base = await context.next(new Request(request.url, { headers }));
  if (base.status !== 200 || !(base.headers.get('Content-Type') ?? '').includes('text/html')) return base;
  const html = await base.text();

  const reply = (text, { status = 200, noindex = false } = {}) => {
    const out = new Headers(base.headers);
    for (const h of ['ETag', 'Last-Modified', 'Content-Length', 'Content-Encoding']) out.delete(h);
    if (noindex) out.set('X-Robots-Tag', 'noindex');
    return new Response(request.method === 'HEAD' ? null : text, { status, headers: out });
  };
  if (r.kind === 'form') return reply(html, { noindex: true }); // 작성·수정 화면
  try {
    const data = dataSource({ env, origin: url.origin, waitUntil: (p) => context.waitUntil(p), ...deps });
    const page = await pageFor(r, url, data);
    return reply(fillHtml(html, page), page);
  } catch (e) {
    console.error('prerender', url.pathname, e?.message); // 주소의 쿼리는 남기지 않는다
    return reply(html);
  }
}
