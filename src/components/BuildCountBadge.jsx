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
 * 테두리 파동 (SPEC 6-157 → 6-158): 알약 테두리에서 바깥으로 퍼졌다 사라지는 효과를 계속 천천히 반복한다(CSS animation infinite, 한 번 2.6초).
 * 6-158: 3번 제한·스크롤/휠/터치/누름/키 입력으로 멈추던 처리는 없앴다. 움직임 줄이기(prefers-reduced-motion)면 계속 없다(CSS에서도 숨김).
 * transform·opacity만 움직여 배치는 그대로(CLS 없음).
 */
function usePulse() {
  const [on] = useState(() => !reducedMotion());
  return on;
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
 * 제목 옆 "지금까지 N개의 빌드" 알약 배지 (SPEC 6-78). 6-157: 테두리 파동(usePulse, 6-158부터 계속 반복), gaCta를 주면 누를 때 cta_click. 6-81: 누르면 전체 빌드 목록(/builds) — 링크, 오른쪽 작은 › 화살표.
 * 눈에 보이는 부분은 aria-hidden(올라가는 중간 숫자를 읽지 않게), 스크린리더에는 최종 숫자 문장 + "전체 빌드 목록 보기"만 준다(aria-live 아님).
 */
export default function BuildCountBadge({ count, gaCta }) {
  const shown = useCountUp(count);
  const pulse = usePulse();
  const ga = gaCta ? { 'data-ga-click': 'cta_click', 'data-ga-cta': gaCta } : {}; // 6-157: 홈 알약 = cta_click home_pill
  return (
    <Link to="/builds" className="build-count" {...ga}>
      <span className="sr-only">{`지금까지 ${fmt(count)}개의 빌드가 등록되었습니다.`}</span>
      <span className="sr-only"> 전체 빌드 목록 보기</span>
      <span className="build-count-visual" aria-hidden="true">
        {pulse && <span className="build-count-pulse" />}
        <span className="build-count-dot" />
        <span className="build-count-text">지금까지 <strong className="build-count-num">{fmt(shown)}</strong>개의 빌드</span>
        <ChevronIcon size={16} className="build-count-go" />
      </span>
    </Link>
  );
}
