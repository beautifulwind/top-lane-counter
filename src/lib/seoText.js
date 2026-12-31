// 검색 노출 (SPEC 6-142): 대표 주소(canonical)와 화면별 제목·설명. React를 쓰지 않아 화면(seo.js)·사이트맵·원본 HTML(src/prerender)이 같이 쓴다.
// 대표 도메인은 여기 한 곳에서만 정한다.
// (public/robots.txt·sitemap.xml은 정적 파일이라 같은 값을 적어 두고, seo.test.js가 이 값과 같은지 검사한다.)
import { josa, josaOf } from './josa.js';
import { BODY_ALIASES } from './champAliases.js'; // 확장자를 적는다 — scripts/sitemap.mjs가 node에서 바로 가져온다

export const SITE_ORIGIN = 'https://topsinbyeongja.com';
/** index.html의 기본 설명과 같은 문구 (홈·그 밖의 화면). 6-186: 「롤 상대법 사이트」(6-187) */
export const DEFAULT_DESCRIPTION = '탑신병자는 롤 상대법 사이트입니다. 상대에 맞춘 룬과 템트리, 레벨별 딜교법, 카운터 챔피언을 챔피언별로 확인할 수 있습니다.';

// ---------------- 홈 검색용 구조 (SPEC 6-186). 화면(Home.jsx)과 원본 HTML(src/prerender/html.js)이 같은 문구를 쓴다 ----------------
/** 홈 h1 — 탭 제목은 그대로 SITE_SEO_NAME (lib/pageTitle.js) */
export const HOME_H1 = '롤 상대법';
/** h1 아래 /builds 링크 (GA cta=home_title) */
export const HOME_BUILDS_LINK = '전체 빌드 둘러보기';
/** 챔피언 격자 섹션 (허브) */
export const HOME_HUB_TITLE = '챔피언별 롤 상대법 모음';
export const HOME_LEAD = '탑 라인에서 자주 만나는 챔피언의 상대법을 모았습니다. 상대를 고르면, 그 챔피언을 이기는 룬과 템트리, 레벨별 딜교법을 볼 수 있습니다.';
/** 허브 아래 매치업 링크 목록: 공개 빌드 신뢰도순(090)으로 겹치지 않는 상대법 (lib/popularMatchups.js) */
export const HOME_MATCHUPS_TITLE = '많이 찾는 상대법';
export const HOME_FAQ_TITLE = '자주 묻는 질문';
/** 홈 맨 아래 FAQ — 화면에 보이는 문장과 FAQPage JSON-LD가 같다 */
export const HOME_FAQ = [
  ['롤 상대법은 어떻게 찾습니까?', '홈의 챔피언별 상대법 모음에서 라인에서 만난 상대 챔피언을 고르면, 그 챔피언을 이기는 챔피언 목록과 매치업별 공략을 볼 수 있습니다.'],
  ['상대법에는 어떤 내용이 있습니까?', '상대에 맞춘 룬과 템트리, 스킬 순서, 레벨별 딜교법, 라인전에서 주의할 점을 정리합니다.'],
  ['상대법과 빌드는 누가 씁니까?', '이용자들이 직접 등록합니다. 빌드는 이용자들이 매긴 신뢰도가 높은 순서로 먼저 보이고, 인증된 장인이 쓴 빌드는 장인 빌드로 표시합니다.'],
  ['원하는 상대법이 없으면 어떻게 합니까?', '로그인한 뒤 직접 등록할 수 있습니다. 등록한 상대법은 바로 공개됩니다.'],
];
/** 홈 JSON-LD: WebSite(설명 포함) + FAQPage */
export function homeJsonLd(name, alternateName) {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', name, alternateName, url: canonicalUrl('/'), description: DEFAULT_DESCRIPTION, inLanguage: 'ko' },
      {
        '@type': 'FAQPage',
        mainEntity: HOME_FAQ.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
    ],
  };
}

/** 챔피언 화면 맨 아래 홈 링크 */
export const CHAMPION_HUB_LINK = '롤 상대법 전체 보기';
/** 상대법 화면 아래: 같은 상대를 이기는 다른 챔피언 수 */
export const RELATED_COUNT = 5;
export const relatedTitle = (target) => `${josa(target, '을/를')} 이기는 다른 챔피언`;
export const relatedMore = (target) => `${target} 상대법 더 보기`;
/** 같은 상대의 상대법 첫 쪽(순위순) → 지금 챔피언을 빼고 RELATED_COUNT개 id */
export const relatedIds = (items, mine, known = () => true) => (items ?? [])
  .map((c) => c.counter_champion).filter((id) => id !== mine && known(id)).slice(0, RELATED_COUNT);

/** 현재 경로의 대표 주소: 도메인 + 경로 (쿼리·해시 없음, 끝의 / 는 홈 말고 뗀다) */
export function canonicalUrl(pathname) {
  const path = `/${String(pathname ?? '').replace(/^\/+|\/+$/g, '')}`;
  return `${SITE_ORIGIN}${path}`;
}

// 화면별 검색용 제목·설명 (6-179). h1에 {...seoProps(값)}으로 붙이면 Layout의 usePageTitle이 읽어 탭 제목·설명으로 쓴다.
// 회원이 쓴 글(한 줄 결론 등)은 설명에 넣지 않는다.
export const seoProps = ({ title, description }) => ({ 'data-page-title': title, 'data-page-desc': description });

/**
 * 6-209 챔피언 화면을 검색에 내보내는 최소 공개 상대법 수. 이보다 적은 챔피언 화면은 noindex(src/prerender/html.js)이고 sitemap에서도 빠진다(scripts/sitemap.mjs).
 * 기준을 바꿀 때는 이 값 하나만 고친다. 상대법 화면(/champion/X/counter/Y)에는 적용하지 않는다.
 */
export const MIN_COUNTERS_FOR_INDEX = 2;
/** 공개 상대법 수 total이 기준에 못 미치는가 (null·undefined = 수를 모름 → false: 조회 실패로 색인에서 빠지지 않게) */
export const isThinChampion = (total) => Number.isFinite(total) && total < MIN_COUNTERS_FOR_INDEX;

/** 챔피언 화면. count = 공개 상대법 수 (검색 중이라 전체 수를 모르면 null, 0 = 아직 없음) */
export function championSeo(name, count = null) {
  if (count === 0) return {
    title: `${name} 상대법`,
    description: `${name} 상대법은 아직 등록되지 않았습니다. 롤에서 ${josa(name, '을/를')} 이기는 챔피언과 공략을 직접 등록할 수 있습니다.`,
  };
  return {
    title: `${name} 상대법·카운터 챔피언`,
    description: `롤에서 ${josa(name, '을/를')} 이기는 법을 정리했습니다. ${count ? `카운터 챔피언 ${count}개와` : '카운터 챔피언과'} 상대별 룬, 카운터 템, 라인전 공략을 확인할 수 있습니다.`,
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

// 본문 줄임말 문장 (SPEC 6-183). 화면(React)과 원본 HTML(src/prerender)이 같이 쓴다. 제목·설명·og에는 쓰지 않는다.
/** 챔피언 화면 부제 아래 한 줄. 줄임말이 없는 챔피언은 '' (아무것도 넣지 않는다) */
export function championAliasLine(champ) {
  const alias = BODY_ALIASES[champ?.id];
  if (!alias) return '';
  return `${alias}${josaOf(alias, '이/가') === '이' ? '이' : ''}라고도 부르는 ${champ.name} 상대법을 정리했습니다.`;
}

/** 상대법 화면 한 줄: "갱플 vs 모데 상대법을 정리했습니다." 한쪽만 줄임말이 있으면 있는 쪽만 바꾼다. 둘 다 없으면 '' */
export function matchupAliasLine(mine, target) {
  const a = BODY_ALIASES[mine?.id];
  const b = BODY_ALIASES[target?.id];
  if (!a && !b) return '';
  return `${a ?? mine.name} vs ${b ?? target.name} 상대법을 정리했습니다.`;
}
