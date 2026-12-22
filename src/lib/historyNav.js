import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

/**
 * 뒤로가기 기록 정리 (리뷰 반영 2단계).
 * 이 앱 안에서 쌓인 화면 기록을 브라우저 기록과 같은 순서로 따라가, "바로 아래 기록이 어느 화면인지"를 안다.
 * - 작성·로그인 화면을 떠날 때: 갈 곳이 바로 아래 화면이면 한 걸음 뒤로(-1) 가서 안내(state)만 얹고, 아니면 지금 기록을 바꾼다(replace).
 *   → 작성·로그인 화면이 기록에 남지 않고, 같은 화면이 두 번 쌓이지 않는다.
 * - 아래 기록을 모르면(새로고침 뒤 등) 예전처럼 replace만 한다 (앱 밖으로 나가지 않게).
 * - 이전 기록이 있는지는 location.key !== 'default' (이 탭에서 처음 연 화면이 'default').
 */

const track = { stack: [], index: -1 };
let pending = null; // 뒤로 간 다음 얹을 { to, state, fromKey }
let leftFrom = null; // 이미 떠나기로 한 화면(location 객체) — 두 곳에서 같은 이동을 부를 때 한 번만

const fullPath = (l) => `${l.pathname}${l.search ?? ''}${l.hash ?? ''}`;
const pathnameOf = (to) => String(to).split(/[?#]/)[0];

/** Layout이 화면마다 부른다 (같은 key면 아무것도 안 함). navigationType: PUSH | REPLACE | POP */
export function recordLocation(location, navigationType) {
  const entry = { key: location.key, path: fullPath(location), pathname: location.pathname };
  const cur = track.stack[track.index];
  if (cur && cur.key === entry.key) {
    track.stack[track.index] = entry;
    return;
  }
  if (navigationType === 'POP') {
    const i = track.stack.findIndex((e) => e.key === entry.key);
    if (i >= 0) {
      track.index = i;
      track.stack[i] = entry;
    } else {
      track.stack = [entry]; // 모르는 기록(새로고침 뒤 뒤로 등): 아래는 모른다
      track.index = 0;
    }
    return;
  }
  if (navigationType === 'REPLACE' && cur) {
    track.stack[track.index] = entry;
    return;
  }
  track.stack = [...track.stack.slice(0, track.index + 1), entry];
  track.index = track.stack.length - 1;
}

/** 바로 아래 기록 { key, path, pathname } (모르면 null) */
export const entryBelow = () => (track.index > 0 ? track.stack[track.index - 1] : null);
export const canGoBack = (location) => location.key !== 'default';
export function resetHistoryTrackForTest() {
  track.stack = [];
  track.index = -1;
  pending = null;
  leftFrom = null;
}

/**
 * 지금 화면(작성·로그인 등)을 떠나 to로 간다.
 * 바로 아래 기록이 to와 같은 화면(경로)이면 뒤로 가서 그 기록에 state·주소(쿼리)를 얹고, 아니면 지금 기록을 to로 바꾼다.
 */
export function leaveTo(navigate, location, to, state = null) {
  if (leftFrom === location) return 'skip';
  leftFrom = location;
  const below = entryBelow();
  if (canGoBack(location) && below && below.pathname === pathnameOf(to)) {
    // 뒤로 간 기록에 얹을 것(주소가 다르거나 안내)이 있으면 그동안 화면을 비워 둔다
    const settle = !!state || (/[?#]/.test(to) && below.path !== to);
    pending = { to, state, fromKey: location.key, settle };
    navigate(-1);
    return 'back';
  }
  navigate(to, { replace: true, state });
  return 'replace';
}

/** 뒤로 간 다음 얹을 것이 있어 화면을 잠깐 비워 둘 때인가 (Layout: 뒤로 간 화면이 안내 없이 한 번 그려지지 않게) */
export const isSettling = (location) => !!pending?.settle && pending.fromKey !== location.key;

/** Layout에서: 뒤로 간 뒤 그 기록에 주소·state를 얹는다 (그려지기 전에) */
export function useSettleAfterBack() {
  const location = useLocation();
  const navigate = useNavigate();
  const [, redraw] = useState(0);
  useLayoutEffect(() => {
    if (!pending || pending.fromKey === location.key) return;
    const p = pending;
    pending = null;
    // 갈 곳에 쿼리가 없으면 뒤로 간 기록의 쿼리(목록의 쪽·검색어 등)는 그대로 둔다
    const to = /[?#]/.test(p.to) ? p.to : fullPath(location);
    if (fullPath(location) !== to || p.state) navigate(to, { replace: true, state: p.state });
    else if (p.settle) redraw((n) => n + 1); // 비워 둔 화면을 다시 그린다
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
}

/**
 * ← 돌아가기 (상단 바 ←, 화면 안 "← …" 링크, [취소]): 이전 기록이 있으면 한 걸음 뒤로,
 * 없으면(알림·공유 링크로 바로 들어옴) fallback 화면으로 — 기록을 바꿔서(replace) 사이트 밖으로 나가지 않는다.
 */
export function useGoBack(fallback) {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(() => {
    if (canGoBack(location)) navigate(-1);
    else navigate(fallback, { replace: true });
  }, [location, navigate, fallback]);
}

/** 로그인 화면으로 보낼 때(push) 붙이는 state: 돌아올 곳 + 몇 걸음 왔는지(1) */
export const toLoginState = (from, extra = {}) => ({ ...extra, from, steps: 1 });

/**
 * 로그인(·닉네임 정하기)을 마치고 돌아간다. push로 왔으면(state.steps 1) 원래 화면이 바로 아래에 있을 때 한 걸음 뒤로,
 * 아니면(주소로 바로 열었거나 로그인이 필요한 화면에서 replace로 옴) 지금 기록을 바꾼다. 앱 복귀(Layout)와 로그인 화면이 함께 불러도 한 번만.
 */
export function leaveLogin(navigate, location, to) {
  if (location.state?.steps === 1) return leaveTo(navigate, location, to);
  if (leftFrom === location) return 'skip';
  leftFrom = location;
  navigate(to, { replace: true });
  return 'replace';
}

/**
 * 화면에 한 번 보여 줄 완료 안내(state.done 등): 받은 뒤 기록의 state에서 지운다
 * (뒤로·앞으로 와서 다시 볼 때 "글을 올렸습니다"가 또 뜨지 않게). 보여 주는 동안에는 화면 상태로 들고 있다.
 */
export function useArrivalNotice(field = 'done') {
  const location = useLocation();
  const navigate = useNavigate();
  const [message, setMessage] = useState(() => location.state?.[field] ?? null);
  useEffect(() => {
    const value = location.state?.[field];
    if (value == null) return;
    setMessage(value);
    const { [field]: _drop, ...rest } = location.state;
    navigate(fullPath(location), { replace: true, state: Object.keys(rest).length ? rest : null });
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  return [message, setMessage];
}
