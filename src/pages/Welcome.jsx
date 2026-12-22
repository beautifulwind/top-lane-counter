import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { needsNicknameFor } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import { NICK_NUDGE_TRIGGER, takeNickNudgeFlow } from '../lib/nicknameNudge';
import { NICKNAME_CHANGE_DAYS, NICKNAME_MAX, getNicknameChangeDays, nicknameProblem, saveNickname } from '../api/auth';
import { useAuth } from '../lib/auth';
import { ErrorBox, Loading } from '../components/Status';
import { LeaveLogin, safePath } from './Login';
import { leaveLogin } from '../lib/historyNav';
import { isGuest } from '../lib/auth';
import DeleteAccount from '../components/DeleteAccount';
import { APPLE_ONLY_TEXT, isAppleOnly, userProviders } from '../lib/appleAuth';

/** 첫 로그인 시 닉네임 설정 */
export default function Welcome() {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = safePath(location.state?.from);
  const [nickname, setNickname] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [days, setDays] = useState(NICKNAME_CHANGE_DAYS); // 6-161: xp_rules.nickname_change_days (공개 읽기). 못 읽으면 기본값
  useEffect(() => {
    let alive = true;
    getNicknameChangeDays().then((d) => alive && setDays(d), () => {});
    return () => { alive = false; };
  }, []);
  const { clearCameBack } = auth;
  useEffect(() => { clearCameBack?.(); }, [clearCameBack]); // 한 번 보여 줬으면 다시 끌고 오지 않는다

  if (auth.status === 'loading') return <Loading />;
  if (auth.status === 'signedOut') return <Navigate to="/login" replace />;
  if (auth.profileError) return <ErrorBox error={auth.profileError} />;
  if (auth.profile === undefined) return <Loading />;
  if (auth.profile?.nickname) return <LeaveLogin to={from} />; // push로 왔으면(steps 1) 한 걸음 뒤로, 아니면 replace (lib/historyNav.js)

  const length = [...nickname.trim()].length;
  const later = needsNicknameFor(from.split(/[?#]/)[0], isGuest(auth)) ? '/' : from; // [나중에 정하기]: 쓰기 화면이면 홈으로
  const submit = async (e) => {
    e.preventDefault();
    const problem = nicknameProblem(nickname);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    try {
      const profile = await saveNickname(auth.user.id, nickname);
      auth.setProfile(profile);
      if (takeNickNudgeFlow()) trackEvent('nickname_prompt', { step: 'done', trigger: NICK_NUDGE_TRIGGER, screen: '/' }); // 6-161: 홈 카드에서 시작한 흐름만
      leaveLogin(navigate, location, from);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <article className="welcome">
      <h1 className="doc-title">닉네임 정하기</h1>
      <p className="lead">
        위키에서 다른 사람에게 보일 이름입니다. 다른 사람과 겹칠 수 없습니다. 정한 뒤에는 {days}일에 한 번 [마이페이지] → [계정 설정]에서 바꿀 수 있습니다.
      </p>
      <form onSubmit={submit} className="nick-form">
        <label htmlFor="nickname">닉네임</label>
        <input
          id="nickname"
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
          autoComplete="off"
          autoFocus
          aria-describedby="nick-help"
        />
        <small id="nick-help" className={length > NICKNAME_MAX ? 'over' : ''}>
          {length}/{NICKNAME_MAX}자
        </small>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" className="btn" disabled={busy}>
          {busy ? '저장하는 중…' : '시작하기'}
        </button>
      </form>
      {isAppleOnly(userProviders(auth.user)) && (
        <p className="notice caution apple-only">
          {APPLE_ONLY_TEXT} <Link to="/me/settings">계정 설정</Link>에서 연결할 수 있습니다.
        </p>
      )}
      <p className="hint">
        닉네임 없이도 둘러볼 수 있습니다.{' '}
        <Link to={later} onClick={(e) => { e.preventDefault(); leaveLogin(navigate, location, later); }}>나중에 정하기</Link>
      </p>
      {isGuest(auth) && (
        <>
          <p className="hint">비회원입니다. 다른 사람에게는 닉네임 옆에 &ldquo;비회원&rdquo;이 붙어 보입니다.</p>
          {/* 닉네임 없는 비회원은 /me에 못 가므로 여기서 지운다 (로그아웃 대신) */}
          <DeleteAccount auth={auth} />
        </>
      )}
    </article>
  );
}
