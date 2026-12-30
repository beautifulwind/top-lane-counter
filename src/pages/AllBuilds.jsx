import { useEffect, useMemo, useRef, useState } from 'react';
import { TrackView } from '../lib/analytics';
import { Link, useSearchParams } from 'react-router-dom';
import { BUILDS_SEO, seoProps } from '../lib/seo';
import { getAllBuildsPage } from '../api/allBuilds';
import { getChampionMap, getChampionMapWith } from '../api/ddragon';
import { isBlocked, useAuth } from '../lib/auth';
import { useAsync } from '../lib/useAsync';
import { ErrorBox, Loading } from '../components/Status';
import BuildRow from '../components/BuildRow';
import Pagination, { usePaging } from '../components/Pagination';
import { LayersIcon } from '../components/Icons';

/** 정렬 칩 (6-97 → 090 → 091): 추천순(기본 — 장인 빌드 먼저 → 각 묶음 안은 정렬 점수 높은 순 → 평가 없는 빌드는 뒤 → 최신) / 최신순(?sort=recent). 잘못된 값은 추천순 */
/** 제목 아래 소개 (6-148) */
export const BUILDS_INTRO = '챔피언별 상대법에 회원과 장인이 올린 빌드를 모았습니다. 직접 써 본 빌드가 있으면 공유해 주세요.';

const SORTS = [{ key: 'recommended', label: '추천순' }, { key: 'recent', label: '최신순' }]; // key 'recommended' = 서버 함수(085·090·091)의 값 이름 그대로

/**
 * 전체 빌드 목록 /builds (SPEC 6-81) — 첫 화면 "지금까지 N개의 빌드" 배지를 누르면 온다. 누구나(비로그인·닉네임 없음도) 본다.
 * 정렬: 추천순(091 — 장인 빌드 먼저, 각 묶음 안은 서버 정렬 점수, 평가 없는 빌드는 뒤). 최신순 칩은 장인을 앞세우지 않는다. 20개씩 쪽 번호(이전 · 1 2 3 … · 다음, 6-87) — 쪽은 주소(?page=2)에 남겨
 * 상대법에 갔다가 뒤로 와도 그대로. 내가 차단한 사람의 빌드는 숨기고(061) 몇 개 숨겼는지 알려 준다.
 * 6-97: 「추천순」(090 동안 「신뢰도순」)·「최신순」 칩 — 선택은 주소 ?sort=recent에 남고(추천순은 주소에 없음), 칩을 바꾸면 1쪽으로. 장인 빌드 카드에는 장인 닉네임·프로필 사진.
 * 줄 = 왼쪽 강조선 카드(장인 빌드 주황·일반 회색): 챔피언 아이콘 2개 + "내 챔피언 vs 상대" + 빌드 이름(장인 빌드 뱃지) + 선마 + 신뢰도(평가 없으면 「-」), 누르면 그 상대법의 그 빌드로.
 * 제목 아래 안내 문장은 없었다(6-87) → 6-148에서 짧은 소개 한 줄과 [빌드 쓰기]를 더했다. 스크린리더용 이름은 목록의 aria-label.
 * 6-154: 정렬·차단 숨김·쪽 나누기를 서버(085 all_builds_page)가 하고 화면은 그 쪽 20개만 받는다(getAllBuildsPage, 1분 재사용).
 *        085 전 DB면 예전처럼 전부 받아 화면에서 나눈다(같은 모양). 새 쪽을 받는 동안은 보던 쪽을 그대로 두고(aria-busy) 받으면 바꾼다.
 *        서버가 너무 큰 쪽을 마지막 쪽으로 맞추면 주소의 ?page=도 그 쪽으로 고친다. 로그인 확인이 끝난 뒤에 한 번 묻는다(누구로 묻는지가 결과를 바꿈).
 */
export default function AllBuilds() {
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const sort = params.get('sort') === 'recent' ? 'recent' : 'recommended';
  const rawPage = params.get('page');
  const userId = auth.user?.id ?? null;
  const blockKey = useMemo(() => [...(auth.blocked ?? [])].sort().join(','), [auth.blocked]);
  const champs = useAsync(() => getChampionMap().catch(() => ({})), [], { cache: 'championMap' });
  const list = useAsync(
    () => getAllBuildsPage({ sort, page: rawPage, userId, blockKey, hide: (id) => isBlocked(auth, id) }),
    [sort, rawPage, userId, blockKey],
    { enabled: auth.status !== 'loading', cache: 'allBuilds' }, // 6-171: 키에 사용자·차단 목록 포함
  );
  const last = useRef(null);
  if (list.data) last.current = list.data;
  const shownData = list.data ?? (list.loading ? last.current : null); // 새 쪽을 받는 동안은 보던 쪽 그대로
  const busy = list.loading && !!shownData;
  const pickSort = (key) => {
    const next = new URLSearchParams(params);
    next.delete('page'); // 칩을 바꾸면 1쪽으로
    if (key === 'recent') next.set('sort', 'recent');
    else next.delete('sort');
    setParams(next, { replace: true });
  };
  const visibleCount = shownData ? shownData.total - shownData.hidden : 0;
  const pg = usePaging(visibleCount, undefined, { busy });

  // 서버가 쪽을 맞췄으면(너무 큰 쪽 → 마지막 쪽, 이상한 값 → 1쪽) 주소도 그 쪽으로
  const fixedPage = list.data ? (list.data.page > 1 ? String(list.data.page) : null) : undefined;
  useEffect(() => {
    if (fixedPage === undefined || rawPage === fixedPage) return;
    const next = new URLSearchParams(params);
    if (fixedPage) next.set('page', fixedPage);
    else next.delete('page');
    setParams(next, { replace: true });
  }, [fixedPage, rawPage]); // eslint-disable-line react-hooks/exhaustive-deps

  // 6-168: 챔피언 지도는 요약본으로 바로. 이 쪽에 요약본에 없는 챔피언(새 챔피언)이 있으면 Data Dragon 확인 뒤 채운다 (그동안은 id 그대로)
  const [checked, setChecked] = useState(null);
  const known = checked ?? champs.data ?? {};
  const unknown = !shownData || champs.loading ? '' : [...new Set(shownData.items.flatMap((b) => [b.mine, b.target]))].filter((id) => id && !known[id]).sort().join(',');
  useEffect(() => {
    if (!unknown) return undefined;
    let alive = true;
    getChampionMapWith(unknown.split(',')).then((m) => alive && setChecked(m), () => {});
    return () => { alive = false; };
  }, [unknown]);

  if (list.error) return <ErrorBox error={list.error} onRetry={list.retry} />;
  if (!shownData || champs.loading) return <Loading />; // 예전처럼 챔피언 이름·아이콘이 준비된 뒤 한 번에 그린다 (지도는 실패해도 빈 값)

  const data = { ...shownData, champs: known };
  const hidden = data.hidden;
  const shown = data.items;

  return (
    <article>
      <h1 className="doc-title page-title" {...seoProps(BUILDS_SEO)}><LayersIcon size={26} className="title-icon" /> 전체 빌드</h1>
      {/* 6-148: 짧은 소개 + [빌드 쓰기] (상대법을 고르는 화면으로 — 이미 있는 상대법이면 그곳에 새 빌드를 더하도록 안내한다) */}
      <div className="builds-intro">
        <p className="lead">{BUILDS_INTRO}</p>
        <Link to="/matchup/new" className="btn btn-primary btn-small" data-write data-ga-click="cta_click" data-ga-cta="builds_write">빌드 쓰기</Link>
      </div>
      <div className="sort-chips" role="group" aria-label="정렬">
        {SORTS.map((o) => (
          <button
            key={o.key} type="button" className={sort === o.key ? 'btn btn-small on' : 'btn btn-small'}
            aria-pressed={sort === o.key} onClick={() => pickSort(o.key)} data-ga-click="filter_change" data-ga-filter={o.key}
          >{o.label}</button>
        ))}
      </div>
      {hidden > 0 && <p className="hint" role="note">{`차단한 사용자의 빌드 ${hidden}개는 숨겼습니다.`}</p>}

      {visibleCount === 0 ? (
        <p className="empty"><TrackView name="empty_result_view" params={{ kind: 'builds' }} />{data.total === 0 ? '아직 공개된 빌드가 없습니다.' : '보여 줄 빌드가 없습니다.'}</p>
      ) : (
        <ul className="build-cards all-builds" ref={pg.listRef} aria-busy={busy || undefined} aria-label={`공개된 빌드 ${data.total.toLocaleString('ko-KR')}개`}>
          {shown.map((b) => <BuildRow key={b.id} b={b} champs={data.champs} />)}
        </ul>
      )}

      <Pagination {...pg} />
    </article>
  );
}
