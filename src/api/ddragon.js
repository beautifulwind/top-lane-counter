// Riot Data Dragon 접근 모듈. 게임 데이터는 DB에 복사하지 않고 여기서 읽는다.
// 6-125: 받은 원본 JSON을 기기에 남긴다(lib/gameStore). 남은 것이 있으면 기다리지 않고 바로 쓰고, 뒤에서 versions.json을 확인해
// 새 패치면 네 파일을 모두 받은 뒤 한 번에 바꾼다. 화면은 다음에 데이터를 부를 때(다른 화면으로 가거나 다시 들어올 때) 새 것을 쓴다.
// 6-168: 챔피언 목록은 앱 파일에 넣은 요약본(src/data/championSnapshot.json, npm run champions)으로 처음부터 바로 만든다.
//   기기에 남은 것(6-125)이 있으면 그것이 먼저, 없으면(첫 방문) 요약본으로 바로 주고 Data Dragon 확인은 뒤에서 한다.
//   뒤에서 받은 최신 목록은 요약본과 합쳐 바꾸고 알린다(onChampionsUpdate) — 요약본에 없는 새 챔피언은 이때 들어온다.
import { itemKind } from '../lib/itemKinds';
import { hasGameStore, readGameData, writeGameData } from '../lib/gameStore';
import CHAMPION_SNAPSHOT from '../data/championSnapshot.json';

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
  announce(); // 6-168: 새 패치 챔피언 목록 (새 챔피언이 있으면 홈 격자가 더한다)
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
  // 6-168: 요약본만 쓰는 중이면 Data Dragon 목록까지 (쓰기 화면이 새 챔피언을 고를 수 있게)
  if (isSnapshot(snapshot) && !settled) await getChampions().then(() => (settled ? null : refreshChampions())).catch(() => {});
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
  refreshing = null;
  settled = false;
  listeners.clear();
  generation += 1;
}

// ---------------- 챔피언 목록 (6-168 요약본) ----------------

let snapshot = CHAMPION_SNAPSHOT; // { version, champions: [[id, 이름, 칭호, 태그, 그림 파일(id.png와 다를 때만)]] }
let refreshing = null; // 뒤에서 Data Dragon 목록을 받는 중
let settled = false; // 지금 목록이 Data Dragon으로 확인된 것인가 (요약본만 쓰는 중이면 false)
const listeners = new Set();
let generation = 0; // 테스트 초기화(resetDdragonForTest) 전에 시작한 받기 결과는 버린다

/** 테스트용: 요약본 바꾸기 (null = 요약본이 없는 빌드 — 예전처럼 Data Dragon을 기다린다) */
export function setChampionSnapshotForTest(next) {
  snapshot = next;
}

const isSnapshot = (s) => !!s && isVersion(s.version) && Array.isArray(s.champions) && s.champions.length > 0;
const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
const champIcon = (v, file) => `${BASE}/cdn/${v}/img/champion/${file}`;

function buildChampions({ data }, v) {
  return Object.values(data)
    .map((c) => ({ id: c.id, name: c.name, title: c.title, tags: c.tags, icon: champIcon(v, c.image.full) }))
    .sort(byName);
}

/** 요약본 목록 — 아이콘 주소는 요약본을 만든 버전으로 (그 버전 주소는 Data Dragon에 계속 남아 있다) */
function snapshotChampions() {
  return snapshot.champions
    .map(([id, name, title, tags, file]) => ({ id, name, title, tags, icon: champIcon(snapshot.version, file ?? `${id}.png`) }))
    .sort(byName);
}

/** Data Dragon 목록 + 거기에 없는 요약본 챔피언 (같은 챔피언은 Data Dragon 것) */
function withSnapshot(list) {
  if (!isSnapshot(snapshot)) return list;
  const ids = new Set(list.map((c) => c.id));
  const extra = snapshotChampions().filter((c) => !ids.has(c.id));
  return extra.length ? [...list, ...extra].sort(byName) : list;
}

/** 이번에 받아 둔 것 → 기기에 남은 것. 네트워크는 쓰지 않는다 (없거나 깨졌으면 undefined) */
async function localChampions(v) {
  const ready = v === current ? downloaded.get('champion.json') : undefined;
  const saved = ready ? { v, data: ready } : (hasGameStore() ? await readGameData('champion.json') : undefined);
  if (saved?.v !== v || !FILES['champion.json'](saved.data)) return undefined;
  try {
    return buildChampions(saved.data, v);
  } catch {
    return undefined;
  }
}

/** 목록이 바뀌었다고 알린다 (뒤에서 받은 최신 목록, 새 패치) */
function announce() {
  listeners.forEach((fn) => { try { fn(); } catch { /* 화면 쪽 오류는 무시 */ } });
}

/** 챔피언 목록이 바뀌면 부른다 (그때 getChampions()가 새 목록을 준다). 돌려주는 함수 = 그만 듣기 */
export function onChampionsUpdate(fn) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** 뒤에서 최신 버전을 확인하고, 요약본과 다르면 그 버전 champion.json을 받아 합친다. 실패하면 요약본 그대로(다음에 다시) */
function refreshChampions() {
  const gen = generation;
  refreshing ??= (async () => {
    const v = await getLatestVersion();
    const list = v === snapshot.version
      ? snapshotChampions() // 요약본이 곧 그 버전 목록 — 받을 것이 없다
      : withSnapshot(await fromFile(Promise.resolve(v), 'champion.json', buildChampions));
    return list;
  })().then(
    (list) => {
      if (gen !== generation) return list;
      cache.set('champions', Promise.resolve(list));
      settled = true;
      announce();
      return list;
    },
    (err) => {
      refreshing = null;
      throw err;
    },
  );
  return refreshing;
}

async function loadChampions() {
  if (!isSnapshot(snapshot)) {
    // 요약본이 없으면 예전처럼 Data Dragon(또는 기기에 남은 것)을 기다린다
    const list = await fromFile(getLatestVersion(), 'champion.json', buildChampions);
    settled = true;
    return list;
  }
  // 기기에 남은 것(6-125)이 먼저: 그 버전 목록 + 요약본에만 있는 챔피언. 새 패치 확인은 getLatestVersion이 뒤에서
  const saved = hasGameStore() ? await readGameData('version') : undefined;
  if (isVersion(saved)) {
    const v = await getLatestVersion();
    const local = await localChampions(v);
    if (local) {
      settled = true;
      return withSnapshot(local);
    }
  }
  // 첫 방문(또는 남은 목록이 없음): 요약본으로 바로, 확인은 뒤에서
  refreshChampions().catch(() => {});
  return snapshotChampions();
}

/** 전체 챔피언 목록 (이름순). 6-168: 첫 방문은 요약본으로 바로 준다 */
export function getChampions() {
  return once('champions', loadChampions);
}

const toMap = (list) => Object.fromEntries(list.map((c) => [c.id, c]));

export async function getChampionMap() {
  return toMap(await getChampions());
}

/**
 * ids가 모두 들어 있는 챔피언 지도. 요약본에 없는 id가 있으면(새 챔피언) Data Dragon 확인이 끝날 때까지 기다린다.
 * 확인이 실패하거나 끝나도 없으면 있는 것만 준다 (화면이 예전처럼 처리 — 없는 챔피언 = 없는 화면·빠진 줄)
 */
export async function getChampionMapWith(ids = []) {
  let map = await getChampionMap();
  const missing = () => ids.some((id) => id && !map[id]);
  if (!missing() || settled || !isSnapshot(snapshot)) return map;
  try {
    map = toMap(await refreshChampions());
  } catch {
    /* 확인 실패: 요약본으로 */
  }
  return map;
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
