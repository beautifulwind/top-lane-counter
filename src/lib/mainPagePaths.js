// 6-152: 챔피언·상대법 화면 주소 모양. 화면 미리 받기(lib/mainPages.js)와 빌드 때 index.html에 넣는 미리 받기(vite.config.js)가 같이 쓴다.
// 다른 파일을 가져오지 않는다 (vite.config.js가 가져와도 앱 코드가 딸려 가지 않게).
export const CHAMPION_PATH = /^\/champion\/[^/]+\/?$/;
export const MATCHUP_PATH = /^\/champion\/[^/]+\/counter\/[^/]+\/?$/;
