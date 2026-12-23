// design-1 A·B: 새 디자인 기준 (바탕 4단, 그림자 없음, 모서리, 높이 48, 입력칸 초점 주황 2px, 줄 목록, 필터 칩, 대비 4.5:1)
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const tokens = readFileSync('src/styles/tokens.css', 'utf8');
const css = readFileSync('src/index.css', 'utf8');
const token = (name) => tokens.match(new RegExp(`--${name}:\\s*([^;]+);`))[1].trim();
const rule = (selector) => {
  const at = css.indexOf(`${selector} {`);
  expect(at, selector).toBeGreaterThanOrEqual(0);
  return css.slice(at, css.indexOf('}', at));
};
const lum = (c) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
    .map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test('바탕 4단: 바탕 #0a0a0a(그대로) / 카드 #141414 / 입력·눌림 #1c1c1c / 보조 버튼 #262626', () => {
  expect(token('bg')).toBe('#0a0a0a');
  expect(token('paper')).toBe('#141414');
  expect(token('field')).toBe('#1c1c1c');
  expect(token('pressed')).toBe('#1c1c1c');
  expect(token('raised')).toBe('#262626');
});

test('보조 글자까지 네 바탕 모두에서 4.5:1 이상, 입력칸 테두리는 3:1 이상', () => {
  for (const bg of ['bg', 'paper', 'field', 'raised']) {
    for (const fg of ['text', 'text-soft', 'muted', 'brand-dark', 'warn']) {
      expect(contrast(token(fg), token(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrast(token('line-strong'), token(bg)), `line-strong on ${bg}`).toBeGreaterThanOrEqual(3);
  }
});

test('카드 그림자 없음, 모서리 카드 12·버튼 10·태그 4, 높이 48', () => {
  expect(token('shadow-card')).toBe('none');
  expect(token('radius')).toBe('12px');
  expect(token('radius-sm')).toBe('10px');
  expect(token('radius-tag')).toBe('4px');
  expect(token('control-h')).toBe('48px');
  expect(rule('.btn')).toContain('min-height: var(--control-h)');
  expect(rule('.topbar')).not.toContain('box-shadow');
  expect(rule('.topbar')).toContain('border-bottom: 1px solid var(--line)');
  expect(rule('.topbar')).toContain('height: calc(56px + env(safe-area-inset-top))');
});

test('글자 입력칸 초점: 주황 2px 테두리', () => {
  expect(css).toMatch(/textarea, select\):focus \{ outline: 2px solid var\(--brand\); outline-offset: -2px; border-color: var\(--brand\); \}/);
  expect(rule('.post-form :is(input:not([type="checkbox"]):not([type="radio"]):not([type="file"]), select)')).toContain('min-height: var(--control-h)');
});

test('게시판 목록은 카드 없이 투명 + 줄 사이 1px 선, 누르면 한 단계 밝게', () => {
  const list = rule('.post-list');
  expect(list).toContain('background: transparent');
  expect(list).not.toMatch(/border-radius|box-shadow/);
  expect(rule('.post-row + .post-row')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.post-link:active')).toContain('background: var(--pressed)');
});

test('매치업: 레벨별 딜교는 줄 + 선, 빌드 탭은 필터 칩, 머리 카드·한 줄 결론은 그라데이션 없이', () => {
  expect(rule('.level')).not.toContain('background');
  expect(rule('.level + .level')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.build-tab')).toContain('border-radius: var(--radius-pill)');
  expect(rule('.build-tab.on')).toContain('background: var(--text); color: var(--bg)');
  expect(rule('.vs-card')).not.toContain('gradient');
  expect(rule('.summary-box')).not.toContain('gradient');
});

test('굵기는 토큰 500/700/900(+제목 글꼴 400)만, 원값 굵기 없음', () => {
  expect(css).not.toMatch(/font-weight:\s*\d/);
  expect([token('fw-medium'), token('fw-bold'), token('fw-black'), token('fw-display')]).toEqual(['500', '700', '900', '400']);
});

test('B2 챔피언 화면: 상대 목록은 투명 줄 + 1px 선, 머리 카드는 카드 단계, 검색·쪽 번호 높이 48·칩 모양', () => {
  const list = rule('.counter-list.cards');
  expect(list).toContain('background: transparent');
  expect(list).toContain('gap: 0');
  expect(rule('.counter-list.cards li + li')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.counter-card')).toContain('background: transparent');
  expect(rule('.counter-row:active')).toContain('background: var(--pressed)');
  expect(rule('.enemy-card')).toContain('background: var(--paper)');
  expect(rule('.enemy-card')).not.toContain('gradient');
  expect(css).toMatch(/\n\.pill-search \{[^}]*height: var\(--control-h\)/);
  expect(rule('.pg-btn')).toMatch(/min-height: var\(--control-h\);[\s\S]*border-radius: var\(--radius-pill\)/);
  expect(rule('.pg-btn.on')).toContain('background: var(--text); color: var(--bg)');
});

test('C 계정 화면: 빌드·장인·내 빌드·로그인 연결 목록은 투명 줄 + 1px 선, 탭·정렬·내 챔피언은 필터 칩, 머리 카드·안내 칸은 주황 없이', () => {
  for (const sel of ['ul.build-cards', '.inf-rows', '.proposal-list', '.identity-list']) {
    expect(rule(sel), sel).toMatch(/gap: 0;[\s\S]*border-top: 1px solid var\(--line\); border-bottom: 1px solid var\(--line\)/);
  }
  expect(rule('ul.build-cards > li.build-card + li.build-card')).toContain('border-top: 1px solid var(--line)');
  expect(rule('ul.build-cards > li.build-card.is-influencer')).toContain('inset 2px 0 0 var(--influencer)');
  expect(css).toMatch(/\nul\.build-cards\.home-pop-list > li\.build-card\.is-influencer \{ box-shadow: none; \}/); // 홈 인기 카드는 왼쪽 띠 없음
  expect(rule('.inf-row + .inf-row')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.identity-row + .identity-row')).toContain('border-top: 1px solid var(--line)');
  for (const sel of ['.following-tabs .btn.on', '.sort-chips .btn.on', '.mc-result.on .mc-result-state']) {
    expect(rule(sel), sel).toContain('background: var(--text); color: var(--bg)');
  }
  expect(rule('.mc-chip.on')).toContain('background: var(--text)');
  expect(rule('.me-hero')).not.toMatch(/gradient|--soft-line/);
  expect(rule('.me-avatar')).not.toMatch(/--brand|glow/);
  expect(rule('.guest-upgrade')).not.toContain('--brand');
  expect(rule('.notice')).toContain('background: var(--field)');
  expect(rule('.notice')).not.toContain('--brand');
  expect(rule('.login-card .guest-start')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.inf-btn-row .btn')).toContain('min-height: var(--control-h)');
});

test('D 작성 화면·/builds·/influencers: 입력칸 48, 고른 칸 흰 테두리, 아이콘 버튼 44, 최신순 칩, 장인 첫 글자는 장인 색', () => {
  expect(rule('.doc-form input, .doc-form textarea, .doc-form select, .review-actions textarea')).toContain('min-height: var(--control-h)');
  expect(rule('.item-search')).toContain('height: var(--control-h)');
  expect(rule('.pick.on')).toContain('border-color: var(--text)');
  expect(rule('.pick.on')).not.toContain('--brand');
  expect(rule('.icon-btn')).toContain('width: var(--tap-min); height: var(--tap-min)');
  expect(rule('.picked-card')).not.toContain('--soft-line');
  expect(rule('.sort-chip.on')).toContain('background: var(--text); color: var(--bg)');
  expect(rule('.inf-row-initial')).toContain('color: var(--influencer)');
  expect(rule('.inf-row-avatar')).toContain('background: var(--influencer-soft)');
});

test('E 알림·운영자·약관·404·☰ 메뉴: 목록은 줄 + 1px 선, 주황은 지금 화면·탭·섹션 제목에서 빠짐, 링크 버튼 44', () => {
  expect(rule('.noti-list')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.noti-list')).not.toContain('border-radius');
  expect(rule('.noti-row + .noti-row')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.noti-row.new .noti-main')).toContain('background: var(--paper)');
  expect(rule('.noti-row.new .noti-main')).not.toContain('--brand');
  expect(rule('.revision-list > .revision + .revision')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.revision.current')).not.toContain('--brand');
  expect(css).toMatch(/\n\.order-list \{ gap: 0; border-top: 1px solid var\(--line\);/);
  expect(rule('.order-row')).toContain('border: 0');
  expect(rule('.inquiry-row + .inquiry-row')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.legal section')).toContain('border-top: 1px solid var(--line)');
  expect(rule('.legal section')).toContain('background: transparent');
  expect(rule('.legal h2')).toContain('color: var(--text)');
  expect(rule('.legal-version')).not.toContain('--soft');
  expect(rule('.menu-item.on')).toContain('background: var(--raised)');
  expect(rule('.menu-item.on')).not.toContain('--brand');
  expect(rule('.admin-tab.on')).toContain('border-bottom-color: var(--text)');
  expect(rule('.todo-card.has')).not.toContain('--brand');
  expect(rule('.status .doc-title')).toContain('color: var(--text)');
  expect(rule('.link-btn')).toContain('min-height: var(--tap-min)');
});
