import { useId, useState } from 'react';
import { TRUST_CRITERIA, TRUST_CRITERIA_KEY, TRUST_CRITERIA_NOTE, TRUST_GUIDE, TRUST_MARKS, cleanTrust, trustColor, trustMarkLabel, trustText } from '../lib/trust';

/**
 * 빌드 상세 신뢰도 막대 (090, SPEC 6-198 4-1): 목차 오른쪽 칸(600px 미만은 목차 아래).
 * 오른쪽 위 = 지금 점수(크게, 평가 없으면 「-」), 막대 = 0~100, 0·25·50·75·100 눈금선과 그 아래 작은 글씨.
 * 평가 0명(또는 090 전 DB라 점수가 없음)이면 막대 자리에 「아직 평가 없음」. 평가 인원수는 보이지 않는다.
 */
export default function TrustBar({ score }) {
  const n = cleanTrust(score);
  const none = n === null;
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const noteParts = TRUST_CRITERIA_NOTE.split(TRUST_CRITERIA_KEY); // 「평균」만 강조
  return (
    <section className={none ? 'trust-bar is-empty' : 'trust-bar'} aria-labelledby="trust-bar-title">
      <div className="trust-bar-head">
        <h4 id="trust-bar-title" className="trust-bar-title">신뢰도</h4>
        <strong className="trust-bar-score" aria-label={none ? '신뢰도 평가 없음' : `신뢰도 ${n}점 (100점 만점)`} style={none ? undefined : { color: trustColor(n) }}>{trustText(n)}</strong>
      </div>
      <div className="trust-bar-track" role="img" aria-label={none ? '아직 평가 없음' : `100점 중 ${n}점, ${trustMarkLabel(n)}`}>
        {none ? <span className="trust-bar-none">아직 평가 없음</span> : <span className="trust-bar-fill" style={{ width: `${n}%`, '--trust-full': n > 0 ? `${10000 / n}%` : '100%' }} />}
        {TRUST_MARKS.map((m) => <span key={m.at} className="trust-tick" style={{ left: `${m.at}%` }} aria-hidden="true" />)}
      </div>
      <ol className="trust-marks" aria-label="신뢰도 눈금">
        {TRUST_MARKS.map((m) => (
          <li key={m.at} className="trust-mark" style={{ left: `${m.at}%` }}>
            <span className="sr-only">{m.at}: </span>{m.label}
          </li>
        ))}
      </ol>
      <p className="trust-guide">
        {TRUST_GUIDE}{' '}
        <button type="button" className="link-btn trust-criteria-btn" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>평가 기준 보기</button>
      </p>
      {open && (
        <div id={panelId} className="trust-criteria">
          <ul>
            {TRUST_CRITERIA.map(([name, text]) => <li key={name}><strong>{name}</strong> ({text})</li>)}
          </ul>
          <p className="trust-criteria-note">{noteParts[0]}<strong className="trust-criteria-key">{TRUST_CRITERIA_KEY}</strong>{noteParts[1]}</p>
        </div>
      )}
    </section>
  );
}
