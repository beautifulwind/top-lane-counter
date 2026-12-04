// 6-153: 로그인 전에 쓰던 빌드·상대법 내용을 로그인하는 동안 이 기기에 잠깐 남긴다 (기능 스위치 WRITE_GATE_ENABLED가 켜졌을 때만 쓰인다).
// 서버로 보내지 않는다. 한 칸만 쓴다(마지막 것만). 24시간이 지나거나 등록에 성공하면 지운다.
// sessionStorage가 아니라 localStorage인 이유: 인스타 등 앱 안 브라우저에서 로그인이 다른 창으로 열려도 이어지게 (UTM 보관과 같은 이유).

export const DRAFT_KEY = 'tlc.writeDraft';
export const DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

const store = () => {
  try { return window.localStorage; } catch { return null; }
};

/** form: 'new_build' | 'new_matchup', scope: 같은 화면인지 가리는 값(예: 'Garen/Darius'), data: { value, difficulty } */
export function saveDraft(form, scope, data, now = Date.now()) {
  try {
    store()?.setItem(DRAFT_KEY, JSON.stringify({ form, scope, value: data.value, difficulty: data.difficulty ?? null, t: now }));
    return true;
  } catch {
    return false; // 저장소를 못 쓰면 남기지 못한다 (로그인은 그대로 간다)
  }
}

/** 같은 화면(form·scope)의 남은 내용. 없거나 24시간이 지났으면 null (지난 것은 지운다) */
export function readDraft(form, scope, now = Date.now()) {
  try {
    const raw = store()?.getItem(DRAFT_KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    if (!d || typeof d.t !== 'number' || now - d.t > DRAFT_TTL_MS || now < d.t) {
      clearDraft();
      return null;
    }
    if (d.form !== form || d.scope !== scope || !d.value || typeof d.value !== 'object') return null;
    return { value: d.value, difficulty: d.difficulty ?? null };
  } catch {
    clearDraft();
    return null;
  }
}

export function clearDraft() {
  try { store()?.removeItem(DRAFT_KEY); } catch { /* 무시 */ }
}

const kind = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

/**
 * 남은 값을 빈 양식(shape) 모양에 맞춘다: 양식에 있는 칸만, 같은 종류(글자·숫자·목록·묶음)일 때만 가져오고 묶음은 안쪽까지 같은 규칙.
 * 양식의 값이 null인 칸은 남은 값을 그대로 쓴다(고르기 전 null인 칸). 앱이 바뀌어 모양이 달라진 예전 값 때문에 화면이 깨지지 않게 한다.
 */
export function fitDraft(shape, value) {
  if (kind(shape) !== 'object' || kind(value) !== 'object') return shape;
  const out = { ...shape };
  for (const k of Object.keys(shape)) {
    if (!(k in value)) continue;
    const s = shape[k];
    const v = value[k];
    if (s === null || s === undefined) out[k] = v;
    else if (kind(s) === 'object') out[k] = fitDraft(s, v);
    else if (kind(s) === kind(v)) out[k] = v;
  }
  return out;
}
