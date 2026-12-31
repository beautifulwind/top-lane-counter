import { useEffect, useMemo, useRef, useState } from 'react';
import { rankChampions, tokenize } from '../lib/championSearch';
import SearchField from './SearchField';
import { XIcon } from './Icons';

/**
 * 챔피언 하나 고르기 창 (SPEC 6-177). 찾기 규칙은 홈 검색과 같다 (tokenize + rankChampions: 이름·초성·영문·별명).
 * Esc·바깥 누르기·[X]로 닫힌다. role=dialog + aria-modal이라 앱 뒤로가기도 먼저 닫는다. 닫히면 초점은 연 버튼으로.
 */
export default function ChampionPickDialog({ champions, onPick, onClose, title = '내 챔피언 고르기' }) {
  const [query, setQuery] = useState('');
  const panel = useRef(null);
  const input = useRef(null);
  const tokens = useMemo(() => tokenize(query), [query]);
  const list = useMemo(() => (tokens.length === 0 ? champions : rankChampions(tokens, champions)), [tokens, champions]);

  useEffect(() => {
    const back = document.activeElement;
    input.current?.focus();
    return () => back?.focus?.();
  }, []);

  const onKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault(); // 검색칸의 Esc가 글자만 지우지 않게
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Enter' && e.target === input.current) {
      e.preventDefault();
      if (tokens.length > 0 && list[0]) onPick(list[0].id);
      return;
    }
    if (e.key !== 'Tab') return;
    const items = [...panel.current.querySelectorAll('button, input')];
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  return (
    // eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-static-element-interactions
    <div className="dialog-backdrop pick-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={panel} className="dialog-panel pick-panel" role="dialog" aria-modal="true" aria-labelledby="pick-title" onKeyDown={onKeyDown}>
        <div className="pick-head">
          <h2 id="pick-title" className="dialog-title">{title}</h2>
          <button type="button" className="icon-btn" aria-label={`${title} 닫기`} onClick={onClose}><XIcon /></button>
        </div>
        <SearchField value={query} onChange={setQuery} inputRef={input} label={title === '내 챔피언 고르기' ? '내 챔피언 검색' : '챔피언 검색'} placeholder="챔피언 검색 (예: 퀸, ㄱㄹ)" />
        {list.length === 0 ? (
          <p className="status">‘{query}’에 맞는 챔피언이 없습니다.</p>
        ) : (
          <ul className="champ-grid pick-grid" aria-label="챔피언 목록">
            {list.map((c) => (
              <li key={c.id}>
                <button type="button" className="champ-cell" onClick={() => onPick(c.id)}>
                  <img src={c.icon} alt="" loading="lazy" width="56" height="56" />
                  <span>{c.name}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
