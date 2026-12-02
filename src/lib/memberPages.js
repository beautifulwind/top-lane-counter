import { useEffect, useSyncExternalStore } from 'react';
import { getMemberPagesOpen } from '../api/links';

/**
 * 일반 회원 닉네임 링크 (SPEC 6-132): 그 회원의 개인 페이지(/u/:id)가 지금 열려 있는지 — 084 member_pages_open이 알려 준다.
 * - 닉네임마다 따로 부르지 않는다. 화면에 닉네임이 그려질 때 useMemberPageOpen(id)가 id를 모아 두고, 같은 순간(짧은 틈)에 모인 것을
 *   한 번에 묻는다. 100개를 넘으면 100개씩 나눠 부른다(DB 제한).
 * - 물어본 id(열림·닫힘)는 메모리에 기억해서 화면을 옮겨도 다시 묻지 않는다. 로그인 사용자가 바뀌면(로그아웃 포함) 비운다.
 * - 조회가 실패하면 아무것도 기억하지 않는다(링크만 안 걸리고, 오류는 띄우지 않으며, 다음에 그 닉네임이 그려질 때 다시 묻는다).
 * - 장인 닉네임에는 쓰지 않는다(장인은 예전 방식 그대로 /u/:id 링크 — 부르는 쪽이 id를 넘기지 않는다).
 */
export const MEMBER_PAGES_CHUNK = 100;
const DELAY_MS = 25; // 같은 화면에서 그려지는 닉네임을 모으는 틈

let known = new Map(); // id(소문자) → 열림 여부
let queued = new Set();
let asking = new Set();
let timer = null;
let generation = 0; // 비우기 전에 보낸 요청의 늦은 답을 버리려고
const listeners = new Set();
const notify = () => listeners.forEach((fn) => fn());
const key = (id) => String(id ?? '').toLowerCase();

async function flush() {
  timer = null;
  const ids = [...queued].filter((id) => !known.has(id) && !asking.has(id));
  queued = new Set();
  if (ids.length === 0) return;
  const gen = generation;
  ids.forEach((id) => asking.add(id));
  for (let i = 0; i < ids.length; i += MEMBER_PAGES_CHUNK) {
    const chunk = ids.slice(i, i + MEMBER_PAGES_CHUNK);
    getMemberPagesOpen(chunk)
      .then((open) => {
        if (gen !== generation) return;
        const set = new Set(open.map(key));
        chunk.forEach((id) => { asking.delete(id); known.set(id, set.has(id)); });
        notify();
      })
      .catch(() => {
        if (gen !== generation) return;
        chunk.forEach((id) => asking.delete(id)); // 기억하지 않음 — 링크만 안 걸린다
      });
  }
}

function want(id) {
  if (known.has(id) || asking.has(id) || queued.has(id)) return;
  queued.add(id);
  if (!timer) timer = setTimeout(flush, DELAY_MS);
}

/** 기억을 비운다 (로그인 사용자가 바뀔 때·로그아웃·테스트) */
export function clearMemberPages() {
  generation += 1;
  known = new Map();
  queued = new Set();
  asking = new Set();
  if (timer) { clearTimeout(timer); timer = null; }
  notify();
}

const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const getGeneration = () => generation;

/** 이 회원의 개인 페이지가 열려 있다고 알려졌나 (id가 비었으면 false·묻지 않음). 모르는 동안·조회 실패는 false */
export function useMemberPageOpen(id) {
  const k = id ? key(id) : null;
  const open = useSyncExternalStore(subscribe, () => (k ? known.get(k) === true : false), () => false);
  const gen = useSyncExternalStore(subscribe, getGeneration, () => 0); // 기억을 비우면 화면에 떠 있는 닉네임도 다시 묻는다
  useEffect(() => {
    if (k) want(k);
  }, [k, gen]);
  return open;
}
