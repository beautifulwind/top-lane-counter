// 홈 닉네임 안내 카드 (SPEC 6-161): 로그인한 정식 회원(비회원 아님)이 닉네임을 아직 정하지 않았을 때 홈 맨 위에 보인다.
// [나중에] → 14일 숨김(pushNudge.js와 같은 방식, localStorage에 숨김 끝 시각). 닉네임을 정하면 조건이 사라져 저장값은 무시된다.
// 이 파일은 다른 앱 모듈을 가져오지 않는다(pushNudge·Welcome·Layout이 가져다 써도 순환 참조가 생기지 않게).

export const NICK_NUDGE_STORAGE_KEY = 'tlc.nicknameNudge';
export const NICK_NUDGE_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;
/** 카드의 [닉네임 정하기]로 시작했다는 표시 (sessionStorage) — /welcome 저장 성공 때 done을 보낼지 */
export const NICK_NUDGE_FLOW_KEY = 'tlc.nicknameNudgeFlow';
const FLOW_TTL_MS = 60 * 60 * 1000; // 1시간 안에 정한 것만 카드 흐름으로 본다
export const NICK_NUDGE_TRIGGER = 'home_card';

export const NICK_NUDGE_TITLE = '닉네임을 정하면 글과 추천을 남길 수 있습니다';
export const NICK_NUDGE_BODY = '닉네임만 정하면 상대법과 빌드를 쓰고 추천할 수 있습니다.';

const local = () => { try { return window.localStorage; } catch { return null; } };
const session = () => { try { return window.sessionStorage; } catch { return null; } };

export function isNickNudgeSnoozed(now = Date.now()) {
  try {
    const raw = local()?.getItem(NICK_NUDGE_STORAGE_KEY);
    return raw ? Number(JSON.parse(raw).until) > now : false;
  } catch { return false; }
}
export function snoozeNickNudge(now = Date.now()) {
  try { local()?.setItem(NICK_NUDGE_STORAGE_KEY, JSON.stringify({ until: now + NICK_NUDGE_SNOOZE_MS })); } catch { /* 저장이 막혀도 이번 화면에서는 닫힌다 */ }
}

/**
 * 카드를 보일 대상인가: 로그인 + 프로필을 다 읽음(확정) + 정식 회원(비회원 아님) + 닉네임 없음.
 * 프로필을 읽는 중(undefined)·못 읽음(null)이면 그리지 않는다 → 늦게 끼어들어 홈을 미는 일은 대상자에게만, 한 번.
 */
export const nicknameNudgeTarget = (auth) =>
  auth?.status === 'signedIn' && !!auth.profile && !auth.profile.is_guest && !auth.profile.nickname;

// ---- 푸시 안내 카드와 겹치지 않게: 닉네임 카드가 떠 있는 동안 푸시 카드는 쉰다 ----
let cardShowing = false;
export const setNickNudgeShowing = (on) => { cardShowing = !!on; };
export const isNickNudgeShowing = () => cardShowing;

// ---- view는 화면 세션(이 페이지를 연 동안)에 한 번 ----
let viewedThisSession = false;
export const nickNudgeViewed = () => viewedThisSession;
export const markNickNudgeViewed = () => { viewedThisSession = true; };
export const resetNickNudgeForTest = () => { viewedThisSession = false; cardShowing = false; };

export function markNickNudgeFlow(now = Date.now()) {
  try { session()?.setItem(NICK_NUDGE_FLOW_KEY, String(now)); } catch { /* 표시를 못 남기면 done만 빠진다 */ }
}
/** 카드에서 시작한 흐름이었나 — 확인하면 지운다 */
export function takeNickNudgeFlow(now = Date.now()) {
  try {
    const s = session();
    const raw = s?.getItem(NICK_NUDGE_FLOW_KEY);
    if (raw == null) return false;
    s.removeItem(NICK_NUDGE_FLOW_KEY);
    const at = Number(raw);
    return Number.isFinite(at) && now - at >= 0 && now - at < FLOW_TTL_MS;
  } catch { return false; }
}
