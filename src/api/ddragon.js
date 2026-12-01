// Riot Data Dragon 접근 모듈. 게임 데이터는 DB에 복사하지 않고 여기서 읽는다.
// 6-125: 받은 원본 JSON을 기기에 남긴다(lib/gameStore). 남은 것이 있으면 기다리지 않고 바로 쓰고, 뒤에서 versions.json을 확인해
// 새 패치면 네 파일을 모두 받은 뒤 한 번에 바꾼다. 화면은 다음에 데이터를 부를 때(다른 화면으로 가거나 다시 들어올 때) 새 것을 쓴다.
import { itemKind } from '../lib/itemKinds';
import { hasGameStore, readGameData, writeGameData } from '../lib/gameStore';

const BASE = 'https://ddragon.leagueoflegends.com';
const LANG = 'ko_KR';

const cache = new Map();
function once(key, loader) {
  if (!cache.has(key)) {
    const p = loader().catch((err) => {
      cache.delete(key);
      throw err;
    });
    cache.set(key, p);
  }
  return cache.get(key);
}

const TIMEOUT_MS = 15000;

async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`게임 데이터 요청 실패 (${res.status})`);
    return await res.json();
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('게임 데이터 서버 응답이 너무 늦습니다.');
    if (err instanceof TypeError) throw new Error('게임 데이터 서버에 연결할 수 없습니다. 인터넷 연결을 확인해 주세요.');
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

// ---------------- 버전과 원본 파일 (기기 저장, 6-125) ----------------
const VERSIONS_URL = `${BASE}/api/versions.json`;
const fileUrl = (v, file) => `${BASE}/cdn/${v}/data/${LANG}/${file}`;
export const CHECK_RETRY_MS = 60 * 1000;

// 저장한 것이 깨졌는지 보는 모양 검사
const isVersion = (v) => typeof v === 'string' && /^\d+(\.\d+)+$/.test(v);
const isTable = (d) => {
  const list = d?.data && typeof d.data === 'object' ? Object.values(d.data) : [];
  return list.length > 0 && list.every((e) => typeof e?.name === 'string' && typeof e.image?.full === 'string');
};
const isRunes = (d) => Array.isArray(d) && d.length > 0
  && d.every((p) => typeof p?.icon === 'string' && Array.isArray(p.slots) && p.slots.every((slot) => Array.isArray(slot?.runes)));
const FILES = { 'champion.json': isTable, 'item.json': isTable, 'summoner.json': isTable, 'runesReforged.json': isRunes };

let current = null; // 지금 화면들이 쓰는 버전
let downloaded = new Map(); // 이번에 새 패치로 받은 원본 (기기에 못 남겨도 이번 실행에서는 쓴다)
let needsCheck = false; // 저장된 버전을 쓰는 중이라 최신인지 확인해야 한다
let checking = null;
let checkedAt = 0;

async function fetchVersion() {
  return (await getJson(VERSIONS_URL))[0];
}

async function loadVersion() {
  const saved = hasGameStore() ? await readGameData('version') : undefined;
  if (isVersion(saved)) {
    current = saved;
    needsCheck = true;
    return saved;
  }
  const v = await fetchVersion();
  current = v;
  if (isVersion(v)) writeGameData([['version', v]], { replace: true });
  return v;
}

/** 새 패치면 네 파일을 모두 받아 모양까지 확인한 뒤에만 바꾼다. 하나라도 실패하면 예전 것을 그대로 쓴다 */
async function checkForPatch() {
  checkedAt = Date.now();
  const latest = await fetchVersion();
  if (!isVersion(latest)) throw new Error('버전 목록이 이상합니다.');
  if (latest === current) {
    needsCheck = false;
    return;
  }
  const entries = await Promise.all(Object.entries(FILES).map(async ([file, valid]) => {
    const data = await getJson(fileUrl(latest, file));
    if (!valid(data)) throw new Error(`게임 데이터가 이상합니다. (${file})`);
    return [file, data];
  }));
  current = latest;
  needsCheck = false;
  downloaded = new Map(entries);
  cache.clear(); // 이제부터 부르는 곳은 새 버전
  cache.set('version', Promise.resolve(latest));
  // 예전 버전은 지우고 새 것만 (저장 공간이 늘지 않게)
  await writeGameData([['version', latest], ...entries.map(([file, data]) => [file, { v: latest, data }])], { replace: true });
}

function startCheck() {
  if (!needsCheck || checking || Date.now() - checkedAt < CHECK_RETRY_MS) return;
  checking = checkForPatch().catch(() => {}).finally(() => { checking = null; }); // 오프라인 등: 조용히, 1분 뒤 부를 때 다시
}

export function getLatestVersion() {
  const version = once('version', loadVersion);
  version.then(startCheck, () => {});
  return version;
}

/** 쓰기 화면용: 최신 패치 확인이 끝날 때까지 기다린다 (옛 아이템·패치 번호로 저장하지 않게). 확인에 실패하면 저장된 것으로 */
export async function freshGameData() {
  await getLatestVersion();
  startCheck();
  await checking;
}

/** 파일 하나를 지금 버전으로: 새로 받아 둔 것 → 기기에 남은 것 → 네트워크. build가 실패하면(깨진 데이터) 다음 곳으로 */
async function fromFile(versionPromise, file, build) {
  const v = await versionPromise;
  const valid = FILES[file];
  const ready = v === current ? downloaded.get(file) : undefined;
  if (ready) return build(ready, v);
  const saved = hasGameStore() ? await readGameData(file) : undefined;
  if (saved?.v === v && valid(saved.data)) {
    try {
      return build(saved.data, v);
    } catch {
      /* 깨진 저장 데이터: 아래에서 다시 받는다 */
    }
  }
  const data = await getJson(fileUrl(v, file));
  const result = build(data, v);
  if (valid(data) && v === current) writeGameData([[file, { v, data }]]);
  return result;
}

export function resetDdragonForTest() {
  cache.clear();
  current = null;
  downloaded = new Map();
  needsCheck = false;
  checking = null;
  checkedAt = 0;
}

/** 전체 챔피언 목록 (이름순) */
export function getChampions() {
  return once('champions', () => fromFile(getLatestVersion(), 'champion.json', ({ data }, v) => (
    Object.values(data)
      .map((c) => ({
        id: c.id,
        name: c.name,
        title: c.title,
        tags: c.tags,
        icon: `${BASE}/cdn/${v}/img/champion/${c.image.full}`,
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  )));
}

export async function getChampionMap() {
  const list = await getChampions();
  return Object.fromEntries(list.map((c) => [c.id, c]));
}

/**
 * 아이템 (id → { id, name, icon, gold, shop, kind }). kind: 전설·서사·신발 등 (lib/itemKinds.js)
 * shop: 소환사의 협곡 상점에서 살 수 있는 아이템 (빌드 등록 화면의 고르기 목록). 예전 빌드 표시용으로 나머지도 다 담는다.
 */
export function getItems() {
  return once('items', () => fromFile(getLatestVersion(), 'item.json', ({ data }, v) => {
    const map = {};
    const shopNames = new Set();
    const shopIds = new Set();
    // 같은 이름이 여러 id로 있으면(모드별 사본) 작은 id 하나만 상점 목록에 넣는다
    for (const [id, it] of Object.entries(data).sort((a, b) => Number(a[0]) - Number(b[0]))) {
      const shop = isShopItem(id, it) && !shopNames.has(it.name);
      if (shop) {
        shopNames.add(it.name);
        shopIds.add(id);
      }
      map[id] = { id, name: it.name, icon: `${BASE}/cdn/${v}/img/item/${it.image.full}`, gold: it.gold?.total ?? 0, shop };
    }
    // 종류는 상점 목록을 다 안 뒤에 (서사 = 상점 아이템으로 이어지는 것)
    for (const [id, it] of Object.entries(data)) map[id].kind = itemKind(it, data, shopIds);
    return map;
  }));
}

function isShopItem(id, it) {
  return Number(id) < 10000 && it.maps?.['11'] === true && it.gold?.purchasable === true
    && it.inStore !== false && !it.hideFromAll && !it.requiredChampion && !it.requiredAlly;
}

/** 소환사 주문 (id → { id, name, icon, classic }). classic: 소환사의 협곡에서 쓸 수 있는 주문 */
export function getSummonerSpells() {
  return once('spells', () => fromFile(getLatestVersion(), 'summoner.json', ({ data }, v) => {
    const map = {};
    for (const s of Object.values(data)) {
      map[s.id] = {
        id: s.id, name: s.name, icon: `${BASE}/cdn/${v}/img/spell/${s.image.full}`, classic: (s.modes ?? []).includes('CLASSIC'),
      };
    }
    return map;
  }));
}

// 능력치 파편은 runesReforged.json에 없어서 여기에 정의한다. 줄마다 고를 수 있는 값은 SHARD_ROWS (DB 검사와 같음).
const SHARD_IMG = `${BASE}/cdn/img/perk-images/StatMods`;
export const STAT_SHARDS = {
  5008: { id: 5008, name: '적응형 능력치', icon: `${SHARD_IMG}/StatModsAdaptiveForceIcon.png` },
  5005: { id: 5005, name: '공격 속도', icon: `${SHARD_IMG}/StatModsAttackSpeedIcon.png` },
  5007: { id: 5007, name: '스킬 가속', icon: `${SHARD_IMG}/StatModsCDRScalingIcon.png` },
  5010: { id: 5010, name: '이동 속도', icon: `${SHARD_IMG}/StatModsMovementSpeedIcon.png` },
  5011: { id: 5011, name: '체력', icon: `${SHARD_IMG}/StatModsHealthScalingIcon.png` },
  5001: { id: 5001, name: '성장 체력', icon: `${SHARD_IMG}/StatModsHealthPlusIcon.png` },
  5013: { id: 5013, name: '강인함 및 둔화 저항', icon: `${SHARD_IMG}/StatModsTenacityIcon.png` },
};
export const SHARD_ROWS = [[5008, 5005, 5007], [5008, 5010, 5001], [5011, 5013, 5001]];

/**
 * 룬 경로와 개별 룬을 id로 찾을 수 있게 정리.
 * paths[id] = { id, name, icon, keystones: [룬 id], rows: [[1줄], [2줄], [3줄]] }
 * runes[id] = { id, name, icon, path: 경로 id, row: 0(핵심 룬)~3 }
 */
export function getRunes() {
  return once('runes', () => fromFile(getLatestVersion(), 'runesReforged.json', (paths) => {
    const pathMap = {};
    const runeMap = {};
    for (const p of paths) {
      const slots = p.slots.map((slot) => slot.runes.map((r) => r.id));
      pathMap[p.id] = { id: p.id, name: p.name, icon: `${BASE}/cdn/img/${p.icon}`, keystones: slots[0] ?? [], rows: slots.slice(1) };
      p.slots.forEach((slot, row) => {
        for (const r of slot.runes) {
          runeMap[r.id] = { id: r.id, name: r.name, icon: `${BASE}/cdn/img/${r.icon}`, path: p.id, row };
        }
      });
    }
    return { paths: pathMap, runes: runeMap, shards: STAT_SHARDS };
  }));
}
