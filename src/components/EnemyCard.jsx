import { CrosshairIcon } from './Icons';

/**
 * 상대 챔피언 머리 카드 (새 디자인 design-1 B2): 카드 단계 바탕 + 1px 선, 조준 아이콘 + 빨간 작은 제목, 빨간 테두리 초상화.
 * 제목(h1 등)은 children으로. class 이름은 검색용 원본 HTML(src/prerender/html.js)과 같아야 한다.
 */
export default function EnemyCard({ champ, label = '상대 챔피언', children }) {
  return (
    <header className="enemy-card">
      <p className="enemy-label"><CrosshairIcon size={16} /> {label}</p>
      <div className="enemy-body">
        <img src={champ.icon} alt="" width="64" height="64" className="enemy-portrait" />
        <div className="enemy-text">{children}</div>
      </div>
    </header>
  );
}
