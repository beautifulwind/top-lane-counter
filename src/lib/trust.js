// 빌드 신뢰도 (1.6 패치 ⑤, SPEC 6-198, docs/trust-bar-v1.md). DOM·Supabase를 부르지 않는다.
// 화면 점수(trust) = 평가 평균 반올림 0~100 (평가가 없으면 null → 「-」 / 「아직 평가 없음」).
// 정렬 점수(trust_rank) = (합 + 50×5) / (평가 수 + 5) — DB(090)가 계산해 준다. 평가 인원수는 어느 화면에도 보이지 않는다.

/** 막대 눈금 (기준 안내). 슬라이더는 0~100 자유 */
export const TRUST_MARKS = [
  { at: 0, label: '읽을 필요도 없음' },
  { at: 25, label: '보완이 필요함' },
  { at: 50, label: '무난함' },
  { at: 75, label: '정말 유용함' },
  { at: 100, label: '완벽함' },
];

/** 이 점수 이하로 평가하면 저장 직후 「더 좋은 빌드가 되도록 도와주시겠어요?」 안내 (Q11) */
export const LOW_TRUST = 50;

/** 이 인원 이상이 평가한 빌드를 고칠 때 「신중히 수정해 주세요」 (예전 추천 3 기준을 평가 수로) */
export const TRUST_CAUTION_COUNT = 3;

/** 슬라이더 처음 위치 (아직 평가하지 않았을 때) */
export const TRUST_START = 50;

/** 받은 값 → 0~100 정수 | null (없음·090 전 DB·이상한 값) */
export function cleanTrust(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n)));
}

/** 숫자 자리에 쓰는 글자: 72 / - */
export const trustText = (v) => {
  const n = cleanTrust(v);
  return n === null ? '-' : String(n);
};

/** 읽는 이름: 「신뢰도 72」 / 「신뢰도 평가 없음」 */
export const trustLabel = (v) => {
  const n = cleanTrust(v);
  return n === null ? '신뢰도 평가 없음' : `신뢰도 ${n}`;
};

/** 점수가 속한 눈금 이름 (그 점수 이하에서 가장 가까운 눈금) */
export function trustMarkLabel(v) {
  const n = cleanTrust(v);
  if (n === null) return '';
  let label = TRUST_MARKS[0].label;
  for (const m of TRUST_MARKS) if (n >= m.at) label = m.label;
  return label;
}

/** 정렬 점수 (없으면 null) */
const rankOf = (b) => {
  const r = b?.trust_rank ?? b?.trustRank;
  if (r === null || r === undefined || r === '') return null;
  const n = Number(r);
  return Number.isFinite(n) ? n : null;
};

/**
 * 신뢰도순 (090과 같은 기준): 정렬 점수 높은 순 → 평가 없는 빌드는 뒤 → 최신 → id 큰 순. 장인 먼저 규칙은 없다.
 * 090 전 DB(정렬 점수가 아무 데도 없음)면 모두 「평가 없음」이라 최신순과 같다.
 */
export function compareTrust(a, b) {
  const ra = rankOf(a);
  const rb = rankOf(b);
  if (ra !== rb) {
    if (ra === null) return 1;
    if (rb === null) return -1;
    if (rb !== ra) return rb - ra;
  }
  return String(b.created_at ?? '').localeCompare(String(a.created_at ?? '')) || (b.id ?? 0) - (a.id ?? 0);
}

/** GA용 점수 구간 (빌드 id·정확한 점수는 보내지 않는다) */
export function trustBand(v) {
  const n = cleanTrust(v);
  if (n === null) return 'none';
  if (n <= 25) return '0-25';
  if (n <= 50) return '26-50';
  if (n <= 75) return '51-75';
  return '76-100';
}

/** [댓글에 의견 남기기]로 댓글 입력창에 미리 채우는 글 (Q11) — 이름이 없으면 「빌드 N 의견: 」 */
export const commentPrefill = (build, index = 0) =>
  (build?.name ? `${build.name} 빌드 의견: ` : `빌드 ${build?.seq ?? index + 1} 의견: `);

/**
 * 막대 그라데이션 정지점 (연속, 0~100 전체): 빨강 → 주홍 → 노랑 → 초록 → 청록.
 * 값은 tokens.css의 --trust-c0~c4와 같아야 한다(시험이 확인). 막대 색은 CSS가, 큰 점수 색은 trustColor가 같은 정지점으로 그린다.
 */
export const TRUST_STOPS = [
  { at: 0, hex: '#ef4444' },
  { at: 25, hex: '#f4631e' },
  { at: 50, hex: '#f2e03c' },
  { at: 75, hex: '#34c759' },
  { at: 100, hex: '#14b8a6' },
];

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** 점수 위치의 그라데이션 색 (정지점 사이 직선 보간, sRGB). 평가 없음 null */
export function trustColor(v) {
  const n = cleanTrust(v);
  if (n === null) return null;
  const k = Math.min(TRUST_STOPS.length - 2, Math.floor(n / 25));
  const a = TRUST_STOPS[k];
  const b = TRUST_STOPS[k + 1];
  const t = (n - a.at) / (b.at - a.at);
  const ca = hexToRgb(a.hex);
  const cb = hexToRgb(b.hex);
  return rgbToHex(ca.map((x, i) => x + (cb[i] - x) * t));
}

/** 막대 아래 안내 (읽는 사람·작성자 모두, 평가 없음에서도) */
export const TRUST_GUIDE = '상황별 대처법(상대 선택지, 라인 상태, 변수)까지 상세하게 적을수록 높은 평가를 받을 가능성이 높습니다.';
export const TRUST_CRITERIA = [
  ['상세함', '룬·아이템·스킬 순서의 이유까지 설명했는가'],
  ['상황별 대처', '상대 선택지와 라인 상태에 따른 대응이 있는가'],
  ['패치 반영', '현재 패치 기준으로 맞는가'],
  ['정확성', '실제로 따라 했을 때 도움이 되는가'],
];
export const TRUST_CRITERIA_NOTE = '참고 기준이며, 점수는 사용자 평가의 평균입니다.';
/** 위 문장에서 강조하는 낱말 */
export const TRUST_CRITERIA_KEY = '평균';
