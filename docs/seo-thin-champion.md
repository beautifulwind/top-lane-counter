# 얇은 챔피언 화면 색인 기준 (6-209)

기준을 올리거나 내릴 때는 `src/lib/seoText.js`의 `MIN_COUNTERS_FOR_INDEX` 한 상수만 고치면 된다(원본 HTML의 noindex와 sitemap 제외가 같은 값을 쓴다). 바꾼 뒤 배포하면 sitemap이 새로 만들어진다.
