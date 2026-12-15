import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './index.css';
import App from './App';
import { blockStrayFileDrops } from './components/Media';
import { startWebOnlyFeatures } from './lib/startup';
import { startBackButton } from './lib/backButton';
import { startNativeLogin } from './api/auth';
import { startNativePush } from './lib/nativePush';
import { startAnalytics } from './lib/analytics';
import { consumePushMark } from './lib/sw';
import { preloadMainPages } from './lib/mainPages';
import { startChunkRecovery } from './lib/chunkRecovery';
import { takePrerendered } from './lib/prerendered';

startChunkRecovery(); // 6-162: 웹에서만 vite:preloadError(옛 조각 파일 못 받음)를 조각 복구로 — 미리 받기보다 먼저 등록
preloadMainPages(); // 6-152: /champion/… 으로 바로 들어오면 그 화면 조각을 바로, 아니면 첫 화면 뒤 한가할 때 챔피언·상대법 화면을 미리 받는다
blockStrayFileDrops(); // 사진을 첨부 칸 밖에 떨어뜨려도 새 탭으로 열리지 않게
startWebOnlyFeatures(); // 웹에서만: [앱 설치] 설치 창 잡기 + 서비스 워커(오프라인 안내·새 버전 알림). 앱(Capacitor)에서는 끔
startBackButton(); // 앱에서만: 안드로이드 뒤로가기 = 열린 창 닫기 → 이전 화면 → 첫 화면이면 종료
startNativeLogin(); // 앱에서만: 시스템 브라우저 로그인에서 돌아온 주소(appUrlOpen) 받기 — 한 번만 등록
startNativePush(); // 앱에서만: 휴대폰 알림 토큰·알림 누름 리스너 (P-3) — 한 번만 등록
startAnalytics(); // 6-135: 이용 현황 분석(GA4) gtag.js — 운영 빌드·켜짐일 때만 한 번 불러온다 (로그인 확인 전에는 아무것도 안 보낸다)
consumePushMark(); // 6-149: 웹 푸시 알림으로 열린 새 창이면 주소의 표시를 지우고 push_open 한 번 (startAnalytics 다음이어야 대기열에 들어간다)

takePrerendered(); // 6-181: 원본 HTML에 들어 있던 본문을 데이터가 올 때까지 이어서 보여 준다

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

// 글꼴 선언(Pretendard·Black Han Sans, src/styles/fonts.css)은 화면 표시를 막지 않게 첫 화면을 그린 뒤 따로 불러온다.
// 오기 전에는 시스템 글꼴로 먼저 보이고(font-display: swap) 오면 바뀐다. 실패해도 시스템 글꼴로 계속 쓸 수 있다.
import('./styles/fonts.css').catch(() => {});
