import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { CHAMPION_PATH, MATCHUP_PATH } from './src/lib/mainPagePaths.js';
import { makeSitemap } from './scripts/sitemap.mjs';
import { STATIC_JSON, renderStaticPages } from './scripts/prerender-static.mjs';

// 빌드 결과 파일들의 이름·내용으로 만든 번호 (6-180). sitemap.xml은 매일 바뀔 수 있고 화면과 상관없어 뺀다.
// 6-207: 원본 HTML용 미리 그린 글(__prerender/static.json)도 화면 파일이 아니라 뺀다 (만들어지는 때가 sw.js 번호 계산과 겹칠 수 있다)
export function contentBuildId(dir) {
  const hash = createHash('sha256');
  const files = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile())
    .map((e) => relative(dir, join(e.parentPath, e.name)).replaceAll('\\', '/')).filter((f) => f !== 'sitemap.xml' && f !== STATIC_JSON).sort();
  for (const f of files) hash.update(`${f}\0`).update(readFileSync(join(dir, f))).update('\0');
  return hash.digest('hex').slice(0, 12);
}

// 빌드 때 public/sw.js의 __BUILD_ID__ 를 이번 빌드 번호로 바꾼다 → 화면 파일이 바뀐 배포면 sw.js 내용이 달라져 브라우저가 새 버전을 알아챈다.
// 6-180: 시각 대신 내용으로 정한다 — 하루 한 번 자동 배포처럼 코드가 그대로면 번호도 그대로라 「새 버전이 있습니다」가 뜨지 않는다.
export function swBuildId() {
  let outDir = 'dist';
  return {
    name: 'sw-build-id',
    apply: 'build',
    configResolved(config) { outDir = join(config.root, config.build.outDir); },
    closeBundle() {
      const file = join(outDir, 'sw.js');
      const code = readFileSync(file, 'utf8');
      if (!code.includes('__BUILD_ID__')) throw new Error('sw.js에 __BUILD_ID__ 자리가 없습니다');
      writeFileSync(file, code.replaceAll('__BUILD_ID__', contentBuildId(outDir)));
    },
  };
}

// 6-179: 빌드(배포)할 때마다 지금 공개된 상대법으로 dist/sitemap.xml을 새로 만든다.
// 못 받으면(네트워크·환경 변수 없음) 빌드는 그대로 성공하고, 저장소의 public/sitemap.xml이 나간다.
export function liveSitemap({ make = makeSitemap } = {}) {
  let config;
  return {
    name: 'live-sitemap',
    apply: 'build',
    configResolved(c) { config = c; },
    async closeBundle() {
      try {
        const { xml, champions, matchups } = await make({ url: config.env.VITE_SUPABASE_URL, key: config.env.VITE_SUPABASE_PUBLISHABLE_KEY });
        writeFileSync(join(config.root, config.build.outDir, 'sitemap.xml'), xml);
        config.logger.info(`sitemap.xml: 챔피언 ${champions}개, 상대법 ${matchups}개`);
      } catch (e) {
        config.logger.warn(`sitemap.xml을 새로 만들지 못해 저장소의 파일을 그대로 씁니다: ${e.message}`);
      }
    },
  };
}

// 6-207: 소개·가이드·문의·방침·약관을 빌드 때 HTML로 미리 그려 dist/__prerender/static.json에 둔다 (Pages Functions가 원본 HTML에 넣는다).
// 못 그리면 빌드를 실패시킨다 — 글이 빠진 채 배포되지 않게.
export function staticPrerender({ render = renderStaticPages } = {}) {
  let config;
  return {
    name: 'static-prerender',
    apply: 'build',
    configResolved(c) { config = c; },
    async closeBundle() {
      const pages = await render(config.root);
      const file = join(config.root, config.build.outDir, STATIC_JSON);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(pages));
      config.logger.info(`${STATIC_JSON}: ${Object.keys(pages).join(' ')}`);
    },
  };
}

// 6-152: /champion/… 으로 바로 들어오면(광고 랜딩) 그 화면 조각(챔피언·상대법)과 그 조각만 쓰는 파일을 앱 파일과 동시에 받게 한다.
// 빌드 결과에서 조각 파일 이름을 찾아 index.html <head>에 작은 스크립트로 넣는다 — 주소가 맞을 때만 modulepreload를 붙인다.
// 앱 파일이 다 받아진 뒤에야 조각을 받기 시작하는 지연(폭포)이 없어 지연 로딩 전과 같은 시점에 화면 코드가 준비된다.
export function mainPagePreload() {
  let base = '/';
  const PAGES = [['Matchup', MATCHUP_PATH], ['Champion', CHAMPION_PATH]];
  return {
    name: 'main-page-preload',
    apply: 'build',
    configResolved(config) { base = config.base; },
    transformIndexHtml: {
      order: 'post',
      handler(html, { bundle, chunk: entry }) {
        if (!bundle || !entry) return html;
        const closure = (start) => {
          const seen = new Set();
          const walk = (name) => {
            if (seen.has(name) || !bundle[name]) return;
            seen.add(name);
            bundle[name].imports.forEach(walk);
          };
          walk(start);
          return seen;
        };
        const already = closure(entry.fileName); // index.html이 이미 받는 파일
        const routes = PAGES.map(([page, path]) => {
          const chunk = Object.values(bundle).find((c) => c.type === 'chunk' && c.facadeModuleId?.endsWith(`/src/pages/${page}.jsx`));
          if (!chunk) throw new Error(`main-page-preload: ${page} 화면 조각을 찾지 못했습니다 (App.jsx lazyPage 확인)`);
          const files = [...closure(chunk.fileName)].filter((f) => !already.has(f)).map((f) => base + f);
          return [path.source, files];
        });
        const script = `(function(){var p=location.pathname,r=${JSON.stringify(routes)};for(var i=0;i<r.length;i++)if(new RegExp(r[i][0]).test(p)){r[i][1].forEach(function(h){var l=document.createElement('link');l.rel='modulepreload';l.crossOrigin='';l.href=h;document.head.appendChild(l)});break}})()`;
        return html.replace('</title>', `</title>\n    <script>${script}</script>`);
      },
    },
  };
}

// Black Han Sans 선언에서 옛 형식(woff) 주소를 뺀다 → woff2만 남아 글꼴 CSS가 가벼워진다 (SPEC 6-124).
// 지원하는 브라우저·앱 화면은 모두 woff2를 쓰므로 보이는 글자는 같다. Vite의 주소 바꾸기보다 먼저 돌아야 해서 Once에서 고친다.
export function dropWoffFallback() {
  return {
    postcssPlugin: 'drop-woff-fallback',
    Once(root) {
      root.walkAtRules('font-face', (face) => {
        face.walkDecls('src', (decl) => {
          if (!decl.value.includes('black-han-sans')) return;
          decl.value = decl.value.replace(/,\s*url\([^)]*\.woff['"]?\)\s*format\(['"]woff['"]\)/g, '');
        });
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), swBuildId(), liveSitemap(), staticPrerender(), mainPagePreload()],
  css: { postcss: { plugins: [dropWoffFallback()] } },
  build: {
    // 작은 글꼴 조각도 CSS 안에 글자 데이터(data:)로 넣지 않고 파일로 둔다 → 그 글자를 쓸 때만 받는다. 다른 파일은 Vite 기본값 (SPEC 6-124)
    assetsInlineLimit: (file) => (/\.woff2?$/.test(file) ? false : undefined),
    // 6-152: 라이브러리를 앱 코드와 다른 파일로 묶는다 (Vite 8의 manualChunks = codeSplitting.groups).
    // 앱 코드만 바뀐 배포에서는 이 파일 이름이 그대로라 재방문자는 브라우저에 저장된 것을 다시 쓴다 (라이브러리를 올릴 때만 바뀜).
    // vendor-react는 다른 어떤 파일도 가져오지 않고, vendor-supabase는 React와 상관없다 → 두 파일 사이 순환·초기화 순서 문제가 없다 (src/test/bundle152.test.js).
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run[\\/]router)[\\/]/, priority: 20 },
            { name: 'vendor-supabase', test: /[\\/]node_modules[\\/](@supabase[\\/]|tslib[\\/]|iceberg-js[\\/])/, priority: 10 },
          ],
        },
      },
    },
  },
  server: {
    port: 3000,
    // 3000이 이미 쓰이고 있으면 다른 포트로 몰래 넘어가지 않고 바로 실패한다.
    // (서버 두 개가 node_modules/.vite 캐시를 동시에 덮어써서 빈 화면이 생기는 문제 방지)
    strictPort: true,
  },
  optimizeDeps: {
    // 개발 서버가 미리 훑는 시작점은 사이트의 index.html만 (old-app-reference/의 예전 앱 index.html은 훑지 않는다)
    entries: ['index.html'],
    // 미리 묶어 두어 개발 중 의존성 재최적화로 인한 강제 새로고침을 막는다.
    include: ['react', 'react-dom', 'react-dom/client', 'react-router-dom'],
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/setupTests.js'],
    // Edge Function(Deno)의 npm: 가져오기는 테스트에서 빈 모듈로 (함수 안의 순수 로직만 검사한다)
    alias: [{ find: /^npm:.*/, replacement: join(import.meta.dirname, 'src/test/npmStub.js') }],
    exclude: ['**/node_modules/**', 'old-app-reference/**'],
  },
})
