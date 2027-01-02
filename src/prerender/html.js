// 원본 HTML 조각 (SPEC 6-181). 화면(React)과 같은 문구·같은 class를 쓴다. 회원이 쓴 글은 모두 esc를 거친다.
import { RIOT_NOTICE, SITE_NAME, SITE_SEO_NAME, SITE_TAGLINE } from '../lib/legal.js';
import { FOOTER_LINKS, INFO_PAGES, LIST_PAGES } from '../lib/infoPages.js';
import { INFLUENCER_KINDS } from '../lib/nickname.js';
import { matchupTitle } from '../lib/josa.js';
import {
  DEFAULT_DESCRIPTION, SITE_ORIGIN, canonicalUrl, championSeo, matchupHeading, matchupSeo, championAliasLine, matchupAliasLine,
  CHAMPION_HUB_LINK, HOME_BUILDS_LINK, HOME_FAQ, HOME_FAQ_TITLE, HOME_H1, HOME_HUB_TITLE, HOME_LEAD, HOME_MATCHUPS_TITLE, homeJsonLd, isThinChampion, relatedMore, relatedTitle,
} from '../lib/seoText.js';
import { matchupHref } from '../lib/popularMatchups.js';
import { compareTrust } from '../lib/trust.js';
import { iconUrl } from './data.js';

export const SHARE_IMAGE = `${SITE_ORIGIN}/og/share.png`;
export const NOT_FOUND_TITLE = '문서를 찾을 수 없습니다';
const REQUIRED_LEVELS = new Set([1, 2, 3, 6]); // lib/docContent.js와 같다 (강조 모양만)

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);
/** <script> 안에 넣는 JSON: 태그를 닫거나 주석을 열 수 있는 글자를 \u 표기로 */
export const jsonForScript = (v) => JSON.stringify(v).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

// loading="lazy": CSS보다 먼저 받기 시작해 첫 화면을 늦추지 않게
const icon = (id, size) => `<img loading="lazy" src="${esc(iconUrl(id))}" alt="" width="${size}" height="${size}">`;
const withSite = (title) => `${title} - ${SITE_NAME}`;
const one = (v) => (Array.isArray(v) ? v[0] ?? null : v ?? null);
/** h1 + 화면 쪽 usePageTitle이 읽는 값 (lib/seoText.js seoProps) */
const aliasP = (line) => (line ? `<p class="doc-sub champ-alias">${esc(line)}</p>` : '');
const h1 = (text, seo) => `<h1 class="doc-title"${seo ? ` data-page-title="${esc(seo.title)}" data-page-desc="${esc(seo.description)}"` : ''}>${esc(text)}</h1>`;

const breadcrumb = (items) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [['홈', '/'], ...items].map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: canonicalUrl(path) })),
});

// ---------------- 화면별: { title, description, path, jsonLd, body, noindex } — body가 null이면 본문은 원본 그대로 ----------------

// 홈 격자의 그림은 자리만 둔다 — 화면이 바로 이어서 다른 섹션부터 그리므로 미리 받으면 그만큼 늦어진다
// 6-186: 화면(Home.jsx)과 같은 순서·class — h1 → /builds 링크 줄(+ 알약 빈 자리) → 인기 빌드·단골 칸 빈 자리(화면이 받는 중과 같은 모양, CLS) → 허브 → 많이 찾는 상대법 → FAQ
const sectionHead = (title, id) => `<div class="section-head"><h2 class="section-title"${id ? ` id="${id}"` : ''}>${esc(title)}</h2></div>`;
const hubLinks = (links) => `<ul class="hub-links">${links.map(([href, label]) => `<li><a href="${esc(href)}" class="hub-link">${esc(label)}</a></li>`).join('')}</ul>`;
const hubBack = (href, label) => `<p class="hub-back"><a href="${esc(href)}" class="hub-back-link">${esc(label)}</a></p>`;
/** 6-207: 조회에 실패했을 때 최소 본문에 넣는 길잡이 */
const GUIDE_LINKS = [['/builds', HOME_BUILDS_LINK], ['/guide', '이용 가이드'], ['/about', '탑신병자 소개']];
export const LOAD_FAILED = '목록을 잠시 불러오지 못했습니다. 화면을 다시 열면 불러옵니다.';
/** 「내 챔피언으로 탑 단골 이기기」 빈 자리 (HomeVsRegulars가 챔피언 목록을 받는 동안과 같은 모양) */
export const REGULARS_HOLD = '<section class="section rg-regulars" aria-hidden="true"><div class="rg-hold"></div></section>';
// 6-198: 홈 「라인전 100프로 보장 빌드 top3」 빈 자리(POPULAR_HOLD)는 그 칸과 함께 없앴다.
export const faqHtml = () => `<section class="section home-faq" aria-labelledby="home-faq-title">${sectionHead(HOME_FAQ_TITLE, 'home-faq-title')}`
  + `<dl class="faq-list">${HOME_FAQ.map(([q, a]) => `<div class="faq-item"><dt class="faq-q">${esc(q)}</dt><dd class="faq-a">${esc(a)}</dd></div>`).join('')}</dl></section>`;

/** counts = [[챔피언 id, 상대법 수]] | null(못 받음), champs = Map, popular = [{ target, mine }] | null */
export function homePage(counts, champs, popular = null) {
  const rows = (counts ?? []).filter(([id]) => champs.has(id))
    .sort((a, b) => b[1] - a[1] || champs.get(a[0]).name.localeCompare(champs.get(b[0]).name, 'ko'));
  const matchups = (popular ?? []).filter((m) => champs.has(m.target) && champs.has(m.mine))
    .map((m) => [matchupHref(m.target, m.mine), matchupHeading(champs.get(m.mine).name, champs.get(m.target).name)]);
  return {
    title: SITE_SEO_NAME,
    description: DEFAULT_DESCRIPTION,
    path: '/',
    jsonLd: homeJsonLd(SITE_NAME, SITE_SEO_NAME),
    // 6-207: 목록을 못 받아도 빈 껍데기 대신 제목·안내·FAQ와 길잡이 링크는 넣는다
    body: rows.length === 0 ? `<h1 class="doc-title home-title">${esc(HOME_H1)}</h1><p class="lead home-champ-lead">${esc(HOME_LEAD)}</p><p class="empty">${esc(LOAD_FAILED)}</p>${hubLinks(GUIDE_LINKS)}${faqHtml()}`
      // 6-214: 화면(HOME_SECTIONS)과 같은 순서 — 허브(제목·소개·격자) → h1 → 링크 줄 → 단골 빈 자리 → 많이 찾는 상대법 → FAQ
      : `<section class="section">${sectionHead(HOME_HUB_TITLE)}`
      + `<p class="lead home-champ-lead">${esc(HOME_LEAD)}</p>`
      + '<div class="pre-search" aria-hidden="true"></div>' // 6-214: 화면의 검색창 자리 (허브가 맨 위라 화면으로 바뀔 때 아래가 밀리지 않게)
      + `<ul class="champ-grid pre-grid">${rows.map(([id]) => `<li><a href="/champion/${esc(id)}" class="champ-cell"><i class="pre-icon"></i><span>${esc(champs.get(id).name)}</span></a></li>`).join('')}</ul>`
      + '<div class="pre-more" aria-hidden="true"></div></section>' // 격자는 화면처럼 4줄 높이만 보이고(링크는 HTML에 모두 있다), 「모두 보기」 자리
      + `<h1 class="doc-title home-title">${esc(HOME_H1)}</h1>`
      + `<div class="home-title-row"><a href="/builds" class="home-title-link">${esc(HOME_BUILDS_LINK)}</a><span class="build-count-hold" aria-hidden="true"></span></div>`
      + REGULARS_HOLD
      + (matchups.length ? `<section class="section home-matchups" aria-labelledby="home-matchups-title">${sectionHead(HOME_MATCHUPS_TITLE, 'home-matchups-title')}${hubLinks(matchups)}</section>` : '')
      + faqHtml(),
  };
}

/** 상대법 화면 맨 아래 (6-186, 화면 RelatedMatchups와 같은 모양). related = 챔피언 목록 [{ id, name }] */
function relatedHtml(target, related) {
  const list = related.length === 0 ? ''
    : sectionHead(relatedTitle(target.name), 'related-title') + hubLinks(related.map((c) => [matchupHref(target.id, c.id), matchupHeading(c.name, target.name)]));
  return `<section class="section related-matchups"${related.length ? ' aria-labelledby="related-title"' : ''}>${list}${hubBack(`/champion/${target.id}`, relatedMore(target.name))}</section>`;
}

/** list = { total, items } | null(못 받음) */
export function championPage(champ, list, champs) {
  const seo = championSeo(champ.name, list ? list.total : null);
  const path = `/champion/${champ.id}`;
  const items = (list?.items ?? []).filter((c) => champs.has(c.counter_champion));
  const rows = items.map((c) => {
    const top = c.rank <= 3;
    return `<li class="counter-card${c.rank === 1 ? ' first' : ''}"><div class="counter-item"><a class="counter-row" href="${path}/counter/${esc(c.counter_champion)}">`
      + `<span class="rank${top ? ' top' : ''}">${esc(c.rank)}</span>${icon(c.counter_champion, 48)}`
      + `<span class="counter-text"><span class="counter-name"><strong>${esc(champs.get(c.counter_champion).name)}</strong>${c.top_influencer ? '<span class="inf-build-tag">장인 빌드</span>' : ''}</span>`
      + `<span class="counter-summary">${esc(c.summary || '공략 문서가 아직 비어 있습니다.')}</span></span></a></div></li>`;
  }).join('');
  return {
    title: withSite(seo.title),
    description: seo.description,
    path,
    noindex: isThinChampion(list?.total), // 6-209: 공개 상대법이 MIN_COUNTERS_FOR_INDEX개 미만 (조회 실패 = list null → 붙이지 않는다)
    jsonLd: breadcrumb([[`${champ.name} 상대법`, path]]),
    // 6-207: 목록을 못 받으면 빈 껍데기 대신 제목·설명·길잡이만 (noindex는 붙이지 않는다)
    body: `<article><nav class="crumbs"><a href="/">홈</a> › ${esc(champ.name)}</nav>`
      + `<header class="enemy-card"><p class="enemy-label">상대 챔피언</p><div class="enemy-body">${icon(champ.id, 64).replace('<img', '<img class="enemy-portrait"')}`
      + `<div class="enemy-text">${h1(`${champ.name} 상대법`, seo)}<p class="doc-sub">${esc(champ.title)}</p>${aliasP(championAliasLine(champ))}</div></div></header>`
      + `<section class="section"><div class="section-head"><h2 class="section-title"><span class="num">1.</span> ${esc(champ.name)} 상대법</h2>${list ? `<span class="count-badge">${esc(list.total)}개</span>` : ''}</div>`
      + (!list ? `<p class="lead">${esc(seo.description)}</p><p class="empty">${esc(LOAD_FAILED)}</p>${hubLinks(GUIDE_LINKS)}`
        : list.total === 0
          ? '<div class="invite-card"><p class="invite-title">아직 비어 있습니다. 첫 기여자가 되어 주세요.</p></div>'
          : `<ol class="counter-list cards">${rows}</ol>`)
      + `</section>${hubBack('/', CHAMPION_HUB_LINK)}</article>`,
  };
}

/** 화면과 같은 순서로 첫 빌드, ?build=가 있으면 그 빌드 (090: lib/trust.js compareTrust — 신뢰도순, 평가 없음은 뒤, 그다음 최신) */
export function pickBuild(builds, wanted) {
  const sorted = [...(builds ?? [])].sort(compareTrust);
  const index = Math.max(0, sorted.findIndex((b) => b.id === wanted));
  return { build: sorted[index] ?? null, index };
}

/** row = 공개 상대법 | null(미등록) | undefined(못 받음) */
export function matchupPage(target, mine, row, wanted = null, related = []) {
  const path = `/champion/${target.id}/counter/${mine.id}`;
  const heading = matchupHeading(mine.name, target.name);
  const { build, index } = pickBuild(row?.builds, wanted);
  const known = row === undefined || build !== null; // 못 받았으면 등록된 것으로 본다 (noindex를 붙이지 않는다)
  const seo = known ? matchupSeo(mine.name, target.name) : null;
  const top = `<article><nav class="crumbs"><a href="/">홈</a> › <a href="/champion/${esc(target.id)}">${esc(target.name)}</a> › ${esc(mine.name)}</nav>`;
  const sub = `<p class="doc-sub">${esc(matchupTitle(mine.name, target.name))}</p>${aliasP(matchupAliasLine(mine, target))}`;
  // 6-207: 못 받았으면(undefined) 빈 껍데기 대신 제목·설명·길잡이만
  let body = `${top}${h1(heading, seo)}${sub}<p class="lead">${esc(seo?.description ?? DEFAULT_DESCRIPTION)}</p><p class="empty">빌드를 잠시 불러오지 못했습니다. 화면을 다시 열면 불러옵니다.</p>${hubLinks(GUIDE_LINKS)}${relatedHtml(target, related)}</article>`;
  if (row === null) body = `${top}${h1(heading)}${sub}<p class="empty">아직 등록되지 않은 상대법입니다. 지금 등록하면 바로 공개됩니다.</p>${relatedHtml(target, related)}</article>`;
  else if (row) {
    const side = (c, cls, role) => `<div class="vs-side ${cls}">${icon(c.id, 64)}<span class="vs-role">${role}</span><strong>${esc(c.name)}</strong></div>`;
    body = `${top}<header class="vs-card">${side(mine, 'mine', '플레이할 챔피언')}<span class="vs" aria-hidden="true">VS</span>${side(target, 'enemy', '상대')}</header>`
      + `<div class="title-row"><div>${h1(heading, seo)}${sub}</div></div>${build ? buildHtml(build, index, one(row.matchup_docs)) : '<p class="empty">공개된 빌드가 없습니다.</p>'}${relatedHtml(target, related)}</article>`;
  }
  return {
    title: withSite(seo ? seo.title : heading),
    description: seo ? seo.description : DEFAULT_DESCRIPTION,
    path,
    noindex: row === null,
    jsonLd: breadcrumb([[`${target.name} 상대법`, `/champion/${target.id}`], [heading, path]]),
    body,
  };
}

function buildHtml(build, index, doc) {
  const label = build.name || `빌드 ${build.seq ?? index + 1}`;
  const tag = one(build.author)?.influencer ? '<span class="inf-build-tag">장인 빌드</span> ' : '';
  const summary = build.summary ?? doc?.summary;
  const levels = Object.entries(build.level_notes ?? doc?.level_notes ?? {}).map(([lv, text]) => [Number(lv), text]).sort((a, b) => a[0] - b[0]);
  const cautions = build.lane_cautions ?? doc?.lane_cautions;
  const section = (num, title, html) => `<section class="section"><div class="section-head"><h2 class="section-title"><span class="num">${num}.</span> ${title}</h2></div>${html || '<p class="empty">아직 작성된 내용이 없습니다.</p>'}</section>`;
  return `<h3 class="build-name">${tag}${esc(build.name || !tag ? label : '')}</h3>`
    + (summary ? `<div class="summary-box"><p class="summary-label">한 줄 결론</p><p class="doc-summary">${esc(summary)}</p></div>` : '')
    + section(2, '레벨별 딜교법', levels.length > 0 && `<dl class="level-list">${levels.map(([lv, text]) => `<div class="level${REQUIRED_LEVELS.has(lv) ? ' req' : ''}"><dt>${lv}레벨</dt><dd>${esc(text)}</dd></div>`).join('')}</dl>`)
    + section(3, '특이사항', cautions && `<div class="prose caution-box">${esc(cautions)}</div>`);
}

// ---------------- 6-207 목록 화면·정보 페이지 ----------------

const listShell = (page, inner) => `<article><h1 class="doc-title page-title" data-page-title="${esc(page.title)}" data-page-desc="${esc(page.description)}">${esc(page.heading)}</h1>`
  + `<p class="lead">${esc(page.lead)}</p>${inner}${hubLinks(GUIDE_LINKS.filter(([href]) => href !== page.path))}</article>`;
const listPage = (page, inner) => ({ title: withSite(page.title), description: page.description, path: page.path, body: listShell(page, inner) });
const failed = `<p class="empty">${esc(LOAD_FAILED)}</p>`;

/** /builds 첫 쪽. items = all_builds_page 줄 | null(못 받음), champs = Map(id → { name }) */
export function buildsPage(items, champs = new Map()) {
  const rows = (items ?? []).filter((b) => champs.has(b.target) && champs.has(b.mine)).map((b) => {
    const tag = one(b.author)?.influencer ? '<span class="inf-build-tag">장인 빌드</span> ' : '';
    const name = b.name || `빌드 ${b.seq ?? 1}`;
    return `<li><a href="${esc(`${matchupHref(b.target, b.mine)}?build=${b.id}`)}" class="hub-link">${tag}${esc(matchupHeading(champs.get(b.mine).name, champs.get(b.target).name))} — ${esc(name)}</a></li>`;
  });
  const page = LIST_PAGES.builds;
  return listPage(page, items ? `${sectionHead('추천순 빌드')}${rows.length ? `<ul class="hub-links">${rows.join('')}</ul>` : '<p class="empty">아직 공개된 빌드가 없습니다.</p>'}` : failed);
}

/** /influencers 첫 쪽. list = { total, items } | null */
export function influencersPage(list) {
  const rows = (list?.items ?? []).filter((p) => p?.id && p.nickname).map((p) => {
    const kind = INFLUENCER_KINDS[p.influencer] ?? '장인';
    return `<li><a href="/u/${esc(p.id)}" class="hub-link">${esc(p.nickname)} <span class="hint">${esc(kind)} · 빌드 ${esc(Number(p.build_count) || 0)}개</span></a></li>`;
  });
  const page = LIST_PAGES.influencers;
  return listPage(page, list ? `${sectionHead('팔로워가 많은 장인')}${rows.length ? `<ul class="hub-links">${rows.join('')}</ul>` : '<p class="empty">아직 인증된 장인이 없습니다.</p>'}` : failed);
}

/** /board 첫 쪽. rows = board_page 줄 | null. 숨긴 글·지운 글은 넣지 않는다 */
export function boardPage(rows) {
  const items = (rows ?? []).filter((r) => r?.id && r.title && r.status === 'visible' && !r.deleted).map((r) => (
    `<li><a href="/board/${esc(r.id)}" class="hub-link">${r.is_notice ? '[공지] ' : ''}${esc(r.title)}${Number(r.comment_count) > 0 ? ` <span class="hint">댓글 ${esc(Number(r.comment_count))}</span>` : ''}</a></li>`));
  const page = LIST_PAGES.board;
  return listPage(page, rows ? `${sectionHead('최근 글')}${items.length ? `<ul class="hub-links">${items.join('')}</ul>` : '<p class="empty">아직 올라온 글이 없습니다.</p>'}` : failed);
}

/** 빌드 때 미리 그린 정보 페이지·방침·약관 (dist/__prerender/static.json의 한 줄: { title, description, body }) */
export const staticPage = (path, entry) => ({ title: withSite(entry.title), description: entry.description, path, body: entry.body, jsonLd: entry.jsonLd });

/** 앱의 index.html에만 있는 자리 — 6-207: 이게 있을 때만 404로 바꾼다 */
export const ROOT_MARK = '<div id="root">';

const LEGAL_FALLBACK = {
  '/privacy': { heading: '개인정보처리방침', title: '개인정보처리방침', description: '탑신병자 개인정보처리방침입니다.' },
  '/terms': { heading: '이용약관', title: '이용약관', description: '탑신병자 이용약관입니다.' },
};
/**
 * 6-207 무엇이 실패해도 빈 껍데기 대신 넣는 최소 본문: 제목·설명·길잡이 링크. 아는 주소면 그 제목·canonical, 모르면 사이트 이름만(canonical 없음).
 */
export function fallbackPage(pathname) {
  const path = `/${pathname.split('/').filter(Boolean).join('/')}`;
  const known = [...Object.values(INFO_PAGES), ...Object.values(LIST_PAGES)].find((p) => p.path === path) ?? (LEGAL_FALLBACK[path] && { path, ...LEGAL_FALLBACK[path] });
  const heading = known?.heading ?? SITE_NAME;
  const description = known?.description ?? DEFAULT_DESCRIPTION;
  const body = `<article><h1 class="doc-title">${esc(heading)}</h1><p class="lead">${esc(description)}</p>`
    + `<p class="empty">내용을 잠시 불러오지 못했습니다. 화면을 다시 열면 불러옵니다.</p>${hubLinks([['/', HOME_H1], ...GUIDE_LINKS])}</article>`;
  return { title: known ? withSite(known.title) : SITE_SEO_NAME, description, path: known?.path, body };
}

export const notFoundPage = () => ({
  title: withSite(NOT_FOUND_TITLE),
  description: DEFAULT_DESCRIPTION,
  status: 404,
  body: `<div class="status"><h1 class="doc-title">${NOT_FOUND_TITLE}</h1><p><a href="/">홈으로 돌아가기</a></p></div>`,
});

// ---------------- index.html에 넣기 ----------------

// 로그인 기록이 있으면(Supabase 기본 저장 이름 sb-…-auth-token) 본문을 숨기고 예전처럼 「불러오는 중…」: 차단한 사람의 글이 잠깐 보이지 않게
export const SESSION_SCRIPT = "try{for(var i=0;i<localStorage.length;i++)if(/^sb-.+-auth-token$/.test(localStorage.key(i))){document.documentElement.classList.add('has-session');break}}catch(e){}";
const STYLE = '.has-session [data-prerender]{display:none}html:not(.has-session) #root>p{display:none}.pre-icon{display:block;width:48px;height:48px;border-radius:12px;background:var(--placeholder)}.pre-search{height:64px}.pre-grid{max-height:377.6px;overflow:hidden}.pre-more{height:44px;margin-top:12px}';

// 뒤로 가기·로고는 자리만 (화면이 그릴 때 사이트 이름이 옆으로 밀리지 않게)
// 6-207: 푸터(정보 페이지 링크 5개 + Riot 비보증 고지)도 화면(Layout)과 같은 모양으로 넣는다
export const FOOTER_HTML = `<footer class="footer"><nav class="footer-links" aria-label="사이트 정보">${FOOTER_LINKS.map(([href, label]) => `<a href="${href}"${href === '/privacy' ? ' class="footer-privacy"' : ''}>${esc(label)}</a>`).join('')}</nav><p>${esc(RIOT_NOTICE)}</p></footer>`;
const shell = (body, home) => `<div class="app" data-prerender><header class="topbar"><nav class="top-nav" aria-label="사이트">${home ? '' : '<span class="back-btn" aria-hidden="true"></span>'}<span class="brand-wrap">`
  + `<a href="/" class="brand"><span class="brand-logo"></span>${SITE_NAME}</a><span class="tagline">${SITE_TAGLINE}</span></span></nav></header><main class="content">${body}</main>${FOOTER_HTML}</div>`;

function swap(html, pattern, text) {
  if (!pattern.test(html)) throw new Error(`index.html에 ${pattern}이 없습니다`);
  return html.replace(pattern, () => text); // 함수로 넣어 글 안의 $& 같은 글자가 바뀌지 않게
}

export function fillHtml(html, page) {
  const title = esc(page.title);
  const description = esc(page.description);
  const head = [];
  if (page.path) {
    const url = esc(canonicalUrl(page.path));
    head.push(`<link rel="canonical" href="${url}" />`,
      '<meta property="og:type" content="website" />', `<meta property="og:site_name" content="${SITE_NAME}" />`, '<meta property="og:locale" content="ko_KR" />',
      `<meta property="og:title" content="${title}" />`, `<meta property="og:description" content="${description}" />`, `<meta property="og:url" content="${url}" />`,
      `<meta property="og:image" content="${SHARE_IMAGE}" />`, '<meta property="og:image:width" content="1200" />', '<meta property="og:image:height" content="630" />',
      '<meta name="twitter:card" content="summary_large_image" />');
  }
  if (page.jsonLd) head.push(`<script type="application/ld+json">${jsonForScript(page.jsonLd)}</script>`);
  if (page.body) head.push(`<style>${STYLE}</style>`, `<script>${SESSION_SCRIPT}</script>`);
  let out = swap(html, /<title>[^<]*<\/title>/, `<title>${title}</title>\n    ${head.join('\n    ')}`);
  out = swap(out, /<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${description}" />`);
  if (page.body) {
    const root = /(<div id="root"><p[^>]*>[^<]*<\/p>)(<\/div>)/;
    const found = out.match(root);
    if (!found) throw new Error('index.html에 #root 자리가 없습니다');
    out = out.replace(root, () => `${found[1]}${shell(page.body, page.path === '/')}${found[2]}`);
  }
  return out;
}
