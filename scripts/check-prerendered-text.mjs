// SPEC 6-207: 배포 뒤 점검 — 대표 페이지 20개의 원본 HTML(자바스크립트를 실행하기 전 글)을 하나씩 차례로 받아,
// 본문(<main>) 글자 수(공백 빼고)가 기준 이상인지 본다. 빈 껍데기(0자)로 오면 실패로 끝난다. 없는 주소는 404인지도 본다.
// 첫 시도가 모자라면 2초 뒤 한 번 더 받아 보고, 그때 괜찮으면 경고만 남긴다.
// 사용: node scripts/check-prerendered-text.mjs [https://topsinbyeongja.com]
import { pathToFileURL } from 'node:url';

export const DEFAULT_BASE = 'https://topsinbyeongja.com';
export const NOT_FOUND_PATH = '/this-page-does-not-exist-207';

/** 주소마다 기준 글자 수 (공백 빼고). 챔피언·상대법은 sitemap에서 앞쪽 5개씩 더한다 */
export const FIXED = [
  ['/', 300], ['/about', 700], ['/guide', 700], ['/contact', 600], ['/privacy', 5000], ['/terms', 3000],
  ['/builds', 150], ['/influencers', 120], ['/board', 120],
];
export const CHAMPION_MIN = 40; // 상대법이 1개뿐인 챔피언은 60자 남짓 (빈 껍데기는 0자)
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

async function measure(fetchFn, url) {
  const res = await fetchFn(url, { headers: { 'User-Agent': 'topsin-post-deploy-check' }, redirect: 'manual' });
  return { status: res.status, length: bodyText(await res.text()).length };
}

export async function checkPrerenderedText(base = DEFAULT_BASE, { fetch: fetchFn = fetch, log = console.log, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const xml = await (await fetchFn(`${base}/sitemap.xml`)).text();
  const pages = [...FIXED, ...pickFromSitemap(xml)];
  const failures = [];
  const warnings = [];
  for (const [path, min] of pages) {
    let got = await measure(fetchFn, base + path);
    const ok = (g) => g.status === 200 && g.length >= min;
    if (!ok(got)) {
      await wait(2000);
      const again = await measure(fetchFn, base + path);
      if (ok(again)) warnings.push(`${path}: 첫 시도 ${got.status} ${got.length}자 → 다시 받으니 ${again.length}자`);
      got = again;
    }
    log(`${ok(got) ? 'OK ' : 'NG '} ${path} ${got.status} ${got.length}자 (기준 ${min}자)`);
    if (!ok(got)) failures.push(`${path}: ${got.status} ${got.length}자 (기준 ${min}자)`);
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
