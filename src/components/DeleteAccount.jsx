import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { deleteMyAccount } from '../api/auth';
import { josaOf } from '../lib/josa';
import { isGuest } from '../lib/guest';
import { APPLE_MANUAL_UNLINK_TEXT } from '../lib/appleAuth';
import SectionHead from './SectionHead';
import { TrashIcon } from './Icons';

/**
 * 회원 탈퇴 / 비회원 기록 지우기 (같은 delete_my_account). 확인 문구 = 닉네임, 닉네임 없는 비회원은 "지우기"(020), 닉네임 없는 정식 회원은 "탈퇴"(055 · 6-161 — /me/settings에서).
 * Apple 연결 계정: iOS 앱은 [탈퇴 확정] 뒤 Apple 시트로 한 번 더 확인, 연결을 못 끊었으면 완료 문구에 직접 끊는 방법 (6-65).
 * /welcome(닉네임 없는 비회원)에서도 쓴다. 6-152: 따로 파일 — Welcome이 계정 설정 전체(휴대폰 알림 설정 등)를 첫 로딩에 끌고 오지 않게.
 */
export default function DeleteAccount({ auth }) {
  const navigate = useNavigate();
  const guest = isGuest(auth);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const nickname = auth.profile?.nickname ?? null;
  const word = nickname ?? (guest ? '지우기' : '탈퇴'); // DB delete_my_account(055)와 같은 확인 단어: 닉네임 없는 정식 회원은 「탈퇴」(6-161)
  const ready = confirm.trim() === word;

  const close = () => {
    setOpen(false);
    setConfirm('');
    setError(null);
  };
  const submit = async (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { apple } = await deleteMyAccount(confirm.trim());
      let siteNotice = guest ? '비회원 기록을 지웠습니다. 이 기기에서 로그인 정보도 지웠습니다.' : '탈퇴했습니다. 계정과 내 기록을 지웠습니다. 그동안 고마웠습니다.';
      if (apple === 'failed' || apple === 'not_revoked') siteNotice += ` ${APPLE_MANUAL_UNLINK_TEXT}`; // 6-65
      navigate('/', { replace: true, state: { siteNotice } });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <section className="me-section" aria-labelledby="delete-account">
      <SectionHead icon={TrashIcon} id="delete-account">{guest ? '비회원 기록 지우기' : '회원 탈퇴'}</SectionHead>
      {auth.isOperatorAccount ? (
        <p className="hint">운영자 계정은 탈퇴할 수 없습니다.</p>
      ) : (
        <>
          {guest && <p className="hint">같이 쓰는 기기라면 다 쓴 뒤 지워 주세요. 비회원은 로그아웃이 없습니다.</p>}
          <ul className="hint delete-account-list">
            <li><strong>지워집니다:</strong> 계정·닉네임, 보낸 제안, 공개되지 않은 빌드, 알림, 경험치·칭호, 탑신병자 커뮤니티 댓글·추천·신고, 문서 댓글, 다른 사람 댓글이 없는 내 글</li>
            <li><strong>작성자만 지우고 남습니다:</strong> 문서에 반영된 내용과 수정 기록, 공개된 빌드, 다른 사람 댓글이 달린 내 글(내용은 지우고 보이지 않게), 다른 사람 답글이 달린 내 댓글(내용은 지우고 &ldquo;삭제된 댓글입니다&rdquo;로)</li>
            <li><strong>수만 남습니다:</strong> 내가 누른 추천·비추천은 누른 사람 표시만 지워지고 추천 수는 그대로 남습니다. 빌드에 매긴 신뢰도 평가도 매긴 사람 표시만 지워지고 점수는 평균에 그대로 남습니다.</li>
            {!guest && auth.profile?.influencer && (
              <li><strong>인증된 장인이라면:</strong> 링크, 팔로우, 장인 표시, 한정판 칭호가 사라지고, 닉네임은 30일 동안 다른 사람이 쓸 수 없습니다.</li>
            )}
            {guest ? <li>되돌릴 수 없습니다.</li> : <li>카카오·Apple로 연결돼 있었으면 그쪽 연결도 끊습니다(iOS 앱에서는 Apple 확인을 한 번 더 합니다). 되돌릴 수 없습니다.</li>}
          </ul>
          {!open ? (
            <button type="button" className="btn btn-small btn-danger" onClick={() => setOpen(true)}>{guest ? '비회원 기록 지우기' : '탈퇴'}</button>
          ) : (
            <form className="nick-form" onSubmit={submit} onKeyDown={(e) => e.key === 'Escape' && !busy && close()}>
              <label htmlFor="delete-confirm">
                {nickname ? (
                  <>확인을 위해 내 닉네임 <strong>{nickname}</strong>{josaOf(nickname, '을/를')} 그대로 입력해 주세요</>
                ) : (
                  <>확인을 위해 <strong>{word}</strong>를 그대로 입력해 주세요</>
                )}
              </label>
              {/* eslint-disable-next-line jsx-a11y/no-autofocus -- [탈퇴]를 눌러 연 확인 칸 */}
              <input id="delete-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" autoFocus />
              {error && <p className="form-error" role="alert">{error}</p>}
              <div className="note-form-actions">
                <button type="submit" className="btn btn-small btn-danger" disabled={!ready || busy}>
                  {busy ? (guest ? '지우는 중…' : '탈퇴하는 중…') : guest ? '지우기 확정' : '탈퇴 확정'}
                </button>
                <button type="button" className="btn btn-small" onClick={close} disabled={busy}>취소</button>
              </div>
            </form>
          )}
        </>
      )}
    </section>
  );
}
