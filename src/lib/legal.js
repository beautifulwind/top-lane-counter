// 개인정보처리방침(/privacy)·이용약관(/terms)에 들어가는 값. 여기 한곳만 채우면 두 페이지에 반영된다.
// 비어 있는(null) 값은 페이지에 노란 칸 "【채워 주세요: …】"로 크게 보인다 → 공개(배포) 전에 반드시 채울 것.
export const LEGAL = {
  /** 운영자 연락 이메일 (문의·열람·정정·탈퇴 요청). 예: 'toplanewiki@gmail.com' */
  contactEmail: 'ghkdrbtjd02@gmail.com',
  /** Supabase 프로젝트 서버 지역 (대시보드 → Project Settings → General). 예: '대한민국 (서울)' */
  supabaseRegion: '대한민국(서울), AWS ap-northeast-2',
  /** 첫 판의 시행일 (비어 있으면 노란 칸). 판마다 'YYYY-MM-DD' 형식이어야 날짜로 전환된다 */
  effectiveDate: '2026-12-02',
  /** 그 뒤 개정판의 시행일 (오래된 것부터, 방침·약관 모두). 판을 더할 때는 여기에 날짜를 넣고 Privacy.jsx·Terms.jsx에 <Since v="날짜">로 달라진 부분만 더한다 */
  revisions: ['2026-12-31'],
  /** 개인정보처리방침의 첫 판 시행일 (약관과 따로 정할 수 있다). 지금은 둘 다 2026-12-02 (6-134). revisions의 날짜보다 앞이어야 한다. */
  privacyEffectiveDate: '2026-12-02',
  /**
   * 방침만 바뀌는 개정판 시행일 (약관은 그대로). 판 목록은 revisions와 합쳐 날짜순.
   * 2026-12-30 (6-198): 빌드 신뢰도 평가 기록 — 약관은 바꾸지 않았다(보고만, 사용자 지시).
   */
  privacyRevisions: ['2026-12-30'],
};

/** 개정판마다 방침·약관에서 무엇이 달라졌는지 한 줄 (시행 예정 안내 상자에 보인다) */
export const LEGAL_REVISION_NOTES = {
  '2026-12-30': { privacy: '빌드 신뢰도 평가 기록(누가 어떤 빌드에 몇 점을 매겼는지와 그 시각)을 수집 항목에 더하고, 이용 목적·공개 범위·탈퇴 때 처리를 적었습니다.' },
  // 6-203·6-205(2026-12-31): 방침은 「상대법 요청」 처리를 더했고, 약관은 빌드 「추천」을 「신뢰도 평가」로 고치고 신뢰도 평가·상대법 요청 조항을 더했습니다
  '2026-12-31': {
    privacy: '상대법 요청 기록(요청한 챔피언 조합과 시각, 신고 이유·내용)을 수집 항목에 더하고, 이용 목적·보유 기간·공개 범위·알림을 적었습니다.',
    terms: '빌드 「추천·비추천」을 현재 서비스에 맞게 「신뢰도 평가」로 고치고, 신뢰도 평가와 상대법 요청 조항을 더했습니다.',
  },
};

/** 판 목록 (오래된 것부터). kind: 'privacy'면 방침, 아니면 약관. 첫 판의 시행일이 비어 있으면 빈 목록 */
export const legalVersions = (kind) => {
  const first = kind === 'privacy' ? LEGAL.privacyEffectiveDate : LEGAL.effectiveDate;
  const later = kind === 'privacy'
    ? [...new Set([...(LEGAL.revisions ?? []), ...(LEGAL.privacyRevisions ?? [])])].sort()
    : (LEGAL.revisions ?? []);
  return first ? [first, ...later] : [];
};

/** 한국 날짜 'YYYY-MM-DD' (시행일은 한국 시각 0시에 바뀐다) */
export const kstDate = (ms = Date.now()) => new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);

/**
 * 어느 판을 보여 줄지. 현행 = 시행일이 오늘(한국)까지 지난 가장 새 판, 하나도 안 지났으면(정식 공개 전) 첫 판.
 * requested(주소의 ?version=)가 판 목록에 있으면 그 판을 보여 주고(시행 예정 미리 보기·이전 판 보기), 아니면 현행.
 * 판 비교는 날짜 문자열이 아니라 목록 순서로 한다(날짜 형식이 달라도 어긋나지 않게).
 */
export function resolveLegalVersion(requested = null, now = Date.now(), kind = undefined) {
  const versions = legalVersions(kind);
  if (versions.length === 0) return { versions, shown: null, shownIdx: -1, current: null, currentIdx: -1 };
  const today = kstDate(now);
  let currentIdx = 0;
  versions.forEach((v, i) => { if (v <= today) currentIdx = i; });
  const asked = requested ? versions.indexOf(requested) : -1;
  const shownIdx = asked >= 0 ? asked : currentIdx;
  return { versions, shown: versions[shownIdx], shownIdx, current: versions[currentIdx], currentIdx };
}

/** Riot 비보증 고지 (푸터·이용약관 제11조, 원본 HTML 푸터도). 6-207: components/Layout.jsx에서 옮겼다 — 문구는 그대로 */
export const RIOT_NOTICE =
  '이 사이트는 Riot Games가 보증하거나 후원하지 않으며, Riot Games 또는 League of Legends 제작·관리에 공식적으로 관여한 사람의 견해를 반영하지 않습니다. League of Legends 및 Riot Games는 Riot Games, Inc.의 상표 또는 등록 상표입니다.';

export const SITE_NAME = '탑신병자';
/** 검색용 이름: 홈 탭 제목 (index.html의 <title>과 같은 문구) */
export const SITE_SEO_NAME = '탑신병자 - 롤 탑 상대법·라인전 공략';
/** 상단 바에 사이트 이름과 같이 보이는 부제 */
export const SITE_TAGLINE = '탑은 라인전이 전부';
