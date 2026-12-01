// Data Dragon 게임 데이터를 기기에 남기는 곳 (IndexedDB, SPEC 6-125). 공개 게임 데이터만 담는다 (개인정보 없음).
// 어떤 실패도 밖으로 던지지 않는다: 읽기는 undefined, 쓰기는 false → 부르는 쪽은 네트워크로 받는 예전 방식 그대로 간다.
// (저장소가 없음·막힘·사생활 보호 모드·용량 부족·열기가 끝나지 않는 브라우저 문제까지)

const DB_NAME = 'tsb-ddragon';
const STORE = 'files';
export const STORE_TIMEOUT_MS = 1500;

let opening = null;
let disabled = false; // 열기가 시간 안에 안 끝났으면 이번 실행에서는 더 기다리지 않는다

const within = (promise, ms) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { timedOut: true })), ms);
  promise.then(
    (v) => { clearTimeout(timer); resolve(v); },
    (e) => { clearTimeout(timer); reject(e); },
  );
});

function open() {
  opening ??= new Promise((resolve, reject) => {
    const req = globalThis.indexedDB.open(DB_NAME, 1); // 저장소가 없으면 여기서 던진다
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      const db = req.result;
      // 연결이 끊기면(iOS가 뒤에서 닫기 등) 다음에 다시 연다
      db.onclose = () => { opening = null; };
      db.onversionchange = () => { db.close(); opening = null; };
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
  return opening;
}

async function transact(mode, work) {
  if (disabled) throw new Error('disabled');
  let db;
  try {
    db = await within(open(), STORE_TIMEOUT_MS);
  } catch (e) {
    if (e.timedOut) disabled = true;
    opening = null;
    throw e;
  }
  try {
    return await within(new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error); // 용량 부족은 여기로 온다
      let req;
      try {
        req = work(tx.objectStore(STORE));
      } catch (e) {
        tx.abort(); // 앞서 건 clear()만 반영되지 않게 통째로 취소
        reject(e);
        return;
      }
      tx.oncomplete = () => resolve(req?.result);
    }), STORE_TIMEOUT_MS * 2);
  } catch (e) {
    opening = null;
    throw e;
  }
}

/** 쓸 수 있는 저장소가 있나. 없으면 부르는 쪽은 저장소를 기다리지 않고 바로 네트워크로 */
export const hasGameStore = () => {
  try {
    return !disabled && !!globalThis.indexedDB;
  } catch {
    return false; // 저장소를 막은 브라우저는 읽기만 해도 던진다
  }
};

export async function readGameData(key) {
  try {
    return await transact('readonly', (store) => store.get(key));
  } catch {
    return undefined;
  }
}

/** entries = [[키, 값], …]. replace = 먼저 전부 지운다 (한 번에 — 중간에 실패하면 예전 것이 그대로 남는다) */
export async function writeGameData(entries, { replace = false } = {}) {
  try {
    await transact('readwrite', (store) => {
      if (replace) store.clear();
      for (const [key, value] of entries) store.put(value, key);
    });
    return true;
  } catch {
    return false;
  }
}

export function resetGameStoreForTest() {
  opening?.then((db) => db.close(), () => {});
  opening = null;
  disabled = false;
}
