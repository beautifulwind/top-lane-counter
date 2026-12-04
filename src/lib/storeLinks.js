// 스토어·인스타그램 이동 주소 (SPEC 6-70).
// 스토어 이동 주소는 이 파일 한 곳에서만 정한다 (6-150: Google Play 출시 반영 — 버튼이 실제 설치 페이지로 연결).
export const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.topsinbyeongja.app';
export const APP_STORE_URL = 'https://apps.apple.com/kr/app/id6835358085';
export const INSTAGRAM_URL = 'https://www.instagram.com/topsinbyeongza';

// 앱 업데이트 안내 배너(6-99)가 [업데이트]로 보내는 곳 (같은 주소)
export const storeUrlFor = (platform) => (platform === 'ios' ? APP_STORE_URL : platform === 'android' ? PLAY_STORE_URL : '');
