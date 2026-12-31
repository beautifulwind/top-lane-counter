// 6-207: 홈·/champion/* 밖의 주소(정보 페이지·목록·방침·약관·없는 주소의 404)도 같은 본체로. 어떤 주소가 여기까지 오는지는 public/_routes.json이 정한다
export { onRequest } from '../src/prerender/handler.js';
