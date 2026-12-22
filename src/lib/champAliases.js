// 챔피언 별명·줄임말 (홈 검색창, SPEC 6-61). { Data Dragon 챔피언 id: [별명, …] }
// 이름 앞부분(예: "말파" → 말파이트, "다리" → 다리우스)은 검색이 이미 부분 일치로 찾으므로 여기엔 넣지 않는다.
// 이름에 들어 있지 않은 줄임말·표기 변형·영문 이름만 적는다. 확실한 것만 넣고, 고치기는 이 파일만 열면 된다.
export const CHAMP_ALIASES = {
  TwistedFate: ['트페'],
  MissFortune: ['미포'],
  MasterYi: ['마이'],
  Blitzcrank: ['블크'],
  AurelionSol: ['아우솔'],
  MonkeyKing: ['손오공', 'wukong'], // 영문 이름은 Wukong인데 id는 MonkeyKing
  Thresh: ['스레쉬'], // 공식 표기는 "쓰레쉬"
  Ashe: ['애시'], // 공식 표기는 "애쉬"
  Graves: ['그브'],
  Volibear: ['볼베'],
};

// 본문 노출용 줄임말 (SPEC 6-183). 위 검색용 CHAMP_ALIASES와 따로 둔다 — 검색 동작은 그대로.
// 챔피언마다 가장 흔한 것 1개만. 없는 챔피언은 적지 않는다(억지로 만들지 않는다). 제목·설명·og에는 쓰지 않고 본문에만 쓴다.
export const BODY_ALIASES = {
  Gangplank: '갱플', Mordekaiser: '모데', Vladimir: '블라디', Leblanc: '르블',
  MasterYi: '마이', MissFortune: '미포', TwistedFate: '트페', Blitzcrank: '블크', AurelionSol: '아우솔',
  Graves: '그브', Volibear: '볼베', Heimerdinger: '하딩', Fiddlesticks: '피들',
  Malphite: '말파', Malzahar: '말자', Cassiopeia: '카시', JarvanIV: '자르반', DrMundo: '문도',
  KogMaw: '코그', Nautilus: '노틸', Kassadin: '카사', Lissandra: '리산', Aphelios: '아펠',
  XinZhao: '신짜오', LeeSin: '리신', Tristana: '트타나', TahmKench: '탐켄', Chogath: '초가',
};
