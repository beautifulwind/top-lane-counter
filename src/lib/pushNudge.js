// 웹 푸시 구독 권유 (SPEC 6-151): 알림이 의미 있는 행동(장인 팔로우·빌드 등록·글·댓글 쓰기)이 성공한 직후에만, 사이트 안 안내 카드로 한 번 권한다.
// 브라우저 권한 창은 카드의 [알림 켜기]를 눌러야 뜬다. 첫 방문에는 보이지 않는다(행동이 있어야 하므로). 비회원(게스트)도 행동 직후에는 볼 수 있다.
import { currentPushSupport } from './push';
import { isInAppBrowser } from './inAppBrowser';
import { isNickNudgeShowing } from './nicknameNudge';

export const NUDGE_STORAGE_KEY = 'tlc.pushNudge';
export const NUDGE_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000; // [나중에]·거부·허용 창 닫음 뒤 14일 동안 다시 안 보인다

/** 계기(trigger)별 안내 문구 — 알림이 실제로 오는 경우만 적는다 (050 팔로우한 장인의 새 빌드, 067 내 빌드 수정, 074 댓글·답글) */
export const NUDGE_TEXT = {
  follow: '팔로우한 장인이 새 빌드를 올리면 휴대폰 알림으로 알려 드립니다.',
  build: '다른 사람이 내 빌드를 고치면 휴대폰 알림으로 알려 드립니다.',
  post: '내 글에 댓글이나 답글이 달리면 휴대폰 알림으로 알려 드립니다.',
  comment: '내 댓글에 답글이 달리면 휴대폰 알림으로 알려 드립니다.',
};
export const NUDGE_DONE = '알림을 켰습니다. 계정 설정에서 받을 알림 종류를 바꿀 수 있습니다.';
export const NUDGE_DENIED = '알림이 차단됐습니다. 브라우저의 사이트 설정에서 허용하면 다시 켤 수 있습니다.';
export const NUDGE_DISMISSED = '알림 허용 창에서 [허용]을 눌러야 켤 수 있습니다.';
export const NUDGE_LATER_HINT = '[나중에]를 누르면 14일 동안 다시 묻지 않습니다.';

const storage = () => { try { return window.localStorage; } catch { return null; } };

export function isSnoozed(now = Date.now()) {
  try {
    const raw = storage()?.getItem(NUDGE_STORAGE_KEY);
    return raw ? Number(JSON.parse(raw).until) > now : false;
  } catch { return false; }
}
export function snooze(now = Date.now()) {
  try { storage()?.setItem(NUDGE_STORAGE_KEY, JSON.stringify({ until: now + NUDGE_SNOOZE_MS })); } catch { /* 저장이 막혀도 이번 실행에서는 세션 1회로 막힌다 */ }
}

let shownThisSession = false; // 한 세션(이 화면을 연 동안)에 한 번만
export const markShown = () => { shownThisSession = true; };
export const resetNudgeForTest = () => { shownThisSession = false; listeners.clear(); pending = null; };

/**
 * 순수 판정(구독 여부는 따로 확인): 로그인·닉네임 있음, 운영자 계정 아님, 웹 푸시를 켤 수 있는 환경('ok'), 앱 안 브라우저 아님,
 * 14일 숨김 중 아님, 이번 세션에 아직 안 보임, 닉네임 안내 카드(6-161)가 떠 있지 않음. 비회원(게스트)도 가능. Capacitor 앱은 support가 'app'이라 안 된다.
 */
export function nudgeAllowed({ auth, support = currentPushSupport(), inApp = isInAppBrowser(), snoozed = isSnoozed(), shown = shownThisSession, nicknameCard = isNickNudgeShowing() }) {
  if (shown || snoozed || inApp || support !== 'ok') return false;
  if (nicknameCard) return false; // 6-161: 닉네임 안내 카드가 떠 있는 동안은 쉰다 (닉네임 카드 우선)
  if (auth.status !== 'signedIn' || !auth.profile?.nickname) return false;
  if (auth.isOperatorAccount) return false;
  return true;
}

// ---- 행동 성공 지점이 알리고, Layout의 카드가 받는다 ----
const listeners = new Set();
let pending = null;
/** 행동이 성공한 직후 부른다 (trigger: follow | build | post | comment). 보일지는 카드가 조건을 보고 정한다 */
export function offerPushNudge(trigger) {
  if (!NUDGE_TEXT[trigger]) return;
  if (listeners.size === 0) { pending = trigger; return; }
  listeners.forEach((fn) => fn(trigger));
}
export function onPushNudge(fn) {
  listeners.add(fn);
  if (pending) { const t = pending; pending = null; fn(t); }
  return () => { listeners.delete(fn); };
}
