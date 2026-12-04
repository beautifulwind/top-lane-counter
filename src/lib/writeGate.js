// 6-153 작성 동선: 로그인 창 안내 문구·댓글 복귀 주소·측정 값. DOM·Supabase를 부르지 않는다.
import { isGuest } from './guest';

/** build_start의 auth_state: 'signed_out' | 'guest' | 'member' (로그인 확인 중이면 undefined → 보내지 않음) */
export function authState(auth) {
  if (auth.status === 'signedOut') return 'signed_out';
  if (auth.status !== 'signedIn') return undefined;
  return isGuest(auth) ? 'guest' : 'member';
}

/** 로그인하면 돌아올 새로 쓰기 화면 (고치기 화면 제외) */
const NEW_WRITE_ROUTES = [/^\/matchup\/new$/, /^\/champion\/[^/]+\/counter\/[^/]+\/build\/new$/, /^\/board\/new$/];

/** 댓글 [로그인]·[닉네임을 정하면]이 넘기는 돌아올 주소: 지금 주소 + 쿼리(?build= 등) + focus=댓글 칸 id */
export function commentReturnPath(pathname, search, sectionId) {
  const q = new URLSearchParams(search);
  q.set('focus', sectionId);
  return `${pathname}?${q}`;
}

/**
 * 로그인 창 위쪽 안내 한 줄 (D). draft = 쓰기 화면이 내용을 남겨 두고 보냈다(스위치가 켜졌을 때만 오는 값).
 * 스위치가 꺼져 있으면 「남겨 둡니다」를 약속하지 않고, 돌아온다는 사실만 알린다 (지금도 그렇게 동작한다).
 */
export function loginReturnHint(from, { draft = false, gateOn = false } = {}) {
  if (typeof from !== 'string' || !from.startsWith('/')) return null;
  const [path, query = ''] = from.split('#')[0].split('?');
  if (draft && gateOn) return '쓴 내용은 이 기기에 남겨 두었습니다. 로그인하면 같은 화면에서 이어서 등록할 수 있습니다.';
  if (new URLSearchParams(query).get('focus')) return '로그인하면 보던 댓글 자리로 돌아옵니다. 처음이면 닉네임을 정한 뒤 돌아옵니다.';
  if (NEW_WRITE_ROUTES.some((r) => r.test(path))) return '로그인하면 쓰기 화면으로 바로 돌아옵니다. 처음이면 닉네임을 정한 뒤 돌아옵니다.';
  return null;
}
