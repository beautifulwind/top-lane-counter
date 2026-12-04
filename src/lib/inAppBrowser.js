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

export const IN_APP_GOOGLE_NOTICE = '구글 로그인은 앱 안 브라우저에서는 안 될 수 있습니다. 카카오·비회원으로 시작하거나 기본 브라우저로 열어 주세요.';
