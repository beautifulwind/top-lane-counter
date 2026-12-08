#!/usr/bin/env node
// 6-172: 지금 장인 프로필 사진(profiles.photo_path, 장인만)의 160px 썸네일을 한 번에 만든다.
//   썸네일 경로 = 원본 「사용자id/이름.webp」 → 「사용자id/이름_thumb.webp」 (.jpg면 .jpg, 형식도 원본과 같게). 같은 버킷 profile-photos.
//   이미 썸네일이 있는 사진은 건너뛴다. 신청 사진(influencer_applications.photo_path)·장인이 아닌 사람은 대상이 아니다.
//
// 기본은 점검(dry-run): 읽기만 하고 대상 수와 목록만 출력한다. 실제로 올리려면 --write 를 붙인다.
// 088(supabase/migrations/088_profile_photo_thumbs.sql)을 운영 DB에 실행한 "뒤"에 --write 할 것
//   (088 전이면 올린 썸네일은 아무도 못 보고 매일 정리(media-cleanup)가 하루 뒤 지운다 → SUPABASE_ANON_KEY를 주면 끝에 확인해 경고).
// 서비스 키로 올린 썸네일은 주인 칸이 비어 본인이 직접 못 지운다 → 사진을 바꾸거나 지우면 DB(088 트리거)가 정리 대기열에 넣고 매일 정리가 지운다.
//
// 환경 변수 (코드·저장소에 키를 두지 않는다. .env 파일도 읽지 않는다):
//   SUPABASE_URL               예) https://<프로젝트>.supabase.co
//   SUPABASE_SERVICE_ROLE_KEY  Supabase 대시보드 → Project Settings → API → service_role (비밀)
//   SUPABASE_ANON_KEY          (선택) 공개 anon 키 — --write 뒤 비로그인으로 썸네일이 보이는지(088 적용) 확인
// 실행:
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/make-profile-thumbs.mjs           # 점검 (쓰기 없음)
//   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/make-profile-thumbs.mjs --write   # 실제 생성
//   --limit N : 이번에 만들 최대 수 (기본 전부)
// 이미지 처리는 sharp를 쓴다 (없으면 npm i --no-save sharp).
import { pathToFileURL } from 'node:url';

export const BUCKET = 'profile-photos';
export const THUMB_SIDE = 160; // src/lib/imageCompress.js PROFILE_THUMB_SIDE와 같게
export const THUMB_QUALITY = 80; // 같은 파일 PROFILE_THUMB_QUALITY(0.8)와 같게

/** src/api/profilePhoto.js thumbPathOf와 같은 규칙 */
export const thumbPathOf = (path) =>
  (typeof path === 'string' && /\.(webp|jpg)$/.test(path) && !/_thumb\.(webp|jpg)$/.test(path) ? path.replace(/\.(webp|jpg)$/, '_thumb.$1') : null);

export function parseArgs(argv) {
  const opts = { write: false, limit: Infinity };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--write') opts.write = true;
    else if (a === '--limit') {
      const n = Number(argv[i + 1]);
      if (!Number.isInteger(n) || n < 1) throw new Error('--limit 뒤에는 1 이상의 정수를 적어 주세요.');
      opts.limit = n;
      i += 1;
    } else if (a === '--help' || a === '-h') opts.help = true;
    else throw new Error(`모르는 옵션: ${a}`);
  }
  return opts;
}

/** 대상 정하기: 규칙에 맞는 지금 사진 중 썸네일이 없는 것. existing = 버킷에 있는 경로 Set */
export function planThumbs(photos, existing) {
  const targets = [];
  const skipped = { hasThumb: 0, badName: 0 };
  for (const { id, photo_path: path } of photos) {
    const thumb = thumbPathOf(path);
    if (!thumb || !path.startsWith(`${id}/`)) { skipped.badName += 1; continue; }
    if (existing.has(thumb)) { skipped.hasThumb += 1; continue; }
    targets.push({ id, path, thumb });
  }
  return { targets, skipped };
}

export function readEnv(env = process.env) {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error('환경 변수 SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 필요합니다. (코드·.env에 적지 말고 실행할 때만 넘겨 주세요)');
  }
  return { url, key };
}

async function loadSharp() {
  try {
    return (await import('sharp')).default;
  } catch {
    throw new Error('sharp를 찾지 못했습니다. npm i --no-save sharp 뒤 다시 실행해 주세요.');
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log('사용법: SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/make-profile-thumbs.mjs [--write] [--limit N]');
    return;
  }
  const { url, key } = readEnv();
  const { createClient } = await import('@supabase/supabase-js');
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

  // 1) 지금 장인 사진 (읽기)
  const photos = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from('profiles').select('id, photo_path')
      .not('photo_path', 'is', null).not('influencer', 'is', null).order('id').range(from, from + 999);
    if (error) throw new Error(`장인 사진 목록을 읽지 못했습니다: ${error.message}`);
    photos.push(...data);
    if (data.length < 1000) break;
  }
  // 2) 이미 있는 썸네일 (사람 폴더별 목록, 읽기)
  const existing = new Set();
  for (const id of new Set(photos.map((p) => p.id))) {
    const { data, error } = await admin.storage.from(BUCKET).list(id, { limit: 100 });
    if (error) throw new Error(`폴더 목록을 읽지 못했습니다 (${id}): ${error.message}`);
    for (const o of data ?? []) existing.add(`${id}/${o.name}`);
  }
  const { targets, skipped } = planThumbs(photos, existing);
  const todo = targets.slice(0, opts.limit);
  console.log(`지금 장인 사진 ${photos.length}장 · 이미 썸네일 있음 ${skipped.hasThumb} · 규칙 밖 이름 ${skipped.badName} · 만들 대상 ${targets.length}`
    + (todo.length < targets.length ? ` (이번에 ${todo.length})` : ''));
  for (const t of todo) console.log(`  ${t.path} → ${t.thumb}`);
  if (!opts.write) {
    console.log('점검만 했습니다 (쓰기 없음). 실제로 만들려면 --write 를 붙여 다시 실행하세요. 088 실행 뒤에 해 주세요.');
    return;
  }

  // 3) 만들기: 원본 내려받기 → 가운데 정사각형 160px, 원본과 같은 형식 → 올리기(덮어쓰지 않음)
  const sharp = await loadSharp();
  let made = 0;
  let failed = 0;
  let bytesIn = 0;
  let bytesOut = 0;
  for (const t of todo) {
    try {
      const { data: blob, error } = await admin.storage.from(BUCKET).download(t.path);
      if (error) throw new Error(error.message);
      const input = Buffer.from(await blob.arrayBuffer());
      const webp = t.path.endsWith('.webp');
      let img = sharp(input).rotate().resize(THUMB_SIDE, THUMB_SIDE, { fit: 'cover', withoutEnlargement: true })
        .flatten({ background: '#ffffff' });
      img = webp ? img.webp({ quality: THUMB_QUALITY }) : img.jpeg({ quality: THUMB_QUALITY, mozjpeg: true });
      const out = await img.toBuffer();
      const contentType = webp ? 'image/webp' : 'image/jpeg';
      const up = await admin.storage.from(BUCKET).upload(t.thumb, out, { contentType, upsert: false, cacheControl: '3600' });
      if (up.error) throw new Error(up.error.message);
      made += 1;
      bytesIn += input.length;
      bytesOut += out.length;
      console.log(`  만듦 ${t.thumb} (${(input.length / 1024).toFixed(1)}KB → ${(out.length / 1024).toFixed(1)}KB)`);
    } catch (e) {
      failed += 1;
      console.error(`  실패 ${t.path}: ${e.message}`);
    }
  }
  console.log(`만듦 ${made} · 실패 ${failed} · 원본 합계 ${(bytesIn / 1024).toFixed(1)}KB → 썸네일 합계 ${(bytesOut / 1024).toFixed(1)}KB`);

  // 4) 088 확인 (읽기, 선택): SUPABASE_ANON_KEY(공개 키)를 주면 비로그인 권한으로 만든 썸네일을 서명해 본다.
  //    088 전이면 비로그인은 썸네일을 볼 수 없다 → 경고 (그대로 두면 하루 뒤 매일 정리가 지운다)
  const madeThumbs = todo.slice(0, made + failed).map((t) => t.thumb);
  if (process.env.SUPABASE_ANON_KEY && madeThumbs.length > 0) {
    const anon = createClient(url, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error: signError } = await anon.storage.from(BUCKET).createSignedUrls(madeThumbs, 60);
    const ok = signError ? 0 : (data ?? []).filter((d) => d.signedUrl && !d.error).length;
    if (ok === made) console.log(`비로그인 확인: 만든 썸네일 ${ok}개 모두 볼 수 있습니다 (088 적용됨).`);
    else console.warn(`경고: 비로그인으로 볼 수 있는 썸네일 ${ok}/${made} → 088이 실행되지 않았을 수 있습니다. 하루 안에 088을 실행해 주세요.`);
  } else if (made > 0) {
    console.log('088 확인을 하려면 SUPABASE_ANON_KEY(공개 키)도 넘겨 주세요 (선택).');
  }
  if (failed > 0) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
}
