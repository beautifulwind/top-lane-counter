// 6-168 챔피언 요약본: 첫 방문은 요약본으로 바로 그리고 Data Dragon 확인은 뒤에서. 버전이 달라도·새 챔피언이 있어도·요약본이 없어도 화면이 깨지지 않는다.
// 상대법 화면은 챔피언 목록·item.json이 늦어도 본문이 먼저 뜬다.
import { IDBFactory } from 'fake-indexeddb';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import {
  freshGameData, getChampionMapWith, getChampions, getItems, getLatestVersion, getRunes, getSummonerSpells,
  onChampionsUpdate, resetDdragonForTest, setChampionSnapshotForTest,
} from '../api/ddragon';
import { resetGameStoreForTest } from '../lib/gameStore';
import { fakeFetch } from './fakeDdragon';

const SNAP = '99.1.1'; // 테스트 요약본 버전 = 가짜 Data Dragon의 기본 버전
const NEW = '99.2.1';
const row = (id, name) => [id, name, `${name} 칭호`, []];
const SNAPSHOT = {
  version: SNAP,
  champions: [row('Darius', '다리우스'), row('Quinn', '퀸'), row('Vayne', '베인'), row('Kennen', '케넨'), row('Teemo', '티모'), row('Garen', '가렌')],
};

let server; // { version, hold: { 파일 이름: Promise }, asked }
const base = fakeFetch();
async function serve(url) {
  const u = String(url);
  server.asked.push(u.replace('https://ddragon.leagueoflegends.com/', ''));
  const held = Object.keys(server.hold).find((k) => u.endsWith(k));
  if (held) await server.hold[held];
  if (server.offline) throw new TypeError('Failed to fetch');
  if (u.endsWith('versions.json')) return { ok: true, status: 200, json: async () => [server.version] };
  const res = await base(url);
  // 새 패치에는 요약본에 없는 챔피언(암베사)이 있다
  if (u.includes(NEW) && u.endsWith('champion.json')) {
    const json = await res.json();
    return { ok: true, status: 200, json: async () => ({ data: { ...json.data, Ambessa: { id: 'Ambessa', name: '암베사', title: '암베사 칭호', tags: [], image: { full: 'Ambessa.png' } } } }) };
  }
  return res;
}
/** 파일 하나의 응답을 붙잡아 둔다 — 돌려주는 함수를 부르면 보낸다 */
function hold(file) {
  let release;
  server.hold[file] = new Promise((r) => { release = r; });
  return () => { delete server.hold[file]; release(); };
}
const champAsked = () => server.asked.filter((u) => u.endsWith('champion.json'));

beforeEach(() => {
  server = { version: SNAP, hold: {}, asked: [], offline: false };
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  resetDdragonForTest();
  resetGameStoreForTest();
  setChampionSnapshotForTest(SNAPSHOT);
});
afterEach(() => { cleanup(); resetDdragonForTest(); resetGameStoreForTest(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const start = (path) => render(<MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>);
const names = async () => (await getChampions()).map((c) => c.name);

describe('요약본으로 바로', () => {
  test('Data Dragon이 대답하지 않아도 챔피언 목록을 바로 준다 (아이콘은 요약본 버전 주소)', async () => {
    hold('versions.json');
    const list = await getChampions();
    expect(list.map((c) => c.name)).toEqual(['가렌', '다리우스', '베인', '케넨', '퀸', '티모']);
    expect(list.find((c) => c.id === 'Darius')).toEqual({
      id: 'Darius', name: '다리우스', title: '다리우스 칭호', tags: [], icon: `https://ddragon.leagueoflegends.com/cdn/${SNAP}/img/champion/Darius.png`,
    });
  });

  test('최신 버전이 요약본과 같으면 champion.json을 받지 않는다 (버전만 확인)', async () => {
    await getChampions();
    await freshGameData();
    expect(server.asked).toContain('api/versions.json');
    expect(champAsked()).toEqual([]);
  });

  test('홈: Data Dragon이 멈춰 있어도 챔피언 격자가 요약본으로 뜬다', async () => {
    hold('versions.json');
    start('/');
    expect(await screen.findByRole('link', { name: '다리우스' })).toBeDefined();
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  });

  test('챔피언 화면: Data Dragon에 연결할 수 없어도 요약본으로 뜬다', async () => {
    server.offline = true;
    start('/champion/Darius');
    expect(await screen.findByRole('heading', { level: 1, name: '다리우스 상대법' })).toBeDefined();
    expect(screen.getByText('다리우스 칭호')).toBeDefined();
  });
});

describe('요약본 버전이 최신과 다를 때', () => {
  test('처음엔 요약본 주소, 뒤에서 확인이 끝나면 최신 버전 주소 + 새 챔피언', async () => {
    server.version = NEW;
    const first = await getChampions();
    expect(first.find((c) => c.id === 'Darius').icon).toContain(`/cdn/${SNAP}/`);
    await freshGameData();
    const after = await getChampions();
    expect(after.find((c) => c.id === 'Darius').icon).toContain(`/cdn/${NEW}/`);
    expect(after.map((c) => c.name)).toContain('암베사');
    expect(champAsked()).toEqual([`cdn/${NEW}/data/ko_KR/champion.json`]);
  });

  test('챔피언이 같으면 홈 격자는 바꾸지 않는다 (아이콘을 다시 받지 않게)', async () => {
    // 최신 버전 목록 = 요약본과 같은 챔피언들 (요약본에서 하나를 빼 두고, 최신에는 있는 경우와 반대)
    server.version = NEW;
    setChampionSnapshotForTest({ ...SNAPSHOT, champions: [...SNAPSHOT.champions, row('Ambessa', '암베사')] });
    const stop = hold('champion.json');
    start('/');
    const img = () => screen.getByRole('link', { name: '다리우스' }).querySelector('img').getAttribute('src');
    await screen.findByRole('link', { name: '다리우스' });
    expect(img()).toContain(`/cdn/${SNAP}/`);
    stop();
    await freshGameData();
    expect(champAsked()).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 20));
    expect(img()).toContain(`/cdn/${SNAP}/`); // 보던 격자 그대로
    expect((await getChampions()).find((c) => c.id === 'Darius').icon).toContain(`/cdn/${NEW}/`); // 다음 화면부터 새 주소
  });

  test('뒤에서 받기가 실패하면 요약본 그대로이고, 다음에 다시 받는다', async () => {
    server.version = NEW;
    server.hold = {};
    const stop = hold('champion.json');
    await getChampions();
    await waitFor(() => expect(champAsked()).toHaveLength(1)); // 버전 확인 뒤 champion.json을 받는 중
    server.offline = true;
    stop();
    await freshGameData();
    expect(await names()).not.toContain('암베사');
    server.offline = false;
    expect(Object.keys(await getChampionMapWith(['Ambessa']))).toContain('Ambessa');
  });
});

describe('요약본에 없는 새 챔피언', () => {
  beforeEach(() => { server.version = NEW; });

  test('홈: 확인이 끝나면 격자에 새 챔피언이 더해진다', async () => {
    start('/');
    await screen.findByRole('link', { name: '다리우스' });
    expect(await screen.findByRole('link', { name: '암베사' })).toBeDefined();
    expect(screen.getByRole('link', { name: '다리우스' })).toBeDefined();
  });

  test('새 챔피언 화면: 없는 화면이 아니라 확인을 기다려 그린다', async () => {
    const stop = hold('champion.json');
    start('/champion/Ambessa');
    expect(screen.queryByText(/찾을 수 없/)).toBeNull();
    stop();
    expect(await screen.findByRole('heading', { level: 1, name: '암베사 상대법' })).toBeDefined();
  });

  test('새 챔피언 상대법 주소: 두 챔피언 이름으로 제목이 뜬다', async () => {
    start('/champion/Ambessa/counter/Darius');
    expect(await screen.findByRole('heading', { level: 1, name: /다리우스.*암베사|암베사.*다리우스/ })).toBeDefined();
  });

  test('목록이 바뀌면 알린다', async () => {
    const heard = vi.fn();
    const off = onChampionsUpdate(heard);
    await getChampions();
    await waitFor(() => expect(heard).toHaveBeenCalled());
    off();
  });
});

describe('기기에 남은 것(6-125)과 함께', () => {
  test('기기에 남은 목록이 요약본보다 먼저다 (요약본에만 있는 챔피언은 더한다)', async () => {
    // 첫 실행: 요약본 없이(예전 방식) 최신(NEW)을 받아 기기에 남긴다
    server.version = NEW;
    setChampionSnapshotForTest(null);
    await Promise.all([getChampions(), getItems(), getRunes(), getSummonerSpells()]);
    await vi.waitFor(async () => {
      const { readGameData } = await import('../lib/gameStore');
      expect((await readGameData('champion.json'))?.v).toBe(NEW);
    });
    // 다시 켜기: 요약본(SNAP)이 있어도 기기에 남은 NEW 목록을 쓴다
    resetDdragonForTest();
    resetGameStoreForTest();
    setChampionSnapshotForTest({ ...SNAPSHOT, champions: [...SNAPSHOT.champions, row('Zaahen', '자헨')] });
    server.asked = [];
    server.offline = true;
    const list = await getChampions();
    expect(list.find((c) => c.id === 'Darius').icon).toContain(`/cdn/${NEW}/`);
    expect(list.map((c) => c.name)).toEqual(expect.arrayContaining(['암베사', '자헨']));
    expect(champAsked()).toEqual([]);
  });
});

describe('요약본이 없을 때 (예전처럼)', () => {
  test('Data Dragon을 기다려 목록을 준다', async () => {
    setChampionSnapshotForTest(null);
    const stop = hold('champion.json');
    let done = false;
    const p = getChampions().then((l) => { done = true; return l; });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    stop();
    expect((await p).map((c) => c.name)).toContain('다리우스');
  });

  test('요약본 모양이 이상하면 없는 것으로 본다', async () => {
    setChampionSnapshotForTest({ version: 'x', champions: [] });
    expect(await names()).toContain('다리우스');
    expect(champAsked()).toHaveLength(1);
  });
});

describe('상대법 화면: 늦은 Data Dragon이 본문을 막지 않는다', () => {
  test('champion.json·item.json이 멈춰 있어도 본문(VS·빌드)이 먼저, 아이템 아이콘은 나중에 채운다', async () => {
    server.version = NEW; // 요약본과 버전이 달라 뒤에서 champion.json을 받는다
    const stopChamps = hold('champion.json');
    const stopItems = hold('item.json');
    start('/champion/Darius/counter/Quinn');
    expect(await screen.findByRole('heading', { name: /1\. 빌드/ })).toBeDefined();
    expect(screen.getByText('플레이할 챔피언')).toBeDefined();
    const pending = () => document.querySelectorAll('.build .ico.pending');
    await waitFor(() => expect(pending().length).toBeGreaterThan(0));
    // 자리는 아이콘과 같은 크기 (줄 높이가 바뀌지 않게)
    expect([...pending()].every((el) => el.style.width && el.style.width === el.style.height)).toBe(true);
    stopItems();
    stopChamps();
    await waitFor(() => expect(document.querySelector('.build .ico.pending')).toBeNull());
    expect(screen.getAllByRole('img', { name: '도란의 검' }).length).toBeGreaterThan(0);
  });

  test('게임 데이터를 못 받아도 본문은 그대로, 아이콘은 「게임 데이터에 없음」 표시', async () => {
    const stop = hold('item.json');
    start('/champion/Darius/counter/Quinn');
    expect(await screen.findByRole('heading', { name: /1\. 빌드/ })).toBeDefined();
    server.offline = true;
    stop();
    await waitFor(() => expect(document.querySelector('.build .ico.pending')).toBeNull());
    expect(document.querySelectorAll('.build .ico.missing').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  });
});

describe('앱 파일의 요약본', () => {
  const file = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'data', 'championSnapshot.json'), 'utf8'));
  test('버전과 챔피언 줄 모양 (id·이름·칭호·태그, 그림 파일은 id.png와 다를 때만)', () => {
    expect(file.version).toMatch(/^\d+(\.\d+)+$/);
    expect(file.champions.length).toBeGreaterThan(150);
    for (const r of file.champions) {
      expect(typeof r[0]).toBe('string');
      expect(typeof r[1]).toBe('string');
      expect(typeof r[2]).toBe('string');
      expect(Array.isArray(r[3])).toBe(true);
      expect(r.length === 4 || (r.length === 5 && typeof r[4] === 'string')).toBe(true);
    }
    expect(new Set(file.champions.map((r) => r[0])).size).toBe(file.champions.length);
  });

  test('앱 파일 요약본을 쓰면 첫 목록이 네트워크 없이 바로 나온다', async () => {
    setChampionSnapshotForTest(file);
    server.offline = true;
    const list = await getChampions();
    expect(list).toHaveLength(file.champions.length);
    expect(list.find((c) => c.id === 'Garen').icon).toContain(`/cdn/${file.version}/img/champion/Garen.png`);
    expect(await getLatestVersion().catch(() => null)).toBeNull(); // 오프라인 — 확인은 실패해도 목록은 있다
  });
});
