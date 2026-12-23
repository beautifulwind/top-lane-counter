import { HOME_FAQ, HOME_FAQ_TITLE } from '../lib/seoText';

/** 홈 맨 아래 「자주 묻는 질문」 (SPEC 6-186). 문장은 FAQPage JSON-LD(src/prerender/html.js)와 같다. 원본 HTML도 같은 class·순서 */
export default function HomeFaq() {
  return (
    <section className="section home-faq" aria-labelledby="home-faq-title">
      <div className="section-head"><h2 className="section-title" id="home-faq-title">{HOME_FAQ_TITLE}</h2></div>
      <dl className="faq-list">
        {HOME_FAQ.map(([q, a]) => (
          <div key={q} className="faq-item">
            <dt className="faq-q">{q}</dt>
            <dd className="faq-a">{a}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
