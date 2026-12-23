// SPEC 6-185: 배포 뒤 점검 — 실제 주소의 HTML이 가리키는 /assets/ 파일과 진입 JS 안의 화면 파일을 전부 받아,
// JS·CSS 자리에 HTML(없는 파일에 index.html)이 오지 않는지 본다. 이상이 있으면 파일 이름·cf-cache-status·age와 Purge 안내를 내고 실패로 끝난다.
// 사용: node scripts/check-deployed-assets.mjs [https://topsinbyeongja.com]   (자동 Purge는 하지 않는다)
import { pathToFileURL } from 'node:url';

export const DEFAULT_BASE = 'https://topsinbyeongja.com';
export const PAGES = ['/', '/champion/Darius', '/board', '/champion/Jax/counter/Mordekaiser'];
const CONCURRENCY = 8;
const ATTEMPTS = 3; // 연결 오류만 다시 시도한다 (받은 응답이 이상한 것은 다시 시도하지 않는다 — 저장된 응답이면 그대로이므로)

const ASSET_PATH = /\/?assets\/[A-Za-z0-9_.~-]+\.(?:js|css|woff2?|ttf|png|svg|webp)/g;

/** 글(HTML·JS·CSS) 속 /assets/ 주소들 — 앞의 / 유무와 상관없이 /assets/… 로, 중복 없이 */
export function extractAssets(text) {
  const out = new Set();
  for (const m of String(text).match(ASSET_PATH) ?? []) out.add(m.startsWith('/') ? m : `/${m}`);
  return [...out];
}

/** 이 파일 이름에 맞는 응답 종류인가 */
export function expectedType(path, contentType) {
  const type = String(contentType ?? '').toLowerCase();
  if (type.includes('text/html')) return false;
  if (path.endsWith('.js')) return type.includes('javascript');
  if (path.endsWith('.css')) return type.includes('text/css');
  return true; // 글꼴·그림은 HTML만 아니면 된다
}

async function get(fetchFn, url) {
  let last;
  for (let i = 0; i < ATTEMPTS; i += 1) {
    try {
      return await fetchFn(url, { redirect: 'manual', headers: { 'user-agent': 'deploy-check' } });
    } catch (e) {
      last = e;
      await new Promise((r) => { setTimeout(r, 1000 * (i + 1)); });
    }
  }
  throw last;
}

const header = (res, name) => res.headers.get(name) ?? '-';

/** 점검 본체. { pages, assets, problems } — problems가 비어 있으면 정상 */
export async function checkDeployment(base = DEFAULT_BASE, { fetchFn = fetch, pages = PAGES, log = () => {} } = {}) {
  const problems = [];
  const assets = new Set();
  const report = (what, res, note) => problems.push({
    what, status: res?.status ?? '-', type: res ? header(res, 'content-type') : '-',
    cache: res ? header(res, 'cf-cache-status') : '-', age: res ? header(res, 'age') : '-', ray: res ? header(res, 'cf-ray') : '-', note,
  });

  for (const page of pages) {
    let res;
    try {
      res = await get(fetchFn, base + page);
    } catch (e) {
      report(page, null, `받지 못함: ${e.message}`);
      continue;
    }
    const type = header(res, 'content-type');
    if (res.status !== 200 || !type.includes('text/html')) {
      report(page, res, '페이지가 200 HTML이 아님');
      continue;
    }
    const found = extractAssets(await res.text());
    log(`${page}: 파일 ${found.length}개`);
    found.forEach((a) => assets.add(a));
  }

  // 진입 JS·CSS 안에서 지연 로딩 화면 파일(Matchup·DocView 등)과 글꼴까지 찾는다 (한 단계 더: 찾은 JS·CSS 안도 본다)
  const scanned = new Set();
  const checked = new Map();
  async function check(path) {
    if (checked.has(path)) return checked.get(path);
    const p = (async () => {
      let res;
      try {
        res = await get(fetchFn, base + path);
      } catch (e) {
        report(path, null, `받지 못함: ${e.message}`);
        return null;
      }
      if (res.status !== 200 || !expectedType(path, header(res, 'content-type'))) {
        report(path, res, header(res, 'content-type').includes('text/html') ? '파일 자리에 HTML(index.html)이 옴' : '상태·종류가 맞지 않음');
        return null;
      }
      return /\.(js|css)$/.test(path) ? res.text() : null;
    })();
    checked.set(path, p);
    return p;
  }

  let queue = [...assets];
  while (queue.length) {
    const next = [];
    for (let i = 0; i < queue.length; i += CONCURRENCY) {
      const batch = queue.slice(i, i + CONCURRENCY);
      const bodies = await Promise.all(batch.map(check));
      batch.forEach((path, j) => {
        if (bodies[j] == null || scanned.has(path)) return;
        scanned.add(path);
        for (const a of extractAssets(bodies[j])) {
          if (!assets.has(a)) { assets.add(a); next.push(a); }
        }
      });
    }
    queue = next;
  }
  return { pages: pages.length, assets: assets.size, problems };
}

export function purgeAdvice(base, problems) {
  const urls = [...new Set(problems.filter((p) => p.what.startsWith('/assets/')).map((p) => base + p.what))];
  return [
    'Purge 안내 (자동 Purge는 하지 않습니다):',
    '  1. Cloudflare 대시보드 → topsinbyeongja.com → Caching → Configuration → Purge Cache',
    urls.length ? '  2. Custom Purge에 아래 주소를 넣거나, 많으면 Purge Everything' : '  2. 페이지 자체가 이상하면 Pages 배포 상태부터 확인',
    ...urls.map((u) => `       ${u}`),
    '  3. 이 워크플로를 다시 실행(Re-run)해 정상인지 확인',
    '  cf-cache-status가 HIT이고 age가 크면 엣지에 저장된 잘못된 응답, MISS면 원본(Pages)에 아직 파일이 없음',
  ];
}

async function main() {
  const base = (process.argv[2] || DEFAULT_BASE).replace(/\/$/, '');
  console.log(`배포 점검: ${base}`);
  const result = await checkDeployment(base, { log: (m) => console.log(`  ${m}`) });
  console.log(`페이지 ${result.pages}개, 파일 ${result.assets}개 확인`);
  if (!result.problems.length) {
    console.log('이상 없음: 모든 파일이 JS·CSS(또는 글꼴·그림)로 왔습니다.');
    return 0;
  }
  console.log(`::error::이상 ${result.problems.length}건 — 파일 자리에 HTML이 오거나 받지 못한 주소가 있습니다.`);
  for (const p of result.problems) {
    console.log(`  ${p.what}  status=${p.status} content-type=${p.type} cf-cache-status=${p.cache} age=${p.age} cf-ray=${p.ray}  (${p.note})`);
  }
  for (const line of purgeAdvice(base, result.problems)) console.log(line);
  return 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 1; });
}
