// 검색 노출 (SPEC 6-142): 대표 주소(canonical)와 화면별 설명. 대표 도메인은 여기 한 곳에서만 정한다.
// (public/robots.txt·sitemap.xml은 정적 파일이라 같은 값을 적어 두고, seo.test.js가 이 값과 같은지 검사한다.)
import { useEffect } from 'react';
import { josa } from './josa.js'; // 확장자를 적는다 — scripts/sitemap.mjs가 node에서 바로 가져온다

export const SITE_ORIGIN = 'https://topsinbyeongja.com';
/** index.html의 기본 설명과 같은 문구 (홈·그 밖의 화면) */
export const DEFAULT_DESCRIPTION = '롤 탑 챔피언별 상대법과 카운터를 정리했습니다. 상대에 맞춘 룬, 템트리, 레벨별 딜교법을 확인할 수 있습니다.';

/** 현재 경로의 대표 주소: 도메인 + 경로 (쿼리·해시 없음, 끝의 / 는 홈 말고 뗀다) */
export function canonicalUrl(pathname) {
  const path = `/${String(pathname ?? '').replace(/^\/+|\/+$/g, '')}`;
  return `${SITE_ORIGIN}${path}`;
}

// 화면별 검색용 제목·설명 (6-179). h1에 {...seoProps(값)}으로 붙이면 Layout의 usePageTitle이 읽어 탭 제목·설명으로 쓴다.
// 회원이 쓴 글(한 줄 결론 등)은 설명에 넣지 않는다.
export const seoProps = ({ title, description }) => ({ 'data-page-title': title, 'data-page-desc': description });

/** 챔피언 화면. count = 공개 상대법 수 (검색 중이라 전체 수를 모르면 null, 0 = 아직 없음) */
export function championSeo(name, count = null) {
  if (count === 0) return {
    title: `${name} 상대법`,
    description: `${name} 상대법은 아직 등록되지 않았습니다. ${josa(name, '을/를')} 이기는 챔피언과 공략을 직접 등록할 수 있습니다.`,
  };
  return {
    title: `${name} 상대법·카운터 챔피언`,
    description: `${josa(name, '을/를')} 이기는 법을 정리했습니다. ${count ? `카운터 챔피언 ${count}개와` : '카운터 챔피언과'} 상대별 룬, 카운터 템, 라인전 공략을 확인할 수 있습니다.`,
  };
}

/** 상대법 화면: 내 챔피언(mine)을 항상 앞에 둔다 → 반대 방향 상대법과 제목이 겹치지 않는다 */
export const matchupHeading = (mine, target) => `${mine} vs ${target} 상대법`;
export const matchupSeo = (mine, target) => ({
  title: `${matchupHeading(mine, target)}·룬·빌드`,
  description: `${josa(mine, '으로/로')} ${josa(target, '을/를')} 이기는 법입니다. 룬, 템트리, 스킬 순서와 레벨별 딜교법을 정리했습니다. 두 챔피언의 상성을 확인할 수 있습니다.`,
});

export const BUILDS_SEO = { title: '롤 탑 상대별 빌드 모음', description: '상대 챔피언에 맞춘 룬과 템트리를 모았습니다. 추천순과 최신순으로 볼 수 있습니다.' };
export const INFLUENCERS_SEO = { title: '롤 탑 장인 빌드·공략', description: '인증된 탑 장인이 올린 상대별 빌드와 라인전 공략을 모았습니다.' };
export const BOARD_SEO = { title: '롤 탑 커뮤니티', description: '탑 라이너가 공략과 경험을 나누는 커뮤니티입니다.' };

function headTag(selector, make) {
  let el = document.head.querySelector(selector);
  if (!el) { el = make(); document.head.appendChild(el); }
  return el;
}

/** 경로·설명이 바뀔 때 canonical 링크와 description 메타를 맞춘다 (화면이 설명을 정하지 않았으면 기본 설명) */
export function useSeoMeta(pathname, description) {
  useEffect(() => {
    const link = headTag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }));
    const href = canonicalUrl(pathname);
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    const meta = headTag('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' }));
    const text = description || DEFAULT_DESCRIPTION;
    if (meta.getAttribute('content') !== text) meta.setAttribute('content', text);
  }, [pathname, description]);
}
