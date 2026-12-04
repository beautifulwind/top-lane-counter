import { useEffect, useRef, useState } from 'react';
import { enableDevicePush, getDevicePush } from '../api/push';
import { useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import {
  NUDGE_DENIED, NUDGE_DISMISSED, NUDGE_DONE, NUDGE_LATER_HINT, NUDGE_TEXT, markShown, nudgeAllowed, onPushNudge, snooze,
} from '../lib/pushNudge';

/**
 * 웹 푸시 구독 권유 카드 (SPEC 6-151). 장인 팔로우·빌드 등록·글·댓글 쓰기가 성공한 직후에 한 번, 화면을 막지 않는 아래쪽 카드.
 * 브라우저 권한 창은 [알림 켜기]를 눌러야 뜬다. [나중에]·거부·허용 창 닫음 → 14일 숨김. 이미 구독했으면 안 보인다.
 * 측정: push_prompt(step·trigger) — 노출·시작·허용·거부·닫음·나중에·오류. 회원 정보는 보내지 않는다.
 */
export default function PushNudge() {
  const auth = useAuth();
  const authRef = useRef(auth);
  authRef.current = auth;
  const [card, setCard] = useState(null); // { trigger, phase: 'ask' | 'busy' | 'done' | 'error', message }

  useEffect(() => {
    const off = onPushNudge(async (trigger) => {
      const a = authRef.current;
      if (!nudgeAllowed({ auth: a })) return;
      markShown(); // 같은 세션에서 계기가 또 와도 한 번만 (아래 구독 확인 중 겹치는 것도 막는다)
      let subscribed = true;
      try { subscribed = await getDevicePush(); } catch { subscribed = true; } // 확인 못 하면 권하지 않는다
      if (subscribed) return;
      setCard({ trigger, phase: 'ask', message: null });
      trackEvent('push_prompt', { step: 'view', trigger });
    });
    return off;
  }, []);

  if (!card) return null;
  const { trigger, phase, message } = card;
  const close = () => setCard(null);

  const later = () => {
    snooze();
    trackEvent('push_prompt', { step: 'later', trigger });
    close();
  };
  const start = async () => {
    if (phase === 'busy') return;
    setCard({ ...card, phase: 'busy' });
    trackEvent('push_prompt', { step: 'start', trigger });
    try {
      await enableDevicePush(auth.user.id); // 이때 브라우저 허용 창이 뜬다
      trackEvent('push_prompt', { step: 'granted', trigger });
      setCard({ trigger, phase: 'done', message: NUDGE_DONE });
    } catch (e) {
      const permission = typeof Notification === 'undefined' ? 'default' : Notification.permission;
      if (permission === 'denied') {
        snooze();
        trackEvent('push_prompt', { step: 'denied', trigger });
        setCard({ trigger, phase: 'error', message: NUDGE_DENIED });
      } else if (permission === 'default') {
        snooze();
        trackEvent('push_prompt', { step: 'dismissed', trigger });
        setCard({ trigger, phase: 'error', message: NUDGE_DISMISSED });
      } else {
        trackEvent('push_prompt', { step: 'error', trigger });
        setCard({ trigger, phase: 'error', message: e.message });
      }
    }
  };

  const asking = phase === 'ask' || phase === 'busy';
  return (
    <section className="push-nudge" role="region" aria-label="알림 켜기 안내" onKeyDown={(e) => e.key === 'Escape' && asking && phase !== 'busy' && later()}>
      <p className="push-nudge-text" role={asking ? undefined : 'status'}>{asking ? NUDGE_TEXT[trigger] : message}</p>
      {asking ? (
        <>
          <div className="row-actions">
            <button type="button" className="btn btn-primary btn-small" onClick={start} disabled={phase === 'busy'}>{phase === 'busy' ? '켜는 중…' : '알림 켜기'}</button>
            <button type="button" className="btn btn-small" onClick={later} disabled={phase === 'busy'}>나중에</button>
          </div>
          <small className="hint">{NUDGE_LATER_HINT}</small>
        </>
      ) : (
        <div className="row-actions"><button type="button" className="btn btn-small" onClick={close}>닫기</button></div>
      )}
    </section>
  );
}
