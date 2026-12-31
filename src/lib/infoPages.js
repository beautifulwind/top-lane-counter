// 사이트가 직접 쓴 정보 페이지와 목록 화면의 검색용 제목·설명 (SPEC 6-207).
// 화면(h1의 seoProps)과 원본 HTML(src/prerender)이 같은 값을 쓴다. 회원이 쓴 글은 넣지 않는다.
import { BOARD_SEO, BUILDS_SEO, INFLUENCERS_SEO } from './seoText.js';

export const INFO_PAGES = {
  about: {
    path: '/about',
    heading: '탑신병자 소개',
    title: '탑신병자 소개 — 롤 탑 상대법 위키',
    description: '탑신병자가 어떤 사이트인지, 상대법과 빌드를 어떻게 찾고 읽는지, 빌드는 누가 쓰고 어떻게 평가되는지, 누가 운영하는지 소개합니다.',
  },
  guide: {
    path: '/guide',
    heading: '이용 가이드',
    title: '이용 가이드 — 상대법 찾기·빌드 읽기·신뢰도 평가',
    description: '롤 탑 상대법을 찾는 방법, 빌드 화면을 읽는 법, 신뢰도 막대의 뜻, 빌드를 쓰고 평가하고 요청하는 방법을 순서대로 설명합니다.',
  },
  contact: {
    path: '/contact',
    heading: '문의 안내',
    title: '문의 안내',
    description: '탑신병자 운영자에게 연락하는 방법입니다. 로그인 없이 이메일로 문의하거나, 로그인한 뒤 [문의하기]로 보낼 수 있습니다.',
  },
};

/** 원본 HTML에 본문을 채우는 목록 화면. 제목·설명은 화면 h1의 seoProps와 같은 값, lead는 원본 HTML에만 넣는 안내 문단 */
export const LIST_PAGES = {
  builds: {
    path: '/builds',
    heading: '전체 빌드',
    ...BUILDS_SEO, // 화면 h1과 같은 제목·설명 (6-179)
    lead: '탑신병자에 공개된 빌드를 모두 모은 목록입니다. 추천순은 인증된 장인의 빌드를 먼저 보여 주고, 그다음 이용자들이 매긴 신뢰도가 높은 순서로 보여 줍니다. 최신순으로 바꾸면 새로 올라온 빌드부터 볼 수 있습니다.',
  },
  influencers: {
    path: '/influencers',
    heading: '장인',
    ...INFLUENCERS_SEO,
    lead: '장인은 운영자가 확인한 크리에이터, 그랜드마스터 이상 이용자, 프로게이머입니다. 장인이 처음 만든 빌드에는 「장인 빌드」 표시가 붙고, 장인을 팔로우하면 새 빌드가 올라올 때 알림을 받을 수 있습니다.',
  },
  board: {
    path: '/board',
    heading: '탑신병자 커뮤니티',
    ...BOARD_SEO,
    lead: '탑 라인과 매치업에 대한 질문, 팁, 이야기를 나누는 곳입니다. 글은 로그인하지 않아도 읽을 수 있고, 글을 쓰려면 로그인이 필요합니다. 운영자가 올린 공지는 [공지]로 표시됩니다.',
  },
};

/** 푸터 링크 (순서 그대로 보인다) */
export const FOOTER_LINKS = [
  ['/about', '서비스 소개'],
  ['/guide', '이용 가이드'],
  ['/contact', '문의'],
  ['/privacy', '개인정보처리방침'],
  ['/terms', '이용약관'],
];
