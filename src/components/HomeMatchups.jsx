import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getPopularMatchups } from '../api/homePopular';
import { getChampionMapWith } from '../api/ddragon';
import { trackEvent } from '../lib/analytics';
import { POPULAR_MATCHUP_COUNT, matchupHref } from '../lib/popularMatchups';
import { HOME_MATCHUPS_TITLE, matchupHeading } from '../lib/seoText';

/**
 * 홈 「많이 찾는 상대법」 (SPEC 6-186): 허브(챔피언 격자) 아래 매치업 링크 최대 8개. 링크 글자 = 「{내 챔} vs {상대} 상대법」, 주소에 ?build= 없음.
 * 원본 HTML(src/prerender/html.js homeMatchupsHtml)과 같은 class·같은 순서. 받는 동안은 같은 줄 수의 빈 줄로 자리만 잡고, 실패·0개면 섹션을 숨긴다.
 */
export default function HomeMatchups() {
  const [state, setState] = useState({ status: 'loading', items: [] });
  useEffect(() => {
    let alive = true;
    getPopularMatchups().then(async (list) => {
      const champs = await getChampionMapWith(list.flatMap((m) => [m.target, m.mine])).catch(() => ({}));
      return list.filter((m) => champs[m.target] && champs[m.mine])
        .map((m) => ({ ...m, label: matchupHeading(champs[m.mine].name, champs[m.target].name) }));
    }).then(
      (items) => alive && setState({ status: items.length ? 'ok' : 'hidden', items }),
      () => alive && setState({ status: 'hidden', items: [] }),
    );
    return () => { alive = false; };
  }, []);

  if (state.status === 'hidden') return null;
  const loading = state.status === 'loading';
  return (
    <section className="section home-matchups" aria-labelledby="home-matchups-title" aria-busy={loading || undefined}>
      <div className="section-head"><h2 className="section-title" id="home-matchups-title">{HOME_MATCHUPS_TITLE}</h2></div>
      <ul className="hub-links">
        {loading
          ? Array.from({ length: POPULAR_MATCHUP_COUNT }, (_, i) => <li key={i} className="hub-hold" aria-hidden="true" />)
          : state.items.map((m, i) => {
            const to = matchupHref(m.target, m.mine);
            return (
              <li key={to}>
                <Link to={to} className="hub-link" onClick={() => trackEvent('cta_click', { cta: 'home_hub_matchup', card_rank: i + 1, destination: to })}>{m.label}</Link>
              </li>
            );
          })}
      </ul>
    </section>
  );
}
