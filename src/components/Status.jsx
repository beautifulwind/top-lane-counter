import { classifyError, useTrackOnce } from '../lib/analytics';
import { prerenderedFor } from '../lib/prerendered';

export function Loading() {
  return (
    <p className="status" role="status">
      불러오는 중…
    </p>
  );
}

/** 화면 전체가 첫 데이터를 기다릴 때: 원본 HTML에 본문이 있던 화면이면 그것을 그대로(6-181), 아니면 「불러오는 중…」 */
export function PageLoading() {
  const html = prerenderedFor(window.location.pathname);
  if (html === null) return <Loading />;
  return <div aria-busy="true" dangerouslySetInnerHTML={{ __html: html }} />; // 우리 서버(src/prerender)가 이스케이프해 만든 HTML
}

export function ErrorBox({ error, onRetry }) {
  useTrackOnce('api_error', { error_kind: classifyError(error) }); // 6-136: 분류만, 메시지 글은 안 보냄
  return (
    <div className="status status-error" role="alert">
      <p>데이터를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
      {error && <small>{String(error.message ?? error)}</small>}
      <div className="actions center">
        <button type="button" className="btn" onClick={onRetry ?? (() => window.location.reload())}>
          다시 시도
        </button>
      </div>
    </div>
  );
}

/** 아직 기능이 연결되지 않은 버튼 (로그인·제안은 이후 단계) */
export function PendingButton({ children }) {
  return (
    <button
      type="button"
      className="btn"
      onClick={() => alert('준비 중인 기능입니다. (로그인·제안 기능은 다음 단계에서 연결됩니다)')}
    >
      {children}
    </button>
  );
}
