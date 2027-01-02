// SPEC 6-207: 배포 뒤 점검 — 대표 페이지 23개의 원본 HTML(자바스크립트를 실행하기 전 글)을 하나씩 차례로 받아,
// 본문(<main>) 글자 수(공백 빼고)가 기준 이상인지 본다. 빈 껍데기(0자)로 오면 실패로 끝난다. 없는 주소는 404인지도 본다.
// 첫 시도가 모자라면 2초 뒤 한 번 더 받아 보고, 그때 괜찮으면 경고만 남긴다.
// 사용: node scripts/check-prerendered-text.mjs [https://topsinbyeongja.com]
import { pathToFileURL } from 'node:url';

export const DEFAULT_BASE = 'https://topsinbyeongja.com';
export const NOT_FOUND_PATH = '/this-page-does-not-exist-207';

/** 가이드 글 본문(<main>) 기준 (공백 빼고) — 6-213 보강 확정본 1~10편의 실측 최소치(GUIDE_MEASURED_MIN)의 80% 남짓. 글 한 편이 통째로 빠지거나 빈 껍데기로 오면 걸린다 */
export const GUIDE_MIN = 540;

/** 주소마다 기준 글자 수 (공백 빼고). 챔피언·상대법은 sitemap에서 앞쪽 5개씩 더한다 */
export const FIXED = [
  ['/', 300], ['/about', 700], ['/guide', 700], ['/contact', 600], ['/guide/laning-basics', GUIDE_MIN], ['/guide/gank-response', GUIDE_MIN], ['/guide/champion-pool', GUIDE_MIN], ['/privacy', 5000], ['/terms', 3000],
  ['/builds', 150], ['/influencers', 120], ['/board', 120],
];
export const CHAMPION_MIN = 40; // sitemap에는 상대법 2개 이상(6-209)인 챔피언만 있다 — 실측 최소 60자 남짓 (빈 껍데기는 0자)
export const MATCHUP_MIN = 200;
export const PICK = 5;

/** 원본 HTML의 본문(<main>) 글자 (script·style·태그 빼고, 공백 빼고). 푸터·머리글은 세지 않는다 — 빈 껍데기는 <main>이 없어 0자 */
export function bodyText(html) {
  const body = String(html).split(/<main[^>]*>/i)[1]?.split(/<\/main>/i)[0] ?? '';
  return body.replace(/<(script|style|noscript)[\s\S]*?<\/\1>/gi, '').replace(/<[^>]+>/g, '')
    .replace(/&[a-z#0-9]+;/gi, 'x').replace(/\s+/g, '');
}

/** sitemap.xml → 앞쪽 챔피언 n개, 상대법 n개 */
export function pickFromSitemap(xml, n = PICK) {
  const paths = [...String(xml).matchAll(/<loc>[^<]*?(\/champion\/[^<]+)<\/loc>/g)].map((m) => m[1]);
  return [
    ...paths.filter((p) => !p.includes('/counter/')).slice(0, n).map((p) => [p, CHAMPION_MIN]),
    ...paths.filter((p) => p.includes('/counter/')).slice(0, n).map((p) => [p, MATCHUP_MIN]),
  ];
}

/** 함수가 데이터를 못 받았을 때 내보내는 최소 본문(src/prerender/html.js fallbackPage)에만 있는 문구 */
export const FALLBACK_MARK = '내용을 잠시 불러오지 못했습니다';
export const RETRIES = 3; // 첫 시도가 모자라면 더 받아 보는 횟수
export const RETRY_WAIT_MS = 10000;

async function measure(fetchFn, url) {
  const res = await fetchFn(url, { headers: { 'User-Agent': 'topsin-post-deploy-check' }, redirect: 'manual' });
  const html = await res.text();
  return { status: res.status, length: bodyText(html).length, fallback: html.includes(FALLBACK_MARK) };
}

export async function checkPrerenderedText(base = DEFAULT_BASE, { fetch: fetchFn = fetch, log = console.log, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const xml = await (await fetchFn(`${base}/sitemap.xml`)).text();
  const pages = [...FIXED, ...pickFromSitemap(xml)];
  const failures = [];
  const warnings = [];
  // 워밍업: 배포 직후엔 함수 보관값이 비어 있어 첫 응답이 최소 본문일 수 있다. 점검 전에 한 번씩 받아 채워 둔다 (결과는 보지 않는다)
  log(`워밍업: ${pages.length}개 주소를 한 번씩 받습니다`);
  for (const [path] of pages) {
    try { await measure(fetchFn, base + path); } catch (e) { log(`워밍업 실패(무시): ${path} ${e?.message ?? e}`); }
  }
  for (const [path, min] of pages) {
    const ok = (g) => g.status === 200 && g.length >= min;
    let got = await measure(fetchFn, base + path);
    let attempt = 1;
    const history = [got];
    while (!ok(got) && attempt <= RETRIES) {
      await wait(RETRY_WAIT_MS);
      attempt += 1;
      got = await measure(fetchFn, base + path);
      history.push(got);
    }
    const note = history.some((h) => h.fallback) ? '폴백(최소 본문) 응답 있었음' : '폴백 아님';
    log(`${ok(got) ? 'OK ' : 'NG '} ${path} ${got.status} ${got.length}자 (기준 ${min}자) — ${attempt}번째 시도${ok(got) ? '에 통과' : '까지 미달'}, ${note}`);
    if (ok(got) && attempt > 1) {
      warnings.push(`${path}: ${attempt}번째 시도에 통과 (${history.slice(0, -1).map((h) => `${h.status} ${h.length}자${h.fallback ? ' 폴백' : ''}`).join(' → ')})`);
    }
    if (!ok(got)) failures.push(`${path}: ${got.status} ${got.length}자 (기준 ${min}자), ${attempt}번 시도, ${note}`);
  }
  const missing = await measure(fetchFn, base + NOT_FOUND_PATH);
  log(`${missing.status === 404 ? 'OK ' : 'NG '} ${NOT_FOUND_PATH} ${missing.status} (404여야 함)`);
  if (missing.status !== 404) failures.push(`${NOT_FOUND_PATH}: ${missing.status} (404여야 함)`);
  return { checked: pages.length + 1, failures, warnings };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = (process.argv[2] ?? DEFAULT_BASE).replace(/\/$/, '');
  const { checked, failures, warnings } = await checkPrerenderedText(base);
  for (const w of warnings) console.log(`::warning::${w}`);
  if (failures.length) {
    for (const f of failures) console.log(`::error::원본 HTML 본문이 모자랍니다 — ${f}`);
    console.log('빈 껍데기라면 Cloudflare Pages Functions 로그(prerender…)를 확인해 주세요.');
    process.exit(1);
  }
  console.log(`원본 HTML 본문 점검 통과 (${checked}개 주소)`);
}
