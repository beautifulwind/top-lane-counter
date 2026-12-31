// 상대법 요청 (SPEC 6-203) 화면 글·작은 규칙. 화면 구성은 docs/build-requests-v1.md 3장 · 3-8(시안 7장).

export const REQ_TEXT = {
  homeTitle: '고수를 기다리는 상대법', // Q10
  homeEmpty: '궁금한 상대법을 고수에게 요청해 보세요',
  all: '전체 보기',
  more: '더보기',
  fold: '접기',
  join: '나도 필요해요',
  joined: '요청함 ✓',
  ask: '다른 고수에게 요청하기',
  write: '상대법 작성하기',
  done: '요청했어요. 빌드가 올라오면 알려 드릴게요.',
  cancel: '요청 취소',
  confirmCancel: '요청을 취소할까요?',
  confirmYes: '취소하기',
  confirmNo: '그대로 두기',
  guest: '구글·카카오를 연결하면 요청할 수 있어요.',
  nickname: '닉네임을 정한 뒤에 요청할 수 있습니다.',
  hasBuilds: '이미 빌드가 있어요',
  seeBuilds: '보러 가기',
  solved: '빌드가 올라왔어요 · 보러 가기',
  pageTitle: '상대법 요청',
  tabAll: '기다리는 상대법',
  tabMine: '내 요청',
  askBox: '궁금한 상대법 요청하기',
  askButton: '요청하기',
  pickMine: '내 챔피언',
  pickTarget: '상대',
  emptyAll: '기다리는 상대법 요청이 없습니다.',
  emptyMine: '아직 요청한 상대법이 없습니다.',
  loginMine: '로그인하면 내가 요청한 상대법을 볼 수 있습니다.',
  report: '신고하기',
  reportTitle: '요청 신고',
  reported: '신고했습니다. 운영자가 확인합니다.',
  notReady: '상대법 요청 기능을 준비하고 있습니다.',
};

/** 「N명이 기다려요」 */
export const waitingText = (n) => `${Math.max(0, Number(n) || 0)}명이 기다려요`;

/** 「12월 3일 요청」 (한국 시간 날짜, 못 읽으면 빈 글) */
export function requestDay(ts) {
  const t = ts ? new Date(ts) : null;
  if (!t || Number.isNaN(t.getTime())) return '';
  const parts = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric' }).formatToParts(t);
  const m = parts.find((p) => p.type === 'month')?.value;
  const d = parts.find((p) => p.type === 'day')?.value;
  return m && d ? `${m}월 ${d}일 요청` : '';
}

/** 요청 줄 둘째 줄: 「3명이 기다려요 · 12월 3일 요청」 */
export const requestMeta = (item) => [waitingText(item.waiting), requestDay(item.createdAt)].filter(Boolean).join(' · ');

/** 줄을 누르면 갈 곳: 상대법이 있으면 안내 화면이 그 상대법으로 바꿔 보낸다(MatchupMissing) */
export const requestPairPath = (target, mine) => `/matchup/missing?target=${encodeURIComponent(target)}&mine=${encodeURIComponent(mine)}`;
/** 완료된 요청: 그 상대법(해결 빌드를 고른 채로) */
export const solvedPath = (item) => `/champion/${item.target}/counter/${item.mine}${item.buildId ? `?build=${item.buildId}` : ''}`;

