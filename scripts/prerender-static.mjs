// 6-207: 사이트가 직접 쓴 페이지(소개·가이드·문의·개인정보처리방침·이용약관)를 빌드 때 HTML로 미리 그린다.
// 결과는 dist/__prerender/static.json { "/about": { title, description, body }, … } — Pages Functions(src/prerender/handler.js)가
// 원본 HTML의 <div id="root">에 넣는다. 화면 코드(React 컴포넌트)를 그대로 그리므로 화면과 원본 HTML의 글이 같다.
// 방침·약관은 「빌드한 날」 기준 판(LegalVersion)이 그려진다 — 매일 자동 배포(6-180)로 하루 안에 따라간다.
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { INFO_PAGES } from '../src/lib/infoPages.js';
import { GUIDES, GUIDE_DATE, guideDescription, guidePath } from '../src/data/guides.js';
import { SITE_NAME } from '../src/lib/legal.js';
import { canonicalUrl } from '../src/lib/seoText.js';

export const STATIC_JSON = '__prerender/static.json';

/** 미리 그리는 페이지: 주소 → [화면 파일, 제목, 설명] */
export const STATIC_PAGES = {
  '/about': ['/src/pages/About.jsx', INFO_PAGES.about.title, INFO_PAGES.about.description],
  '/guide': ['/src/pages/Guide.jsx', INFO_PAGES.guide.title, INFO_PAGES.guide.description],
  '/contact': ['/src/pages/Contact.jsx', INFO_PAGES.contact.title, INFO_PAGES.contact.description],
  '/privacy': ['/src/pages/Privacy.jsx', '개인정보처리방침', '탑신병자가 처리하는 개인정보의 항목, 목적, 보관 기간, 이용자의 권리와 행사 방법을 정한 개인정보처리방침 전문입니다.'],
  '/terms': ['/src/pages/Terms.jsx', '이용약관', '탑신병자 이용 조건, 회원의 권리와 의무, 게시물·빌드 평가·상대법 요청 등의 규칙을 정한 이용약관 전문입니다.'],
  // 6-208: 가이드 글 (화면은 pages/GuideArticle.jsx 하나, 주소의 마지막 칸으로 글을 고른다)
  ...Object.fromEntries(GUIDES.map((g) => [guidePath(g.slug), ['/src/pages/GuideArticle.jsx', g.title, guideDescription(g)]])),
};

/** 가이드 글의 Article 구조화 데이터 (검색엔진용, 원본 HTML에만 넣는다) */
export const articleJsonLd = (g) => ({
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: g.title,
  description: guideDescription(g),
  datePublished: GUIDE_DATE,
  dateModified: GUIDE_DATE,
  inLanguage: 'ko',
  mainEntityOfPage: canonicalUrl(guidePath(g.slug)),
  author: { '@type': 'Organization', name: SITE_NAME },
  publisher: { '@type': 'Organization', name: SITE_NAME },
});

/** root = 저장소 폴더. { "/about": { title, description, body } } */
export async function renderStaticPages(root) {
  const server = await createServer({
    root, configFile: false, logLevel: 'error', appType: 'custom',
    server: { middlewareMode: true, hmr: false, watch: null },
  });
  // 서버에서 그릴 때 React가 내는 useLayoutEffect 경고(화면 동작과 상관없음)는 숨긴다
  const warn = console.error;
  console.error = (...a) => (String(a[0]).includes('useLayoutEffect') ? undefined : warn(...a));
  try {
    const { MemoryRouter } = await server.ssrLoadModule('react-router-dom');
    const out = {};
    for (const [path, [file, title, description]] of Object.entries(STATIC_PAGES)) {
      const Page = (await server.ssrLoadModule(file)).default;
      const body = renderToStaticMarkup(createElement(MemoryRouter, { initialEntries: [path] }, createElement(Page)));
      if (!body.includes('<h1')) throw new Error(`${path}: 제목(h1)이 없습니다`);
      const guide = GUIDES.find((g) => guidePath(g.slug) === path);
      out[path] = { title, description, body, ...(guide && { jsonLd: articleJsonLd(guide) }) };
    }
    return out;
  } finally {
    console.error = warn;
    await server.close();
  }
}
