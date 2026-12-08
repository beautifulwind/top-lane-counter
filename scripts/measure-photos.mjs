#!/usr/bin/env node
// 6-172: 장인 프로필 사진 측정 — 홈(장인 56px)·/builds(빌드 작성자 24px)에서 사진 요청 수·받은 바이트·썸네일/원본 수·모든 사진이 뜬 시각.
// 같은 조건으로 다시 잴 수 있게 고정: 휴대폰 390x844(DPR 3), 왕복 지연 150ms, 내려받기 1.6Mbps(올리기 750kbps), CPU 4배 느리게, 빈 캐시.
// GA는 이름 풀이를 막고 /g/collect를 가로채 204로 끝낸다 (측정이 통계에 들어가지 않게). 사이트에는 읽기(화면 열기)만 한다.
//
// 준비 (저장소 의존성에 넣지 않는다):
//   npm i --no-save playwright-core            # 또는 아무 폴더에 설치하고 NODE_PATH로
//   npx playwright-core install chromium        # 이미 있으면 CHROME=크롬 실행 파일 경로
// 실행:
//   node scripts/measure-photos.mjs                       # 운영 사이트, 3번씩
//   SITE=http://localhost:4173 RUNS=5 node scripts/measure-photos.mjs
//   PAGES=home node scripts/measure-photos.mjs            # home, builds 중 고르기 (쉼표)
// 출력: 화면별·회차별 { 사진 요청 수, 썸네일 수, 원본 수, 받은 KB, 모든 사진이 뜬 초 } + 중앙값, 마지막 줄에 JSON.
// 썸네일 일괄 생성(scripts/make-profile-thumbs.mjs --write) 전후로 같은 명령을 돌려 비교한다.
import { chromium } from 'playwright-core';

const SITE = (process.env.SITE || 'https://topsinbyeongja.com').replace(/\/$/, '');
const RUNS = Number(process.env.RUNS || 3);
const CHROME = process.env.CHROME || undefined;
const ALL = {
  home: { path: '/', img: 'img.home-inf-photo', wrap: '.home-inf-avatar' },
  builds: { path: '/builds', img: 'img.author-photo', wrap: '.author-avatar' },
};
const PAGES = (process.env.PAGES || 'home,builds').split(',').map((s) => s.trim()).filter((k) => ALL[k]);
// 고정 조건 (바꾸면 이전 결과와 비교할 수 없다)
export const CONDITIONS = { width: 390, height: 844, dpr: 3, latencyMs: 150, downKbps: 1600, upKbps: 750, cpu: 4 };

const browser = await chromium.launch({
  executablePath: CHROME,
  args: ['--disable-dev-shm-usage',
    '--host-resolver-rules=MAP www.googletagmanager.com 0.0.0.0, MAP www.google-analytics.com 0.0.0.0, MAP region1.google-analytics.com 0.0.0.0'],
});

async function throttle(page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: false });
  await cdp.send('Network.emulateNetworkConditions', {
    offline: false, latency: CONDITIONS.latencyMs,
    downloadThroughput: (CONDITIONS.downKbps * 1024) / 8, uploadThroughput: (CONDITIONS.upKbps * 1024) / 8,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CONDITIONS.cpu });
  return cdp;
}

const isPhoto = (url) => url.includes('/storage/v1/object/sign/profile-photos/');
const isThumb = (url) => /_thumb\.(webp|jpg)\?/.test(url);

async function once(key) {
  const c = ALL[key];
  const ctx = await browser.newContext({
    viewport: { width: CONDITIONS.width, height: CONDITIONS.height }, deviceScaleFactor: CONDITIONS.dpr, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  });
  await ctx.route('**/g/collect**', (r) => r.fulfill({ status: 204, body: '' }));
  const page = await ctx.newPage();
  const cdp = await throttle(page);
  const photos = new Map(); // requestId → { url, bytes }
  cdp.on('Network.requestWillBeSent', (e) => { if (isPhoto(e.request.url)) photos.set(e.requestId, { url: e.request.url, bytes: 0 }); });
  cdp.on('Network.loadingFinished', (e) => { const p = photos.get(e.requestId); if (p) p.bytes = e.encodedDataLength; });
  const t0 = Date.now();
  await page.goto(SITE + c.path, { waitUntil: 'commit' });
  // 사진 자리(동그라미)가 나오고, 그 안의 사진이 모두 다 뜰 때까지 (사진 없는 장인은 첫 글자 원이라 세지 않음)
  await page.waitForSelector(c.wrap, { timeout: 60000 });
  await page.waitForTimeout(1500); // 서명 요청이 나갈 시간
  await page.evaluate((sel) => { document.querySelectorAll(sel).forEach((img) => { img.loading = 'eager'; }); }, c.img);
  await page.waitForFunction((sel) => [...document.querySelectorAll(sel)].every((img) => img.complete), c.img, { timeout: 60000 });
  const allLoadedSec = (Date.now() - t0) / 1000;
  await page.waitForTimeout(500);
  const shown = await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((img) => img.naturalWidth > 0).length, c.img);
  const list = [...photos.values()];
  await ctx.close();
  return {
    requests: list.length,
    thumbs: list.filter((p) => isThumb(p.url)).length,
    originals: list.filter((p) => !isThumb(p.url)).length,
    kb: Math.round(list.reduce((n, p) => n + p.bytes, 0) / 102.4) / 10,
    shown,
    allLoadedSec: Math.round(allLoadedSec * 100) / 100,
  };
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const results = {};
console.log(`사이트 ${SITE} · 조건 ${JSON.stringify(CONDITIONS)} · ${RUNS}회`);
for (const key of PAGES) {
  results[key] = [];
  for (let i = 0; i < RUNS; i += 1) {
    const r = await once(key);
    results[key].push(r);
    console.log(`${key} #${i + 1}: 사진 요청 ${r.requests} (썸네일 ${r.thumbs} · 원본 ${r.originals}) · ${r.kb}KB · 보인 사진 ${r.shown} · 모두 뜸 ${r.allLoadedSec}초`);
  }
  const rs = results[key];
  console.log(`${key} 중앙값: ${median(rs.map((r) => r.kb))}KB · 모두 뜸 ${median(rs.map((r) => r.allLoadedSec))}초`);
}
await browser.close();
console.log(JSON.stringify({ site: SITE, conditions: CONDITIONS, results }));
