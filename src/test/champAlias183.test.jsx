// SPEC 6-183: 챔피언 줄임말 본문 한 줄 — 화면·원본 HTML이 같은 함수를 쓰고, 제목·설명·검색은 그대로
import { expect, test } from 'vitest';
import { BODY_ALIASES, CHAMP_ALIASES } from '../lib/champAliases';
import { championAliasLine, championSeo, matchupAliasLine, matchupSeo } from '../lib/seoText';
import { championPage, matchupPage } from '../prerender/html';

const C = (id, name) => ({ id, name, title: '소개' });
const gp = C('Gangplank', '갱플랭크');
const mo = C('Mordekaiser', '모데카이저');
const ur = C('Urgot', '우르곳');
const da = C('Darius', '다리우스');
const mp = C('MissFortune', '미스 포츈');
const champs = new Map([gp, mo, ur, da].map((c) => [c.id, c]));
const row = { builds: [{ id: 1, name: '정복자', seq: 1, summary: '요약', level_notes: {}, lane_cautions: '', up_count: 0, down_count: 0, created_at: '2026-11-01', author: null }], matchup_docs: null };

test('문장 예시: 챔피언·상대법(둘 다·한쪽)', () => {
  expect(championAliasLine(gp)).toBe('갱플이라고도 부르는 갱플랭크 상대법을 정리했습니다.');
  expect(championAliasLine(mp)).toBe('미포라고도 부르는 미스 포츈 상대법을 정리했습니다.'); // 받침 없으면 「라고도」
  expect(matchupAliasLine(gp, mo)).toBe('갱플 vs 모데 상대법을 정리했습니다.');
  expect(matchupAliasLine(gp, ur)).toBe('갱플 vs 우르곳 상대법을 정리했습니다.');
  expect(matchupAliasLine(ur, mo)).toBe('우르곳 vs 모데 상대법을 정리했습니다.');
});

test('줄임말이 없으면 아무것도 넣지 않는다', () => {
  expect(championAliasLine(da)).toBe('');
  expect(matchupAliasLine(da, ur)).toBe('');
  expect(championPage(da, { total: 0, items: [] }, champs).body).not.toContain('champ-alias');
  expect(matchupPage(ur, da, row).body).not.toContain('champ-alias');
});

test('원본 HTML 본문에 같은 문장이 들어가고, 제목·설명은 그대로', () => {
  const c = championPage(gp, { total: 0, items: [] }, champs);
  expect(c.body).toContain(`<p class="doc-sub champ-alias">${championAliasLine(gp)}</p>`);
  expect(c.title).toContain(championSeo('갱플랭크', 0).title);
  expect(c.description).toBe(championSeo('갱플랭크', 0).description);
  const m = matchupPage(mo, gp, row); // 갱플랭크로 모데카이저
  expect(m.body).toContain(`<p class="doc-sub champ-alias">${matchupAliasLine(gp, mo)}</p>`);
  expect(m.description).toBe(matchupSeo('갱플랭크', '모데카이저').description);
  for (const t of [c.title, c.description, m.title, m.description]) expect(t).not.toMatch(/갱플(?!랭크)|모데(?!카이저)/);
  expect(matchupPage(mo, gp, null).body).toContain('갱플 vs 모데 상대법');
  expect(matchupPage(mo, gp, null).noindex).toBe(true);
  expect(matchupPage(mo, gp, row).noindex).toBe(false);
});

test('본문 줄임말 목록: 확정한 28개, 트린다미어·하이머 등은 없다, 검색용 목록은 그대로', () => {
  expect(Object.keys(BODY_ALIASES)).toHaveLength(28);
  expect(BODY_ALIASES.Tryndamere).toBeUndefined();
  expect(BODY_ALIASES.Heimerdinger).toBe('하딩');
  expect(BODY_ALIASES.Tristana).toBe('트타나');
  expect(Object.keys(CHAMP_ALIASES).sort()).toEqual(['Ashe', 'AurelionSol', 'Blitzcrank', 'Graves', 'MasterYi', 'MissFortune', 'MonkeyKing', 'Thresh', 'TwistedFate', 'Volibear']);
});
