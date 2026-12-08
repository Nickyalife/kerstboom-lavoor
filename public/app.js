// Digitale kerstboom – frontend (vanilla JS, geen build nodig).
// Routes:  /                 startpagina: kies je groep
//          /<groep>          de kerstboom van die groep (deelbare link voor ouders)
//          /<groep>/beheer   groepsbeheer (beheercode van de groep, of admin)
//          /beheer           schoolbeheer (admin)

const $app = document.getElementById('app');
const PALETTE = [
  ['#e0474c', '#8e1619'], ['#3d7fd9', '#1b3f86'], ['#d9a52b', '#8a5d0c'], ['#9b59c9', '#55216f'],
  ['#2fa36a', '#145c37'], ['#e86f2c', '#8c3507'], ['#d94d8f', '#7a1749'], ['#2aa5b4', '#11585f'],
];
const LIGHTS = ['#ff5a5a', '#ffd34d', '#6fe37a', '#5ab8ff', '#ff8af0', '#ffffff'];

// Uitleg bij de instelbare teksten van een groep (zelfde sleutels als CLASS_TEXTS op de server).
const TEXT_FIELDS = [
  ['title', 'Titel van de kerstboom', 'Leeg = "{evenement} {groep}"'],
  ['intro', 'Tekst voor de ouders', ''],
  ['itemSingular', 'Woord voor één activiteit', 'Bijv. hapje, taak, activiteit'],
  ['itemPlural', 'Woord voor meerdere', 'Bijv. hapjes, taken, activiteiten'],
  ['question', 'Vraag bij het kiezen', '{naam} wordt de naam van het kind'],
  ['listTitle', 'Kop boven de lijst', ''],
  ['customLabel', 'Knop voor zelf invullen', ''],
  ['customPlaceholder', 'Voorbeeldtekst bij zelf invullen', ''],
  ['doneMessage', 'Melding na kiezen', '{naam} wordt de naam van het kind'],
];
const SETTING_FIELDS = [
  ['eventName', 'Naam van het evenement', 'Bijv. Kerstontbijt, Kerstdiner, Paasontbijt'],
  ['schoolName', 'Naam van de school', ''],
  ['homeIntro', 'Tekst op de startpagina', ''],
];

const state = { token: localStorage.getItem('kb_token'), me: null, cls: null, settings: null, poll: null };

// ---------------- hulpjes ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 10);
const fill = (tpl, naam) => String(tpl || '').replaceAll('{naam}', naam);
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
const classUrl = (id) => `${location.origin}/${encodeURIComponent(id)}`;
const titleOf = (cls) => cls.title || `${state.settings?.eventName || 'Kerstontbijt'} ${cls.name.toLowerCase().startsWith('groep') ? cls.name.toLowerCase() : cls.name}`;

// Bewerksleutels: alleen het toestel dat een keuze maakte, mag die zelf nog wijzigen.
const keys = JSON.parse(localStorage.getItem('kb_keys') || '{}');
const keyFor = (classId, childId) => keys[`${classId}/${childId}`];
function saveKey(classId, childId, key) {
  if (key) keys[`${classId}/${childId}`] = key;
  else delete keys[`${classId}/${childId}`];
  localStorage.setItem('kb_keys', JSON.stringify(keys));
}

// Toegangstokens per groep (als een groep met een wachtwoord is afgeschermd).
const access = JSON.parse(localStorage.getItem('kb_access') || '{}');
function saveAccess(classId, token) {
  if (token) access[classId] = token;
  else delete access[classId];
  localStorage.setItem('kb_access', JSON.stringify(access));
}

async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (state.token) headers.authorization = `Bearer ${state.token}`;
  const m = path.match(/^classes\/([^/?]+)/);
  const classId = m && decodeURIComponent(m[1]);
  if (classId && access[classId]) headers['x-access-token'] = access[classId];
  const res = await fetch(`/api/${path}`, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Er ging iets mis (${res.status}).`);
    err.status = res.status;
    err.data = data;
    if (data.needsAccess && classId) saveAccess(classId, null); // verlopen of wachtwoord gewijzigd
    throw err;
  }
  return data;
}

function toast(msg, isErr = false) {
  document.querySelectorAll('.toast').forEach((t) => t.remove());
  const t = document.createElement('div');
  t.className = `toast${isErr ? ' err' : ''}`;
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), isErr ? 5000 : 2600);
}

async function copyText(text, msg = 'Gekopieerd 📋') {
  try {
    await navigator.clipboard.writeText(text);
    toast(msg);
  } catch {
    prompt('Kopieer deze tekst:', text);
  }
}

async function shareLink(cls) {
  const url = classUrl(cls.id);
  const text = `🎄 ${titleOf(cls)}: kies hier wat je kind meeneemt!`;
  if (navigator.share) {
    try {
      return await navigator.share({ title: titleOf(cls), text, url });
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  copyText(`${text}\n${url}`, 'Link gekopieerd! Plak hem in de groepsapp.');
}

function setToken(token) {
  state.token = token;
  if (token) localStorage.setItem('kb_token', token);
  else localStorage.removeItem('kb_token');
}

async function loadMe() {
  if (!state.token) return (state.me = { role: null });
  try {
    state.me = await api('me');
    if (!state.me.role) setToken(null);
  } catch {
    state.me = { role: null };
  }
  return state.me;
}

const isAdmin = () => state.me?.role === 'admin';
const canManage = (classId) => isAdmin() || (state.me?.role === 'teacher' && state.me.classId === classId);

function go(path) {
  if (window.onbeforeunload?.() && !confirm('Je hebt niet-opgeslagen wijzigingen. Toch weggaan?')) return;
  history.pushState(null, '', path);
  router();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-link]');
  if (a && !e.metaKey && !e.ctrlKey) {
    e.preventDefault();
    go(a.getAttribute('href'));
  }
});
window.addEventListener('popstate', router);
let lastCols = maxCols();
window.addEventListener('resize', () => {
  clearTimeout(state.resizeT);
  state.resizeT = setTimeout(() => {
    const parts = location.pathname.split('/').filter(Boolean);
    if (maxCols() !== lastCols && parts.length === 1 && parts[0] !== 'beheer' && !document.querySelector('.sheet-bg')) {
      lastCols = maxCols();
      renderClass(decodeURIComponent(parts[0]), { quiet: true });
    }
  }, 250);
});

// ---------------- sneeuw ----------------
(function snow() {
  const el = document.getElementById('snow');
  for (let i = 0; i < 18; i++) {
    const s = document.createElement('span');
    s.textContent = '❄';
    s.style.left = `${Math.random() * 100}%`;
    s.style.fontSize = `${10 + Math.random() * 16}px`;
    s.style.animationDuration = `${9 + Math.random() * 12}s`;
    s.style.animationDelay = `${-Math.random() * 20}s`;
    el.appendChild(s);
  }
})();

// ---------------- router ----------------
async function router() {
  window.onbeforeunload = null;
  state.finder = '';
  clearInterval(state.poll);
  closeSheet();
  const parts = decodeURIComponent(location.pathname).split('/').filter(Boolean);
  $app.innerHTML = '<div class="spinner">🎄</div>';
  window.scrollTo(0, 0);
  const [, settings] = await Promise.all([loadMe(), api('settings').catch(() => ({}))]);
  state.settings = settings;
  if (!parts.length) return renderHome();
  if (parts[0] === 'beheer') return renderAdmin();
  if (parts[1] === 'beheer') return renderClassAdmin(parts[0]);
  return renderClass(parts[0]);
}

// ---------------- startpagina ----------------
async function renderHome() {
  const s = state.settings;
  document.title = `${s.eventName || 'Kerstontbijt'} – kies je groep`;
  let classes = [];
  try {
    classes = await api('classes');
  } catch (e) {
    $app.innerHTML = `<div class="card"><div class="notice err">${esc(e.message)}</div></div>`;
    return;
  }
  const tiles = classes
    .map((c, i) => {
      const pct = c.total ? Math.round((c.chosen / c.total) * 100) : 0;
      return `<a class="class-tile" href="/${encodeURIComponent(c.id)}" data-link>
        <span class="ball">${c.protected ? '🔒' : ['🔴', '🟡', '🔵', '🟣', '🟢', '🟠'][i % 6]}</span>
        <b>${esc(c.name)}</b>
        <small>${c.total ? `${c.chosen} van ${c.total} gekozen` : 'nog niet ingericht'}${c.locked ? ' · gesloten' : ''}</small>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </a>`;
    })
    .join('');
  $app.innerHTML = `
    <div class="hero">
      <div class="big">🎄</div>
      <h1>${esc(s.eventName || 'Kerstontbijt')}</h1>
      ${s.schoolName ? `<p>${esc(s.schoolName)}</p>` : ''}
    </div>
    <div class="card">
      <h2>👋 Kies je groep</h2>
      <p class="lead">${esc(s.homeIntro)}</p>
      ${tiles ? `<div class="classes">${tiles}</div>` : `<div class="notice">Er zijn nog geen groepen aangemaakt. De beheerder van de school kan dat doen via <a href="/beheer" data-link>Beheer</a>.</div>`}
    </div>
    <footer><a href="/beheer" data-link>⚙️ Beheer</a></footer>`;
}

// ---------------- boom per groep ----------------
// Hoeveel ballen passen leesbaar naast elkaar? Op een telefoon 4, op een tablet/laptop meer.
function maxCols() {
  const w = Math.min(window.innerWidth, 640) - 36;
  return Math.max(3, Math.min(6, Math.floor(w / 86)));
}

// Rijen van de boom: eerst een punt (1, 2, 3, …), daarna afwisselend breed/smal,
// zodat ook een grote (combi)groep een nette, leesbare boom blijft.
function treeRows(n, max = maxCols()) {
  const ramp = [1, 2, 3, 3, 4, 4, 5, 5, 6].filter((c) => c <= max);
  const rows = [];
  let i = 0;
  for (let r = 0; i < n; r++) {
    const c = r < ramp.length ? ramp[r] : (r - ramp.length) % 2 ? max : max - 1;
    rows.push(Math.min(c, n - i));
    i += c;
  }
  // Laatste rij nooit veel smaller dan de rij erboven: schuif kinderen door.
  while (rows.length > 1 && rows[rows.length - 1] < rows[rows.length - 2] - 1) {
    rows[rows.length - 2]--;
    rows[rows.length - 1]++;
  }
  return rows;
}

function itemColor(cls, choice) {
  const idx = choice.itemId ? cls.items.findIndex((i) => i.id === choice.itemId) : -1;
  return PALETTE[(idx >= 0 ? idx : cls.items.length + choice.label.length) % PALETTE.length];
}

function treeHtml(cls) {
  const kids = cls.children;
  if (!kids.length) return `<div class="empty">Deze boom is nog leeg. De beheerder van de groep kan via ⚙️ de namen toevoegen.</div>`;
  const rows = treeRows(kids.length);
  const cols = Math.max(3, ...rows);
  let k = 0;
  const tiers = rows
    .map((count, r) => {
      const balls = kids
        .slice(k, (k += count))
        .map((kid) => {
          const ch = cls.choices[kid.id];
          // Lange namen kleiner zetten, zodat ze heel in de bal passen.
          const longest = Math.max(...kid.name.split(/[\s-]/).map((w) => w.length));
          const nf = longest <= 6 ? 0.19 : longest <= 8 ? 0.16 : longest <= 10 ? 0.135 : 0.11;
          const nmin = longest <= 9 ? 12 : 10;
          const nm = `<span class="nm" style="--nf:${nf};--nmin:${nmin}px">${esc(kid.name)}</span>`;
          if (!ch) {
            return `<button class="orn" data-kid="${kid.id}" aria-label="${esc(kid.name)}: ${esc(cls.itemSingular)} kiezen"><span class="ball">${nm}<span class="it">+ ${esc(cls.itemSingular)} kiezen</span></span></button>`;
          }
          const [bc, bd] = itemColor(cls, ch);
          return `<button class="orn done" style="--bc:${bc};--bd:${bd}" data-kid="${kid.id}" aria-label="${esc(kid.name)}: ${esc(ch.label)}"><span class="ball">${nm}<span class="it">${esc(ch.label)}</span></span></button>`;
        })
        .join('');
      const w = `calc(var(--o) * ${count + 0.9} + ${8 * (count - 1)}px)`;
      const tw = r === 0 ? '0%' : '20%';
      const lights = Array.from({ length: count * 2 + 1 }, (_, i) => `<i style="--c:${LIGHTS[(i + r) % LIGHTS.length]};--d:${(-((i * 7 + r * 3) % 10) / 5).toFixed(1)}s"></i>`).join('');
      return `<div class="tier" style="--w:${w};--tw:${tw}"><div class="leaf"></div><div class="lights">${lights}</div>${balls}</div>`;
    })
    .join('');
  return `<div class="tree-wrap"><div class="star">⭐</div><div class="tree" style="--cols:${cols}">${tiers}</div>
    <div class="trunk"></div>
    <div class="gifts">
      <div class="gift" style="width:74px;height:56px;background:#c8363a;--r:#f2d16b"></div>
      <div class="gift" style="width:50px;height:38px;background:#e3b94f;--r:#c8363a"></div>
      <div style="width:60px"></div>
      <div class="gift" style="width:86px;height:46px;background:#2f63b5;--r:#f2d16b"></div>
    </div></div>
    <div class="legend"><span><i class="l1"></i> Nog geen ${esc(cls.itemSingular)}</span><span><i class="l2"></i> ${esc(cap(cls.itemSingular))} gekozen ✓</span></div>`;
}

function listHtml(cls) {
  const rows = cls.children
    .map((kid) => {
      const ch = cls.choices[kid.id];
      const color = ch ? itemColor(cls, ch)[0] : '';
      return `<li><span class="dot${ch ? ' on' : ''}" style="${ch ? `--bc:${color}` : ''}"></span><span><b>${esc(kid.name)}</b> – ${ch ? `<span class="what">${esc(ch.label)}</span>` : '<em>nog niets gekozen</em>'}</span></li>`;
    })
    .join('');
  return `<div class="card">
    <h2>🍽️ ${esc(cls.listTitle)}</h2>
    <p class="lead">${esc(cls.intro)}</p>
    ${cls.locked ? '<div class="notice">🔒 De keuzes voor deze groep zijn gesloten.</div>' : ''}
    ${rows ? `<ul class="list">${rows}</ul>` : '<p class="muted">Nog geen kinderen in deze groep.</p>'}
    <div class="row-btns">
      <button class="btn gold" id="share">📤 Deel de kerstboom</button>
      <button class="btn" id="copy">📋 Kopieer lijst</button>
    </div>
  </div>`;
}

function renderAccessForm(id, name, then) {
  document.title = `${name} 🔒`;
  $app.innerHTML = `
    <a class="back" href="/" data-link>← Alle groepen</a>
    <div class="card">
      <h2>🔒 ${esc(name)}</h2>
      <p class="lead">Deze kerstboom is afgeschermd. Vul het wachtwoord in dat je van school of de leerkracht hebt gekregen.</p>
      <form class="inline" id="accessForm"><input type="password" id="accessPw" placeholder="Wachtwoord" autocomplete="current-password"><button class="btn green">Openen</button></form>
      <p class="muted" style="margin-top:16px">Beheerder van deze groep? <a href="/${encodeURIComponent(id)}/beheer" data-link>Log hier in</a>.</p>
    </div>`;
  $app.querySelector('#accessPw').focus();
  $app.querySelector('#accessForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('login', { method: 'POST', body: { classId: id, access: $app.querySelector('#accessPw').value } });
      saveAccess(id, r.token);
      then();
    } catch (err) {
      toast(err.message, true);
    }
  });
}

async function renderClass(id, { quiet = false } = {}) {
  let cls;
  try {
    cls = await api(`classes/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.data?.needsAccess) {
      clearInterval(state.poll);
      closeSheet();
      return renderAccessForm(id, e.data.name, () => renderClass(id));
    }
    if (quiet) return;
    $app.innerHTML = `<a class="back" href="/" data-link>← Alle groepen</a><div class="card"><div class="notice err">${esc(e.message)}</div></div>`;
    return;
  }
  state.cls = cls;
  document.title = `${titleOf(cls)} 🎄`;
  const done = cls.children.filter((k) => cls.choices[k.id]).length;
  $app.innerHTML = `
    <a class="back" href="/" data-link>← Alle groepen</a>
    <div class="top">
      <div class="grow">
        <h1>🎄 ${esc(titleOf(cls))}</h1>
        <p>${esc(cls.name)} · ${done} van ${cls.children.length} ${esc(cls.itemPlural)} gekozen</p>
      </div>
      <a class="round" href="/${encodeURIComponent(cls.id)}/beheer" data-link aria-label="Beheer van deze groep">⚙️</a>
    </div>
    ${cls.children.length > 12 ? `<div class="finder"><input type="search" id="finder" placeholder="🔎 Zoek de naam van je kind" autocomplete="off" enterkeyhint="search"></div>` : ''}
    ${treeHtml(cls)}
    ${listHtml(cls)}
    <footer>Tik op een kerstbal om te kiezen wat je kind meeneemt.</footer>`;

  $app.querySelectorAll('.orn').forEach((b) => b.addEventListener('click', () => openChoice(b.dataset.kid)));
  const finder = $app.querySelector('#finder');
  if (finder) {
    if (state.finder) finder.value = state.finder;
    const apply = (scroll) => {
      const q = finder.value.trim().toLowerCase();
      state.finder = finder.value;
      const balls = [...$app.querySelectorAll('.orn')];
      const hits = balls.filter((b) => q && cls.children.find((k) => k.id === b.dataset.kid).name.toLowerCase().includes(q));
      balls.forEach((b) => {
        b.classList.toggle('dim', !!q && !hits.includes(b));
        b.classList.toggle('hit', hits.includes(b));
      });
      if (scroll && hits.length) hits[0].scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    finder.addEventListener('input', () => apply(false));
    finder.addEventListener('keydown', (e) => e.key === 'Enter' && (finder.blur(), apply(true)));
    finder.addEventListener('change', () => apply(true));
    apply(false);
  }
  $app.querySelector('#share').addEventListener('click', () => shareLink(cls));
  $app.querySelector('#copy').addEventListener('click', () => {
    const lines = cls.children.map((k) => `• ${k.name} – ${cls.choices[k.id]?.label || 'nog niets gekozen'}`);
    copyText(`🎄 ${titleOf(cls)}\n\n${lines.join('\n')}`, 'Lijst gekopieerd 📋');
  });

  if (!quiet) {
    state.poll = setInterval(() => {
      if (!document.querySelector('.sheet-bg') && document.visibilityState === 'visible') renderClass(id, { quiet: true });
    }, 20000);
  }
}

// ---------------- sheets ----------------
function openSheet(html) {
  closeSheet();
  const bg = document.createElement('div');
  bg.className = 'sheet-bg';
  bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true">${html}</div>`;
  bg.addEventListener('click', (e) => {
    if (e.target === bg || e.target.closest('[data-close]')) closeSheet();
  });
  document.body.appendChild(bg);
  document.body.style.overflow = 'hidden';
  return bg.querySelector('.sheet');
}
function closeSheet() {
  document.querySelectorAll('.sheet-bg').forEach((s) => s.remove());
  document.body.style.overflow = '';
}
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeSheet());

// Ouder kiest een activiteit voor een kind. Een gemaakte keuze kan alleen
// hetzelfde toestel of de groepsbeheerder nog wijzigen.
function openChoice(kidId) {
  const cls = state.cls;
  const kid = cls.children.find((k) => k.id === kidId);
  const current = cls.choices[kidId];
  const manager = canManage(cls.id);
  const editKey = keyFor(cls.id, kidId);
  const head = `<div class="sheet-head"><div class="grow"><h2>${esc(kid.name)}</h2><p>${esc(fill(cls.question, kid.name))}</p></div><button class="x" data-close aria-label="Sluiten">✕</button></div>`;

  if (cls.locked && !manager) {
    openSheet(`${head}<div class="notice">🔒 De keuzes voor deze groep zijn gesloten.${current ? `<br><br>${esc(kid.name)}: <b>${esc(current.label)}</b>` : ''}</div>`);
    return;
  }
  if (current && !manager && !editKey) {
    openSheet(`${head}
      <div class="opt sel" style="cursor:default"><span class="tick"></span><span class="grow">${esc(current.label)}<small>al gekozen</small></span></div>
      <div class="notice" style="margin-top:14px">🔒 Voor ${esc(kid.name)} is al gekozen. Een keuze kan niet door iemand anders worden overschreven. Klopt het niet? Vraag de beheerder van de groep om het aan te passen.</div>`);
    return;
  }

  const takenBy = {};
  for (const k of cls.children) {
    const ch = cls.choices[k.id];
    if (ch?.itemId && k.id !== kidId) (takenBy[ch.itemId] ||= []).push(k.name);
  }
  let selected = current?.itemId || (current ? '__custom' : null);

  const useList = cls.mode !== 'free';
  const useFree = cls.mode !== 'list';
  if (!useList) selected = '__custom';
  const opts = (useList ? cls.items : [])
    .map((it) => {
      const who = takenBy[it.id] || [];
      const full = it.max > 0 && who.length >= it.max;
      const left = it.max > 0 ? it.max - who.length : null;
      const sub = full ? `al gekozen door ${who.join(', ')}` : it.max > 1 ? `nog ${left} van ${it.max} over` : it.max === 0 && who.length ? `ook gekozen door ${who.join(', ')}` : '';
      return `<button class="opt${selected === it.id ? ' sel' : ''}" data-opt="${it.id}" ${full ? 'disabled' : ''}>
        <span class="tick"></span><span class="grow">${esc(it.name)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
    })
    .join('');
  const custom = !useList
    ? `<input type="text" id="custom" placeholder="${esc(cls.customPlaceholder)}" maxlength="60" value="${esc(current && !current.itemId ? current.label : '')}">`
    : useFree
    ? `<button class="opt${selected === '__custom' ? ' sel' : ''}" data-opt="__custom"><span class="tick"></span><span class="grow">${esc(cls.customLabel)}</span></button>
       <input type="text" id="custom" placeholder="${esc(cls.customPlaceholder)}" maxlength="60" value="${esc(current && !current.itemId ? current.label : '')}" style="${selected === '__custom' ? '' : 'display:none'}">`
    : '';

  const sheet = openSheet(`${head}
    ${cls.mode === 'list' && !cls.items.length ? `<div class="notice">De beheerder heeft nog geen ${esc(cls.itemPlural)} klaargezet.</div>` : ''}
    ${!current && !manager ? `<p class="muted" style="margin-top:0">Let op: na opslaan kan alleen jij (op dit toestel) of de beheerder van de groep dit nog wijzigen.</p>` : ''}
    <div class="options">${opts}${custom}</div>
    <div class="savebar">
      ${current ? '<button class="btn red" id="clear">Keuze wissen</button>' : ''}
      <button class="btn green" id="save">Opslaan</button>
    </div>`);

  const customInput = sheet.querySelector('#custom');
  if (!useList) setTimeout(() => customInput.focus(), 250);
  sheet.querySelectorAll('[data-opt]').forEach((b) =>
    b.addEventListener('click', () => {
      selected = b.dataset.opt;
      sheet.querySelectorAll('[data-opt]').forEach((x) => x.classList.toggle('sel', x === b));
      if (customInput) {
        customInput.style.display = selected === '__custom' ? '' : 'none';
        if (selected === '__custom') customInput.focus();
      }
    })
  );
  const path = `classes/${encodeURIComponent(cls.id)}/choices/${kidId}`;
  sheet.querySelector('#save').addEventListener('click', async (e) => {
    if (!selected) return toast(`Kies eerst een ${cls.itemSingular}.`, true);
    if (selected === '__custom' && !customInput.value.trim()) return toast('Vul eerst in wat je meeneemt.', true);
    const body = selected === '__custom' ? { custom: customInput.value } : { itemId: selected };
    body.editKey = editKey;
    e.target.disabled = true;
    try {
      const r = await api(path, { method: 'PUT', body });
      if (r.editKey) saveKey(cls.id, kidId, r.editKey);
      closeSheet();
      toast(fill(cls.doneMessage, kid.name));
      renderClass(cls.id, { quiet: true });
    } catch (err) {
      e.target.disabled = false;
      toast(err.message, true);
      if (err.status === 409) {
        closeSheet();
        renderClass(cls.id, { quiet: true });
      }
    }
  });
  sheet.querySelector('#clear')?.addEventListener('click', async () => {
    if (!confirm(`Keuze van ${kid.name} wissen?`)) return;
    try {
      await api(path, { method: 'DELETE', body: { editKey } });
      saveKey(cls.id, kidId, null);
      closeSheet();
      renderClass(cls.id, { quiet: true });
    } catch (err) {
      toast(err.message, true);
    }
  });
}

// ---------------- groepsbeheer ----------------
async function renderClassAdmin(id) {
  let cls;
  try {
    cls = await api(`classes/${encodeURIComponent(id)}`);
  } catch (e) {
    if (e.data?.needsAccess) {
      cls = { id, name: e.data.name, hasCode: e.data.hasCode, itemPlural: 'activiteiten' };
    } else {
      $app.innerHTML = `<a class="back" href="/" data-link>← Alle groepen</a><div class="card"><div class="notice err">${esc(e.message)}</div></div>`;
      return;
    }
  }
  if (!cls.children && canManage(id)) return renderClassAdmin(id);
  state.cls = cls;
  document.title = `Beheer ${cls.name}`;
  const back = `<a class="back" href="/${encodeURIComponent(cls.id)}" data-link>← Terug naar de boom</a>`;

  if (!canManage(cls.id)) {
    $app.innerHTML = `${back}
      <div class="card">
        <h2>⚙️ Beheer ${esc(cls.name)}</h2>
        <p class="lead">Log in met de beheercode van deze groep. Daarmee stel je de namen, ${esc(cls.itemPlural)} en teksten in.</p>
        ${cls.hasCode ? '' : '<div class="notice">Voor deze groep is nog geen beheercode ingesteld. Vraag de beheerder van de school om er een in te stellen.</div><br>'}
        <form class="inline" id="login"><input type="password" id="code" placeholder="Beheercode" autocomplete="current-password"><button class="btn green">Inloggen</button></form>
        <p class="muted" style="margin-top:18px">Beheerder van de school? <a href="/beheer" data-link>Log hier in</a>.</p>
      </div>`;
    $app.querySelector('#code').focus();
    $app.querySelector('#login').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('login', { method: 'POST', body: { classId: cls.id, code: $app.querySelector('#code').value } });
        setToken(r.token);
        await loadMe();
        renderClassAdmin(id);
      } catch (err) {
        toast(err.message, true);
      }
    });
    return;
  }

  // Werkkopie; pas bij "Opslaan" naar de server.
  const draft = {
    name: cls.name,
    mode: cls.mode,
    locked: cls.locked,
    children: cls.children.map((k) => ({ ...k })),
    items: cls.items.map((i) => ({ ...i })),
  };
  for (const [k] of TEXT_FIELDS) draft[k] = cls[k];
  let dirty = false;

  const moveBtns = (list, i) =>
    `<span class="moves"><button class="ic" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Omhoog">▲</button><button class="ic" data-down="${i}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Omlaag">▼</button></span>`;

  function draw() {
    const P = esc(draft.itemPlural || 'activiteiten');
    const kids = draft.children
      .map((k, i) => {
        const ch = cls.choices[k.id];
        return `<div class="edit-row" data-list="children" data-i="${i}">${moveBtns(draft.children, i)}
          <div class="mid"><input type="text" data-field="name" value="${esc(k.name)}" maxlength="40"><small>${ch ? `🎁 ${esc(ch.label)} <button class="linkbtn" data-clear="${k.id}">wissen</button>` : `nog geen ${esc(draft.itemSingular)}`}</small></div>
          <button class="ic del" data-del="${i}" aria-label="Verwijderen">🗑️</button></div>`;
      })
      .join('');
    const items = draft.items
      .map(
        (it, i) => `<div class="edit-row" data-list="items" data-i="${i}">${moveBtns(draft.items, i)}
          <div class="mid"><input type="text" data-field="name" value="${esc(it.name)}" maxlength="60"></div>
          <input type="number" data-field="max" min="0" max="99" value="${it.max}" title="Hoe vaak mag dit gekozen worden? 0 = onbeperkt" aria-label="Maximaal aantal">
          <button class="ic del" data-del="${i}" aria-label="Verwijderen">🗑️</button></div>`
      )
      .join('');
    const texts = TEXT_FIELDS.map(
      ([k, label, hint]) => `<label class="field"><span>${label}</span><input type="text" data-text="${k}" value="${esc(draft[k])}" placeholder="${esc(k === 'title' ? titleOf({ ...cls, title: '' }) : '')}">${hint ? `<small>${esc(hint)}</small>` : ''}</label>`
    ).join('');

    $app.innerHTML = `${back}
      <div class="top"><div class="grow"><h1>⚙️ Beheer ${esc(cls.name)}</h1><p>${isAdmin() ? 'Ingelogd als beheerder school' : 'Ingelogd als beheerder van deze groep'}</p></div></div>

      <div class="card">
        <h2>🔗 Deelbare link</h2>
        <p class="lead">Deel deze link met de ouders van ${esc(cls.name)}. Ze komen direct bij jullie kerstboom.</p>
        <div class="linkbox">${esc(classUrl(cls.id))}</div>
        <div class="row-btns"><button class="btn gold small" id="shareLink">📤 Delen</button><button class="btn small" id="copyLink">📋 Kopieer link</button></div>
      </div>

      <div class="card">
        <h2>👧👦 Kinderen (${draft.children.length})</h2>
        ${kids || '<p class="muted">Nog geen kinderen.</p>'}
        <form class="inline" id="addKid" style="margin-top:12px"><input type="text" id="kidName" placeholder="Naam van een kind" maxlength="40"><button class="btn green">＋</button></form>
        <details style="margin-top:10px"><summary class="muted">Hele klassenlijst plakken</summary>
          <textarea id="kidPaste" placeholder="Eén naam per regel"></textarea>
          <button class="btn small" id="kidPasteBtn" style="margin-top:8px">Namen toevoegen</button></details>
      </div>

      <div class="card">
        <h2>🎯 Hoe kiezen ouders?</h2>
        ${[
          ['free', '✍️ Vrij invullen', 'Ouders typen zelf wat ze maken of meenemen.'],
          ['list', '📋 Vaste lijst', `Ouders kiezen uit ${P} die jij vooraf klaarzet.`],
          ['both', '🔀 Combinatie', `Ouders kiezen uit de lijst óf vullen zelf iets in.`],
        ]
          .map(([v, label, hint]) => `<label class="opt mode${draft.mode === v ? ' sel' : ''}"><input type="radio" name="mode" value="${v}" ${draft.mode === v ? 'checked' : ''}><span class="tick"></span><span class="grow">${label}<small>${hint}</small></span></label>`)
          .join('')}
        <label class="check" style="margin-top:14px"><input type="checkbox" id="locked" ${draft.locked ? 'checked' : ''}> Keuzes sluiten (ouders kunnen alleen nog kijken)</label>
      </div>

      ${draft.mode === 'free' ? '' : `<div class="card">
        <h2>🥐 ${cap(P)} (${draft.items.length})</h2>
        <p class="lead">Het getal = hoe vaak iets gekozen mag worden (0 = onbeperkt).</p>
        ${items || `<p class="muted">Nog geen ${P}.</p>`}
        <form class="inline" id="addItem" style="margin-top:12px"><input type="text" id="itemName" placeholder="Bijv. Croissants" maxlength="60"><button class="btn green">＋</button></form>
        <details style="margin-top:10px"><summary class="muted">Hele lijst plakken</summary>
          <textarea id="itemPaste" placeholder="Eén per regel. Optioneel aantal erachter, bijv.:&#10;Croissants ; 2&#10;Fruitsalade"></textarea>
          <button class="btn small" id="itemPasteBtn" style="margin-top:8px">Toevoegen</button></details>
      </div>`}

      <div class="card">
        <h2>✏️ Teksten</h2>
        <label class="field"><span>Naam van de groep</span><input type="text" id="className" value="${esc(draft.name)}" maxlength="40"><small>De link blijft hetzelfde.</small></label>
        ${texts}
      </div>

      <div class="card">
        <h2>🔒 Toegang tot de pagina</h2>
        <p class="lead">${cls.protected
          ? 'De boom van deze groep is <b>afgeschermd</b>. Ouders vullen eenmalig het wachtwoord in (het toestel onthoudt het 60 dagen). Deel het wachtwoord samen met de link.'
          : 'De boom is nu <b>open</b> voor iedereen met de link. Stel een wachtwoord in om de pagina af te schermen.'}</p>
        <form class="inline" id="accessSet"><input type="text" id="accessNew" placeholder="${cls.protected ? 'Nieuw wachtwoord' : 'Wachtwoord (min. 4 tekens)'}" autocomplete="off"><button class="btn green">${cls.protected ? 'Wijzig' : 'Instellen'}</button></form>
        ${cls.protected ? '<p class="muted" style="margin:8px 0 0">Na wijzigen moeten ouders het nieuwe wachtwoord invullen.</p><div class="row-btns"><button class="btn small red" id="accessOff">🔓 Afscherming uitzetten</button></div>' : ''}
      </div>

      <div class="card">
        <h2>🔑 Beheercode</h2>
        <p class="lead">Wijzig de code waarmee je deze pagina opent.</p>
        <form class="inline" id="codeForm"><input type="password" id="newCode" placeholder="Nieuwe beheercode (min. 4 tekens)" autocomplete="new-password"><button class="btn green">Wijzig</button></form>
        <hr class="dash">
        <div class="row-btns" style="margin-top:0">
          <button class="btn red small" id="reset">Alle keuzes wissen</button>
          <button class="btn small" id="logout">Uitloggen</button>
        </div>
      </div>

      <div class="savebar page"><button class="btn green" id="saveAll">💾 Alles opslaan</button></div>`;
    bind();
  }

  function sync() {
    draft.name = $app.querySelector('#className').value;
    draft.mode = $app.querySelector('[name=mode]:checked').value;
    draft.locked = $app.querySelector('#locked').checked;
    $app.querySelectorAll('[data-text]').forEach((inp) => (draft[inp.dataset.text] = inp.value));
    $app.querySelectorAll('.edit-row').forEach((row) => {
      const obj = draft[row.dataset.list][+row.dataset.i];
      row.querySelectorAll('[data-field]').forEach((inp) => (obj[inp.dataset.field] = inp.type === 'number' ? Math.max(0, parseInt(inp.value, 10) || 0) : inp.value));
    });
  }

  // Opnieuw tekenen. Handlers die de lijst al hebben aangepast, geven synced=true mee:
  // anders zou het oude scherm de zojuist gewijzigde lijst weer overschrijven.
  const redraw = (synced = false) => {
    if (!synced) sync();
    dirty = true;
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
  };

  function bind() {
    $app.addEventListener('input', () => (dirty = true), { once: true });
    $app.querySelector('#shareLink').addEventListener('click', () => shareLink({ ...cls, ...draft }));
    $app.querySelector('#copyLink').addEventListener('click', () => copyText(classUrl(cls.id), 'Link gekopieerd 🔗'));
    $app.querySelectorAll('.edit-row').forEach((row) => {
      const list = draft[row.dataset.list];
      const i = +row.dataset.i;
      row.querySelector('[data-up]').addEventListener('click', () => { sync(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; redraw(true); });
      row.querySelector('[data-down]').addEventListener('click', () => { sync(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; redraw(true); });
      row.querySelector('[data-del]').addEventListener('click', () => {
        sync();
        const chosen = row.dataset.list === 'children' && cls.choices[list[i].id];
        if (chosen && !confirm(`${list[i].name} heeft al gekozen. Toch verwijderen?`)) return;
        list.splice(i, 1);
        redraw(true);
      });
      row.querySelector('[data-clear]')?.addEventListener('click', async (e) => {
        const kidId = e.target.dataset.clear;
        if (!confirm(`Keuze van ${list[i].name} wissen? Daarna kan er opnieuw gekozen worden.`)) return;
        try {
          await api(`classes/${encodeURIComponent(cls.id)}/choices/${kidId}`, { method: 'DELETE', body: {} });
          delete cls.choices[kidId];
          redraw();
          toast('Keuze gewist');
        } catch (err) { toast(err.message, true); }
      });
    });
    const addFrom = (form, input, list, make) =>
      $app.querySelector(form).addEventListener('submit', (e) => {
        e.preventDefault();
        const v = $app.querySelector(input).value.trim();
        if (!v) return;
        sync();
        list.push(make(v));
        redraw(true);
        $app.querySelector(input).focus();
      });
    addFrom('#addKid', '#kidName', draft.children, (name) => ({ id: uid(), name }));
    if ($app.querySelector('#addItem')) addFrom('#addItem', '#itemName', draft.items, (name) => ({ id: uid(), name, max: 1 }));
    $app.querySelectorAll('[name=mode]').forEach((r) => r.addEventListener('change', () => redraw()));
    $app.querySelector('#kidPasteBtn').addEventListener('click', () => {
      sync();
      $app.querySelector('#kidPaste').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((name) => draft.children.push({ id: uid(), name }));
      redraw(true);
    });
    $app.querySelector('#itemPasteBtn')?.addEventListener('click', () => {
      sync();
      $app.querySelector('#itemPaste').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((line) => {
        const m = line.match(/^(.*?)(?:\s*[;|\t]\s*(\d+))?$/);
        draft.items.push({ id: uid(), name: m[1].trim(), max: m[2] !== undefined ? +m[2] : 1 });
      });
      redraw(true);
    });
    $app.querySelector('#saveAll').addEventListener('click', async (e) => {
      sync();
      e.target.disabled = true;
      try {
        const saved = await api(`classes/${encodeURIComponent(cls.id)}`, { method: 'PUT', body: draft });
        Object.assign(cls, saved);
        redraw();
        dirty = false;
        toast('Opgeslagen ✓');
      } catch (err) {
        e.target.disabled = false;
        toast(err.message, true);
      }
    });
    const setAccess = async (password) => {
      try {
        const r = await api(`classes/${encodeURIComponent(cls.id)}/access`, { method: 'PUT', body: { password } });
        cls.protected = r.protected;
        toast(r.protected ? 'Pagina afgeschermd met wachtwoord 🔒' : 'Afscherming uitgezet 🔓');
        redraw();
      } catch (err) { toast(err.message, true); }
    };
    $app.querySelector('#accessSet').addEventListener('submit', (e) => {
      e.preventDefault();
      const pw = $app.querySelector('#accessNew').value.trim();
      if (!pw) return toast('Vul een wachtwoord in.', true);
      setAccess(pw);
    });
    $app.querySelector('#accessOff')?.addEventListener('click', () => {
      if (confirm('Afscherming uitzetten? Dan kan iedereen met de link de boom zien.')) setAccess('');
    });
    $app.querySelector('#codeForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api(`classes/${encodeURIComponent(cls.id)}/code`, { method: 'PUT', body: { code: $app.querySelector('#newCode').value } });
        $app.querySelector('#newCode').value = '';
        toast('Beheercode gewijzigd 🔑');
      } catch (err) { toast(err.message, true); }
    });
    $app.querySelector('#reset').addEventListener('click', async () => {
      if (!confirm('Weet je zeker dat je ALLE keuzes van deze groep wilt wissen?')) return;
      try {
        await api(`classes/${encodeURIComponent(cls.id)}/reset`, { method: 'POST' });
        cls.choices = {};
        redraw();
        toast('Alle keuzes gewist');
      } catch (err) { toast(err.message, true); }
    });
    $app.querySelector('#logout').addEventListener('click', () => {
      if (dirty && !confirm('Je hebt niet-opgeslagen wijzigingen. Toch uitloggen?')) return;
      setToken(null);
      go(`/${encodeURIComponent(cls.id)}`);
    });
  }

  window.onbeforeunload = () => (dirty ? true : undefined);
  draw();
}

// ---------------- schoolbeheer (admin) ----------------
async function renderAdmin() {
  window.onbeforeunload = null;
  document.title = 'Schoolbeheer';
  if (!isAdmin()) {
    const teacher = state.me?.role === 'teacher';
    $app.innerHTML = `
      <a class="back" href="/" data-link>← Alle groepen</a>
      <div class="card">
        <h2>⚙️ Schoolbeheer</h2>
        ${teacher ? `<div class="notice">Je bent ingelogd als beheerder van een groep. Die beheer je via <a href="/${encodeURIComponent(state.me.classId)}/beheer" data-link>het groepsbeheer</a>. Voor het aanmaken van groepen is het admin-wachtwoord nodig.</div><br>` : ''}
        <p class="lead">Log in met het admin-wachtwoord van de school.</p>
        <form class="inline" id="login"><input type="password" id="pw" placeholder="Wachtwoord" autocomplete="current-password"><button class="btn green">Inloggen</button></form>
      </div>`;
    $app.querySelector('#pw').focus();
    $app.querySelector('#login').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('login', { method: 'POST', body: { password: $app.querySelector('#pw').value } });
        setToken(r.token);
        router();
      } catch (err) {
        toast(err.message, true);
      }
    });
    return;
  }

  const classes = await api('classes');
  const s = state.settings;
  const rows = classes
    .map(
      (c, i) => `<div class="admin-class" data-id="${esc(c.id)}">
        <div class="grow"><b>${esc(c.name)}</b><br><small class="muted">/${esc(c.id)} · ${c.chosen}/${c.total} gekozen</small>
          ${c.hasCode ? '<span class="pill ok">code ingesteld</span>' : '<span class="pill lock">geen code</span>'} ${c.locked ? '<span class="pill lock">gesloten</span>' : ''} ${c.protected ? '<span class="pill">🔒 wachtwoord</span>' : ''}</div>
        <button class="ic" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Omhoog">▲</button>
        <button class="ic" data-move="1" ${i === classes.length - 1 ? 'disabled' : ''} aria-label="Omlaag">▼</button>
        <div class="row-btns" style="margin-top:0;width:100%">
          <a class="btn small gold" href="/${encodeURIComponent(c.id)}/beheer" data-link>⚙️ Inrichten</a>
          <a class="btn small" href="/${encodeURIComponent(c.id)}" data-link>🎄 Boom</a>
          <button class="btn small" data-rename>✏️ Naam</button>
          <button class="btn small" data-copy>🔗 Link</button>
          <button class="btn small" data-code>🔑 Code</button>
          <button class="btn small red" data-delete aria-label="Verwijderen">🗑️</button>
        </div>
      </div>`
    )
    .join('');
  const fields = SETTING_FIELDS.map(
    ([k, label, hint]) => `<label class="field"><span>${label}</span><input type="text" data-setting="${k}" value="${esc(s[k])}">${hint ? `<small>${esc(hint)}</small>` : ''}</label>`
  ).join('');

  $app.innerHTML = `
    <a class="back" href="/" data-link>← Alle groepen</a>
    <div class="top"><div class="grow"><h1>⚙️ Schoolbeheer</h1><p>Ingelogd als beheerder school</p></div><button class="btn small" id="logout">Uitloggen</button></div>

    <div class="card">
      <h2>🎄 Groepen (${classes.length})</h2>
      <p class="lead">Elke groep heeft een eigen kerstboom, een eigen <b>deelbare link</b> en een eigen <b>beheercode</b>. Met die code kan de beheerder van de groep (bijv. leerkracht of klassenouder) alles van die groep instellen: namen, activiteiten en teksten.</p>
      ${rows || '<p class="muted">Nog geen groepen.</p>'}
      <h3>Nieuwe groep</h3>
      <form id="newClass">
        <input type="text" id="newName" placeholder="Naam, bijv. Groep 4/5 of Groep 1/2b" maxlength="40">
        <div class="inline" style="margin-top:8px"><input type="text" id="newCode" placeholder="Beheercode (optioneel, min. 4 tekens)"><button class="btn green">Toevoegen</button></div>
      </form>
      ${classes.length ? '' : '<div class="row-btns"><button class="btn gold small" id="quick">⚡ Maak groep 1 t/m 8 aan</button></div>'}
    </div>

    <div class="card">
      <h2>🏫 Startpagina</h2>
      ${fields}
      <div class="row-btns"><button class="btn green" id="saveSettings">Opslaan</button></div>
    </div>`;

  $app.querySelector('#logout').addEventListener('click', () => { setToken(null); go('/'); });
  $app.querySelector('#saveSettings').addEventListener('click', async () => {
    const body = {};
    $app.querySelectorAll('[data-setting]').forEach((i) => (body[i.dataset.setting] = i.value));
    try {
      state.settings = await api('settings', { method: 'PUT', body });
      toast('Opgeslagen ✓');
    } catch (err) { toast(err.message, true); }
  });
  $app.querySelector('#newClass').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $app.querySelector('#newName').value.trim();
    const code = $app.querySelector('#newCode').value.trim();
    if (!name) return toast('Geef de groep een naam.', true);
    try {
      await api('classes', { method: 'POST', body: { name, code: code || undefined } });
      toast(`${name} aangemaakt`);
      renderAdmin();
    } catch (err) { toast(err.message, true); }
  });
  $app.querySelector('#quick')?.addEventListener('click', async () => {
    for (let g = 1; g <= 8; g++) await api('classes', { method: 'POST', body: { name: `Groep ${g}` } });
    toast('Groep 1 t/m 8 aangemaakt');
    renderAdmin();
  });
  $app.querySelectorAll('.admin-class').forEach((row) => {
    const id = row.dataset.id;
    const c = classes.find((x) => x.id === id);
    row.querySelector('[data-rename]').addEventListener('click', async () => {
      const name = prompt('Nieuwe naam voor deze groep (bijv. Groep 4/5 of Groep 1/2b).\nDe link blijft hetzelfde.', c.name);
      if (!name || !name.trim() || name.trim() === c.name) return;
      try {
        await api(`classes/${encodeURIComponent(id)}`, { method: 'PUT', body: { name } });
        toast('Naam gewijzigd ✓');
        renderAdmin();
      } catch (err) { toast(err.message, true); }
    });
    row.querySelector('[data-copy]').addEventListener('click', () => copyText(classUrl(id), `Link van ${c.name} gekopieerd 🔗`));
    row.querySelector('[data-code]').addEventListener('click', async () => {
      const code = prompt(`Beheercode voor ${c.name} (minimaal 4 tekens).\nLaat leeg om de code te verwijderen.`);
      if (code === null) return;
      try {
        await api(`classes/${encodeURIComponent(id)}/code`, { method: 'PUT', body: { code } });
        toast(code ? `Code voor ${c.name} ingesteld 🔑` : 'Code verwijderd');
        renderAdmin();
      } catch (err) { toast(err.message, true); }
    });
    row.querySelector('[data-delete]').addEventListener('click', async () => {
      if (!confirm(`${c.name} verwijderen, inclusief alle namen, activiteiten en keuzes?`)) return;
      try {
        await api(`classes/${encodeURIComponent(id)}`, { method: 'DELETE' });
        renderAdmin();
      } catch (err) { toast(err.message, true); }
    });
    row.querySelectorAll('[data-move]').forEach((b) =>
      b.addEventListener('click', async () => {
        const list = classes.map((x) => x.id);
        const i = list.indexOf(id);
        const j = i + Number(b.dataset.move);
        [list[i], list[j]] = [list[j], list[i]];
        await Promise.all(list.map((cid, order) => api(`classes/${encodeURIComponent(cid)}`, { method: 'PUT', body: { order } })));
        renderAdmin();
      })
    );
  });
}

router();
