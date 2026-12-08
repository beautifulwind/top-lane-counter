import { isNativeApp } from './native';

// 앱 안 브라우저(인스타그램·페이스북·카카오톡 등에서 링크를 눌렀을 때 열리는 화면) 감지 (SPEC 6-148).
// 구글은 이런 화면에서 로그인을 막는다(403 disallowed_useragent) → 로그인 화면을 열 때부터 구글 버튼 위에 안내를 항상 보여 준다(버튼은 막지 않음).
// 우리 앱(Capacitor, com.topsinbyeongja.app)은 구글 로그인을 시스템 브라우저로 열기 때문에(6-57) 절대 해당하지 않는다.
const IN_APP_UA = /Instagram|FBAN|FBAV|FB_IAB|FBIOS|Messenger|KAKAOTALK|NAVER\(inapp|Line\/|Barcelona|musical_ly|BytedanceWebview|TikTok/i;

/** 브라우저 정보(UA)로 본 앱 안 브라우저인가 (우리 앱은 늘 false) */
export function isInAppBrowser(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent, native = isNativeApp()) {
  if (native) return false;
  return IN_APP_UA.test(String(ua ?? ''));
}

// ---------------- GA 사용자 속성 browser_kind (SPEC 6-170) ----------------
// UA 원문·일부는 어디에도 보내지 않고 아래 다섯 값 중 하나만 쓴다. 위의 isInAppBrowser(6-148, 로그인 안내·in_app 이벤트 변수)와는 따로 둔다.
//   app         — 우리 앱(Capacitor 네이티브, iOS·Android)
//   instagram   — UA에 Instagram (먼저 본다)
//   facebook    — UA에 FBAN · FBAV · FB_IAB · FBIOS · FB4A (페이스북·메신저 앱 안 브라우저), Instagram은 아닐 때
//   other_inapp — 그 밖의 앱 안 브라우저 표시:
//                 KAKAOTALK(카카오톡) · Line/(라인) · NAVER(inapp(네이버 앱) · DaumApps(다음 앱) · Barcelona(스레드)
//                 · musical_ly · BytedanceWebview · TikTok(틱톡) · Messenger(FB 표시 없는 메신저)
//   none        — 위에 해당하지 않는 일반 브라우저·PWA, UA를 못 읽거나 분류에 실패했을 때
export const BROWSER_KINDS = ['instagram', 'facebook', 'other_inapp', 'none', 'app'];
const UA_INSTAGRAM = /Instagram/i;
const UA_FACEBOOK = /FBAN|FBAV|FB_IAB|FBIOS|FB4A/i;
const UA_OTHER_INAPP = /KAKAOTALK|\bLine\/|NAVER\(inapp|DaumApps|Barcelona|musical_ly|BytedanceWebview|TikTok|Messenger/i;

/** UA와 앱 여부로 browser_kind 하나를 정한다 (실패하면 none) */
export function browserKind(ua = typeof navigator === 'undefined' ? '' : navigator.userAgent, native = isNativeApp()) {
  try {
    if (native) return 'app';
    const s = typeof ua === 'string' ? ua : '';
    if (!s) return 'none';
    if (UA_INSTAGRAM.test(s)) return 'instagram';
    if (UA_FACEBOOK.test(s)) return 'facebook';
    if (UA_OTHER_INAPP.test(s)) return 'other_inapp';
    return 'none';
  } catch { return 'none'; }
}

export const IN_APP_GOOGLE_NOTICE = '구글 로그인은 앱 안 브라우저에서는 안 될 수 있습니다. 카카오·비회원으로 시작하거나 기본 브라우저로 열어 주세요.';
