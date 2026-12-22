import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import {
  NICK_NUDGE_BODY, NICK_NUDGE_TITLE, NICK_NUDGE_TRIGGER, isNickNudgeSnoozed, markNickNudgeFlow, markNickNudgeViewed,
  nickNudgeViewed, nicknameNudgeTarget, setNickNudgeShowing, snoozeNickNudge,
} from '../lib/nicknameNudge';

const ga = (step) => trackEvent('nickname_prompt', { step, trigger: NICK_NUDGE_TRIGGER }); // screen = 지금 경로(/) — 다른 이벤트와 같은 기준

/**
 * 홈 맨 위 닉네임 안내 카드 (SPEC 6-161). 정식 회원 + 닉네임 없음일 때만, 프로필을 다 읽은 뒤에 그린다.
 * 홈에서는 Layout의 「닉네임을 정하면…」 띠 대신 이 카드가 보인다(다른 화면의 띠는 그대로).
 * [나중에] → 14일 숨김. 움직임(애니메이션) 없음. 측정: nickname_prompt(step: view·start·later, done은 /welcome).
 */
export default function NicknameNudge() {
  const auth = useAuth();
  const [hidden, setHidden] = useState(() => isNickNudgeSnoozed());
  const show = nicknameNudgeTarget(auth) && !hidden;

  useEffect(() => {
    if (!show) return undefined;
    setNickNudgeShowing(true);
    if (!nickNudgeViewed()) { markNickNudgeViewed(); ga('view'); }
    return () => setNickNudgeShowing(false);
  }, [show]);

  if (!show) return null;
  const later = () => { snoozeNickNudge(); ga('later'); setHidden(true); };
  return (
    <section className="nick-nudge" role="region" aria-label="닉네임 정하기 안내">
      <p className="nick-nudge-title">{NICK_NUDGE_TITLE}</p>
      <p className="nick-nudge-body">{NICK_NUDGE_BODY}</p>
      <div className="nick-nudge-actions">
        <Link to="/welcome" state={{ steps: 1, from: '/' }} className="btn btn-primary" onClick={() => { markNickNudgeFlow(); ga('start'); }}>닉네임 정하기</Link>
        <button type="button" className="btn" onClick={later}>나중에</button>
      </div>
    </section>
  );
}
