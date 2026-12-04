function chatEngine() {
  const clean = value => String(value ?? '').trim().replace(/\s+/gu, ' ').toLowerCase();
  const formats = {
    integer: 'Введите целое число в указанных единицах.',
    fraction: 'Запишите дробь через косую черту, например 1/2.',
    clock: 'Введите время в формате часы:минуты, например 09:30.'
  };

  function parse(value, q) {
    const input = clean(value);
    if (!input || input.length > 40) return null;
    if (q.kind === 'integer') {
      const match = input.match(/^(\d+)(.*)$/u);
      if (!match) return null;
      const unit = match[2].trim();
      if (unit && ![q.unit, ...(q.aliases || [])].some(alias => clean(alias) === unit)) return null;
      return BigInt(match[1]);
    }
    if (q.kind === 'fraction') {
      const match = input.match(/^(\d{1,9})\s*(?:\/| из )\s*(\d{1,9})$/u);
      return match && Number(match[2]) ? [BigInt(match[1]), BigInt(match[2])] : null;
    }
    if (q.kind === 'clock') {
      const match = input.match(/^(\d{1,2})\s*[:.]\s*([0-5]\d)$/u);
      return match && Number(match[1]) < 24 ? Number(match[1]) * 60 + Number(match[2]) : null;
    }
    return null;
  }

  function check(input, q) {
    if (!clean(input)) return 'empty';
    const value = parse(input, q);
    const expected = parse(q.answer, q);
    if (value === null || expected === null) return 'format';
    if (q.kind === 'fraction') return value[0] * expected[1] === expected[0] * value[1] ? 'ok' : 'wrong';
    return value === expected ? 'ok' : 'wrong';
  }

  const media = value => typeof value === 'string' && /^data:image\/(?:png|jpeg|webp|gif|avif);base64,[a-z0-9+/=]+$/i.test(value);
  function node(tag, className = '', text = '') {
    const el = document.createElement(tag);
    el.className = className;
    if (text) el.textContent = text;
    return el;
  }

  function button(label, fn, className = 'quiet') {
    const el = node('button', className, label);
    el.type = 'button';
    el.addEventListener('click', fn);
    return el;
  }

  function mount(root, project, assets = {}, keep = true) {
    const events = project.scenes.flatMap(scene => scene.events);
    const actors = new Map(project.characters.map(actor => [actor.id, actor]));
    const targets = new Map();
    const badges = new Map();
    const defaultMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const projectText = JSON.stringify(project);
    let hash = 0;
    for (let i = 0; i < projectText.length; i++) hash = (Math.imul(31, hash) + projectText.charCodeAt(i)) | 0;
    const key = 'correspondence:progress:v1:' + project.id + ':' + hash;
    const fresh = () => ({started:false, cursor:0, pending:null, answered:{}, misses:{}, hints:{}, fast:false, reduced:defaultMotion});
    let state = fresh();
    try {
      const saved = keep && JSON.parse(localStorage.getItem(key));
      const pendingEvent = saved && events[saved.cursor - 1];
      if (saved && typeof saved.started === 'boolean' && Number.isInteger(saved.cursor) &&
          saved.cursor >= 0 && saved.cursor <= events.length &&
          (saved.pending === null || pendingEvent?.id === saved.pending && pendingEvent.question) &&
          ['answered','misses','hints'].every(field => saved[field] && typeof saved[field] === 'object')) state = {...state, ...saved};
    } catch { /* The chat remains playable without storage. */ }

    let timer;
    let paused = false;
    let stopped = false;
    let storageUnavailable = false;
    root.replaceChildren();
    const page = node('section', 'chat-shell');
    const header = node('header', 'chat-header');
    const brand = node('div', 'chat-brand');
    brand.append(node('span', 'chat-symbol', '✦'));
    const heading = node('div');
    heading.append(node('h1', '', project.title), node('p', 'muted', project.subtitle || 'Групповой чат'));
    brand.append(heading);
    const controls = node('div', 'chat-controls');
    const pause = button('Пауза', () => {
      paused = !paused;
      pause.textContent = paused ? 'Продолжить' : 'Пауза';
      restart();
    });
    pause.hidden = !state.started || (state.cursor === events.length && !state.pending);
    const settings = node('details', 'settings');
    const menu = node('div', 'settings-menu');
    const fast = node('input');
    const reduced = node('input');
    for (const [input, label, field] of [[fast,'Быстрый режим','fast'], [reduced,'Уменьшить движение','reduced']]) {
      input.type = 'checkbox';
      input.checked = state[field];
      const row = node('label');
      row.append(input, document.createTextNode(label));
      menu.append(row);
      input.addEventListener('change', () => {
        state[field] = input.checked;
        page.classList.toggle('reduced', state.reduced);
        save();
        restart();
      });
    }
    menu.append(button('Начать заново', () => {
      if (!confirm('Очистить переписку и начать заново?')) return;
      clearTimeout(timer);
      state = {...fresh(), fast:state.fast, reduced:state.reduced};
      paused = false;
      settings.open = false;
      redraw();
      start.focus();
      save();
    }));
    settings.append(node('summary', 'quiet', 'Настройки'), menu);
    controls.append(pause, settings);
    header.append(brand, controls);
    const pin = node('p', 'pinned', project.pinned ? '⌁  ' + project.pinned : '');
    pin.hidden = !project.pinned;
    const scroll = node('div', 'chat-scroll');
    scroll.tabIndex = 0;
    scroll.setAttribute('aria-label', 'Переписка');
    const feed = node('div', 'feed');
    const typing = node('div', 'typing');
    const footer = node('footer', 'chat-footer');
    const note = node('span', 'muted');
    note.setAttribute('role','status');
    const jump = button('К новым сообщениям ↓', () => bottom());
    const start = button('Открыть чат', () => {
      state.started = true;
      start.hidden = true;
      welcome.hidden = true;
      pause.hidden = false;
      scroll.focus();
      save();
      restart();
    }, 'primary');
    const welcome = node('div', 'welcome');
    const illustration = project.cover || (project.id === 'podjezd31' ? assets.tea : null);
    if (media(illustration)) {
      const img = node('img'); img.src = illustration; img.alt = '';
      welcome.append(img);
    }
    welcome.append(node('p', 'welcome-kicker', 'ГРУППОВОЙ ЧАТ'), node('h2', '', project.title), start);
    scroll.append(welcome, feed, typing);
    footer.append(note, jump);
    page.append(header, pin, scroll, footer);
    root.append(page);
    page.classList.toggle('reduced', state.reduced);

    function save() {
      if (!keep) return;
      try { localStorage.setItem(key, JSON.stringify(state)); }
      catch {
        if (!storageUnavailable) note.textContent = 'Прогресс сохранится до закрытия страницы.';
        storageUnavailable = true;
      }
    }

    function isNearEnd() { return scroll.scrollHeight - scroll.clientHeight - scroll.scrollTop <= 80; }
    function bottom() { scroll.scrollTop = scroll.scrollHeight; jump.hidden = true; }
    scroll.addEventListener('scroll', () => { jump.hidden = isNearEnd(); }, {passive:true});

    function showQuestion(row, event) {
      const q = event.question;
      const form = node('form', 'answer');
      const label = node('label', '', q.unit ? 'Ответ, ' + q.unit : 'Ответ');
      const fields = node('div', 'answer-fields');
      const input = node('input');
      input.type = 'text';
      input.inputMode = q.kind === 'integer' ? 'numeric' : 'text';
      input.autocomplete = 'off';
      input.spellcheck = false;
      input.maxLength = 40;
      label.htmlFor = 'answer-' + event.id;
      input.id = label.htmlFor;
      const submit = node('button', 'primary', 'Проверить');
      submit.type = 'submit';
      const status = node('p', 'answer-status');
      status.setAttribute('role','status');
      const hintText = node('p', 'hint-text', q.hint);
      hintText.hidden = !state.hints[event.id];
      const hint = button('Подсказка', () => {
        const near = isNearEnd();
        state.hints[event.id] = true;
        hintText.hidden = false;
        hint.setAttribute('aria-expanded', 'true');
        save();
        if (near) bottom();
      });
      hint.hidden = !state.misses[event.id] || !q.hint;
      hint.setAttribute('aria-expanded', String(Boolean(state.hints[event.id])));
      if (state.misses[event.id]) status.textContent = 'Пока не сходится. Попробуйте ещё раз.';
      fields.append(input, submit);
      form.append(label, fields, status, hint, hintText);
      row.append(form);
      form.addEventListener('submit', ev => {
        ev.preventDefault();
        if (state.pending !== event.id) return;
        const result = check(input.value, q);
        if (result !== 'ok') {
          if (result === 'wrong') {
            state.misses[event.id] = (state.misses[event.id] || 0) + 1;
            hint.hidden = !q.hint;
            save();
          }
          status.textContent = result === 'empty' ? 'Введите ответ.' : result === 'format' ? formats[q.kind] : 'Пока не сходится. Попробуйте ещё раз.';
          input.setAttribute('aria-invalid', 'true');
          input.focus();
          return;
        }
        const near = isNearEnd();
        const focused = form.contains(document.activeElement);
        state.answered[event.id] = true;
        state.pending = null;
        const accepted = answerBadge(q);
        form.replaceWith(accepted);
        if (focused) accepted.focus({preventScroll:true});
        save();
        if (near) bottom();
        restart();
      });
    }

    function answerBadge(q) {
      const el = node('p', 'accepted', '✓ Принято: ' + q.answer + (q.unit ? ' ' + q.unit : ''));
      el.setAttribute('role','status');
      el.tabIndex = -1;
      return el;
    }

    function show(event) {
      const actor = actors.get(event.actorId);
      if (event.type === 'typing') return;
      if (event.type === 'delete') {
        targets.get(event.target)?.replaceChildren(node('p', 'deleted', 'Сообщение удалено'));
        return;
      }
      if (event.type === 'reaction') {
        const byAuthor = badges.get(event.target);
        if (!byAuthor) return;
        const badge = byAuthor.get(event.actorId) || node('span', 'reaction');
        badge.textContent = event.text;
        badge.setAttribute('aria-label', (actor?.name || 'Участник') + ': ' + event.text);
        badge.title = badge.getAttribute('aria-label');
        byAuthor.set(event.actorId, badge);
        const row = targets.get(event.target);
        let tray = row.querySelector('.reactions');
        if (!tray) { tray = node('div', 'reactions'); row.append(tray); }
        if (!badge.parentNode) tray.append(badge);
        return;
      }
      if (event.type === 'system') { feed.append(node('p','system',event.text)); return; }
      const line = node('article', 'message-line');
      const avatar = node('span', 'avatar');
      const portrait = actor?.portrait || assets['avatar-' + event.actorId];
      if (media(portrait)) {
        const img = node('img'); img.src = portrait; img.alt = ''; avatar.append(img);
      } else avatar.textContent = actor?.avatar || actor?.name?.slice(0, 1) || '•';
      avatar.setAttribute('aria-hidden','true');
      const bubble = node('div', 'bubble');
      const name = node('div','author',actor?.name || 'Сообщение');
      if (/^#[0-9a-f]{6}$/i.test(actor?.color || '')) name.style.color = actor.color;
      bubble.append(name);
      if (event.type === 'forward') {
        bubble.append(node('p','forward-label','Переслано из «' + event.source + '» · ' + event.author));
      }
      if (event.type === 'photo') {
        const picture = assets[event.asset] || event.asset;
        if (media(picture)) {
          const img = node('img','message-photo');
          img.src = picture; img.alt = event.text;
          img.addEventListener('error', () => img.replaceWith(node('p','photo-alt',event.text)), {once:true});
          bubble.append(img);
        } else bubble.append(node('p','photo-alt',event.text));
      } else bubble.append(node('p','message-text',event.text));
      line.append(avatar,bubble);
      feed.append(line);
      targets.set(event.id,bubble);
      badges.set(event.id,new Map());
      if (event.question) {
        if (Object.hasOwn(state.answered,event.id)) bubble.append(answerBadge(event.question));
        else if (state.pending === event.id) showQuestion(bubble,event);
      }
    }

    function available() { return !stopped && !paused && !document.hidden && state.started && !state.pending; }
    function schedule(delay, fn) {
      clearTimeout(timer);
      timer = setTimeout(() => { if (available()) fn(); }, state.fast ? Math.round(delay / 2) : delay);
    }
    function finished() {
      pause.hidden = true;
      typing.replaceChildren();
      note.textContent = 'Конец переписки';
    }
    function readingDelay(event) {
      if (event.type === 'reaction') return event.duration || 650;
      if (event.type === 'typing' || event.type === 'delete') return 500;
      if (event.type === 'photo') return 2800;
      const words = (event.text || '').trim().split(/\s+/u).filter(Boolean).length;
      return Math.min(8000, Math.max(1400, 700 + words * 250));
    }
    function step() {
      if (!available()) return;
      const event = events[state.cursor];
      if (!event) { finished(); return; }
      const actor = actors.get(event.actorId);
      const hasTyping = ['message','photo','forward','typing'].includes(event.type) && actor;
      const near = isNearEnd();
      if (hasTyping) {
        typing.replaceChildren(node('span','',actor.name + ' печатает…'));
        if (near) bottom();
      }
      const wait = hasTyping ? event.type === 'typing' ? (event.duration || 700) : Math.min(1500, Math.max(350, (event.text || '').length * 9)) : 300;
      schedule(wait, () => {
        const follow = isNearEnd();
        typing.replaceChildren();
        state.cursor++;
        if (event.question) state.pending = event.id;
        show(event);
        save();
        if (follow) bottom();
        else jump.hidden = false;
        if (state.pending) return;
        if (state.cursor === events.length) { finished(); return; }
        schedule(readingDelay(event), step);
      });
    }
    function restart() {
      clearTimeout(timer);
      typing.replaceChildren();
      if (available()) schedule(180, step);
    }
    function redraw() {
      targets.clear();
      badges.clear();
      feed.replaceChildren();
      typing.replaceChildren();
      welcome.hidden = start.hidden = state.started;
      pause.hidden = !state.started || (state.cursor === events.length && !state.pending);
      pause.textContent = paused ? 'Продолжить' : 'Пауза';
      note.textContent = '';
      events.slice(0,state.cursor).forEach(show);
      if (state.started && state.cursor === events.length && !state.pending) finished();
      bottom();
    }

    document.addEventListener('visibilitychange', restart);
    redraw();
    restart();
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',restart);
      root.replaceChildren();
    };
  }

  return {mount, check, parse, media};
}
