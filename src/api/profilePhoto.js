// 장인 프로필 사진 (062, SPEC 6-71). 비공개 버킷 profile-photos — 장인의 "지금 사진"만 서명된 주소(1시간)로 본다.
// 경로 = 사용자id/임의이름.webp(또는 .jpg). 올릴 때마다 새 이름이라 바꾸면 주소가 바뀌어 옛 사진이 캐시로 보이지 않는다.
// 올리기는 Storage 규칙이, 정하기·지우기·신고·운영자 삭제는 DB 함수가 검사한다 (장인 본인만·내 폴더·하루 횟수 / 운영자만).
// 바꾸거나 지우면 옛 파일은 화면이 바로 지우고(본인 폴더·지금 사진이 아닌 것만 가능), 놓친 파일은 매일 media-cleanup이 지운다.
// 064: 장인 인증을 신청한 회원도 같은 버킷에 "신청 사진"을 올린다(심사 중에는 본인·운영자만 봄, 승인되면 장인 사진).
// 6-172(088): 장인 사진은 160px 썸네일을 같은 폴더에 함께 둔다 — 「이름.webp」의 썸네일 = 「이름_thumb.webp」(.jpg면 .jpg).
//   볼 수 있는 사람은 원본과 같다(DB 088: 원본이 지금 장인 사진일 때만 누구나). 신청 사진은 썸네일을 만들지 않는다.
//   작은 표시(24~56px)만 썸네일을 쓰고, 썸네일이 없거나(088 전·일괄 생성 전·승인된 신청 사진) 못 불러오면 원본을 쓴다.
import { db } from './supabase';
import { prepareSquare, prepareThumb } from '../lib/imageCompress';

export const PHOTO_BUCKET = 'profile-photos';
const SIGN_SECONDS = 60 * 60;

/** 신고 이유 (DB report_profile_photo와 같은 키) */
export const PHOTO_REPORT_REASONS = {
  obscene: '음란·잔혹한 사진',
  hate: '혐오·욕설',
  impersonation: '다른 사람 사진·사칭',
  spam: '광고·홍보',
  other: '기타',
};

function friendly(error, fallback) {
  const msg = error?.message ?? '';
  if (/[가-힣]/.test(msg)) return new Error(msg);
  if (/permission denied/i.test(msg)) return new Error('권한이 없습니다. (로그인이 필요하거나 운영자만 할 수 있는 작업입니다)');
  if (/could not find the function|PGRST202|42883/i.test(`${msg} ${error?.code ?? ''}`)) return new Error('프로필 사진 기능을 준비하고 있습니다. 잠시 뒤 다시 시도해 주세요.');
  return new Error(`${fallback} (${msg})`);
}

async function rpc(name, args, fallback) {
  const { data, error } = await db().rpc(name, args);
  if (error) throw friendly(error, fallback);
  return data;
}

const newName = () =>
  (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);

/** 지금 올릴 수 없는 이유 (올릴 수 있으면 null) */
export async function photoUploadProblem() {
  const { data, error } = await db().rpc('profile_photo_upload_problem');
  if (error) return null; // 못 물어보면 올릴 때 Storage 규칙이 막는다
  return data ?? null;
}

const THUMB_RE = /_thumb\.(webp|jpg)$/;
/** 원본 경로 → 썸네일 경로 (사용자id/이름.webp → 사용자id/이름_thumb.webp). 규칙에 안 맞으면 null */
export const thumbPathOf = (path) =>
  (typeof path === 'string' && /\.(webp|jpg)$/.test(path) && !THUMB_RE.test(path) ? path.replace(/\.(webp|jpg)$/, '_thumb.$1') : null);
export const isThumbPath = (path) => typeof path === 'string' && THUMB_RE.test(path);

/** 줄인 사진 하나 올리기 → 경로 (path를 주면 그 경로로) */
async function upload(userId, { blob, mime, ext }, path = `${userId}/${newName()}.${ext}`) {
  const { error } = await db().storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: mime, upsert: false, cacheControl: '3600' });
  if (error) {
    if (/row-level security|unauthorized|403/i.test(error.message ?? '')) {
      throw new Error((await photoUploadProblem()) ?? '사진을 올릴 수 없습니다. 로그인 상태를 확인해 주세요.');
    }
    throw new Error(`사진을 올리지 못했습니다. (${error.message})`);
  }
  return path;
}

/** 내 폴더의 파일 지우기 (지금 사진이 아닌 것만 지워진다). 실패해도 매일 정리가 지우므로 오류를 내지 않는다 */
async function removeFile(path) {
  if (!path) return;
  forgetProfilePhotoUrl(path);
  try {
    await db().storage.from(PHOTO_BUCKET).remove([path]);
  } catch {
    /* 매일 정리(media-cleanup)가 지운다 */
  }
}

/** 장인 사진과 그 썸네일 지우기 (썸네일은 없어도 그냥 지나간다) */
async function removeWithThumb(path) {
  if (!path) return;
  await removeFile(path);
  const thumb = thumbPathOf(path);
  if (thumb) await removeFile(thumb);
}

/** 썸네일 올리기 (6-172). 실패해도 사진 바꾸기는 성공 — 화면은 원본을 쓰고, 일괄 스크립트가 나중에 채울 수 있다 */
async function uploadThumb(userId, path, prepared) {
  const thumbPath = thumbPathOf(path);
  if (!thumbPath) return null;
  try {
    const thumb = await prepareThumb(prepared);
    if (!thumb) return null;
    await upload(userId, thumb, thumbPath);
    return thumbPath;
  } catch {
    return null;
  }
}

/**
 * 사진 바꾸기 (처음 올리기 포함): 고른 파일 → 가운데 정사각형 512px → 올리기 → 내 사진으로 정하기 → 썸네일 160px 올리기 → 옛 사진·옛 썸네일 지우기.
 * 돌려주는 값: 새 경로. 정하기가 실패하면 방금 올린 파일도 지운다.
 * 썸네일은 정하기가 성공한 뒤에 올린다(파일 수 검사는 원본이 먼저 받는다). 썸네일이 실패해도 사진은 바뀐다
 */
export async function changeProfilePhoto(userId, file, oldPath = null) {
  const prepared = await prepareSquare(file);
  const path = await upload(userId, prepared);
  try {
    await rpc('set_profile_photo', { p_path: path }, '프로필 사진을 바꾸지 못했습니다.');
  } catch (e) {
    await removeFile(path);
    throw e;
  }
  await uploadThumb(userId, path, prepared);
  if (oldPath && oldPath !== path) await removeWithThumb(oldPath);
  return path;
}

/** 내 사진 지우기 (사진 없이 예전처럼 보인다). 썸네일도 지운다 */
export async function deleteMyProfilePhoto(oldPath) {
  await rpc('clear_profile_photo', {}, '프로필 사진을 지우지 못했습니다.');
  await removeWithThumb(oldPath);
}

// ---- 장인 인증 신청 사진 (064, SPEC 6-76) — 같은 버킷·같은 경로 모양. 심사 중에는 본인·운영자만 보고, 승인되면 장인 사진이 된다 ----
// 신청 사진은 썸네일을 만들지 않는다 (6-172). 승인되면 원본으로 보이고, 일괄 스크립트가 썸네일을 채울 수 있다.

/**
 * 줄여 둔 사진(prepareSquare 결과) 올리기 → 내 심사 중 신청에 붙이기 → 옛 신청 사진 지우기. 돌려주는 값: 새 경로.
 * 붙이기가 실패하면 방금 올린 파일도 지운다. 신청서는 신청이 접수된 뒤 이걸 부른다(그 전에는 올릴 권한이 없다)
 */
export async function uploadApplicationPhoto(userId, prepared, oldPath = null) {
  const path = await upload(userId, prepared);
  try {
    await rpc('set_application_photo', { p_path: path }, '신청 사진을 정하지 못했습니다.');
  } catch (e) {
    await removeFile(path);
    throw e;
  }
  if (oldPath && oldPath !== path) await removeFile(oldPath);
  return path;
}

/** 심사 중 신청 사진 바꾸기 (처음 올리기 포함): 고른 파일 → 가운데 정사각형 512px → 올리기 → 신청에 붙이기 */
export async function changeApplicationPhoto(userId, file, oldPath = null) {
  return uploadApplicationPhoto(userId, await prepareSquare(file), oldPath);
}

/** 심사 중 신청 사진 지우기 (사진 없이 심사) */
export async function deleteApplicationPhoto(oldPath) {
  await rpc('clear_application_photo', {}, '신청 사진을 지우지 못했습니다.');
  await removeFile(oldPath);
}

// ---- 보기 주소 (서명된 주소, 1시간) — 6-124: 경로별로 다시 쓰고, 같은 때 필요한 것은 한 번에 서명한다 ----
// 만료 10분 전부터는 새로 서명한다. 메모리에만 두므로 앱·탭을 새로 열면 비어 있다.
// 사진을 바꾸거나 지우면 그 경로를, 로그아웃·계정 전환이면 전부를 버린다 (볼 권한이 사람마다 달라서).

export const SIGN_REFRESH_MARGIN_MS = 10 * 60 * 1000;
const SIGN_BATCH = 100;

// 6-172: 서명한 주소는 이 메모리에만, 만료 10분 전까지만 쓴다 — localStorage·sessionStorage·화면 데이터 기억(6-171 screenCache)에는 넣지 않는다.
export const THUMB_MISS_MS = 10 * 60 * 1000;

const urls = new Map(); // 경로 → { promise, url(아직이면 null), refreshAt }
const thumbMisses = new Map(); // 없는(못 받은) 썸네일 경로 → 다시 물어볼 시각. 그동안은 원본만 서명한다
let queue = []; // 이번에 같이 서명할 것 [{ path, entry, resolve }]

const fresh = (entry) => !!entry && Date.now() < entry.refreshAt;
const thumbMissing = (path) => {
  const until = thumbMisses.get(path);
  if (until && Date.now() >= until) thumbMisses.delete(path);
  return !!until && Date.now() < until;
};

async function signBatch(batch) {
  // 만료 시각은 요청을 보내기 전 시각부터 센다 (실제보다 늦게 잡지 않게)
  const refreshAt = Date.now() + SIGN_SECONDS * 1000 - SIGN_REFRESH_MARGIN_MS;
  let signed = new Map();
  let answered = false; // 요청 자체는 성공 (항목별 실패 = 그 파일이 없거나 볼 수 없음)
  try {
    const { data, error } = await db().storage.from(PHOTO_BUCKET).createSignedUrls(batch.map((b) => b.path), SIGN_SECONDS);
    if (!error) {
      answered = true;
      signed = new Map((data ?? []).filter((d) => !d.error && d.signedUrl).map((d) => [d.path, d.signedUrl]));
    }
  } catch {
    /* 못 받으면 사진 없이 */
  }
  for (const { path, entry, resolve } of batch) {
    const url = signed.get(path) ?? null;
    // 그 사이에 버린 경로(바꿈·삭제·로그아웃)는 다시 담지 않는다
    if (urls.get(path) === entry) {
      if (url) Object.assign(entry, { url, refreshAt });
      else urls.delete(path); // 실패는 기억하지 않는다 (다음에 다시 묻는다)
    }
    // 썸네일만: 「없음」을 잠깐 기억해 화면마다 다시 묻지 않는다 (요청 자체가 실패했으면 기억하지 않음)
    if (!url && answered && isThumbPath(path)) thumbMisses.set(path, Date.now() + THUMB_MISS_MS);
    resolve(url);
  }
}

function flush() {
  const all = queue;
  queue = [];
  for (let i = 0; i < all.length; i += SIGN_BATCH) signBatch(all.slice(i, i + SIGN_BATCH));
}

/** 보기 주소. 못 받으면 null — 화면은 사진 없이 보여 준다 */
export function profilePhotoUrl(path) {
  if (!path) return Promise.resolve(null);
  const hit = urls.get(path);
  if (fresh(hit)) return hit.promise;
  let resolve;
  const entry = { promise: new Promise((r) => { resolve = r; }), url: null, refreshAt: Infinity }; // 받는 중에는 같이 기다린다
  urls.set(path, entry);
  if (queue.length === 0) queueMicrotask(flush);
  queue.push({ path, entry, resolve });
  return entry.promise;
}

/** 이미 받아 둔 쓸 수 있는 주소 (없으면 null) — 다시 들어온 화면에서 사진이 바로 보이게 */
export const peekProfilePhotoUrl = (path) => {
  const hit = urls.get(path);
  return fresh(hit) ? hit.url : null;
};

/**
 * 작은 표시용 (6-172): 썸네일이 있으면 썸네일, 없거나 못 받으면 원본. → { url, path(실제로 쓴 경로) } (둘 다 못 받으면 url null)
 * 썸네일과 원본을 같은 요청(createSignedUrls 한 번)으로 함께 서명한다 — 썸네일이 없어도 왕복이 늘지 않는다.
 * 없는 썸네일은 THUMB_MISS_MS 동안 기억해 원본만 묻는다.
 */
export async function profileThumbUrl(path) {
  if (!path) return { url: null, path: null };
  const thumb = thumbPathOf(path);
  if (!thumb || thumbMissing(thumb)) return { url: await profilePhotoUrl(path), path };
  const [thumbUrl, url] = await Promise.all([profilePhotoUrl(thumb), profilePhotoUrl(path)]);
  return thumbUrl ? { url: thumbUrl, path: thumb } : { url, path };
}

/** profileThumbUrl의 받아 둔 값 (없으면 null). 썸네일이 있는지 아직 모르면 null — 원본을 먼저 보였다가 바꾸지 않게 */
export function peekProfileThumbUrl(path) {
  if (!path) return null;
  const thumb = thumbPathOf(path);
  if (!thumb || thumbMissing(thumb)) {
    const url = peekProfilePhotoUrl(path);
    return url ? { url, path } : null;
  }
  const url = peekProfilePhotoUrl(thumb);
  return url ? { url, path: thumb } : null;
}

/** 썸네일을 불러오지 못했을 때 (주소는 받았는데 그림이 깨짐) — 잠깐 원본만 쓴다 */
export const markThumbMissing = (thumbPath) => {
  urls.delete(thumbPath);
  thumbMisses.set(thumbPath, Date.now() + THUMB_MISS_MS);
};

/** 받아 둔 주소를 다시 받아야 하는 시각 (없거나 받는 중이면 null) */
export const photoUrlRefreshAt = (path) => {
  const at = urls.get(path)?.refreshAt;
  return Number.isFinite(at) ? at : null;
};

export const forgetProfilePhotoUrl = (path) => { urls.delete(path); thumbMisses.delete(path); };
/** 그 사람 폴더(사용자id/…)의 주소를 모두 버린다 (운영자 삭제는 경로를 모르고 사람만 안다) */
const forgetUserPhotoUrls = (userId) => {
  for (const path of urls.keys()) if (path.startsWith(`${userId}/`)) urls.delete(path);
  for (const path of thumbMisses.keys()) if (path.startsWith(`${userId}/`)) thumbMisses.delete(path);
};
export const clearProfilePhotoUrls = () => { urls.clear(); thumbMisses.clear(); };

/** 장인 프로필 사진 신고 (정식 회원, 남의 사진). reason: PHOTO_REPORT_REASONS 키 */
export const reportProfilePhoto = (userId, reason, detail) =>
  rpc('report_profile_photo', { p_user: userId, p_reason: reason, p_detail: String(detail ?? '').trim() || null }, '신고하지 못했습니다.');

// ---- 운영자 (운영자 모드가 켜진 운영자만 — 감독관 불가) ----

/** 처리 전 신고 (사진별 묶음): { total, page, size, photos: [{ photo_path, current, owner, reports }] } */
export const getProfilePhotoReports = (page = 1, size = 20) =>
  rpc('admin_profile_photo_reports', { p_page: page, p_size: size }, '프로필 사진 신고를 불러오지 못했습니다.');

/** 처리 전 신고 수. 못 불러오면 0 (062 전 DB 포함) — 처리 대기 숫자에서만 빠진다 */
export async function getProfilePhotoReportCount() {
  try {
    const { data, error } = await db().rpc('admin_profile_photo_reports', { p_page: 1, p_size: 1 });
    return error ? 0 : Number(data?.total) || 0;
  } catch {
    return 0;
  }
}

/** 신고 기각 (사진은 그대로). 돌려주는 값: 닫은 신고 수 */
export const dismissProfilePhotoReports = (userId, note) =>
  rpc('dismiss_profile_photo_reports', { p_user: userId, p_note: String(note ?? '').trim() || null }, '신고를 기각하지 못했습니다.');

/** 그 회원의 지금 프로필 사진 경로 (profiles는 누구나 읽음). 062 전 DB거나 못 읽으면 null */
export async function getMemberPhotoPath(userId) {
  try {
    const { data, error } = await db().from('profiles').select('photo_path').eq('id', userId).maybeSingle();
    return error ? null : (data?.photo_path ?? null);
  } catch {
    return null;
  }
}

/** 운영자 삭제 (사유 필수 — 장인에게 알림이 간다) */
export async function removeProfilePhoto(userId, note) {
  const result = await rpc('remove_profile_photo', { p_user: userId, p_note: note }, '프로필 사진을 삭제하지 못했습니다.');
  forgetUserPhotoUrls(userId);
  return result;
}
