// SPEC 6-185: 배포 뒤 점검 스크립트(scripts/check-deployed-assets.mjs)와 워크플로
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PAGES, checkDeployment, expectedType, extractAssets, purgeAdvice } from '../../scripts/check-deployed-assets.mjs';

const BASE = 'https://site.test';
const res = (body, type, extra = {}) => new Response(body, { status: 200, headers: { 'content-type': type, ...extra } });

/** 가짜 사이트: 경로 → () => Response. 없는 경로는 Pages처럼 200 index.html */
function site(files) {
  const calls = [];
  const fetchFn = async (url) => {
    const path = url.slice(BASE.length);
    calls.push(path);
    const make = files[path];
    return make ? make() : res('<!doctype html><div id="root"></div>', 'text/html; charset=utf-8', { 'cf-cache-status': 'HIT', age: '112', 'cf-ray': 'abc-LAX' });
  };
  return { fetchFn, calls };
}

const PAGE = '<script type="module" crossorigin src="/assets/index-E1.js"></script><link rel="modulepreload" href="/assets/vendor-react-V1.js"><link rel="stylesheet" href="/assets/index-C1.css">';
const ENTRY = 'const m=()=>import("./Matchup-M1.js");__vite__mapDeps(["assets/Matchup-M1.js","assets/DocView-D1.js","assets/sortable.esm-S1.js"])';
const pages = Object.fromEntries(PAGES.map((p) => [p, () => res(PAGE, 'text/html; charset=utf-8')]));

describe('배포 뒤 점검', () => {
  it('점검하는 주소: 홈·챔피언·게시판·매치업', () => {
    expect(PAGES).toEqual(['/', '/champion/Darius', '/board', '/champion/Jax/counter/Mordekaiser']);
  });

  it('글 속 /assets/ 주소를 앞의 / 유무와 상관없이 뽑는다(점이 들어간 이름 포함, 중복 없음)', () => {
    expect(extractAssets(`${PAGE}${ENTRY} url(/assets/Pretendard-F1.woff2)`).sort()).toEqual([
      '/assets/DocView-D1.js', '/assets/Matchup-M1.js', '/assets/Pretendard-F1.woff2', '/assets/index-C1.css',
      '/assets/index-E1.js', '/assets/sortable.esm-S1.js', '/assets/vendor-react-V1.js',
    ]);
  });

  it('응답 종류: JS는 javascript, CSS는 text/css, 그 밖은 HTML만 아니면 된다', () => {
    expect(expectedType('/assets/a.js', 'application/javascript')).toBe(true);
    expect(expectedType('/assets/a.js', 'text/javascript; charset=utf-8')).toBe(true);
    expect(expectedType('/assets/a.js', 'text/html; charset=utf-8')).toBe(false);
    expect(expectedType('/assets/a.css', 'text/css; charset=utf-8')).toBe(true);
    expect(expectedType('/assets/a.css', 'text/html')).toBe(false);
    expect(expectedType('/assets/f.woff2', 'font/woff2')).toBe(true);
    expect(expectedType('/assets/f.woff2', 'text/html')).toBe(false);
  });

  it('정상: HTML의 파일 + 진입 JS 안의 지연 로딩 파일(Matchup·DocView)까지 모두 받고 이상 없음', async () => {
    const { fetchFn, calls } = site({
      ...pages,
      '/assets/index-E1.js': () => res(ENTRY, 'application/javascript'),
      '/assets/vendor-react-V1.js': () => res('x', 'application/javascript'),
      '/assets/index-C1.css': () => res('a{}', 'text/css; charset=utf-8'),
      '/assets/Matchup-M1.js': () => res('x', 'application/javascript'),
      '/assets/DocView-D1.js': () => res('x', 'application/javascript'),
      '/assets/sortable.esm-S1.js': () => res('x', 'application/javascript'),
    });
    const r = await checkDeployment(BASE, { fetchFn });
    expect(r.problems).toEqual([]);
    expect(r.assets).toBe(6);
    expect(calls.filter((c) => c === '/assets/Matchup-M1.js')).toHaveLength(1); // 한 번만 받는다
  });

  it('파일 자리에 HTML이 오면 파일 이름·cf-cache-status·age와 함께 실패로 알린다', async () => {
    const { fetchFn } = site({
      ...pages,
      '/assets/index-E1.js': () => res(ENTRY, 'application/javascript'),
      '/assets/vendor-react-V1.js': () => res('x', 'application/javascript'),
      '/assets/index-C1.css': () => res('a{}', 'text/css'),
      '/assets/Matchup-M1.js': () => res('x', 'application/javascript'),
      '/assets/sortable.esm-S1.js': () => res('x', 'application/javascript'),
      // DocView-D1.js 없음 → 200 index.html (HIT)
    });
    const r = await checkDeployment(BASE, { fetchFn });
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0]).toMatchObject({ what: '/assets/DocView-D1.js', status: 200, cache: 'HIT', age: '112', ray: 'abc-LAX' });
    expect(r.problems[0].type).toContain('text/html');
    const advice = purgeAdvice(BASE, r.problems).join('\n');
    expect(advice).toContain(`${BASE}/assets/DocView-D1.js`);
    expect(advice).toMatch(/Purge Cache/);
    expect(advice).toMatch(/자동 Purge는 하지 않습니다/);
  });

  it('페이지가 200 HTML이 아니면 그 페이지를 문제로 알린다', async () => {
    const { fetchFn } = site({ ...pages, '/board': () => new Response('err', { status: 500, headers: { 'content-type': 'text/plain' } }) });
    const r = await checkDeployment(BASE, { fetchFn, pages: ['/board'] });
    expect(r.problems[0]).toMatchObject({ what: '/board', status: 500 });
  });
});

describe('워크플로', () => {
  const check = readFileSync('.github/workflows/post-deploy-check.yml', 'utf8');
  const daily = readFileSync('.github/workflows/daily-deploy.yml', 'utf8');

  it('main 푸시·수동·다른 워크플로에서 부를 수 있고, 실제 주소를 점검한다', () => {
    expect(check).toMatch(/push:\s*\n\s*branches: \[main\]/);
    expect(check).toMatch(/workflow_dispatch:/);
    expect(check).toMatch(/workflow_call:/);
    expect(check).toContain('node scripts/check-deployed-assets.mjs https://topsinbyeongja.com');
  });

  it('푸시 때는 Cloudflare Pages 체크가 끝나길 기다린 뒤 더 기다린다', () => {
    expect(check).toContain('cloudflare-workers-and-pages');
    expect(check).toMatch(/wait=180/);
  });

  it('자동 Purge 없음 — Cloudflare API·시크릿을 쓰지 않는다', () => {
    expect(check).not.toMatch(/api\.cloudflare\.com|purge_cache|secrets\./i);
  });

  it('하루 한 번 자동 배포 뒤에도 같은 점검을 부른다(배포 훅 다음, 기다린 뒤)', () => {
    expect(daily).toMatch(/check:\s*\n\s*needs: deploy/);
    expect(daily).toContain('uses: ./.github/workflows/post-deploy-check.yml');
    expect(daily).toMatch(/wait_seconds: \d+/);
    expect(daily).toMatch(/cron: '17 19 \* \* \*'/); // 시각은 그대로
  });
});
