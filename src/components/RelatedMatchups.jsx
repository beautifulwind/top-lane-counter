import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getCountersPage } from '../api/content';
import { getChampionMapWith } from '../api/ddragon';
import { matchupHref } from '../lib/popularMatchups';
import { matchupHeading, relatedIds, relatedMore, relatedTitle } from '../lib/seoText';

/**
 * 상대법 화면 맨 아래 (SPEC 6-186): 「{상대}를 이기는 다른 챔피언」 최대 5개(챔피언 화면 첫 쪽 순위순, 지금 챔피언 빼고) + 「{상대} 상대법 더 보기」.
 * 원본 HTML(src/prerender/html.js relatedHtml)과 같은 class·순서. 목록은 따로 받아 본문을 막지 않는다 — 실패·0개면 목록 없이 링크만.
 */
export default function RelatedMatchups({ target, mine }) {
  const [items, setItems] = useState([]);
  useEffect(() => {
    let alive = true;
    setItems([]);
    getCountersPage(target.id).then(async (page) => {
      const champs = await getChampionMapWith((page.items ?? []).map((c) => c.counter_champion)).catch(() => ({}));
      return relatedIds(page.items, mine.id, (id) => !!champs[id]).map((id) => ({ id, label: matchupHeading(champs[id].name, target.name) }));
    }).then((list) => alive && setItems(list), () => {});
    return () => { alive = false; };
  }, [target.id, target.name, mine.id]);

  return (
    <section className="section related-matchups" aria-labelledby={items.length ? 'related-title' : undefined}>
      {items.length > 0 && (
        <>
          <div className="section-head"><h2 className="section-title" id="related-title">{relatedTitle(target.name)}</h2></div>
          <ul className="hub-links">
            {items.map((c) => <li key={c.id}><Link to={matchupHref(target.id, c.id)} className="hub-link">{c.label}</Link></li>)}
          </ul>
        </>
      )}
      <p className="hub-back"><Link to={`/champion/${target.id}`} className="hub-back-link">{relatedMore(target.name)}</Link></p>
    </section>
  );
}
