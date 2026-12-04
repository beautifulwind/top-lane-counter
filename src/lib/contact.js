// 이용자 화면에 보이는 문의 이메일의 단일 출처 (SPEC 6-145)
// 대표 도메인은 seo.js 한 곳에서만 정한다(seo142 테스트 규칙)라 거기서 가져와 만든다.
// 개인정보처리방침·이용약관은 LEGAL.contactEmail(legal.js)을 따로 쓴다 — 광고 개정 때 그 값을 이 상수로 맞출 예정.
import { SITE_ORIGIN } from './seo';

export const CONTACT_EMAIL = `contact@${new URL(SITE_ORIGIN).hostname}`;
