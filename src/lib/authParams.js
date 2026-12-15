// 로그인 돌아오기(콜백) 주소에 붙는 값. 옛 주소 안내(oldDomain.js)와 원본 HTML 만들기(src/prerender — 있으면 손대지 않고 통과)가 같이 쓴다.
export const AUTH_PARAMS = new Set(['code', 'access_token', 'refresh_token', 'state', 'error', 'error_description', 'error_code', 'provider_token', 'provider_refresh_token', 'token_type', 'expires_in', 'expires_at', 'token_hash', 'type']);
export const hasAuthParams = (searchParams) => [...searchParams.keys()].some((k) => AUTH_PARAMS.has(k.toLowerCase()));
