// 6-125 Data Dragon 기기 저장: 다시 켜면 바로, 새 패치면 교체(예전 것 삭제), 저장 실패·깨진 데이터·오프라인에도 화면은 그대로
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../App';
import {
  CHECK_RETRY_MS, freshGameData, getChampions, getItems, getLatestVersion, getRunes, getSummonerSpells, resetDdragonForTest,
} from '../api/ddragon';
import { getBuildGame } from '../api/builds';
import { STORE_TIMEOUT_MS, readGameData, resetGameStoreForTest, writeGameData } from '../lib/gameStore';
import { fakeFetch } from './fakeDdragon';

const OLD = '99.1.1';
const NEW = '99.2.1';
let server; // { version, offline, missing, asked }

const base = fakeFetch();
const serve = async (url) => {
  const u = String(url);
  server.asked.push(u.replace('https://ddragon.leagueoflegends.com/', ''));
  if (server.offline) throw new TypeError('Failed to fetch');
  if (u.endsWith('versions.json')) return { ok: true, status: 200, json: async () => [server.version] };
  if (server.missing && u.includes(server.missing)) return { ok: false, status: 404, json: async () => ({}) };
  const res = await base(url);
  // 새 패치에는 챔피언이 하나 늘었다
  if (u.includes(NEW) && u.endsWith('champion.json')) {
    const json = await res.json();
    return { ok: true, status: 200, json: async () => ({ data: { ...json.data, Ambessa: { id: 'Ambessa', name: '암베사', title: 't', tags: [], image: { full: 'Ambessa.png' } } } }) };
  }
  return res;
};

/** 앱을 껐다 켠 것처럼: 메모리는 비우고 기기 저장은 그대로 */
const relaunch = () => { resetDdragonForTest(); resetGameStoreForTest(); server.asked = []; };
const names = async () => (await getChampions()).map((c) => c.name);
const loadAll = () => Promise.all([getChampions(), getItems(), getRunes(), getSummonerSpells()]);
const stored = async (key) => (await readGameData(key));
/** 네 파일까지 기기에 남을 때까지 */
const saved = (v) => vi.waitFor(async () => {
  expect(await stored('version')).toBe(v);
  for (const f of ['champion.json', 'item.json', 'summoner.json', 'runesReforged.json']) expect((await stored(f))?.v).toBe(v);
});

beforeEach(() => {
  server = { version: OLD, offline: false, missing: null, asked: [] };
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.spyOn(globalThis, 'fetch').mockImplementation(serve);
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  relaunch();
});
afterEach(() => { cleanup(); resetDdragonForTest(); resetGameStoreForTest(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const firstLaunch = async () => { await loadAll(); await saved(OLD); relaunch(); };

describe('저장하고 다시 쓰기', () => {
  test('처음에는 받아서 저장하고, 다시 켜면 파일을 받지 않고 버전만 확인한다', async () => {
    await firstLaunch();
    const [champs, items] = await loadAll();
    expect(champs.map((c) => c.name)).toContain('다리우스');
    expect(items['1055'].icon).toContain(`/cdn/${OLD}/`);
    await freshGameData();
    expect(server.asked).toEqual(['api/versions.json']);
  });

  test('서버가 대답하지 않아도 저장된 것으로 바로 준다', async () => {
    await firstLaunch();
    globalThis.fetch.mockImplementation(() => new Promise(() => {}));
    expect(await names()).toContain('다리우스');
    expect(await getLatestVersion()).toBe(OLD);
  });

  test('오프라인: 저장된 데이터로 뜨고 오류가 없다', async () => {
    await firstLaunch();
    server.offline = true;
    const [champs, items, runes, spells] = await loadAll();
    expect(champs.length).toBeGreaterThan(0);
    expect(Object.keys(items).length).toBeGreaterThan(0);
    expect(Object.keys(runes.runes).length).toBeGreaterThan(0);
    expect(spells.SummonerFlash).toBeDefined();
    await freshGameData(); // 확인 실패는 조용히
  });

  test('오프라인: 홈 화면에 챔피언 격자가 뜬다', async () => {
    await firstLaunch();
    server.offline = true;
    render(<MemoryRouter><AppRoutes /></MemoryRouter>);
    expect(await screen.findByRole('link', { name: '다리우스' })).toBeDefined();
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  });
});

describe('새 패치', () => {
  test('먼저 예전 것을 보여 주고, 뒤에서 받아 바꾸며 예전 버전은 남기지 않는다', async () => {
    await firstLaunch();
    server.version = NEW;
    expect(await names()).not.toContain('암베사'); // 기다리지 않고 저장된 것
    await freshGameData();
    expect(await getLatestVersion()).toBe(NEW);
    expect(await names()).toContain('암베사');
    expect((await getItems())['1055'].icon).toContain(`/cdn/${NEW}/`);
    await saved(NEW);
    for (const f of ['champion.json', 'item.json']) expect(JSON.stringify(await stored(f))).not.toContain(OLD);
    relaunch();
    server.offline = true;
    expect(await names()).toContain('암베사'); // 다시 켜도 새 것
  });

  test('파일 하나라도 못 받으면 예전 것을 그대로 두고, 1분 뒤 다시 받는다', async () => {
    await firstLaunch();
    vi.useFakeTimers({ toFake: ['Date'] });
    server.version = NEW;
    server.missing = 'item.json';
    await freshGameData();
    expect(await getLatestVersion()).toBe(OLD);
    expect(await names()).not.toContain('암베사');
    expect(await stored('version')).toBe(OLD);
    expect((await stored('champion.json')).v).toBe(OLD);

    server.missing = null;
    server.asked = [];
    await freshGameData();
    expect(server.asked).toEqual([]); // 1분 안에는 다시 묻지 않는다
    vi.setSystemTime(Date.now() + CHECK_RETRY_MS + 1);
    await freshGameData();
    expect(await getLatestVersion()).toBe(NEW);
    expect(await names()).toContain('암베사');
  });

  test('빌드 쓰기 화면의 게임 데이터는 확인을 기다려 새 패치로 준다', async () => {
    await firstLaunch();
    server.version = NEW;
    const game = await getBuildGame();
    expect(game.latest).toBe(NEW);
    expect(game.items['1055'].icon).toContain(`/cdn/${NEW}/`);
  });
});

describe('저장을 못 쓰는 환경 — 예전처럼 네트워크로', () => {
  test.each([
    ['저장소가 없음', undefined],
    ['열기가 막힘', { open: () => { throw new DOMException('blocked', 'SecurityError'); } }],
  ])('%s', async (_, indexedDB) => {
    vi.stubGlobal('indexedDB', indexedDB);
    expect(await names()).toContain('다리우스');
    expect(Object.keys(await getItems()).length).toBeGreaterThan(0);
    await freshGameData();
    expect(server.asked.filter((u) => u.endsWith('champion.json'))).toHaveLength(1);
  });

  test('열기가 끝나지 않으면 잠깐만 기다리고, 그 뒤로는 기다리지 않는다', async () => {
    vi.useFakeTimers();
    const open = vi.fn(() => ({}));
    vi.stubGlobal('indexedDB', { open });
    const got = names();
    await vi.advanceTimersByTimeAsync(STORE_TIMEOUT_MS + 10);
    expect(await got).toContain('다리우스');
    expect(Object.keys(await getItems()).length).toBeGreaterThan(0);
    expect(open).toHaveBeenCalledTimes(1);
  });

  test('용량 부족: 처음 받을 때도, 패치 교체 때도 화면은 새 데이터를 쓴다', async () => {
    await firstLaunch();
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError'); });
    server.version = NEW;
    await names();
    await freshGameData();
    expect(await names()).toContain('암베사');
    expect(await writeGameData([['x', 1]])).toBe(false);
    expect(await stored('version')).toBe(OLD); // 교체가 통째로 취소돼 예전 것이 남는다
  });
});

describe('깨진 저장 데이터 — 조용히 다시 받는다', () => {
  test.each([
    ['파일 모양이 다름', 'champion.json', { v: OLD, data: { data: { X: null } } }],
    ['글자만 남음', 'champion.json', '{{{'],
    ['빈 표', 'champion.json', { v: OLD, data: { data: {} } }],
    ['버전 값이 이상함', 'version', { nope: true }],
  ])('%s', async (_, key, value) => {
    await firstLaunch();
    expect(await writeGameData([[key, value]])).toBe(true);
    relaunch();
    expect(await names()).toContain('다리우스');
  });

  test('모양은 맞지만 만들다 실패하는 아이템 데이터도 다시 받는다', async () => {
    await firstLaunch();
    await writeGameData([['item.json', { v: OLD, data: { data: { 1: { name: 'a', image: { full: 'a.png' }, from: 5 } } } }]]);
    relaunch();
    expect((await getItems())['1055']).toBeDefined();
  });
});
