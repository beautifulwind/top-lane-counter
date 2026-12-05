import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronIcon } from './Icons';

export const COUNT_UP_MS = 1200;

// 같은 방문(페이지를 새로 열기 전)에서 한 번 올라갔으면 다시 이 화면에 와도 바로 최종 숫자 (SPEC 6-78)
let played = false;
export function resetCountUp() { played = false; }

const reducedMotion = () => {
  try { return !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
};
const easeOut = (t) => 1 - (1 - t) ** 3;
const fmt = (n) => n.toLocaleString('ko-KR');

/**
 * 테두리 파동 (SPEC 6-157): 알약 테두리에서 바깥으로 퍼졌다 사라지는 효과를 페이지를 새로 연 뒤 첫 홈에서 3번만(CSS animation 3회).
 * 사용자가 스크롤·휠·터치·누름·키 입력을 하면 바로 멈춘다. 움직임 줄이기(prefers-reduced-motion)면 처음부터 없다(CSS에서도 숨김).
 * 계속 반복·깜빡임 없음 — 6-78의 점 깜빡임(무한 반복)도 6-157에서 멈췄다.
 */
let pulsed = false;
export function resetPulse() { pulsed = false; }
export const PULSE_STOP_EVENTS = ['scroll', 'wheel', 'touchstart', 'pointerdown', 'keydown'];
const SCROLL_SLACK_PX = 8; // 화면이 스스로 맨 위로 맞추는 것 같은 아주 작은 움직임은 무시

function usePulse() {
  const [on, setOn] = useState(() => !pulsed && !reducedMotion());
  useEffect(() => {
    if (!on) return undefined;
    pulsed = true;
    const startY = window.scrollY || 0;
    const stop = (e) => {
      if (e.type === 'scroll' && Math.abs((window.scrollY || 0) - startY) < SCROLL_SLACK_PX) return;
      setOn(false);
    };
    const opts = { passive: true, capture: true };
    PULSE_STOP_EVENTS.forEach((t) => window.addEventListener(t, stop, opts));
    return () => PULSE_STOP_EVENTS.forEach((t) => window.removeEventListener(t, stop, opts));
  }, [on]);
  return [on, () => setOn(false)];
}

/** 처음 보이는 숫자: 올라가는 효과를 쓸 거면 0, 아니면 최종 값 */
function useCountUp(target) {
  const [shown, setShown] = useState(() => (played || reducedMotion() ? target : 0));
  useEffect(() => {
    if (played || reducedMotion()) { setShown(target); return undefined; }
    let frame = 0;
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / COUNT_UP_MS);
      setShown(Math.round(target * easeOut(t)));
      if (t < 1) frame = requestAnimationFrame(tick);
      else played = true; // 끝까지 올라간 뒤에만 "이미 봤다" (개발 모드의 effect 두 번 실행·중간에 떠난 경우에도 다시 올라간다)
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return shown;
}

/**
 * 제목 옆 "지금까지 N개의 빌드" 알약 배지 (SPEC 6-78). 6-157: 테두리 파동(usePulse), gaCta를 주면 누를 때 cta_click. 6-81: 누르면 전체 빌드 목록(/builds) — 링크, 오른쪽 작은 › 화살표.
 * 눈에 보이는 부분은 aria-hidden(올라가는 중간 숫자를 읽지 않게), 스크린리더에는 최종 숫자 문장 + "전체 빌드 목록 보기"만 준다(aria-live 아님).
 */
export default function BuildCountBadge({ count, gaCta }) {
  const shown = useCountUp(count);
  const [pulse, endPulse] = usePulse();
  const ga = gaCta ? { 'data-ga-click': 'cta_click', 'data-ga-cta': gaCta } : {}; // 6-157: 홈 알약 = cta_click home_pill
  return (
    <Link to="/builds" className="build-count" {...ga}>
      <span className="sr-only">{`지금까지 ${fmt(count)}개의 빌드가 등록되었습니다.`}</span>
      <span className="sr-only"> 전체 빌드 목록 보기</span>
      <span className="build-count-visual" aria-hidden="true">
        {pulse && <span className="build-count-pulse" onAnimationEnd={endPulse} />}
        <span className="build-count-dot" />
        <span className="build-count-text">지금까지 <strong className="build-count-num">{fmt(shown)}</strong>개의 빌드</span>
        <ChevronIcon size={16} className="build-count-go" />
      </span>
    </Link>
  );
}
