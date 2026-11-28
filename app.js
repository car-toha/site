const app=document.getElementById('app'), modalRoot=document.getElementById('modalRoot'), toastEl=document.getElementById('toast');
let me=null, page='home', currentSection=null, currentTopic=null, worldCache=null;

const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

const sb = window.portalSupabase;
const fail = (error) => { if (error) throw new Error(error.message || String(error)); };

async function api(url, opts={}) {
  const method=(opts.method||'GET').toUpperCase();
  const body=opts.body?JSON.parse(opts.body):{};
  const path=url.split('?')[0];
  const id=(s)=>Number(s);
  const data=async(q)=>{const {data,error}=await q;fail(error);return data;};
  const user=async()=>{const {data,error}=await sb.auth.getUser();fail(error);return data.user;};
  const owner=async()=>{const {data,error}=await sb.rpc('is_site_owner');fail(error);return !!data;};
  const profile=async(uid)=>data(sb.from('profiles').select('*').eq('id',uid).maybeSingle());

  if(path==='/me'){
    const u=await user(); if(!u)return {user:null};
    const p=await profile(u.id);
    return {user:{id:u.id,email:u.email,verified:!!u.email_confirmed_at,minecraft_name:p?.minecraft_name||'',bio:p?.bio||'',created_at:p?.created_at||u.created_at,isAdmin:await owner()}};
  }

  if(path==='/register'&&method==='POST'){
    const {data:d,error}=await sb.auth.signUp({email:body.email,password:body.password,options:{emailRedirectTo:window.PORTAL_BASE_URL}});
    fail(error);
    return {message:d.session?'Аккаунт создан. Вы вошли.':'Аккаунт создан. Подтверди почту по ссылке из письма.'};
  }

  if(path==='/login'&&method==='POST'){
    const {data:d,error}=await sb.auth.signInWithPassword({email:body.email,password:body.password});
    fail(error);
    return {message:'Вы вошли.',user:d.user};
  }

  if(path==='/logout'&&method==='POST'){
    const {error}=await sb.auth.signOut();
    fail(error);
    return {message:'Вы вышли.'};
  }

  if(path==='/forgot'&&method==='POST'){
    const {error}=await sb.auth.resetPasswordForEmail(body.email,{redirectTo:window.PORTAL_BASE_URL+'reset.html'});
    fail(error);
    return {message:'Если аккаунт существует, письмо для сброса пароля отправлено.'};
  }

  if(path==='/home'){
    if(method==='GET'){
      const rows=await data(sb.from('site_settings').select('key,value'));
      return Object.fromEntries(rows.map(x=>[x.key,x.value]));
    }
    if(method==='PUT'){
      if(!(await owner()))throw new Error('Это действие доступно только владельцу сайта.');
      const rows=Object.entries(body).map(([key,value])=>({key,value:String(value??'')}));
      const {error}=await sb.from('site_settings').upsert(rows,{onConflict:'key'});
      fail(error);
      return {message:'Главная страница обновлена.'};
    }
  }

  if(path==='/profile'){
    const u=await user();
    if(!u)throw new Error('Войдите в аккаунт.');
    if(method==='GET')return {profile:await profile(u.id)};
    if(method==='PUT'){
      const {error}=await sb.from('profiles').update({minecraft_name:body.minecraft_name||'',bio:body.bio||''}).eq('id',u.id);
      fail(error);
      return {message:'Профиль сохранён.'};
    }
  }

  if(path==='/forum'&&method==='GET'){
    const sections=await data(sb.from('forum_sections').select('*').order('id',{ascending:false}));
    const topics=await data(sb.from('topics').select('section_id').limit(10000));
    return {sections:sections.map(s=>({...s,topic_count:topics.filter(t=>t.section_id===s.id).length}))};
  }

  if(path==='/forum/sections'&&method==='POST'){
    const {data:d,error}=await sb.from('forum_sections').insert({title:body.title,description:body.description||'',allow_topics:!!body.allow_topics}).select('id').single();
    fail(error);
    return {id:d.id,message:'Раздел создан.'};
  }

  let m=path.match(/^\/forum\/sections\/(\d+)$/);

  if(m&&method==='DELETE'){
    const {error}=await sb.from('forum_sections').delete().eq('id',id(m[1]));
    fail(error);
    return {message:'Раздел удалён.'};
  }

  if(m&&method==='GET'){
    const section=await data(sb.from('forum_sections').select('*').eq('id',id(m[1])).single());
    const topics=await data(sb.from('topics').select('*,profiles(minecraft_name)').eq('section_id',section.id).order('id',{ascending:false}));
    const replyRows=topics.length?await data(sb.from('posts').select('topic_id').in('topic_id',topics.map(t=>t.id))):[];
    return {section,topics:topics.map(t=>({...t,author:t.profiles?.minecraft_name||'Игрок',reply_count:replyRows.filter(p=>p.topic_id===t.id).length}))};
  }

  m=path.match(/^\/forum\/sections\/(\d+)\/topics$/);

  if(m&&method==='POST'){
    const u=await user();
    if(!u)throw new Error('Войдите в аккаунт.');
    const isOwner=await owner();
    const {data:d,error}=await sb.from('topics').insert({section_id:id(m[1]),author_id:u.id,title:body.title,body:body.body,allow_replies:isOwner?body.allow_replies!==false:true,owner_only:isOwner?!!body.owner_only:false}).select('id').single();
    fail(error);
    return {id:d.id,message:'Тема создана.'};
  }

  m=path.match(/^\/forum\/topics\/(\d+)$/);

  if(m&&method==='GET'){
    const topic=await data(sb.from('topics').select('*,forum_sections(title),profiles(minecraft_name)').eq('id',id(m[1])).single());
    const posts=await data(sb.from('posts').select('*,profiles(minecraft_name)').eq('topic_id',topic.id).order('id'));
    return {topic:{...topic,section_title:topic.forum_sections?.title,author:topic.profiles?.minecraft_name||'Игрок'},posts:posts.map(p=>({...p,author:p.profiles?.minecraft_name||'Игрок'}))};
  }

  if(m&&method==='DELETE'){
    const {error}=await sb.from('topics').delete().eq('id',id(m[1]));
    fail(error);
    return {message:'Тема удалена.'};
  }

  m=path.match(/^\/forum\/topics\/(\d+)\/replies$/);

  if(m&&method==='POST'){
    const u=await user();
    if(!u)throw new Error('Войдите в аккаунт.');
    const {error}=await sb.from('posts').insert({topic_id:id(m[1]),author_id:u.id,body:body.body});
    fail(error);
    return {message:'Ответ опубликован.'};
  }

  if(path==='/world'&&method==='GET'){
    const [states,cities]=await Promise.all([
      data(sb.from('states').select('*,profiles!states_founder_id_fkey(minecraft_name)').order('id',{ascending:false})),
      data(sb.from('cities').select('*,profiles!cities_founder_id_fkey(minecraft_name)').order('id',{ascending:false}))
    ]);

    const [sm,cm]=await (async()=>{
      const u=await user();
      if(!u)return [null,null];
      return Promise.all([
        data(sb.from('state_members').select('state_id').eq('user_id',u.id).maybeSingle()),
        data(sb.from('city_members').select('city_id').eq('user_id',u.id).maybeSingle())
      ]);
    })();

    const members=await data(sb.from('state_members').select('state_id'));

    return {
      states:states.map(s=>({...s,founder_name:s.profiles?.minecraft_name||'Игрок',members_count:members.filter(x=>x.state_id===s.id).length,cities_count:cities.filter(c=>c.state_id===s.id).length})),
      cities:cities.map(c=>({...c,founder_name:c.profiles?.minecraft_name||'Игрок'})),
      stateMembership:sm?.state_id||null,
      cityMembership:cm?.city_id||null
    };
  }

  if(path==='/world/states'&&method==='POST'){
    const {data:d,error}=await sb.rpc('create_state',{p_name:body.name,p_emblem:body.emblem||'🏳️',p_description:body.description||''});
    fail(error);
    return {id:d,message:'Государство основано.'};
  }

  if(path==='/world/cities'&&method==='POST'){
    const {data:d,error}=await sb.rpc('create_city',{p_state_id:id(body.state_id),p_name:body.name,p_emblem:body.emblem||'🏙️',p_description:body.description||''});
    fail(error);
    return {id:d,message:'Город основан.'};
  }

  m=path.match(/^\/world\/states\/(\d+)\/join$/);

  if(m&&method==='POST'){
    const {error}=await sb.rpc('join_state',{p_state_id:id(m[1])});
    fail(error);
    return {message:'Вы вступили в государство.'};
  }

  if(path==='/world/states/leave'&&method==='POST'){
    const {error}=await sb.rpc('leave_state');
    fail(error);
    return {message:'Вы покинули государство и город.'};
  }

  m=path.match(/^\/world\/cities\/(\d+)\/join$/);

  if(m&&method==='POST'){
    const {error}=await sb.rpc('join_city',{p_city_id:id(m[1])});
    fail(error);
    return {message:'Вы вступили в город.'};
  }

  if(path==='/world/cities/leave'&&method==='POST'){
    const {error}=await sb.rpc('leave_city');
    fail(error);
    return {message:'Вы покинули город.'};
  }

  m=path.match(/^\/world\/cities\/(\d+)\/capital$/);

  if(m&&method==='POST'){
    const {error}=await sb.rpc('set_capital',{p_city_id:id(m[1])});
    fail(error);
    return {message:'Столица назначена.'};
  }

  m=path.match(/^\/world\/states\/(\d+)$/);

  if(m&&method==='DELETE'){
    const {error}=await sb.from('states').delete().eq('id',id(m[1]));
    fail(error);
    return {message:'Государство удалено.'};
  }

  m=path.match(/^\/world\/cities\/(\d+)$/);

  if(m&&method==='DELETE'){
    const {error}=await sb.from('cities').delete().eq('id',id(m[1]));
    fail(error);
    return {message:'Город удалён.'};
  }

  throw new Error('Неизвестная операция сайта: '+method+' '+path);
}

function toast(s){
  toastEl.textContent=s;
  toastEl.classList.add('show');
  setTimeout(()=>toastEl.classList.remove('show'),2800);
}

function btn(label,fn,cls='button'){
  return `<button class="${cls}" onclick="${fn}">${label}</button>`;
}

function field(label,name,placeholder='',type='text',value=''){
  return `<div class="field"><label>${label}</label><input name="${name}" type="${type}" placeholder="${placeholder}" value="${esc(value)}" required></div>`;
}

function passwordField(label,name,placeholder=''){
  return `
    <div class="field">
      <label>${label}</label>
      <div style="display:flex;gap:8px;align-items:center">
        <input
          name="${name}"
          type="password"
          placeholder="${placeholder}"
          required
          style="flex:1;min-width:0"
        >
        <button
          class="button button-quiet"
          type="button"
          data-toggle-password
        >Показать</button>
      </div>
    </div>
  `;
}

function area(label,name,placeholder='',value=''){
  return `<div class="field full"><label>${label}</label><textarea name="${name}" placeholder="${placeholder}">${esc(value)}</textarea></div>`;
}

// Окно закрывается только по кнопке с крестиком.
function modal(title,body){
  modalRoot.innerHTML=`
    <div class="modal-backdrop">
      <section class="modal glass">
        <button class="modal-close" onclick="closeModal()">×</button>
        <h2>${title}</h2>
        ${body}
      </section>
    </div>
  `;
}

function closeModal(){
  modalRoot.innerHTML='';
}

function requireLogin(){
  if(!me){
    openAuth();
    return false;
  }
  return true;
}

function nav(){
  document.querySelectorAll('.nav-link').forEach(x=>x.classList.toggle('active',x.dataset.page===page));
}

function account(){
  const el=document.getElementById('accountArea');
  el.innerHTML=me
    ?`<button class="button button-quiet" onclick="go('profile')">${esc(me.minecraft_name||me.email.split('@')[0])}${me.isAdmin?' · OWNER':''}</button><button class="button button-quiet" onclick="logout()">Выйти</button>`
    :`<button class="button button-quiet" onclick="openAuth()">Войти</button>`;
}

async function init(){
  if(!window.portalSupabase){
    account();
    app.innerHTML=`<section class="panel glass"><h2>Осталось подключить базу данных</h2><p>Открой файл <strong>config.js</strong> и вставь адрес проекта Supabase, публичный ключ и адрес сайта GitHub Pages. Подробная инструкция находится в README.md.</p></section>`;
    return;
  }
  try{
    me=(await api('/me')).user;
  }catch(e){
    console.error(e);
  }
  account();
  nav();
  await render();
}

async function go(p){
  page=p;
  currentSection=null;
  currentTopic=null;
  nav();
  await render();
  window.scrollTo({top:0,behavior:'smooth'});
}

document.querySelectorAll('[data-page]').forEach(x=>x.addEventListener('click',()=>go(x.dataset.page)));
document.getElementById('openAuth').addEventListener('click',openAuth);

function openAuth(mode='login'){
  let tab=mode==='register'?'register':'login';

  modal('Аккаунт',`
    <div class="tabs">
      ${btn('Войти',`authTab('login')`,'button button-quiet')}
      ${btn('Регистрация',`authTab('register')`,'button button-quiet')}
    </div>
    <form id="authForm">
      ${field('Электронная почта','email','name@example.com','email')}
      ${passwordField('Пароль','password','Минимум 10 символов')}
      <button class="button" type="submit">${tab==='login'?'Войти':'Создать аккаунт'}</button>
    </form>
    <p class="muted small" style="margin-top:15px"><a href="#" onclick="forgot();return false">Забыли пароль?</a></p>
    <p id="authMsg" class="muted small"></p>
  `);

  authTab(tab);
}

function authTab(tab){
  const f=document.getElementById('authForm');
  if(!f)return;
  f.dataset.mode=tab;
  f.querySelector('button[type=submit]').textContent=tab==='login'?'Войти':'Создать аккаунт';
}

// Показ и скрытие пароля.
document.addEventListener('click',e=>{
  const button=e.target.closest('[data-toggle-password]');
  if(!button)return;

  const input=button.parentElement.querySelector('input');
  if(!input)return;

  const visible=input.type==='password';
  input.type=visible?'text':'password';
  button.textContent=visible?'Скрыть':'Показать';
});

document.addEventListener('submit',async e=>{
  if(e.target.id==='authForm'){
    e.preventDefault();
    const f=e.target,fd=new FormData(f);

    try{
      const d=await api('/'+(f.dataset.mode==='register'?'register':'login'),{
        method:'POST',
        body:JSON.stringify(Object.fromEntries(fd))
      });

      if(f.dataset.mode==='login'){
        me=(await api('/me')).user;
        closeModal();
        account();
        await render();
      }else{
        document.getElementById('authMsg').textContent=d.message;
      }
    }catch(err){
      document.getElementById('authMsg').textContent=err.message;
    }
  }

  if(e.target.id==='resetForm'){
    e.preventDefault();
  }
});

async function forgot(){
  const email=prompt('Введите почту аккаунта:');
  if(!email)return;

  try{
    const d=await api('/forgot',{method:'POST',body:JSON.stringify({email})});
    toast(d.message);
  }catch(e){
    toast(e.message);
  }
}

async function logout(){
  await api('/logout',{method:'POST'});
  me=null;
  account();
  go('home');
}

async function render(){
  if(page==='home')return home();
  if(page==='forum')return forum();
  if(page==='world')return world();
  if(page==='profile')return profile();
}

async function home(){
  const d=await api('/home');

  app.innerHTML=`
    <section class="hero glass">
      <div class="hero-content">
        <div class="eyebrow">MINECRAFT · COMMUNITY WORLD</div>
        <h1>${esc(d.home_title)}</h1>
        <p>${esc(d.home_subtitle)}<br>${esc(d.home_description)}</p>
        <div class="hero-actions">
          <button class="button" onclick="go('world')">Исследовать мир</button>
          <button class="button button-quiet" onclick="go('forum')">Открыть форум</button>
        </div>
      </div>
    </section>

    <div class="stats">
      <div class="stat glass">
        <span>АДРЕС СЕРВЕРА</span>
        <strong style="font-size:18px">${esc(d.server_address)}</strong>
        <button class="button button-quiet" style="margin-top:12px" onclick="copyText('${esc(d.server_address)}')">Копировать адрес</button>
      </div>
      <div class="stat glass">
        <span>ВЕРСИЯ</span>
        <strong style="font-size:18px">${esc(d.server_version)}</strong>
      </div>
      <div class="stat glass">
        <span>СООБЩЕСТВО</span>
        <strong style="font-size:18px">Твоя история</strong>
      </div>
    </div>

    ${me?.isAdmin?`
      <section class="panel glass" style="margin-top:18px">
        <div class="section-head" style="margin:0 0 10px">
          <div>
            <h2>Настройки главной</h2>
            <p>Эти сведения видят все посетители.</p>
          </div>
        </div>
        <form id="homeForm" class="form-grid">
          ${field('Заголовок','home_title','Заголовок','text',d.home_title)}
          ${field('Подзаголовок','home_subtitle','Подзаголовок','text',d.home_subtitle)}
          ${field('Адрес сервера','server_address','play.example.net','text',d.server_address)}
          ${field('Версия','server_version','Версия','text',d.server_version)}
          ${area('Описание','home_description','Описание сервера',d.home_description)}
          <div class="field full"><button class="button">Сохранить изменения</button></div>
        </form>
      </section>
    `:''}
  `;

  document.getElementById('homeForm')?.addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      await api('/home',{method:'PUT',body:JSON.stringify(Object.fromEntries(new FormData(e.target)))});
      toast('Главная обновлена');
      home();
    }catch(x){
      toast(x.message);
    }
  });
}

function copyText(t){
  navigator.clipboard?.writeText(t).then(()=>toast('Скопировано')).catch(()=>toast('Не удалось скопировать'));
}

async function forum(){
  if(currentTopic)return topicPage();
  if(currentSection)return sectionPage();

  const d=await api('/forum');

  app.innerHTML=`
    <div class="section-head">
      <div>
        <div class="eyebrow">COMMUNITY</div>
        <h2>Форум</h2>
        <p>Новости, обсуждения и разговоры игроков.</p>
      </div>
      ${me?.isAdmin?btn('+ Создать раздел','newSection()'):''}
    </div>

    ${d.sections.length?`
      <div class="grid">
        ${d.sections.map(s=>`
          <article class="item-card glass">
            <div class="item-top">
              <div class="emblem">▤</div>
              <div>
                <h3>${esc(s.title)}</h3>
                <span class="muted small">${s.topic_count} тем · ${s.allow_topics?'Темы игроков разрешены':'Темы создаёт владелец'}</span>
              </div>
            </div>
            <p>${esc(s.description)}</p>
            <div class="row-actions">
              ${btn('Открыть',`openSection(${s.id})`,'button button-quiet')}
              ${me?.isAdmin?btn('Удалить',`deleteSection(${s.id})`,'button button-danger'):''}
            </div>
          </article>
        `).join('')}
      </div>
    `:`
      <div class="empty glass">
        <div class="empty-icon">▤</div>
        <h3>Форум пока пуст</h3>
        <p>${me?.isAdmin?'Создай первый раздел, чтобы начать обсуждения.':'Разделы форума появятся здесь, когда их создаст владелец.'}</p>
        ${me?.isAdmin?btn('Создать первый раздел','newSection()'):''}
      </div>
    `}
  `;
}

function newSection(){
  if(!requireLogin())return;

  modal('Новый раздел',`
    <form id="sectionForm">
      ${field('Название','title','Например, Новости сервера')}
      ${area('Описание','description','О чём этот раздел?')}
      <label><input type="checkbox" name="allow_topics" style="width:auto"> Игроки могут создавать темы</label>
      <div class="row-actions"><button class="button">Создать раздел</button></div>
    </form>
  `);

  document.getElementById('sectionForm').onsubmit=async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);

    try{
      await api('/forum/sections',{
        method:'POST',
        body:JSON.stringify({
          title:fd.get('title'),
          description:fd.get('description'),
          allow_topics:fd.has('allow_topics')
        })
      });
      closeModal();
      toast('Раздел создан');
      forum();
    }catch(x){
      toast(x.message);
    }
  };
}

async function deleteSection(id){
  if(!confirm('Удалить раздел вместе со всеми темами?'))return;
  try{
    await api('/forum/sections/'+id,{method:'DELETE'});
    forum();
  }catch(e){
    toast(e.message);
  }
}

async function openSection(id){
  currentSection=id;
  await forum();
}

async function sectionPage(){
  const d=await api('/forum/sections/'+currentSection);

  app.innerHTML=`
    <button class="button button-quiet" onclick="currentSection=null;forum()">← Форум</button>

    <div class="section-head">
      <div>
        <div class="eyebrow">ФОРУМ / РАЗДЕЛ</div>
        <h2>${esc(d.section.title)}</h2>
        <p>${esc(d.section.description)}</p>
      </div>
      ${(me?.isAdmin||d.section.allow_topics)&&me?btn('+ Новая тема','newTopic()'):''}
    </div>

    ${d.topics.length?`
      <section class="panel glass">
        ${d.topics.map(t=>`
          <div class="list-row">
            <div>
              <h3>${esc(t.title)}</h3>
              <p>${esc(t.author)} · ${t.reply_count} ответов · ${t.allow_replies?'Открыто':'Закрыто'}</p>
            </div>
            <div class="row-actions">
              ${btn('Читать',`openTopic(${t.id})`,'button button-quiet')}
              ${me?.isAdmin?btn('Удалить',`deleteTopic(${t.id})`,'button button-danger'):''}
            </div>
          </div>
        `).join('')}
      </section>
    `:`
      <div class="empty glass">
        <h3>Здесь пока нет тем</h3>
        <p>Будь первым, кто начнёт обсуждение.</p>
        ${(me?.isAdmin||d.section.allow_topics)&&me?btn('Создать тему','newTopic()'):''}
      </div>
    `}
  `;
}

function newTopic(){
  if(!requireLogin())return;

  modal('Новая тема',`
    <form id="topicForm">
      ${field('Заголовок','title','Название темы')}
      ${area('Сообщение','body','Текст темы')}
      ${me?.isAdmin?`
        <label class="field"><span><input type="checkbox" name="allow_replies" checked style="width:auto"> Разрешить ответы игроков</span></label>
        <label class="field"><span><input type="checkbox" name="owner_only" style="width:auto"> Тема только для администратора</span></label>
      `:''}
      <button class="button">Опубликовать</button>
    </form>
  `);

  document.getElementById('topicForm').onsubmit=async e=>{
    e.preventDefault();
    const fd=new FormData(e.target);

    try{
      const d=await api(`/forum/sections/${currentSection}/topics`,{
        method:'POST',
        body:JSON.stringify({
          title:fd.get('title'),
          body:fd.get('body'),
          allow_replies:fd.has('allow_replies'),
          owner_only:fd.has('owner_only')
        })
      });
      closeModal();
      currentTopic=d.id;
      forum();
    }catch(x){
      toast(x.message);
    }
  };
}

async function openTopic(id){
  currentTopic=id;
  await forum();
}

async function topicPage(){
  const d=await api('/forum/topics/'+currentTopic);

  app.innerHTML=`
    <button class="button button-quiet" onclick="currentTopic=null;forum()">← К темам</button>

    <section class="panel glass" style="margin-top:18px">
      <div class="eyebrow">${esc(d.topic.section_title)}</div>
      <h2 style="font:700 28px Manrope">${esc(d.topic.title)}</h2>
      <p class="muted small">${esc(d.topic.author)} · ${esc(d.topic.created_at)}</p>
      <div style="white-space:pre-wrap;line-height:1.75">${esc(d.topic.body)}</div>
    </section>

    <div class="section-head">
      <div>
        <h2>Ответы</h2>
        <p>${d.posts.length} сообщений</p>
      </div>
    </div>

    <section class="panel glass">
      ${d.posts.length?d.posts.map(p=>`
        <div class="list-row" style="display:block">
          <strong>${esc(p.author)}</strong>
          <p style="white-space:pre-wrap;line-height:1.6;color:var(--text)">${esc(p.body)}</p>
          <span class="muted small">${esc(p.created_at)}</span>
        </div>
      `).join(''):'<p class="muted">Ответов пока нет.</p>'}
    </section>

    ${me&&(me.isAdmin||(!d.topic.owner_only&&d.topic.allow_replies))?`
      <form id="replyForm" class="panel glass" style="margin-top:14px">
        ${area('Ваш ответ','body','Напишите сообщение…')}
        <button class="button">Отправить</button>
      </form>
    `:`<p class="muted small">Обсуждение закрыто для ответов.</p>`}
  `;

  document.getElementById('replyForm')?.addEventListener('submit',async e=>{
    e.preventDefault();
    try{
      await api(`/forum/topics/${currentTopic}/replies`,{
        method:'POST',
        body:JSON.stringify({body:new FormData(e.target).get('body')})
      });
      topicPage();
    }catch(x){
      toast(x.message);
    }
  });
}

async function deleteTopic(id){
  if(!confirm('Удалить тему?'))return;
  try{
    await api('/forum/topics/'+id,{method:'DELETE'});
    sectionPage();
  }catch(e){
    toast(e.message);
  }
}

async function world(){
  worldCache=await api('/world');
  const d=worldCache;

  app.innerHTML=`
    <div class="section-head">
      <div>
        <div class="eyebrow">WORLD BUILDING</div>
        <h2>Государства и города</h2>
        <p>Создавай своё государство, основывай города и находи союзников.</p>
      </div>
      ${me?`
        <div class="row-actions">
          ${btn('+ Государство','newState()')}
          ${btn('+ Город','newCity()','button button-quiet')}
        </div>
      `:''}
    </div>

    ${d.states.length?`
      <div class="grid">
        ${d.states.map(s=>`
          <article class="item-card glass">
            <div class="item-top">
              <div class="emblem">${esc(s.emblem)}</div>
              <div>
                <h3>${esc(s.name)}</h3>
                <span class="muted small">${s.members_count} участников · ${s.cities_count} городов</span>
              </div>
            </div>
            <p>${esc(s.description||'Описание пока не добавлено.')}</p>
            <div class="row-actions">
              ${btn('Открыть',`stateDetails(${s.id})`,'button button-quiet')}
              ${me?(d.stateMembership===s.id?'<span class="tag">Вы состоите</span>':btn('Вступить',`joinState(${s.id})`)):''}
              ${me?.isAdmin?btn('Удалить',`removeState(${s.id})`,'button button-danger'):''}
            </div>
          </article>
        `).join('')}
      </div>
    `:`
      <div class="empty glass">
        <div class="empty-icon">⚑</div>
        <h3>Пока нет ни одного государства</h3>
        <p>Мир начинается с первого основателя. Зарегистрируйся и создай своё государство.</p>
        ${me?btn('Основать государство','newState()'):btn('Войти или зарегистрироваться','openAuth()')}
      </div>
    `}

    <div class="section-head">
      <div>
        <h2>Города</h2>
        <p>Города всех существующих государств.</p>
      </div>
    </div>

    ${d.cities.length?`
      <div class="grid">
        ${d.cities.map(c=>`
          <article class="item-card glass">
            <div class="item-top">
              <div class="emblem">${esc(c.emblem)}</div>
              <div>
                <h3>${esc(c.name)} ${c.is_capital?'★':''}</h3>
                <span class="muted small">${esc(d.states.find(s=>s.id===c.state_id)?.name||'Государство')}</span>
              </div>
            </div>
            <p>${esc(c.description||'Описание пока не добавлено.')}</p>
            <div class="row-actions">
              ${me?(d.cityMembership===c.id?'<span class="tag">Ваш город</span>':btn('Вступить',`joinCity(${c.id})`,'button button-quiet')):''}
              ${me?.isAdmin||me?.id===c.founder_id?btn('Удалить',`removeCity(${c.id})`,'button button-danger'):''}
            </div>
          </article>
        `).join('')}
      </div>
    `:`
      <div class="empty glass">
        <div class="empty-icon">⌂</div>
        <h3>Городов пока нет</h3>
        <p>Основать первый город можно внутри существующего государства.</p>
      </div>
    `}
  `;
}

function newState(){
  if(!requireLogin())return;

  modal('Основать государство',`
    <form id="stateForm">
      ${field('Название','name','Название государства')}
      ${field('Флаг или эмблема','emblem','Например: 🏳️')}
      ${area('Описание','description','Расскажите о государстве')}
      <button class="button">Основать</button>
    </form>
  `);

  document.getElementById('stateForm').onsubmit=async e=>{
    e.preventDefault();
    try{
      await api('/world/states',{
        method:'POST',
        body:JSON.stringify(Object.fromEntries(new FormData(e.target)))
      });
      closeModal();
      toast('Государство основано');
      world();
    }catch(x){
      toast(x.message);
    }
  };
}

function newCity(){
  if(!requireLogin())return;

  if(!worldCache?.states.length){
    toast('Сначала должно появиться государство.');
    return;
  }

  modal('Основать город',`
    <form id="cityForm">
      <div class="field">
        <label>Государство</label>
        <select name="state_id" required>
          ${worldCache.states.map(s=>`<option value="${s.id}">${esc(s.name)}</option>`).join('')}
        </select>
      </div>
      ${field('Название города','name','Название')}
      ${field('Герб или эмблема','emblem','Например: 🏙️')}
      ${area('Описание','description','Расскажите о городе')}
      <button class="button">Основать город</button>
    </form>
  `);

  document.getElementById('cityForm').onsubmit=async e=>{
    e.preventDefault();
    try{
      await api('/world/cities',{
        method:'POST',
        body:JSON.stringify(Object.fromEntries(new FormData(e.target)))
      });
      closeModal();
      toast('Город основан');
      world();
    }catch(x){
      toast(x.message);
    }
  };
}

async function joinState(id){
  if(!requireLogin())return;
  try{
    await api(`/world/states/${id}/join`,{method:'POST'});
    toast('Вы вступили в государство');
    world();
  }catch(e){
    toast(e.message);
  }
}

async function joinCity(id){
  if(!requireLogin())return;
  try{
    await api(`/world/cities/${id}/join`,{method:'POST'});
    toast('Вы вступили в город');
    world();
  }catch(e){
    toast(e.message);
  }
}

async function removeState(id){
  if(!confirm('Удалить государство вместе со всеми городами?'))return;
  try{
    await api('/world/states/'+id,{method:'DELETE'});
    world();
  }catch(e){
    toast(e.message);
  }
}

async function removeCity(id){
  if(!confirm('Удалить город?'))return;
  try{
    await api('/world/cities/'+id,{method:'DELETE'});
    world();
  }catch(e){
    toast(e.message);
  }
}

async function stateDetails(id){
  const s=worldCache.states.find(x=>x.id===id);
  const cities=worldCache.cities.filter(c=>c.state_id===id);

  modal(s.name,`
    <div class="item-top">
      <div class="emblem">${esc(s.emblem)}</div>
      <div>
        <span class="muted small">${s.members_count} участников · ${s.cities_count} городов</span>
      </div>
    </div>
    <p class="muted">${esc(s.description||'Нет описания.')}</p>
    <div class="divider"></div>
    <h3>Города</h3>
    ${cities.length?cities.map(c=>`
      <div class="list-row">
        <div>
          <strong>${esc(c.emblem)} ${esc(c.name)} ${c.is_capital?'★ Столица':''}</strong>
          <p>${esc(c.description)}</p>
        </div>
        ${me?.isAdmin||s.founder_id===me?.id?btn(c.is_capital?'Столица':'Назначить столицей',`setCapital(${c.id})`,'button button-quiet'):''}
      </div>
    `).join(''):'<p class="muted">Городов пока нет.</p>'}
  `);
}

async function setCapital(id){
  try{
    await api(`/world/cities/${id}/capital`,{method:'POST'});
    closeModal();
    await world();
    toast('Столица назначена');
  }catch(e){
    toast(e.message);
  }
}

async function profile(){
  if(!requireLogin())return;

  const p=(await api('/profile')).profile;

  app.innerHTML=`
    <div class="section-head">
      <div>
        <div class="eyebrow">ACCOUNT</div>
        <h2>Профиль игрока</h2>
        <p>${esc(me.email)}</p>
      </div>
    </div>

    <section class="panel glass">
      <form id="profileForm">
        ${field('Ник Minecraft','minecraft_name','Ваш игровой ник','text',p.minecraft_name)}
        ${area('О себе','bio','Немного о себе',p.bio)}
        <button class="button">Сохранить профиль</button>
      </form>
      <p class="muted small" style="margin-top:18px">Почта подтверждена. Аккаунт сохраняет вход на этом устройстве.</p>
    </section>
  `;

  document.getElementById('profileForm').onsubmit=async e=>{
    e.preventDefault();
    try{
      await api('/profile',{
        method:'PUT',
        body:JSON.stringify(Object.fromEntries(new FormData(e.target)))
      });
      me=(await api('/me')).user;
      account();
      toast('Профиль сохранён');
    }catch(x){
      toast(x.message);
    }
  };
}

init();
