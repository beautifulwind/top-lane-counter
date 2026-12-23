import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getVsMatchups } from '../api/vsRegulars';
import { withTopBuild } from '../api/content';
import { useAuth } from '../lib/auth';
import { trackEvent } from '../lib/analytics';
import { loadVsChampion, matchupPath, missingPath, opponentsFor, saveVsChampion } from '../lib/vsRegulars';
import ChampionPickDialog from './ChampionPickDialog';
import { ChevronIcon, SwapIcon, SwordsIcon } from './Icons';

export const VS_TITLE = '내 챔피언으로 탑 단골 이기기';
export const VS_GUIDE_EMPTY = '+를 눌러 내 챔피언을 고르면, 바로 상대법으로 이동합니다.';
export const VS_GUIDE_FILLED = '고른 챔피언은 3개 카드에 모두 채워집니다. 왼쪽 초상(교체 아이콘)을 누르면 다시 고를 수 있습니다.';
export const VS_PICK_FIRST = '내 챔피언을 골라 주세요';
export const VS_SEE = '상대법 보러 가기';
export const VS_MISSING = '아직 상대법이 없습니다 · 작성하러 가기';
export const VS_CHECKING = '상대법을 확인하는 중입니다.';

function Portrait({ champ }) {
  return champ?.icon ? <img className="ico home-pop-ico" src={champ.icon} alt="" width={40} height={40} loading="lazy" /> : <span className="ico missing home-pop-ico" />;
}

/** 섹션이 화면에 처음 보일 때 한 번 (IntersectionObserver가 없으면 그려질 때) */
function useSectionView(ref, ready) {
  useEffect(() => {
    if (!ready || !ref.current) return undefined;
    if (typeof IntersectionObserver !== 'function') { trackEvent('popular_section_view'); return undefined; }
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { trackEvent('popular_section_view'); io.disconnect(); }
    }, { threshold: 0.3 });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [ref, ready]);
}

/**
 * 홈 「내 챔피언으로 탑 단골 이기기」 (SPEC 6-177). 카드 3장 = 내 챔피언 vs 탑 단골 상대. 모양은 인기 빌드 카드(6-158)와 같다.
 * 비어 있으면 카드 전체가 고르기 버튼(왼쪽 점선 원 +). 고른 뒤에는 카드 = 링크, 왼쪽 초상 = 따로 있는 「내 챔피언 바꾸기」 버튼
 * (링크 안에 넣지 않고 위에 겹쳐 놓아 눌러도 이동하지 않는다).
 */
export default function HomeVsRegulars({ champions, pending = false }) {
  const navigate = useNavigate();
  const auth = useAuth();
  const [stored, setStored] = useState(loadVsChampion);
  const [picking, setPicking] = useState(null); // { slot } — slot이 null이면 고르기만 하고 이동하지 않는다
  const [found, setFound] = useState({ mine: null, rows: null, failed: false });
  const ref = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);

  const byId = Object.fromEntries((champions ?? []).map((c) => [c.id, c]));
  const mine = byId[stored] ? stored : null;
  const opponents = opponentsFor(mine);
  const ready = (champions?.length ?? 0) > 0;
  useSectionView(ref, ready);

  useEffect(() => {
    if (!mine) return undefined;
    let live = true;
    getVsMatchups(mine, opponentsFor(mine)).then(
      (rows) => live && setFound({ mine, rows, failed: false }),
      () => live && setFound({ mine, rows: null, failed: true }),
    );
    return () => { live = false; };
  }, [mine]);

  // 6-186: 챔피언 목록을 받는 동안은 같은 높이 빈 자리(원본 HTML src/prerender/html.js와 같은 모양) — 홈 첫 화면 CLS. 못 받으면 섹션 없음
  if (!ready) return pending ? <section className="section rg-regulars" aria-hidden="true"><div className="rg-hold" /></section> : null;

  const name = (id) => byId[id]?.name ?? id;
  const current = found.mine === mine ? found : null;
  const matchOf = (target) => {
    const row = current?.rows?.find((r) => r.target_champion === target);
    return row ? withTopBuild(row, auth.blocked) : null;
  };

  const pick = async (id) => {
    const { slot } = picking;
    const before = mine;
    setPicking(null);
    setStored(id);
    saveVsChampion(id);
    const target = slot === null ? null : opponentsFor(id)[slot];
    if (before) {
      if (before !== id) trackEvent('popular_champion_change', { my_champion: id });
      return;
    }
    trackEvent('popular_champion_select', { my_champion: id, enemy_champion: target ?? undefined });
    if (!target) return;
    // 비어 있던 카드의 +에서 골랐다 → 그 카드의 상대법으로. 확인에 실패하면 안내 화면이 다시 확인한다
    const row = await getVsMatchups(id, [target]).then((rows) => rows[0], () => null);
    if (!alive.current) return;
    if (!row) { navigate(missingPath(target, id)); return; }
    trackEvent('popular_matchup_open', { my_champion: id, enemy_champion: target });
    navigate(matchupPath(target, id, withTopBuild(row, auth.blocked).topBuildId));
  };

  return (
    <section className="section rg-regulars" aria-labelledby="rg-title" ref={ref}>
      <div className="section-head rg-head">
        <h2 className="section-title" id="rg-title"><SwordsIcon size={22} className="title-icon" /> {VS_TITLE}</h2>
        <button type="button" className="rg-change" onClick={() => setPicking({ slot: null })}>챔피언 바꾸기</button>
      </div>
      <p className="hint rg-guide">{mine ? VS_GUIDE_FILLED : VS_GUIDE_EMPTY}</p>
      <ul className="home-pop-list rg-list" aria-labelledby="rg-title">
        {opponents.map((target, slot) => {
          const match = mine ? matchOf(target) : null;
          const summary = !mine ? VS_PICK_FIRST
            : match ? match.summary || VS_SEE
              : current?.rows ? VS_MISSING : current?.failed ? VS_SEE : VS_CHECKING;
          const body = (
            <>
              <span className="home-pop-champs" aria-hidden="true">
                {mine ? <Portrait champ={byId[mine]} /> : <span className="home-pop-ico rg-plus">+</span>}
                <Portrait champ={byId[target]} />
              </span>
              <span className="home-pop-text">
                <strong className="home-pop-matchup">{`${mine ? name(mine) : '내 챔피언'} vs ${name(target)}`}</strong>
                <span className="home-pop-summary">{summary}</span>
              </span>
              <ChevronIcon size={18} className="home-pop-go" />
            </>
          );
          return (
            <li key={slot} className="rg-card">
              {mine ? (
                <>
                  <Link
                    className="home-pop-card"
                    to={match ? matchupPath(target, mine, match.topBuildId) : missingPath(target, mine)}
                    onClick={() => match && trackEvent('popular_matchup_open', { my_champion: mine, enemy_champion: target })}
                  >
                    {body}
                  </Link>
                  <button
                    type="button" className="rg-swap" aria-label="내 챔피언 바꾸기"
                    onClick={(e) => { e.preventDefault(); e.stopPropagation(); setPicking({ slot: null }); }}
                  >
                    <span className="rg-swap-badge"><SwapIcon size={11} /></span>
                  </button>
                </>
              ) : (
                <button type="button" className="home-pop-card rg-empty" onClick={() => { trackEvent('popular_plus_click', { enemy_champion: target }); setPicking({ slot }); }}>
                  {body}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {picking && <ChampionPickDialog champions={champions} onPick={pick} onClose={() => setPicking(null)} />}
    </section>
  );
}
