// 전체 빌드 목록 (SPEC 6-81, /builds — 첫 화면 "지금까지 N개의 빌드" 배지를 누르면).
// 공개 빌드만, 배지 개수와 같은 조건(publicBuilds). 줄마다 가벼운 칸만 받는다 — 홈 검색 목록(6-61)과 같은 방식으로 1000줄씩 이어 받는다.
// 비로그인·닉네임 없는 사람도 읽을 수 있다 (RLS가 공개 빌드만 돌려준다, DB 변경 없음).
// 6-154: 화면은 getAllBuildsPage로 서버가 나눠 준 한 쪽(20개)만 받는다(085 all_builds_page). 085 전 DB(PGRST202)면 아래 getAllPublicBuilds
//        (예전 방식 - 전부 받아 화면에서 정렬·차단 숨김·쪽 나누기)로 돌아간다. 둘 다 1분 동안 같은 결과를 다시 쓰고(쪽을 오가도 다시 묻지 않음),
//        빌드 등록·수정·숨김(api/builds.js)·상대법 승인·숨김(api/proposals.js) 직후에는 지운다(invalidateAllBuilds). 받은 total로 배지 숫자를 맞춘다.
import { db } from './supabase';
import { publicBuilds, setPublicBuildCount } from './buildCount';
import { compareAllBuilds, compareRecentBuilds } from '../lib/wikiBuild';
import { cleanDifficulty } from '../lib/difficulty';
import { cleanTrust } from '../lib/trust';
import { withTrust } from './ratings';

export const PAGE_SIZE = 1000;
const COLS_BASE = 'id, name, seq, max_skill, up_count, created_at, author_id, difficulty'; // difficulty: 071 난이도 별점 (6-104)
const TRUST_COLS = ', trust_score, trust_rank'; // 090 신뢰도 (없는 DB면 withTrust가 빼고 다시 묻는다)
const COLS = (trust) => `${COLS_BASE}${trust ? TRUST_COLS : ''}, author:profiles!builds_author_id_fkey(influencer, nickname, photo_path)`;
const COLS_NO_PHOTO = (trust) => `${COLS_BASE}${trust ? TRUST_COLS : ''}, author:profiles!builds_author_id_fkey(influencer, nickname)`; // 062(프로필 사진) 실행 전 DB

/** [{ id, name, seq, max_skill, up, trust, trust_rank, difficulty, created_at, author_id, author: { influencer, nickname, photo_path } | null, target, mine }] — 정렬까지 끝난 것 */
export async function getAllPublicBuilds() {
  const rows = [];
  let cols = COLS;
  const page = (from) => withTrust((trust) => publicBuilds(cols(trust), 'target_champion, counter_champion, status')
    .order('id', { ascending: true }).range(from, from + PAGE_SIZE - 1));
  for (let from = 0; ; from += PAGE_SIZE) {
    let { data, error } = await page(from);
    if (error && cols === COLS && from === 0) {
      cols = COLS_NO_PHOTO;
      ({ data, error } = await page(from));
    }
    if (error) throw new Error(`빌드 목록을 불러오지 못했습니다. (${error.message})`);
    rows.push(...data);
    if (data.length < PAGE_SIZE) break;
  }
  const list = rows
    .filter((b) => b.counter?.status === 'approved')
    .map((b) => {
      const a = Array.isArray(b.author) ? b.author[0] : b.author;
      return {
        id: b.id, name: b.name ?? null, seq: b.seq ?? null, max_skill: b.max_skill ?? null, up: b.up_count ?? 0,
        trust: cleanTrust(b.trust_score), trust_rank: b.trust_rank ?? null, difficulty: cleanDifficulty(b.difficulty),
        created_at: b.created_at, author_id: b.author_id ?? null, author: a ? { influencer: a.influencer ?? null, nickname: a.nickname ?? null, photo_path: a.photo_path ?? null } : null,
        target: b.counter.target_champion, mine: b.counter.counter_champion,
      };
    })
    .sort(compareAllBuilds); // 기본(추천순 = 장인 먼저 + 신뢰도순, 091). 「최신순」 칩은 화면에서 다시 나열한다 (칩을 바꿔도 다시 받지 않음)
  setPublicBuildCount(list.length); // 배지 = 목록 개수 (차단으로 숨긴 것도 포함한 전체)
  return list;
}

/** 6-154: 한 쪽 개수 - 화면 쪽 번호(components/Pagination BUILD_PAGE_SIZE)와 같아야 한다(검사로 확인). api가 화면 모듈을 불러오지 않게 따로 적는다 */
export const ALL_BUILDS_PAGE_SIZE = 20;

/** 6-154: 전체 빌드 목록 한 쪽을 다시 쓰는 시간 (남의 평가로 점수가 바뀌어도 길어야 1분 늦게 보인다) */
export const ALL_BUILDS_CACHE_MS = 60 * 1000;

let pageCache = new Map(); // key → { at, promise }
let fullList = null; // 예전 방식: { at, promise } (공개 빌드 전부 - 정렬·쪽과 상관없이 하나)

/** 빌드 등록·수정·숨김, 상대법 승인·숨김 직후에 부른다 → 다음에 /builds를 열면 새로 받는다 */
export function invalidateAllBuilds() {
  pageCache = new Map();
  fullList = null;
}

const fresh = (e) => e && Date.now() - e.at < ALL_BUILDS_CACHE_MS;
const sortKey = (sort) => (sort === 'recent' ? 'recent' : 'recommended'); // 'recommended' = 추천순 (091: 장인 먼저 + 신뢰도순, 함수 값 이름 그대로)
const pageNo = (page) => {
  const n = Number.parseInt(page ?? '', 10);
  return Number.isFinite(n) && n >= 1 ? n : 1;
};

/** 085 함수가 없는 DB (PostgREST: 함수를 찾지 못함) */
const isMissingFn = (error) => error?.code === 'PGRST202' || /could not find the function/i.test(error?.message ?? '');

/** 서버 한 줄 → 화면 줄 (BuildRow가 쓰는 칸). author는 장인일 때만 오고, author_id는 오지 않는다(차단 숨김은 서버가 한다) */
const fromServer = (b) => {
  const a = b.author && typeof b.author === 'object' ? b.author : null;
  return {
    id: b.id, name: b.name ?? null, seq: b.seq ?? null, max_skill: b.max_skill ?? null, up: Number(b.up ?? 0) || 0,
    trust: cleanTrust(b.trust), // 090: 화면 점수 (090 전 DB면 칸이 없어 null → 「-」)
    difficulty: cleanDifficulty(b.difficulty), created_at: b.created_at, author_id: null,
    author: a ? { influencer: a.influencer ?? null, nickname: a.nickname ?? null, photo_path: a.photo_path ?? null } : null,
    target: b.target, mine: b.mine,
  };
};

/** 예전 방식으로 같은 모양 만들기: 전부(1분 재사용) → 정렬 → 차단 숨김 → 쪽 */
async function pageFromFullList(sort, page, hide) {
  if (!fresh(fullList)) {
    const entry = { at: Date.now(), promise: null };
    entry.promise = getAllPublicBuilds().catch((e) => {
      if (fullList === entry) fullList = null;
      throw e;
    });
    fullList = entry;
  }
  const all = await fullList.promise;
  setPublicBuildCount(all.length);
  const sorted = sort === 'recent' ? [...all].sort(compareRecentBuilds) : all;
  const visible = sorted.filter((b) => !hide(b.author_id));
  const size = ALL_BUILDS_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(visible.length / size));
  const pg = Math.min(page, pages);
  return {
    total: all.length, hidden: all.length - visible.length, page: pg, pages, size,
    items: visible.slice((pg - 1) * size, pg * size), source: 'list',
  };
}

let rpcMissing = false; // 이번 실행에서 085 함수가 없다고 확인함 → 다시 묻지 않고 예전 방식 (새로 고치면 다시 확인)

/**
 * /builds 한 쪽 (6-154): { total, hidden, page, pages, size, items, source: 'page' | 'list' }
 * - total = 공개 빌드 전체(차단한 사람 것 포함, 배지와 같은 수), hidden = 그중 내가 차단한 사람 것, page = 서버가 맞춘 쪽(너무 크면 마지막 쪽)
 * - 085 함수로 그 쪽 20개만 받는다. 함수가 없으면(PGRST202) 예전 방식(getAllPublicBuilds)으로 같은 모양을 만든다.
 * - userId·blockKey(차단 목록)·정렬·쪽마다 1분 동안 같은 결과를 다시 쓴다. 실패는 기억하지 않는다.
 * hide(authorId): 예전 방식에서 화면이 숨길 작성자 (isBlocked). 서버 방식은 서버가 auth.uid()로 숨긴다.
 */
export function getAllBuildsPage({ sort, page, userId = null, blockKey = '', hide = () => false } = {}) {
  const s = sortKey(sort);
  const p = pageNo(page);
  const base = `${userId ?? ''}|${blockKey}|${s}`;
  const key = `${base}|${p}`;
  const hit = pageCache.get(key);
  if (fresh(hit)) return hit.promise;
  const entry = { at: Date.now(), promise: null };
  entry.promise = (async () => {
    if (!rpcMissing) {
      const { data, error } = await db().rpc('all_builds_page', { p_sort: s, p_page: p, p_size: ALL_BUILDS_PAGE_SIZE });
      if (!error) {
        if (!data || !Array.isArray(data.items) || !Number.isFinite(Number(data.total))) throw new Error('빌드 목록 응답이 이상합니다.');
        const out = {
          total: Number(data.total), hidden: Number(data.hidden) || 0, page: Number(data.page) || 1,
          pages: Math.max(1, Number(data.pages) || 1), size: Number(data.size) || ALL_BUILDS_PAGE_SIZE,
          items: data.items.map(fromServer), source: 'page',
        };
        setPublicBuildCount(out.total); // 배지 = 목록 개수 (차단으로 숨긴 것도 포함한 전체)
        return out;
      }
      if (!isMissingFn(error)) throw new Error(`빌드 목록을 불러오지 못했습니다. (${error.message})`);
      rpcMissing = true;
    }
    return pageFromFullList(s, p, hide);
  })();
  entry.promise.then((out) => {
    // 너무 큰 쪽을 마지막 쪽으로 맞췄으면, 주소를 고친 뒤 다시 묻지 않게 그 쪽 이름으로도 넣어 둔다
    if (out.page !== p && pageCache.get(key) === entry) pageCache.set(`${base}|${out.page}`, entry);
  }, () => {
    if (pageCache.get(key) === entry) pageCache.delete(key);
  });
  pageCache.set(key, entry);
  return entry.promise;
}

/** 검사용: 캐시와 「함수 없음」 기억을 지운다 */
export function resetAllBuildsForTest() {
  invalidateAllBuilds();
  rpcMissing = false;
}
