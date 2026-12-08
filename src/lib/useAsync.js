import { useCallback, useEffect, useRef, useState } from 'react';
import { SCREEN_CACHE_TTL, dropScreenCache, readScreenCache, sameData, writeScreenCache } from './screenCache';

/**
 * 비동기 로더 결과를 { data, error, loading, retry }로 돌려준다.
 * - deps가 바뀐 첫 렌더부터 바로 loading이 된다 (이전 페이지 데이터를 잠깐이라도 보여주지 않음).
 * - retry()로 다시 불러올 수 있다.
 * - options.enabled가 false인 동안은 시작하지 않고 loading 그대로 둔다 (예: 로그인 확인이 끝날 때까지 기다렸다가 한 번만 불러오기).
 *
 * 6-171 화면 데이터 기억 — options.cache = 종류 이름(lib/screenCache SCREEN_CACHE_TTL의 키)을 주면 stale-while-revalidate:
 * - 같은 종류·같은 deps로 받아 둔 값이 보관 시간 안이면 로딩 없이 그 값을 바로 돌려주고, 뒤에서 새로 받는다
 *   (로더는 { background: true }를 받는다 — 화면 첫 그림에만 필요한 미리 받기를 건너뛰라는 뜻).
 * - 새로 받은 값이 같으면 저장된 값(같은 객체)을 그대로 둔다 → data를 보는 효과·자식이 다시 돌지 않는다. 다르면 바꾼다.
 * - 뒤에서 받기가 실패하면 저장된 값을 그대로 둔다(오류 화면으로 바꾸지 않음). 저장된 값이 없을 때만 예전처럼 error.
 * - options.store(data) = 저장할 모양 (예: 한 번만 쓰는 미리 받기 약속을 빼고 저장).
 * - retry()는 이 키의 저장을 지우고 예전처럼 로딩부터 다시 받는다.
 */
export function useAsync(loader, deps, { enabled = true, cache = null, store = null } = {}) {
  const key = JSON.stringify(deps);
  const cacheKey = cache ? `${cache}|${key}` : null;
  const maxAge = cache ? SCREEN_CACHE_TTL[cache] ?? 0 : 0;
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState({ key: null, attempt: -1, data: undefined, error: null });
  const current = enabled && state.key === key && state.attempt === attempt;
  const cached = !current && enabled && cacheKey ? readScreenCache(cacheKey, maxAge) : undefined;

  useEffect(() => {
    if (!enabled) return undefined;
    let alive = true;
    const prev = cacheKey ? readScreenCache(cacheKey, maxAge) : undefined;
    const background = prev !== undefined;
    Promise.resolve()
      .then(() => (cacheKey ? loader({ background }) : loader())) // 저장을 안 쓰는 곳은 예전처럼 인자 없이
      .then(
        (data) => {
          if (!alive) return;
          if (!cacheKey) { setState({ key, attempt, data, error: null }); return; }
          const saved = store ? store(data) : data;
          if (background && sameData(prev, saved)) { // 바뀐 것 없음: 같은 객체 그대로 (다시 그려도 화면은 그대로)
            writeScreenCache(cacheKey, prev);
            setState({ key, attempt, data: prev, error: null });
            return;
          }
          writeScreenCache(cacheKey, saved);
          setState({ key, attempt, data, error: null });
        },
        (error) => {
          if (!alive) return;
          if (background) { setState({ key, attempt, data: prev, error: null }); return; } // 저장된 값을 그대로 보여 준다
          setState({ key, attempt, data: undefined, error: error ?? new Error('알 수 없는 오류') });
        },
      );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt, enabled]);

  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const retry = useCallback(() => {
    if (keyRef.current) dropScreenCache(keyRef.current);
    setAttempt((n) => n + 1);
  }, []);
  return {
    data: current ? state.data : cached,
    error: current ? state.error : null,
    loading: !current && cached === undefined,
    retry,
  };
}
