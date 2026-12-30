import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { getChampionMap } from '../../api/ddragon';
import { TRUST_NOT_READY, getUnratedBuilds, rateBuild } from '../../api/ratings';
import { useAuth } from '../../lib/auth';
import { useAsync } from '../../lib/useAsync';
import { patchMinor } from '../../lib/buildContent';
import { buildLabel } from '../../lib/wikiBuild';
import { TRUST_START, cleanTrust, trustMarkLabel } from '../../lib/trust';
import { ErrorBox, Loading } from '../../components/Status';
import RequireOperator from '../../components/RequireOperator';
import SectionHead from '../../components/SectionHead';
import { LayersIcon } from '../../components/Icons';

/** 한 번에 보이는 줄 수 ([더 보기]로 다음 20개) */
export const RATE_PAGE = 20;

/**
 * 운영자 일괄 평가 /admin/rate (090, SPEC 6-198 3장 11번). 운영자 전용(RequireOperator), 검색엔진 제외는 _headers의 /admin/*.
 * 공개 빌드 중 내가 아직 평가하지 않은 것(내 빌드 제외)을 오래된 순으로 20개씩. 챔피언(내 챔피언 쪽) 필터.
 * 줄마다 「내 챔피언 vs 상대 · 빌드 이름 · 선마 · 패치」, 한 줄 결론, [빌드 보기 ↗], 슬라이더 + 숫자 칸 + [저장].
 * 저장은 상대법 화면과 같은 rate_build(운영자도 한 표, 가중치 없음). 저장하면 목록에서 빠지고 다음 줄로 초점이 간다.
 * 090 전 DB(평가 표·함수 없음)면 목록은 보이고 위에 「준비 중」 안내, 저장하면 같은 안내가 나온다.
 */
export default function AdminRate() {
  return (
    <RequireOperator>
      <RatePage />
    </RequireOperator>
  );
}

function RatePage() {
  const { user } = useAuth();
  const { data, error, loading, retry } = useAsync(async () => {
    const [list, champs] = await Promise.all([getUnratedBuilds(user.id), getChampionMap().catch(() => ({}))]);
    return { ...list, champs };
  }, [user.id]);
  const [done, setDone] = useState(() => new Map()); // 이번에 저장한 빌드 id → 점수 (목록에서 뺀다)
  const [champ, setChamp] = useState('');
  const [limit, setLimit] = useState(RATE_PAGE);
  const rowRefs = useRef({});
  const [focusId, setFocusId] = useState(null);
  useEffect(() => {
    if (focusId != null) rowRefs.current[focusId]?.focus();
  }, [focusId]);

  const left = useMemo(() => (data ? data.items.filter((b) => !done.has(b.id)) : []), [data, done]);
  const champions = useMemo(() => [...new Set((data?.items ?? []).map((b) => b.mine))]
    .sort((a, b) => String(data.champs[a]?.name ?? a).localeCompare(String(data.champs[b]?.name ?? b), 'ko')), [data]);
  if (loading) return <Loading />;
  if (error) return <ErrorBox error={error} onRetry={retry} />;
  const name = (id) => data.champs[id]?.name ?? id;
  const filtered = champ ? left.filter((b) => b.mine === champ) : left;
  const shown = filtered.slice(0, limit);
  const last = [...done.entries()].at(-1);

  const saved = (id, score) => {
    const at = shown.findIndex((b) => b.id === id);
    const next = shown[at + 1] ?? shown[at - 1] ?? null;
    setDone((m) => new Map(m).set(id, score));
    setFocusId(next?.id ?? null);
  };

  return (
    <article>
      <nav className="crumbs"><Link to="/admin" className="op-link">← 운영자 페이지</Link></nav>
      <h1 className="doc-title page-title"><LayersIcon size={26} className="title-icon op" /> 빌드 일괄 평가</h1>
      <p className="lead">아직 평가하지 않은 공개 빌드입니다(내 빌드 제외, 오래된 순). 상대법 화면의 평가와 같고, 운영자도 한 표입니다.</p>
      {!data.ready && <p className="notice caution" role="note">{TRUST_NOT_READY} (DB 090 적용 전)</p>}
      {last && <p className="notice" role="status">{`저장됨 ${last[1]} · 이번에 ${done.size}개 평가했습니다.`}</p>}
      <div className="rate-filter">
        <label htmlFor="rate-champ">내 챔피언</label>
        <select id="rate-champ" value={champ} onChange={(e) => { setChamp(e.target.value); setLimit(RATE_PAGE); }}>
          <option value="">전체</option>
          {champions.map((c) => <option key={c} value={c}>{name(c)}</option>)}
        </select>
      </div>
      <section className="section" aria-labelledby="rate-list">
        <SectionHead icon={LayersIcon} id="rate-list" count={filtered.length}>평가할 빌드</SectionHead>
        {filtered.length === 0 && <p className="empty">평가할 빌드가 없습니다.</p>}
        {shown.length > 0 && (
          <ul className="rate-list" aria-label="평가할 빌드">
            {shown.map((b) => (
              <RateRow key={b.id} b={b} name={name} onSaved={saved} rowRef={(el) => { rowRefs.current[b.id] = el; }} />
            ))}
          </ul>
        )}
        {filtered.length > shown.length && (
          <div className="actions center">
            <button type="button" className="btn btn-small" onClick={() => setLimit((n) => n + RATE_PAGE)}>
              더 보기 <span className="muted">({filtered.length - shown.length}개 남음)</span>
            </button>
          </div>
        )}
      </section>
    </article>
  );
}

function RateRow({ b, name, onSaved, rowRef }) {
  const [value, setValue] = useState(TRUST_START);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const title = `${name(b.mine)} vs ${name(b.target)}`;
  const label = buildLabel(b);
  const path = `/champion/${b.target}/counter/${b.mine}?build=${b.id}`;
  const fieldId = `rate-${b.id}`;
  const save = async (e) => {
    e.preventDefault();
    if (busy) return;
    const score = cleanTrust(value) ?? TRUST_START;
    setBusy(true);
    setError(null);
    try {
      await rateBuild(b.id, score);
      onSaved(b.id, score);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <li className="rate-row" aria-label={`${title} · ${label}`}>
      <div className="rate-head">
        <strong ref={rowRef} tabIndex={-1}>{title}</strong>
        <span className="muted">{` · ${label}`}{b.max_skill ? ` · 선마 ${b.max_skill}` : ''}{b.patch ? ` · 패치 ${patchMinor(b.patch)}` : ''}</span>
      </div>
      {b.summary && <p className="rate-summary">{b.summary}</p>}
      <a href={path} target="_blank" rel="noopener" className="op-link">빌드 보기 ↗<span className="sr-only"> (새 창)</span></a>
      <form className="rate-form" onSubmit={save}>
        <label htmlFor={fieldId} className="sr-only">{`${title} ${label} 신뢰도`}</label>
        <input
          id={fieldId} type="range" className="trust-slider" min={0} max={100} step={1} value={value}
          onChange={(e) => setValue(Number(e.target.value))} aria-valuetext={`${value}점, ${trustMarkLabel(value)}`}
        />
        <input
          type="number" className="rate-number" min={0} max={100} step={1} value={value} inputMode="numeric"
          aria-label={`${title} ${label} 신뢰도 숫자`}
          onChange={(e) => setValue(e.target.value === '' ? 0 : Math.min(100, Math.max(0, Math.round(Number(e.target.value) || 0))))}
        />
        <button type="submit" className="btn btn-small btn-op" disabled={busy}>{busy ? '저장 중…' : '저장'}</button>
      </form>
      <small className="hint">{trustMarkLabel(value)}</small>
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
