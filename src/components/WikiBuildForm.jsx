import { classifyError, trackEvent, useTrackOnce } from '../lib/analytics';
import { failParams, validationField } from '../lib/buildFailLog';
import { offerPushNudge } from '../lib/pushNudge';
import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth';
import { WRITE_GATE_ENABLED } from '../lib/features';
import { clearDraft, fitDraft, readDraft, saveDraft } from '../lib/writeDraft';
import { authState } from '../lib/writeGate';
import { isInAppBrowser } from '../lib/inAppBrowser';
import { sameWikiBuild, wikiBuildProblem, wikiBuildToForm } from '../lib/wikiBuild';
import WikiBuildFields from './WikiBuildFields';
import DifficultyField from './Difficulty';
import { cleanDifficulty, sameDifficulty } from '../lib/difficulty';

/**
 * 빌드 한 벌 입력 폼 (새 상대법·새 빌드·빌드 수정 공용). 보내면 바로 공개된다 (승인 없음, 038).
 * initial: 시작 값 (wikiBuild 입력 값 모양) / unchangedFrom: 이 값과 같으면 보내지 않는다 ([빌드 수정])
 * copyFrom: { build, label } — [지금 빌드 내용 가져오기]로 채울 빌드 (새 빌드)
 * onSubmit(value): 실패하면 Error를 던진다 → 폼 아래에 보여 준다. errorExtra(error): 오류 아래에 덧붙일 것 (예: [최신 내용 불러오기])
 * before: 빌드 이름 칸 위에 넣을 것 (챔피언 고르기 등)
 * champion: 플레이할 챔피언 id (스킬 순서 예외 표 — 065)
 * 난이도 별점 (6-104): withDifficulty면 「난이도」 선택 항목을 보인다(새 빌드·새 상대법·내 빌드 수정). 빌드 내용(value)과 따로 다룬다 —
 *   빌드 등록·수정 함수의 인자에는 넣지 않고, 화면이 저장 뒤 set_build_difficulty를 따로 부른다. initialDifficulty = 지금 저장된 값(수정).
 *   onSubmit(value, difficulty, { contentChanged, difficultyChanged })
 *   수정 화면(unchangedFrom)에서 내용은 같고 별점만 바뀐 경우도 보낼 수 있다 (contentChanged = false → 화면이 수정 함수를 부르지 않는다)
 * 6-153 draftScope (새 빌드·새 상대법만): WRITE_GATE_ENABLED가 켜졌을 때 로그인 전에 [등록]을 누르면 내용을 이 기기에 남기고 로그인으로 보낸다.
 *   로그인을 마치고 같은 화면(gaForm + draftScope)에 오면 채워 두고 안내한다. 자동으로 등록하지 않는다. 등록에 성공하면 지운다.
 *   스위치가 꺼져 있으면 아무것도 남기거나 채우지 않는다 (이 화면은 로그인한 사람만 연다).
 */
export default function WikiBuildForm({
  game, initial, author, onSubmit, submitLabel, busyLabel = '등록하는 중…', cancelTo, unchangedFrom = null,
  copyFrom = null, errorExtra = null, before = null, champion = null, withDifficulty = false, initialDifficulty = null, gaForm = 'build', gaChampion,
  draftScope = null,
}) {
  const auth = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const gate = WRITE_GATE_ENABLED && !!draftScope;
  const signedOut = gate && auth.status === 'signedOut';
  // 6-153: 로그인 전에 남긴 같은 화면의 내용 (처음 그릴 때 한 번만 읽는다)
  const [restored, setRestored] = useState(() => (gate && auth.status === 'signedIn' ? readDraft(gaForm, draftScope) : null));
  useTrackOnce('build_start', { form: gaForm, champion: gaChampion, auth_state: authState(auth) }); // 6-136: 작성 화면을 열었다는 사실만 (내용은 안 보냄), 6-153: 로그인 상태
  useTrackOnce('draft_restore', { form: gaForm, result: 'restored' }, !!restored);
  // 남은 값은 빈 양식 모양에 맞춰 채운다 (writeDraft.fitDraft) — 예전 모양으로 남은 값 때문에 화면이 깨지지 않게
  const [value, setValue] = useState(restored ? fitDraft(initial, restored.value) : initial);
  const [difficulty, setDifficulty] = useState(cleanDifficulty(restored ? restored.difficulty : initialDifficulty));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (busy) return;
    const contentChanged = !(unchangedFrom && sameWikiBuild(unchangedFrom, value));
    const difficultyChanged = withDifficulty && !sameDifficulty(initialDifficulty, difficulty);
    // 별점만 바뀐 수정은 빌드 내용을 다시 검사하지 않는다 (내용은 그대로라 수정 함수도 부르지 않는다)
    const problem = (contentChanged ? wikiBuildProblem(value, game, champion) : null)
      ?? (!contentChanged && !difficultyChanged ? '바뀐 내용이 없습니다.' : null);
    if (problem) {
      trackEvent('build_submit_invalid', { form: gaForm, champion: gaChampion, validation_field: validationField(problem) }); // 6-206: 서버까지 안 갔으니 실패(build_submit_fail)와 따로
      setError({ message: problem });
      return;
    }
    if (signedOut) {
      // 6-153: 등록은 로그인한 사람만 (DB도 막는다). 쓴 내용을 남기고 로그인으로 — 돌아오면 이 화면이 채워 둔다
      saveDraft(gaForm, draftScope, { value, difficulty: withDifficulty ? difficulty : null });
      trackEvent('write_login_prompt', { form: gaForm });
      navigate('/login', { state: { steps: 1, from: `${location.pathname}${location.search}`, draft: true } });
      return;
    }
    setBusy(true);
    setError(null);
    const startedAt = Date.now(); // 6-206: build_submit_fail의 elapsed_ms
    try {
      await onSubmit(value, withDifficulty ? difficulty : null, { contentChanged, difficultyChanged });
      if (gate) clearDraft(); // 6-153: 등록했으면 남긴 내용은 지운다
      trackEvent('build_submit', { form: gaForm, champion: gaChampion });
      if (gaForm.startsWith('new_')) offerPushNudge('build'); // 6-151: 새 빌드·새 상대법을 등록한 직후 (수정은 제외)
    } catch (err) {
      trackEvent('build_submit_fail', { form: gaForm, reason: classifyError(err), champion: gaChampion, ...failParams(err, startedAt) }); // 6-136·6-206: 분류·고정 이름만 (오류 문장은 안 보냄)
      setError(err);
      setBusy(false);
    }
  };

  const discard = () => {
    clearDraft();
    setRestored(null);
    setValue(initial);
    setDifficulty(cleanDifficulty(initialDifficulty));
    setError(null);
    trackEvent('draft_restore', { form: gaForm, result: 'discarded' });
  };

  const copy = () => {
    setValue({ ...wikiBuildToForm(copyFrom.build), name: '' });
    setCopied(true);
  };

  return (
    <form className="doc-form wiki-build-form" onSubmit={submit} noValidate>
      {before}
      {restored && (
        <div className="notice draft-restored" role="status">
          <p>로그인 전에 쓰던 내용을 채웠습니다. 확인하고 다시 [{submitLabel}]을 눌러 주세요.</p>
          <button type="button" className="btn btn-small" onClick={discard}>지우고 새로 쓰기</button>
        </div>
      )}
      {copyFrom && (
        <div className="copy-build">
          <button type="button" className="btn" onClick={copy}>지금 빌드 내용 가져오기</button>
          <small className="hint">
            {copied
              ? `${copyFrom.label}의 내용을 채웠습니다. 다른 점만 고쳐 주세요.`
              : `${copyFrom.label}의 룬·아이템·글을 그대로 채웁니다. 비슷한 빌드를 만들 때 편합니다.`}
          </small>
        </div>
      )}
      <WikiBuildFields game={game} value={value} onChange={setValue} author={author} champion={champion} />
      {withDifficulty && <DifficultyField value={difficulty} onChange={setDifficulty} disabled={busy} />}

      {error && (
        <div className="form-error" role="alert">
          <p>{error.message}</p>
          {errorExtra?.(error)}
        </div>
      )}
      <div className="actions">
        <button type="submit" className="btn btn-primary" data-write disabled={busy}>{busy ? busyLabel : signedOut ? `로그인하고 ${submitLabel}` : submitLabel}</button>
        {cancelTo && <Link to={cancelTo} className="btn">취소</Link>}
      </div>
      <p className="hint">등록·수정하면 바로 모두에게 보입니다.</p>
      {signedOut && (
        <p className="hint write-gate-hint" role="note">
          등록할 때 로그인합니다. 쓴 내용은 이 기기에 남겨 두고, 로그인하면 이 화면에서 이어서 등록할 수 있습니다.
          {isInAppBrowser() && ' 앱 안 브라우저에서는 구글 로그인이 안 될 수 있으니 카카오·비회원으로 시작해 주세요.'}
        </p>
      )}
    </form>
  );
}
