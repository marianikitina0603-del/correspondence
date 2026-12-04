function mountEditor(root, template, assets, engine, exportHtml) {
  const key = 'correspondence:teacher:v1';
  const uid = () => 'id-' + (globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2));
  const types = {message:'Сообщение', forward:'Пересылка', photo:'Фото', system:'Системное сообщение',
    typing:'Пауза «печатает…»', reaction:'Реакция', delete:'Удаление сообщения'};
  const kinds = {integer:'Целое число', fraction:'Обыкновенная дробь', clock:'Время суток'};
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
  const allEvents = p => p.scenes.flatMap(s => s.events);
  const usesAuthor = type => ['message','forward','photo','typing','reaction'].includes(type);
  const isBubble = event => ['message','forward','photo'].includes(event.type);
  const hasQuestion = event => ['message','forward'].includes(event.type);
  const idOk = id => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,80}$/i.test(id) && !['__proto__','constructor','prototype'].includes(id);
  const record = value => value && typeof value === 'object' && !Array.isArray(value);
  let project = structuredClone(template);
  let sceneIndex = 0;
  let activeTab = 'story';
  let selectedEvent = '';
  let closePreview;
  let notice = '';
  let draftSaved = true;

  function validShape(p) {
    if (!record(p) || p.formatVersion !== 1 || !idOk(p.id) || !Array.isArray(p.characters) || !Array.isArray(p.scenes)) return false;
    const strings = (obj, keys) => keys.every(k => obj[k] === undefined || typeof obj[k] === 'string');
    const unique = items => new Set(items.map(item => item.id)).size === items.length;
    return strings(p,['title','subtitle','pinned','cover']) && p.characters.every(c => record(c) && idOk(c.id) && strings(c,['name','avatar','color','portrait'])) &&
      p.scenes.every(s => record(s) && idOk(s.id) && strings(s,['title']) && Array.isArray(s.events) &&
        s.events.every(e => record(e) && idOk(e.id) && Object.hasOwn(types,e.type) &&
          strings(e,['actorId','text','target','asset','author','source']) &&
          (e.duration === undefined || Number.isFinite(e.duration) && e.duration >= 0 && e.duration <= 10000) &&
          (e.question === undefined || record(e.question) && hasQuestion(e) && Object.hasOwn(kinds,e.question.kind) &&
            strings(e.question,['answer','unit','hint']) && (e.question.aliases === undefined ||
              Array.isArray(e.question.aliases) && e.question.aliases.every(a => typeof a === 'string'))))) &&
      unique(p.characters) && unique(p.scenes) && unique(allEvents(p));
  }

  function verify() {
    const issues = [];
    if (!project.title?.trim()) issues.push('Введите название чата.');
    const events = allEvents(project);
    if (!events.length) issues.push('Добавьте хотя бы одно событие.');
    const authors = new Set(project.characters.map(c => c.id));
    if (project.characters.some(c => !c.name?.trim())) issues.push('Заполните имена всех героев.');
    const seen = new Map();
    const removed = new Set();
    for (const [si, scene] of project.scenes.entries()) {
      for (const [ei, e] of scene.events.entries()) {
        const label = (scene.title || 'Сцена ' + (si+1)) + ', строка ' + (ei+1);
        const issue = text => issues.push(label + ' — ' + text);
        if (usesAuthor(e.type) && !authors.has(e.actorId)) issue('выберите героя.');
        if (['message','forward','system','photo','reaction'].includes(e.type) && !e.text?.trim()) issue('заполните текст.');
        if (e.type === 'forward' && (!e.source?.trim() || !e.author?.trim())) issue('заполните источник и имя автора пересылки.');
        if (e.type === 'photo' && !engine.media(assets[e.asset] || e.asset)) issue('добавьте изображение.');
        if (e.type === 'reaction' || e.type === 'delete') {
          if (!seen.has(e.target) || removed.has(e.target)) issue('выберите предыдущее доступное сообщение.');
          else if (e.type === 'delete' && seen.get(e.target).question) issue('вопрос нельзя удалять из ленты событием.');
          if (e.type === 'delete') removed.add(e.target);
        }
        if (e.question && engine.parse(e.question.answer,e.question) === null) issue('ключ ответа не соответствует формату.');
        if (isBubble(e)) seen.set(e.id,e);
      }
    }
    return issues;
  }

  try {
    const saved = JSON.parse(localStorage.getItem(key));
    if (validShape(saved)) project = saved;
  } catch { /* The editor can still export files. */ }

  function save() {
    try { localStorage.setItem(key,JSON.stringify(project)); draftSaved = true; }
    catch { draftSaved = false; }
    const label = root.querySelector('[data-draft]');
    if (label) label.textContent = draftSaved ? 'Черновик сохранён в этом браузере' : 'Черновик не сохранился. Скачайте проект JSON.';
  }

  const btn = (label, action, className = 'quiet', extra = '') => '<button type="button" class="' + className + '" data-action="' + action + '" ' + extra + '>' + esc(label) + '</button>';
  const field = (label,name,value,extra = '') => '<label>' + esc(label) + '<input data-field="' + name + '" value="' + esc(value) + '" ' + extra + '></label>';
  const area = (label,name,value) => '<label>' + esc(label) + '<textarea rows="3" data-field="' + name + '">' + esc(value) + '</textarea></label>';
  const select = (label,name,value,options) => '<label>' + esc(label) + '<select data-field="' + name + '">' +
    options.map(([key,title]) => '<option value="' + esc(key) + '"' + (key === value ? ' selected' : '') + '>' + esc(title) + '</option>').join('') + '</select></label>';
  const imageField = (label, name) => '<label>' + esc(label) + '<input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/avif" data-image="' + name + '"></label>';
  const nameOf = id => project.characters.find(c => c.id === id)?.name || 'Без автора';
  const cut = value => (value || '').replace(/\s+/gu,' ').slice(0,82);

  function eventCard(e, index, length) {
    const title = usesAuthor(e.type) ? nameOf(e.actorId) : types[e.type];
    const label = cut(e.text) || types[e.type];
    const actions = btn('↑','event-up','quiet icon','aria-label="Поднять событие" ' + (!index?'disabled':'')) +
      btn('↓','event-down','quiet icon','aria-label="Опустить событие" ' + (index===length-1?'disabled':'')) +
      btn('Удалить','event-delete');
    const summary = '<div class="event-top">' + btn(title + ' · ' + label + (e.question?' · вопрос':''),'event-select','event-select',
      'aria-expanded="' + (e.id===selectedEvent) + '"') + '<div class="row-actions">' + actions + '</div></div>';
    if (e.id !== selectedEvent) return '<article class="event-card" data-event="' + esc(e.id) + '">' + summary + '</article>';
    let fields = select('Тип события','type',e.type,Object.entries(types));
    if (usesAuthor(e.type)) fields += select('Герой','actorId',e.actorId,[['','Выберите героя'],...project.characters.map(c=>[c.id,c.name || 'Без имени'])]);
    if (e.type === 'forward') fields += field('Чат-источник','source',e.source) + field('Исходный автор','author',e.author);
    if (['message','forward','system'].includes(e.type)) fields += area('Текст','text',e.text);
    if (e.type === 'reaction') fields += field('Реакция','text',e.text,'maxlength="24"');
    if (e.type === 'photo') fields += imageField('Фотография','asset') +
      '<span class="muted">' + (engine.media(assets[e.asset] || e.asset) ? 'Изображение добавлено' : 'Изображение пока не добавлено') + '</span>' +
      field('Текстовое описание изображения','text',e.text);
    if (['typing','reaction'].includes(e.type)) fields += field('Пауза, миллисекунды','duration',e.duration ?? (e.type==='typing'?700:0),'type="number" min="0" max="10000"');
    if (['delete','reaction'].includes(e.type)) {
      const events = allEvents(project);
      const prior = events.slice(0,events.findIndex(item => item.id===e.id));
      fields += select('Сообщение','target',e.target,[['','Выберите предыдущее сообщение'],...prior.filter(isBubble).map(x=>[x.id,nameOf(x.actorId) + ' · ' + cut(x.text)])]);
    }
    if (hasQuestion(e)) {
      fields += e.question ? '<fieldset><legend>Вопрос под репликой</legend>' +
        select('Тип ответа','question.kind',e.question.kind,Object.entries(kinds)) +
        field('Правильный ответ','question.answer',e.question.answer,'maxlength="40"') +
        (e.question.kind === 'integer' ? field('Единица измерения','question.unit',e.question.unit,'placeholder="Например, см"') +
          field('Другие записи единицы через запятую','question.aliases',(e.question.aliases||[]).join(', ')) : '') +
        area('Подсказка','question.hint',e.question.hint) + btn('Убрать вопрос','question-remove') + '</fieldset>' : btn('Добавить вопрос','question-add');
    }
    return '<article class="event-card active-event" data-event="' + esc(e.id) + '">' + summary + '<div class="event-fields">' +
      fields + btn('Вставить событие ниже','event-insert') + '</div></article>';
  }

  function render() {
    const scene = project.scenes[sceneIndex];
    const side = '<aside class="editor-side"><h2>Сцены</h2><div class="scene-list">' +
      project.scenes.map((s,i)=>btn(s.title || 'Сцена ' + (i+1),'scene-select',i===sceneIndex?'selected':'quiet','data-index="' + i + '"')).join('') +
      '</div>' + btn('Добавить сцену','scene-add') + '</aside>';
    let body;
    if (activeTab === 'heroes') {
      body = '<h2>Герои</h2><div class="hero-grid">' + project.characters.map(c=> '<article class="editor-card" data-actor="' + esc(c.id) + '">' +
        field('Имя','name',c.name) + field('Эмодзи или инициалы','avatar',c.avatar,'maxlength="12"') +
        field('Цвет имени','color',c.color || '#285650','type="color"') + imageField('Загрузить аватар','portrait') +
        btn('Удалить героя','actor-delete') + '</article>').join('') + '</div>' + btn('Добавить героя','actor-add','primary');
    } else if (activeTab === 'project') {
      body = '<h2>Оформление чата</h2><div class="editor-card" data-project>' + field('Название чата','title',project.title) +
        field('Подзаголовок','subtitle',project.subtitle) + area('Закреплённое сообщение','pinned',project.pinned) + '</div>';
    } else {
      body = '<div class="story-editor">' + side + '<div class="scene-editor">' + (scene ?
        '<div class="scene-tools" data-scene>' + field('Название сцены','title',scene.title) + '<div class="row-actions">' +
        btn('↑','scene-up','quiet icon','aria-label="Поднять сцену" ' + (!sceneIndex?'disabled':'')) +
        btn('↓','scene-down','quiet icon','aria-label="Опустить сцену" ' + (sceneIndex===project.scenes.length-1?'disabled':'')) +
        btn('Удалить сцену','scene-delete') + '</div></div>' + scene.events.map((e,i)=>eventCard(e,i,scene.events.length)).join('') +
        btn('Добавить событие','event-add','primary') : '<p>Добавьте сцену, чтобы начать диалог.</p>') + '</div></div>';
    }
    root.innerHTML = '<section class="editor-shell"><header class="editor-header"><div><p class="welcome-kicker">РАБОЧЕЕ МЕСТО УЧИТЕЛЯ</p>' +
      '<h1>Конструктор чатов</h1><p class="muted" data-draft>' + (draftSaved?'Черновик сохранён в этом браузере':'Черновик не сохранился. Скачайте проект JSON.') +
      '</p></div><div class="editor-actions">' + btn('Предпросмотр','preview') + btn('Скачать HTML','html','primary') + btn('Скачать проект JSON','json') +
      '<label class="quiet file-button">Открыть JSON<input type="file" accept=".json,application/json" data-import></label></div></header>' +
      '<div class="editor-tabs">' + [['story','Сценарий'],['heroes','Герои'],['project','Оформление']].map(([value,label]) =>
        btn(label,'tab',activeTab===value?'selected':'quiet','data-tab="' + value + '"')).join('') +
      '<span class="spacer"></span>' + btn('Новый чат','new') + btn('Шаблон «Подъезд 31»','template') +
      '</div><div class="editor-notice" role="status">' + esc(notice) + '</div><section class="editor-body">' + body + '</section></section>';
  }

  function message(text) {
    notice = text;
    root.querySelector('.editor-notice').textContent = text;
  }

  function download(name, text, mime) {
    const link = document.createElement('a');
    const url = URL.createObjectURL(new Blob([text],{type:mime}));
    link.href=url;
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
  }

  function portableProject() {
    const copy = structuredClone(project);
    if (!copy.cover && copy.id === 'podjezd31' && assets.tea) copy.cover = assets.tea;
    for (const c of copy.characters) if (!c.portrait && assets['avatar-'+c.id]) c.portrait = assets['avatar-'+c.id];
    for (const e of allEvents(copy)) if (e.type==='photo' && assets[e.asset]) e.asset=assets[e.asset];
    return copy;
  }

  function newEvent(scene, index) {
    const event = {id:uid(),type:'message',actorId:project.characters[0]?.id || '',text:''};
    scene.events.splice(index,0,event);
    selectedEvent=event.id;
  }

  function shift(list,index,delta) {
    const other=index+delta;
    if (index>=0 && other>=0 && other<list.length) {
      [list[index],list[other]]=[list[other],list[index]];
      return other;
    }
    return index;
  }

  function confirmSwitch() { return confirm('Заменить текущий черновик? Чтобы сохранить его отдельно, отмените действие и скачайте проект JSON.'); }

  function preview() {
    const dialog = document.createElement('dialog');
    dialog.className='preview-dialog';
    const bar=document.createElement('div');
    bar.className='preview-bar';
    const label=document.createElement('strong');
    label.textContent='Предпросмотр';
    const close=document.createElement('button');
    close.className='quiet';
    close.textContent='Закрыть';
    close.onclick=()=>dialog.close();
    bar.append(label,close);
    const host=document.createElement('div');
    dialog.append(bar,host);
    document.body.append(dialog);
    const dispose=engine.mount(host,project,assets,false);
    closePreview=()=>dialog.close();
    dialog.addEventListener('close',()=>{dispose(); dialog.remove(); closePreview=null;},{once:true});
    dialog.showModal();
  }

  function click(ev) {
    const button=ev.target.closest('[data-action]');
    if (!button) return;
    const action=button.dataset.action;
    const scene=project.scenes[sceneIndex];
    const eventId=button.closest('[data-event]')?.dataset.event;
    const index=scene?.events.findIndex(e=>e.id===eventId);
    const item=scene?.events[index];
    const actorId=button.closest('[data-actor]')?.dataset.actor;
    notice='';
    if (action==='preview' || action==='html') {
      const issues=verify();
      if (issues.length) { message(issues.join('\n')); return; }
      message('');
      if (action==='preview') preview();
      else {
        const filename=(project.title.trim().replace(/[^\p{L}\p{N}]+/gu,'-').replace(/^-|-$/g,'') || 'chat')+'.html';
        download(filename,exportHtml(portableProject()),'text/html;charset=utf-8');
      }
      return;
    }
    if (action==='json') { download('chat-project.json',JSON.stringify(portableProject(),null,2),'application/json'); return; }
    if (action==='tab') activeTab=button.dataset.tab;
    if (action==='scene-select') { sceneIndex=Number(button.dataset.index); selectedEvent=''; }
    if (action==='scene-add') { project.scenes.push({id:uid(),title:'Новая сцена',events:[]}); sceneIndex=project.scenes.length-1; }
    if (action==='scene-up' || action==='scene-down') sceneIndex=shift(project.scenes,sceneIndex,action==='scene-up'?-1:1);
    if (action==='scene-delete' && confirm('Удалить сцену и все её сообщения?')) {
      project.scenes.splice(sceneIndex,1); sceneIndex=Math.max(0,Math.min(sceneIndex,project.scenes.length-1)); selectedEvent='';
    }
    if (action==='event-select') selectedEvent=selectedEvent===eventId?'':eventId;
    if (action==='event-add') newEvent(scene,scene.events.length);
    if (action==='event-insert') newEvent(scene,index+1);
    if (action==='event-up' || action==='event-down') shift(scene.events,index,action==='event-up'?-1:1);
    if (action==='event-delete' && confirm('Удалить событие?')) {
      scene.events.splice(index,1);
      if (selectedEvent===eventId) selectedEvent='';
      project.scenes.forEach(s=>{s.events=s.events.filter(e=>e.target!==eventId);});
    }
    if (action==='question-add') item.question={kind:'integer',answer:'',unit:'',aliases:[],hint:''};
    if (action==='question-remove') delete item.question;
    if (action==='actor-add') project.characters.push({id:uid(),name:'Новый герой',avatar:'',color:'#245c52'});
    if (action==='actor-delete') {
      if (allEvents(project).some(e=>usesAuthor(e.type)&&e.actorId===actorId)) { message('Сначала назначьте другого героя его сообщениям.'); return; }
      project.characters=project.characters.filter(c=>c.id!==actorId);
    }
    if ((action==='new'||action==='template') && confirmSwitch()) {
      project=action==='template'?structuredClone(template):{formatVersion:1,id:uid(),title:'Новый чат',subtitle:'',pinned:'',
        characters:[{id:uid(),name:'Первый герой',avatar:'',color:'#245c52'}],scenes:[{id:uid(),title:'Первая сцена',events:[]}]};
      sceneIndex=0;
      selectedEvent='';
      activeTab='story';
    }
    render();
    save();
    if (['event-add','event-insert','event-select','question-add'].includes(action)) {
      root.querySelector('.active-event')?.scrollIntoView({block:'nearest'});
      root.querySelector('.active-event textarea, .active-event [data-field="question.answer"]')?.focus({preventScroll:true});
    }
  }

  function fieldObject(target) {
    const event=target.closest('[data-event]')?.dataset.event;
    const actor=target.closest('[data-actor]')?.dataset.actor;
    if (event) return allEvents(project).find(e=>e.id===event);
    if (actor) return project.characters.find(c=>c.id===actor);
    return target.closest('[data-scene]') ? project.scenes[sceneIndex] : project;
  }

  function update(ev) {
    const input=ev.target;
    const name=input.dataset.field;
    if (!name) return;
    const obj=fieldObject(input);
    if (!obj) return;
    const isSelect=input.tagName==='SELECT';
    if (isSelect !== (ev.type==='change')) return;
    if (name.startsWith('question.')) {
      const fieldName=name.slice(9);
      obj.question[fieldName]=fieldName==='aliases'?input.value.split(',').map(s=>s.trim()).filter(Boolean):input.value;
      if (fieldName==='kind' && input.value!=='integer') { obj.question.unit=''; obj.question.aliases=[]; }
    } else {
      obj[name]=name==='duration'?Math.min(10000,Math.max(0,Number(input.value)||0)):input.value;
      if (name==='type' && !hasQuestion(obj)) delete obj.question;
    }
    save();
    if (name==='type' || name==='question.kind') render();
    else if (name==='title' && input.closest('[data-scene]')) {
      const sceneButton=root.querySelector('.scene-list .selected');
      if (sceneButton) sceneButton.textContent=input.value || 'Сцена ' + (sceneIndex+1);
    } else if (name==='text' || name==='actorId') {
      const eventTitle=input.closest('[data-event]')?.querySelector('.event-select');
      if (eventTitle) eventTitle.textContent=(usesAuthor(obj.type)?nameOf(obj.actorId):types[obj.type])+' · '+(cut(obj.text)||types[obj.type])+(obj.question?' · вопрос':'');
    }
  }

  async function loadImage(file, dimension) {
    if (!/^image\/(png|jpeg|webp|gif|avif)$/i.test(file.type) || file.size>12000000) throw Error('Выберите PNG, JPEG, WebP, GIF или AVIF размером до 12 МБ.');
    const url=URL.createObjectURL(file);
    try {
      const img=new Image();
      img.src=url;
      await img.decode();
      const scale=Math.min(1,dimension/Math.max(img.naturalWidth,img.naturalHeight));
      const canvas=document.createElement('canvas');
      canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));
      canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
      canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
      return canvas.toDataURL('image/webp',0.85);
    } finally { URL.revokeObjectURL(url); }
  }

  async function files(ev) {
    const input=ev.target, file=input.files?.[0];
    if (!file) return;
    if ('import' in input.dataset) {
      try {
        if(file.size>30000000) throw Error('Файл проекта должен быть меньше 30 МБ.');
        const incoming=JSON.parse(await file.text());
        if (!validShape(incoming)) throw Error('Формат проекта не поддерживается.');
        if (!confirmSwitch()) { input.value=''; return; }
        project=incoming; sceneIndex=0; selectedEvent=''; activeTab='story'; notice='Проект открыт.';
        render(); save();
      } catch(error) { message(error.message); input.value=''; }
    } else if (input.dataset.image) {
      const obj=fieldObject(input), fieldName=input.dataset.image, current=project;
      try {
        const encoded=await loadImage(file,fieldName==='portrait'?160:960);
        if (current!==project || !root.contains(input)) return;
        obj[fieldName]=encoded;
        notice='Изображение добавлено.';
        render(); save();
      } catch(error) { message(error.message); }
    }
  }

  root.addEventListener('click',click);
  root.addEventListener('input',update);
  root.addEventListener('change',update);
  root.addEventListener('change',files);
  render(); save();
  return () => {
    closePreview?.();
    root.removeEventListener('click',click);
    root.removeEventListener('input',update);
    root.removeEventListener('change',update);
    root.removeEventListener('change',files);
    root.replaceChildren();
  };
}
