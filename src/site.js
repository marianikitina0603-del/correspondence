function website(project, assets, css) {
  const root = document.querySelector('#app');
  const chat = document.querySelector('#show-chat');
  const editor = document.querySelector('#show-editor');
  const engine = chatEngine();
  let dispose;
  let active;
  const safeJson = value => JSON.stringify(value).replace(/</g,'\\u003c');
  const escapeTitle = title => title.replace(/[&<>]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;'})[ch]);
  function exportHtml(draft) {
    return '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>' + escapeTitle(draft.title) + '</title><style>' + css + '</style><body class="standalone"><main id="app"></main><script>' +
      '(' + chatEngine.toString() + ')().mount(document.querySelector("#app"),' + safeJson(draft) + ');</'+'script></body></html>';
  }
  function show() {
    const next = location.hash === '#constructor' ? 'editor' : 'chat';
    if (active === next) return;
    active = next;
    dispose?.();
    for (const [button, selected] of [[chat,next==='chat'],[editor,next==='editor']]) {
      button.className = selected ? 'selected' : 'quiet';
      button.setAttribute('aria-pressed',String(selected));
    }
    dispose = next === 'editor' ? mountEditor(root,project,assets,engine,exportHtml) : engine.mount(root,project,assets);
  }
  chat.onclick = () => { location.hash = 'chat'; };
  editor.onclick = () => { location.hash = 'constructor'; };
  window.addEventListener('hashchange',show);
  show();
}
