import { useEffect, useId, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { rateBuild } from '../api/ratings';
import { trackEvent } from '../lib/analytics';
import { canWrite, isGuest, useAuth } from '../lib/auth';
import { LOW_TRUST, TRUST_START, cleanTrust, commentPrefill, trustBand, trustMarkLabel } from '../lib/trust';
import { AlertIcon, XIcon } from './Icons';

/** 51점 이상 저장 뒤 「평가가 저장되었어요」를 보여 주는 시간 */
export const SAVED_NOTICE_MS = 4000;

/**
 * 화면 문구. ask·saved·help는 사용자가 정한 문구 그대로(2026-12-30 지시, 말투 검사 예외 — test/tone.test.js),
 * 나머지는 사이트 말투(~합니다)로.
 */
export const RATE_TEXT = {
  ask: '이 빌드를 평가해 주세요. 평가하면 이 안내가 사라져요.',
  login: '로그인하면 이 빌드를 평가할 수 있습니다.',
  nickname: '닉네임을 정하면 이 빌드를 평가할 수 있습니다.',
  guest: '비회원은 평가할 수 없습니다. 구글·카카오를 연결하면 평가할 수 있습니다.',
  saved: '평가가 저장되었어요',
  help: '더 좋은 빌드가 되도록 도와주시겠어요?',
};

/**
 * 빌드 상세 막대 아래 평가 칸 (090, SPEC 6-198 4-1·4-3). 실제 검사(로그인·정식 회원·닉네임·활동 제한·공개 빌드·내 빌드)는 DB rate_build가 한다.
 * - 내 빌드: 아무것도 없다
 * - 활동 제한 중: 다른 쓰기 버튼처럼 흐린 [평가하기](data-write) — 누르면 제한 사유 (lib/restriction.js가 막는다)
 * - 비로그인: 주황 상자 + [로그인] / 닉네임 없음: [닉네임 정하기] / 비회원: 구글·카카오 연결 안내
 * - 아직 평가 안 함(운영자도 같음): 주황 상자 「이 빌드를 평가해 주세요…」 + [평가하기] → 0~100 슬라이더(1씩, ←→ 1·PageUp/PageDown 10) + [저장]
 * - 평가함: 「내 평가 63 · [고치기]」
 * - 50 이하로 저장한 직후: 「평가가 저장되었어요 / 더 좋은 빌드가 되도록 도와주시겠어요?」 + [댓글에 의견 남기기] [직접 보완해 보시겠어요?]
 *   51 이상이면 「평가가 저장되었어요」만 잠깐.
 * onRated(id, { trust, myScore }): 상대법 화면이 탭 점수·막대를 바꾼다. onComment(text): 댓글 칸으로 이동하고 입력창에 미리 채운다.
 */
export default function TrustRate({ build, index = 0, path, onRated = null, onComment = null }) {
  const auth = useAuth();
  const location = useLocation();
  const uid = useId();
  const userId = auth.user?.id ?? null;
  const mine = cleanTrust(build.myScore);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(mine ?? TRUST_START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [after, setAfter] = useState(null); // 'low' | 'ok' | null — 방금 저장한 결과 안내
  const slider = useRef(null);
  const afterBox = useRef(null);
  const timer = useRef(null);
  useEffect(() => {
    return () => clearTimeout(timer.current);
  }, []);
  useEffect(() => {
    if (editing) slider.current?.focus();
  }, [editing]);
  useEffect(() => {
    if (after === 'low') afterBox.current?.focus();
  }, [after]);

  const signedIn = auth.status === 'signedIn';
  if (auth.status === 'loading') return null;
  if (signedIn && build.author_id && build.author_id === userId) return null; // 내 빌드는 평가 불가 (숨김)
  const from = `${location.pathname}${location.search}`;

  if (!signedIn) {
    return (
      <div className="trust-ask" role="note">
        <p>{RATE_TEXT.login}</p>
        <Link to="/login" state={{ steps: 1, from }} className="btn btn-small btn-primary">로그인하고 평가하기</Link>
      </div>
    );
  }
  if (!canWrite(auth)) {
    return (
      <div className="trust-ask" role="note">
        <p>{RATE_TEXT.nickname}</p>
        <Link to="/welcome" state={{ steps: 1, from }} className="btn btn-small btn-primary">닉네임 정하기</Link>
      </div>
    );
  }
  if (isGuest(auth)) {
    return (
      <div className="trust-ask" role="note">
        <p>{RATE_TEXT.guest}</p>
        <Link to="/me#upgrade" className="btn btn-small btn-primary">구글·카카오 연결하기</Link>
      </div>
    );
  }

  const open = () => {
    clearTimeout(timer.current);
    setAfter(null);
    setError(null);
    setValue(mine ?? TRUST_START);
    setEditing(true);
  };
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const score = cleanTrust(value) ?? TRUST_START;
    setBusy(true);
    setError(null);
    try {
      const r = await rateBuild(build.id, score);
      trackEvent('build_rate', { score_band: trustBand(score), rated_before: mine === null ? 'no' : 'yes' }); // 빌드 id·정확한 점수는 보내지 않는다
      setEditing(false);
      onRated?.(build.id, { trust: r.trust, myScore: r.mine });
      if (score <= LOW_TRUST) setAfter('low');
      else {
        setAfter('ok');
        timer.current = setTimeout(() => setAfter(null), SAVED_NOTICE_MS);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const sliderId = `${uid}-trust`;
  return (
    <div className="trust-rate">
      {editing ? (
        <form className="trust-form" onSubmit={save} data-write>
          <label htmlFor={sliderId} className="trust-form-label">
            내 평가 <strong className="trust-form-value">{value}</strong>
            <span className="trust-form-mark">{trustMarkLabel(value)}</span>
          </label>
          <input
            ref={slider} id={sliderId} type="range" className="trust-slider" min={0} max={100} step={1}
            value={value} onChange={(e) => setValue(Number(e.target.value))}
            aria-valuetext={`${value}점, ${trustMarkLabel(value)}`}
          />
          <div className="trust-form-actions">
            <button type="submit" className="btn btn-primary btn-small" disabled={busy} data-write>{busy ? '저장하는 중…' : '저장'}</button>
            <button type="button" className="btn btn-small" disabled={busy} onClick={() => { setEditing(false); setError(null); }}>취소</button>
          </div>
        </form>
      ) : mine === null ? (
        after === null && (
          <div className="trust-ask" role="note">
            <p>{RATE_TEXT.ask}</p>
            <button type="button" className="btn btn-small btn-primary" onClick={open} data-write>평가하기</button>
          </div>
        )
      ) : (
        <p className="trust-mine">
          내 평가 <strong>{mine}</strong> · <button type="button" className="link-btn" onClick={open} data-write>고치기<span className="sr-only"> (내 평가 {mine}점)</span></button>
        </p>
      )}
      {error && (
        <p className="vote-notice vote-notice-error" role="alert"><AlertIcon size={18} /><span>{error}</span></p>
      )}
      {after === 'ok' && <p className="trust-saved" role="status">{RATE_TEXT.saved}</p>}
      {after === 'low' && (
        <div className="trust-help" role="status" tabIndex={-1} ref={afterBox}>
          <button type="button" className="trust-help-close" aria-label="닫기" onClick={() => setAfter(null)}><XIcon /></button>
          <p className="trust-help-title">{RATE_TEXT.saved}</p>
          <p>{RATE_TEXT.help}</p>
          <div className="trust-help-actions">
            <button type="button" className="btn btn-small" onClick={() => onComment?.(commentPrefill(build, index))}>댓글에 의견 남기기</button>
            <Link to={`${path}/build/${build.id}/edit`} className="btn btn-small btn-primary" data-write>직접 보완해 보시겠어요?</Link>
          </div>
        </div>
      )}
    </div>
  );
}
