// 검색 노출 (SPEC 6-142): 대표 주소(canonical)와 화면별 설명. 대표 도메인은 여기 한 곳에서만 정한다.
// (public/robots.txt·sitemap.xml은 정적 파일이라 같은 값을 적어 두고, seo.test.js가 이 값과 같은지 검사한다.)
import { useEffect } from 'react';

export const SITE_ORIGIN = 'https://topsinbyeongja.com';
/** index.html의 기본 설명과 같은 문구 (홈·그 밖의 화면) */
export const DEFAULT_DESCRIPTION = '탑신병자 - 롤 라인전 공략. 상대 탑 라이너를 이기는 상대법과 룬·템트리·딜교법을 모은 참여형 위키';

/** 현재 경로의 대표 주소: 도메인 + 경로 (쿼리·해시 없음, 끝의 / 는 홈 말고 뗀다) */
export function canonicalUrl(pathname) {
  const path = `/${String(pathname ?? '').replace(/^\/+|\/+$/g, '')}`;
  return `${SITE_ORIGIN}${path}`;
}

/** 챔피언 화면(/champion/이름) 주소인가 — 상대법·빌드 상세는 해당 없음 */
export const isChampionPath = (pathname) => /^\/champion\/[^/]+\/?$/.test(pathname);

/** 탭 제목과 같은 화면 이름(heading)으로 만드는 설명. 챔피언 화면만 고유 문구, 나머지는 기본 설명 */
export function pageDescription(pathname, heading) {
  const h = (heading ?? '').replace(/\s+/g, ' ').trim();
  if (isChampionPath(pathname) && h) return `${h} 상대법·라인전 공략·추천 빌드를 한곳에 모았습니다. 상대 탑 라이너를 이기는 방법을 확인해 주세요.`;
  return DEFAULT_DESCRIPTION;
}

function headTag(selector, make) {
  let el = document.head.querySelector(selector);
  if (!el) { el = make(); document.head.appendChild(el); }
  return el;
}

/** 경로·화면 이름이 바뀔 때 canonical 링크와 description 메타를 맞춘다 */
export function useSeoMeta(pathname, heading) {
  useEffect(() => {
    const link = headTag('link[rel="canonical"]', () => Object.assign(document.createElement('link'), { rel: 'canonical' }));
    const href = canonicalUrl(pathname);
    if (link.getAttribute('href') !== href) link.setAttribute('href', href);
    const meta = headTag('meta[name="description"]', () => Object.assign(document.createElement('meta'), { name: 'description' }));
    const text = pageDescription(pathname, heading);
    if (meta.getAttribute('content') !== text) meta.setAttribute('content', text);
  }, [pathname, heading]);
}
