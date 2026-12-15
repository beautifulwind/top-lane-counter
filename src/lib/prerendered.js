// 원본 HTML에 미리 넣은 본문(6-181, src/prerender가 만든다)을 화면 쪽에서 이어받는다.
// React가 시작되면 #root 안이 비워지므로, 첫 데이터가 올 때까지 같은 내용을 보여 주어 깜빡임을 없앤다(PageLoading).
// 로그인 기록이 있는 브라우저(html.has-session)에서는 쓰지 않는다 — 내가 차단한 사람의 글이 잠깐 보이면 안 된다.
let saved = null; // { path, html }

/** 앱 시작 때 한 번 (index.jsx, React가 그리기 전) */
export function takePrerendered() {
  const main = document.querySelector('#root [data-prerender] main');
  const hidden = document.documentElement.classList.contains('has-session');
  saved = main && !hidden ? { path: window.location.pathname, html: main.innerHTML } : null;
}

export const prerenderedFor = (pathname) => (saved?.path === pathname ? saved.html : null);

/** 다른 화면으로 이동하면 버린다 */
export function dropPrerendered(pathname) {
  if (saved && saved.path !== pathname) saved = null;
}
