// Digitale kerstboom – frontend (vanilla JS, geen build nodig).
// Routes:  /            startpagina: kies je groep
//          /<groep>     de kerstboom van die groep
//          /beheer      schoolbeheer (alleen admin)

const $app = document.getElementById('app');
const PALETTE = [
  ['#e0474c', '#8e1619'], ['#3d7fd9', '#1b3f86'], ['#d9a52b', '#8a5d0c'], ['#9b59c9', '#55216f'],
  ['#2fa36a', '#145c37'], ['#e86f2c', '#8c3507'], ['#d94d8f', '#7a1749'], ['#2aa5b4', '#11585f'],
];
const LIGHTS = ['#ff5a5a', '#ffd34d', '#6fe37a', '#5ab8ff', '#ff8af0', '#ffffff'];

const state = { token: localStorage.getItem('kb_token'), me: null, cls: null, poll: null, sheetOpen: false };

// ---------------- hulpjes ----------------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const uid = () => Math.random().toString(36).slice(2, 10);

async function api(path, opts = {}) {
  const headers = { 'content-type': 'application/json' };
  if (state.token) headers.authorization = `Bearer ${state.token}`;
  const res = await fetch(`/api/${path}`, { method: opts.method || 'GET', headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Er ging iets mis (${res.status}).`);
    err.status = res.status;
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
  setTimeout(() => t.remove(), isErr ? 4500 : 2600);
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
  clearInterval(state.poll);
  closeSheet();
  const path = decodeURIComponent(location.pathname.replace(/^\/+|\/+$/g, ''));
  $app.innerHTML = '<div class="spinner">🎄</div>';
  await loadMe();
  if (!path) return renderHome();
  if (path === 'beheer') return renderAdmin();
  return renderClass(path);
}

// ---------------- startpagina ----------------
async function renderHome() {
  document.title = 'Kerstontbijt – kies je groep';
  let classes = [];
  let settings = {};
  try {
    [classes, settings] = await Promise.all([api('classes'), api('settings')]);
  } catch (e) {
    $app.innerHTML = `<div class="card"><div class="notice err">${esc(e.message)}</div></div>`;
    return;
  }
  const tiles = classes
    .map((c, i) => {
      const pct = c.total ? Math.round((c.chosen / c.total) * 100) : 0;
      return `<a class="class-tile" href="/${encodeURIComponent(c.id)}" data-link>
        <span class="ball">${['🔴', '🟡', '🔵', '🟣', '🟢', '🟠'][i % 6]}</span>
        <b>${esc(c.name)}</b>
        <small>${c.total ? `${c.chosen} van ${c.total} gekozen` : 'nog geen kinderen'}${c.locked ? ' · gesloten' : ''}</small>
        <div class="bar"><i style="width:${pct}%"></i></div>
      </a>`;
    })
    .join('');
  $app.innerHTML = `
    <div class="hero">
      <div class="big">🎄</div>
      <h1>Kerstontbijt</h1>
      <p>${esc(settings.schoolName || 'Onze school')}</p>
    </div>
    <div class="card">
      <h2>👋 Kies je groep</h2>
      <p class="lead">Tik op de groep van je kind. Daarna zie je de kerstboom en kies je wat je kind meeneemt.</p>
      ${tiles ? `<div class="classes">${tiles}</div>` : `<div class="notice">Er zijn nog geen groepen aangemaakt. De beheerder van de school kan dat doen via <a href="/beheer" data-link>Beheer</a>.</div>`}
    </div>
    <footer><a href="/beheer" data-link>⚙️ Beheer</a></footer>`;
}

// ---------------- boom per groep ----------------
function treeRows(n) {
  const caps = [1, 2, 3, 3, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5];
  const rows = [];
  let i = 0;
  for (let r = 0; i < n; r++) {
    const cap = caps[Math.min(r, caps.length - 1)];
    rows.push(Math.min(cap, n - i));
    i += cap;
  }
  // Laatste rij nooit smaller dan de rij erboven: schuif kinderen door.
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
  if (!kids.length) return `<div class="empty">Deze boom is nog leeg. De leerkracht kan via ⚙️ de namen toevoegen.</div>`;
  const rows = treeRows(kids.length);
  const cols = Math.max(...rows);
  let k = 0;
  const tiers = rows
    .map((count, r) => {
      const balls = kids
        .slice(k, (k += count))
        .map((kid) => {
          const ch = cls.choices[kid.id];
          if (!ch) {
            return `<button class="orn" data-kid="${kid.id}" aria-label="${esc(kid.name)}: hapje kiezen"><span class="ball"><span class="nm">${esc(kid.name)}</span><span class="it">+ hapje kiezen</span></span></button>`;
          }
          const [bc, bd] = itemColor(cls, ch);
          return `<button class="orn done" style="--bc:${bc};--bd:${bd}" data-kid="${kid.id}" aria-label="${esc(kid.name)}: ${esc(ch.label)}"><span class="ball"><span class="nm">${esc(kid.name)}</span><span class="it">${esc(ch.label)}</span></span></button>`;
        })
        .join('');
      const w = `calc(var(--o) * ${count + 0.9} + ${8 * (count - 1)}px)`;
      const tw = r === 0 ? '0%' : '20%';
      const nLights = count * 2 + 1;
      const lights = Array.from({ length: nLights }, (_, i) => `<i style="--c:${LIGHTS[(i + r) % LIGHTS.length]};--d:${(-((i * 7 + r * 3) % 10) / 5).toFixed(1)}s"></i>`).join('');
      return `<div class="tier" style="--w:${w};--tw:${tw}"><div class="leaf"></div><div class="lights">${lights}</div>${balls}</div>`;
    })
    .join('');
  return `<div class="tree-wrap"><div class="star">⭐</div><div class="tree" style="--cols:${cols}">${tiers}</div>
    <div class="trunk"></div>
    <div class="gifts">
      <div class="gift" style="width:74px;height:56px;background:#c8363a;--r:#f2d16b"></div>
      <div class="gift" style="width:50px;height:38px;background:#e3b94f;--r:#c8363a"></div>
      <div style="width:60px"></div>
      <div class="gift" style="width:86px;height:46px;background:#2f63b5;--r:#fff"></div>
    </div></div>
    <div class="legend"><span><i class="l1"></i> Nog geen hapje</span><span><i class="l2"></i> Hapje gekozen ✓</span></div>`;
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
    <h2>🍽️ Wie neemt wat mee?</h2>
    <p class="lead">${esc(cls.intro || 'Kijk even wat er al komt, dan wordt het een gevarieerd ontbijt!')}</p>
    ${cls.locked ? '<div class="notice">🔒 De keuzes voor deze groep zijn gesloten.</div>' : ''}
    ${rows ? `<ul class="list">${rows}</ul>` : '<p class="muted">Nog geen kinderen in deze groep.</p>'}
    <div class="row-btns">
      <button class="btn gold" id="share">📤 Deel de kerstboom</button>
      <button class="btn" id="copy">📋 Kopieer lijst</button>
    </div>
  </div>`;
}

async function renderClass(id, { quiet = false } = {}) {
  let cls;
  try {
    cls = await api(`classes/${encodeURIComponent(id)}`);
  } catch (e) {
    if (quiet) return;
    $app.innerHTML = `<a class="back" href="/" data-link>← Alle groepen</a><div class="card"><div class="notice err">${esc(e.message)}</div></div>`;
    return;
  }
  state.cls = cls;
  document.title = `${cls.title || cls.name} 🎄`;
  const done = cls.children.filter((k) => cls.choices[k.id]).length;
  $app.innerHTML = `
    <a class="back" href="/" data-link>← Alle groepen</a>
    <div class="top">
      <div class="grow">
        <h1>🎄 ${esc(cls.title || cls.name)}</h1>
        <p>${esc(cls.name)} · ${done} van ${cls.children.length} hapjes gekozen</p>
      </div>
      <button class="round" id="gear" aria-label="Beheer van deze groep">⚙️</button>
    </div>
    ${treeHtml(cls)}
    ${listHtml(cls)}
    <footer>Tik op een kerstbal om te kiezen wat je kind meeneemt.</footer>`;

  $app.querySelectorAll('.orn').forEach((b) => b.addEventListener('click', () => openChoice(b.dataset.kid)));
  $app.querySelector('#gear').addEventListener('click', openClassAdmin);
  $app.querySelector('#share').addEventListener('click', () => shareTree(cls));
  $app.querySelector('#copy').addEventListener('click', () => copyList(cls));

  if (!quiet) {
    clearInterval(state.poll);
    state.poll = setInterval(() => {
      if (!state.sheetOpen && document.visibilityState === 'visible') renderClass(id, { quiet: true });
    }, 20000);
  }
}

async function shareTree(cls) {
  const url = `${location.origin}/${encodeURIComponent(cls.id)}`;
  const text = `🎄 ${cls.title || cls.name}: kies hier wat je kind meeneemt naar het kerstontbijt!`;
  if (navigator.share) {
    try {
      await navigator.share({ title: cls.title, text, url });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  await navigator.clipboard.writeText(`${text}\n${url}`);
  toast('Link gekopieerd! Plak hem in de groepsapp.');
}

async function copyList(cls) {
  const lines = cls.children.map((k) => `• ${k.name} – ${cls.choices[k.id]?.label || 'nog niets gekozen'}`);
  await navigator.clipboard.writeText(`🎄 ${cls.title || cls.name}\n\n${lines.join('\n')}`);
  toast('Lijst gekopieerd 📋');
}

// ---------------- sheets ----------------
function openSheet(html) {
  closeSheet();
  state.sheetOpen = true;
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
  state.sheetOpen = false;
}
document.addEventListener('keydown', (e) => e.key === 'Escape' && closeSheet());

// Ouder kiest een hapje voor een kind.
function openChoice(kidId) {
  const cls = state.cls;
  const kid = cls.children.find((k) => k.id === kidId);
  const current = cls.choices[kidId];
  if (cls.locked && !canManage(cls.id)) {
    toast('De keuzes voor deze groep zijn gesloten.', true);
    return;
  }
  const takenBy = {};
  for (const k of cls.children) {
    const ch = cls.choices[k.id];
    if (ch?.itemId && k.id !== kidId) (takenBy[ch.itemId] ||= []).push(k.name);
  }
  let selected = current?.itemId || (current ? '__custom' : null);

  const opts = cls.items
    .map((it) => {
      const who = takenBy[it.id] || [];
      const full = it.max > 0 && who.length >= it.max;
      const left = it.max > 0 ? it.max - who.length : null;
      const sub = full ? `al gekozen door ${who.join(', ')}` : it.max > 1 ? `nog ${left} van ${it.max} over` : it.max === 0 && who.length ? `ook gekozen door ${who.join(', ')}` : '';
      return `<button class="opt${selected === it.id ? ' sel' : ''}" data-opt="${it.id}" ${full ? 'disabled' : ''}>
        <span class="tick"></span><span class="grow">${esc(it.name)}${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`;
    })
    .join('');
  const custom = cls.allowCustom
    ? `<button class="opt${selected === '__custom' ? ' sel' : ''}" data-opt="__custom"><span class="tick"></span><span class="grow">Iets anders…</span></button>
       <input type="text" id="custom" placeholder="Bijv. zelfgebakken kerstkoekjes" maxlength="60" value="${esc(current && !current.itemId ? current.label : '')}" style="${selected === '__custom' ? '' : 'display:none'}">`
    : '';

  const sheet = openSheet(`
    <div class="sheet-head"><div class="grow"><h2>${esc(kid.name)}</h2><p>Wat neemt ${esc(kid.name)} mee?</p></div><button class="x" data-close aria-label="Sluiten">✕</button></div>
    ${!cls.items.length && !cls.allowCustom ? '<div class="notice">De leerkracht heeft nog geen hapjes klaargezet.</div>' : ''}
    <div class="options">${opts}${custom}</div>
    <div class="savebar">
      ${current ? '<button class="btn red" id="clear">Keuze wissen</button>' : ''}
      <button class="btn green" id="save">Opslaan</button>
    </div>`);

  const customInput = sheet.querySelector('#custom');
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
  sheet.querySelector('#save').addEventListener('click', async (e) => {
    if (!selected) return toast('Kies eerst een hapje.', true);
    const body = selected === '__custom' ? { custom: customInput.value } : { itemId: selected };
    e.target.disabled = true;
    try {
      await api(`classes/${encodeURIComponent(cls.id)}/choices/${kidId}`, { method: 'PUT', body });
      closeSheet();
      toast(`Top! ${kid.name} hangt in de boom 🎄`);
      renderClass(cls.id, { quiet: true });
    } catch (err) {
      e.target.disabled = false;
      toast(err.message, true);
      if (err.status === 409) renderClass(cls.id, { quiet: true }).then(() => openChoice(kidId));
    }
  });
  sheet.querySelector('#clear')?.addEventListener('click', async () => {
    if (!confirm(`Keuze van ${kid.name} wissen?`)) return;
    try {
      await api(`classes/${encodeURIComponent(cls.id)}/choices/${kidId}`, { method: 'DELETE' });
      closeSheet();
      renderClass(cls.id, { quiet: true });
    } catch (err) {
      toast(err.message, true);
    }
  });
}

// ---------------- beheer van één groep (leerkracht of admin) ----------------
function openClassAdmin() {
  const cls = state.cls;
  if (!canManage(cls.id)) {
    const sheet = openSheet(`
      <div class="sheet-head"><span class="round">⚙️</span><div class="grow"><h2>Beheer</h2><p>Alleen voor de leerkracht van ${esc(cls.name)}</p></div><button class="x" data-close aria-label="Sluiten">✕</button></div>
      ${cls.hasCode ? '' : '<div class="notice">Voor deze groep is nog geen beheercode ingesteld. Vraag de beheerder van de school om er een in te stellen.</div>'}
      <p class="muted">Vul de beheercode van deze groep in.</p>
      <form class="inline" id="login"><input type="password" id="code" placeholder="Beheercode" autocomplete="current-password"><button class="btn green">Inloggen</button></form>
      <p class="muted" style="margin-top:18px">Beheerder van de school? <a href="/beheer" data-link>Log hier in</a>.</p>`);
    sheet.querySelector('#code').focus();
    sheet.querySelector('#login').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const r = await api('login', { method: 'POST', body: { classId: cls.id, code: sheet.querySelector('#code').value } });
        setToken(r.token);
        await loadMe();
        openClassAdmin();
      } catch (err) {
        toast(err.message, true);
      }
    });
    return;
  }

  // Werkkopie; pas bij "Opslaan" naar de server.
  const draft = {
    title: cls.title,
    intro: cls.intro,
    allowCustom: cls.allowCustom,
    locked: cls.locked,
    children: cls.children.map((k) => ({ ...k })),
    items: cls.items.map((i) => ({ ...i })),
  };
  const sheet = openSheet('<div id="adm"></div>');
  const root = sheet.querySelector('#adm');

  const moveBtns = (list, i) =>
    `<button class="ic" data-up="${i}" ${i === 0 ? 'disabled' : ''} aria-label="Omhoog">▲</button><button class="ic" data-down="${i}" ${i === list.length - 1 ? 'disabled' : ''} aria-label="Omlaag">▼</button>`;

  function draw() {
    const kids = draft.children
      .map((k, i) => {
        const ch = cls.choices[k.id];
        return `<div class="edit-row" data-list="children" data-i="${i}">${moveBtns(draft.children, i)}
          <div class="mid"><input type="text" data-field="name" value="${esc(k.name)}" maxlength="40"><small>${ch ? `🎁 ${esc(ch.label)}` : 'nog geen hapje'}</small></div>
          <button class="ic del" data-del="${i}" aria-label="Verwijderen">🗑️</button></div>`;
      })
      .join('');
    const items = draft.items
      .map(
        (it, i) => `<div class="edit-row" data-list="items" data-i="${i}">${moveBtns(draft.items, i)}
          <div class="mid"><input type="text" data-field="name" value="${esc(it.name)}" maxlength="60"></div>
          <input type="number" data-field="max" min="0" max="99" value="${it.max}" title="Hoe vaak mag dit gekozen worden? 0 = onbeperkt">
          <button class="ic del" data-del="${i}" aria-label="Verwijderen">🗑️</button></div>`
      )
      .join('');

    root.innerHTML = `
      <div class="sheet-head"><span class="round">⚙️</span><div class="grow"><h2>Beheer</h2><p>${esc(cls.name)} · ${isAdmin() ? 'ingelogd als beheerder school' : 'ingelogd als leerkracht'}</p></div><button class="x" data-close aria-label="Sluiten">✕</button></div>

      <div class="section-title">🏷️ Titel van de kerstboom</div>
      <input type="text" id="title" value="${esc(draft.title)}" maxlength="80">
      <div class="section-title">💬 Tekst voor de ouders</div>
      <input type="text" id="intro" value="${esc(draft.intro)}" maxlength="240">

      <hr class="dash">
      <div class="section-title">👧👦 Kinderen (${draft.children.length})</div>
      ${kids || '<p class="muted">Nog geen kinderen.</p>'}
      <form class="inline" id="addKid" style="margin-top:12px"><input type="text" id="kidName" placeholder="Naam van een kind" maxlength="40"><button class="btn green">＋</button></form>
      <details style="margin-top:10px"><summary class="muted">Hele klassenlijst plakken</summary>
        <textarea id="kidPaste" placeholder="Eén naam per regel"></textarea>
        <button class="btn small" id="kidPasteBtn" style="margin-top:8px">Namen toevoegen</button></details>

      <hr class="dash">
      <div class="section-title">🥐 Hapjes (${draft.items.length})</div>
      <p class="muted" style="margin-top:0">Het getal = hoe vaak een hapje gekozen mag worden (0 = onbeperkt).</p>
      ${items || '<p class="muted">Nog geen hapjes. Ouders kunnen dan alleen zelf iets invullen.</p>'}
      <form class="inline" id="addItem" style="margin-top:12px"><input type="text" id="itemName" placeholder="Bijv. Croissants" maxlength="60"><button class="btn green">＋</button></form>
      <details style="margin-top:10px"><summary class="muted">Hele lijst plakken</summary>
        <textarea id="itemPaste" placeholder="Eén hapje per regel. Optioneel aantal erachter, bijv.:&#10;Croissants ; 2&#10;Fruitsalade"></textarea>
        <button class="btn small" id="itemPasteBtn" style="margin-top:8px">Hapjes toevoegen</button></details>

      <hr class="dash">
      <div class="section-title">🔧 Instellingen</div>
      <label class="check"><input type="checkbox" id="allowCustom" ${draft.allowCustom ? 'checked' : ''}> Ouders mogen ook zelf iets invullen</label>
      <label class="check"><input type="checkbox" id="locked" ${draft.locked ? 'checked' : ''}> Keuzes sluiten (alleen nog bekijken)</label>

      <div class="section-title">🔌 Koppelingen</div>
      ${
        isAdmin()
          ? '<p class="muted">Koppelingen met andere platformen stel je in via <a href="/beheer" data-link>Schoolbeheer</a>.</p>'
          : '<div class="notice err">Dit kan niet: alleen een admin mag een API-koppeling met een platform opzetten. Neem contact op met de beheerder van de school.</div>'
      }

      <div class="row-btns">
        <button class="btn red small" id="reset">Alle keuzes wissen</button>
        <button class="btn small" id="logout">Uitloggen</button>
      </div>

      <div class="savebar"><button class="btn green" id="saveAll">Opslaan</button></div>`;
    bind();
  }

  function sync() {
    draft.title = root.querySelector('#title').value;
    draft.intro = root.querySelector('#intro').value;
    draft.allowCustom = root.querySelector('#allowCustom').checked;
    draft.locked = root.querySelector('#locked').checked;
    root.querySelectorAll('.edit-row').forEach((row) => {
      const obj = draft[row.dataset.list][+row.dataset.i];
      row.querySelectorAll('[data-field]').forEach((inp) => (obj[inp.dataset.field] = inp.type === 'number' ? Math.max(0, parseInt(inp.value, 10) || 0) : inp.value));
    });
  }

  function bind() {
    root.querySelectorAll('.edit-row').forEach((row) => {
      const list = draft[row.dataset.list];
      const i = +row.dataset.i;
      row.querySelector('[data-up]')?.addEventListener('click', () => { sync(); [list[i - 1], list[i]] = [list[i], list[i - 1]]; draw(); });
      row.querySelector('[data-down]')?.addEventListener('click', () => { sync(); [list[i + 1], list[i]] = [list[i], list[i + 1]]; draw(); });
      row.querySelector('[data-del]').addEventListener('click', () => {
        sync();
        const name = list[i].name || 'deze regel';
        const chosen = row.dataset.list === 'children' && cls.choices[list[i].id];
        if (chosen && !confirm(`${name} heeft al gekozen. Toch verwijderen?`)) return;
        list.splice(i, 1);
        draw();
      });
    });
    const addFrom = (form, input, list, make) =>
      root.querySelector(form).addEventListener('submit', (e) => {
        e.preventDefault();
        sync();
        const v = root.querySelector(input).value.trim();
        if (!v) return;
        list.push(make(v));
        draw();
        root.querySelector(input).focus();
      });
    addFrom('#addKid', '#kidName', draft.children, (name) => ({ id: uid(), name }));
    addFrom('#addItem', '#itemName', draft.items, (name) => ({ id: uid(), name, max: 1 }));
    root.querySelector('#kidPasteBtn').addEventListener('click', () => {
      sync();
      root.querySelector('#kidPaste').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((name) => draft.children.push({ id: uid(), name }));
      draw();
    });
    root.querySelector('#itemPasteBtn').addEventListener('click', () => {
      sync();
      root.querySelector('#itemPaste').value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).forEach((line) => {
        const m = line.match(/^(.*?)(?:\s*[;|\t]\s*(\d+))?$/);
        draft.items.push({ id: uid(), name: m[1].trim(), max: m[2] !== undefined ? +m[2] : 1 });
      });
      draw();
    });
    root.querySelector('#saveAll').addEventListener('click', async (e) => {
      sync();
      e.target.disabled = true;
      try {
        await api(`classes/${encodeURIComponent(cls.id)}`, { method: 'PUT', body: draft });
        closeSheet();
        toast('Opgeslagen ✓');
        renderClass(cls.id, { quiet: true });
      } catch (err) {
        e.target.disabled = false;
        toast(err.message, true);
      }
    });
    root.querySelector('#reset').addEventListener('click', async () => {
      if (!confirm('Weet je zeker dat je ALLE keuzes van deze groep wilt wissen?')) return;
      try {
        await api(`classes/${encodeURIComponent(cls.id)}/reset`, { method: 'POST' });
        closeSheet();
        toast('Alle keuzes gewist');
        renderClass(cls.id, { quiet: true });
      } catch (err) {
        toast(err.message, true);
      }
    });
    root.querySelector('#logout').addEventListener('click', () => {
      setToken(null);
      state.me = { role: null };
      closeSheet();
      toast('Uitgelogd');
    });
  }

  draw();
}

// ---------------- schoolbeheer (admin) ----------------
async function renderAdmin() {
  document.title = 'Beheer – Kerstontbijt';
  if (!isAdmin()) {
    const teacher = state.me?.role === 'teacher';
    $app.innerHTML = `
      <a class="back" href="/" data-link>← Alle groepen</a>
      <div class="card">
        <h2>⚙️ Schoolbeheer</h2>
        ${teacher ? `<div class="notice">Je bent ingelogd als leerkracht. Je groep beheer je via het ⚙️-tandwiel bij <a href="/${encodeURIComponent(state.me.classId)}" data-link>de kerstboom van je groep</a>. Voor groepen, codes en koppelingen heb je het admin-wachtwoord nodig.</div><br>` : ''}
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

  const [classes, settings] = await Promise.all([api('classes'), api('settings')]);
  const rows = classes
    .map(
      (c, i) => `<div class="admin-class" data-id="${esc(c.id)}">
        <div class="grow"><b>${esc(c.name)}</b><br><small class="muted">/${esc(c.id)} · ${c.chosen}/${c.total} gekozen</small> ${c.locked ? '<span class="pill lock">gesloten</span>' : ''}</div>
        <button class="ic" data-move="-1" ${i === 0 ? 'disabled' : ''} aria-label="Omhoog">▲</button>
        <button class="ic" data-move="1" ${i === classes.length - 1 ? 'disabled' : ''} aria-label="Omlaag">▼</button>
        <a class="btn small gold" href="/${encodeURIComponent(c.id)}" data-link>🎄 Open</a>
        <button class="btn small" data-code>🔑 Code</button>
        <button class="btn small red" data-delete>🗑️</button>
      </div>`
    )
    .join('');

  $app.innerHTML = `
    <a class="back" href="/" data-link>← Alle groepen</a>
    <div class="top"><div class="grow"><h1>⚙️ Schoolbeheer</h1><p>Ingelogd als beheerder</p></div><button class="btn small" id="logout">Uitloggen</button></div>

    <div class="card">
      <h2>🏫 School</h2>
      <form class="inline" id="school"><input type="text" id="schoolName" placeholder="Naam van de school" value="${esc(settings.schoolName)}" maxlength="80"><button class="btn green">Opslaan</button></form>
    </div>

    <div class="card">
      <h2>🎄 Groepen (${classes.length})</h2>
      <p class="lead">Elke groep heeft een eigen kerstboom en een eigen link voor de ouders. Geef de leerkracht een <b>beheercode</b>; daarmee kan die zelf namen en hapjes instellen via het ⚙️-tandwiel bij de boom.</p>
      ${rows || '<p class="muted">Nog geen groepen.</p>'}
      <h3>Nieuwe groep</h3>
      <form id="newClass" class="inline"><input type="text" id="newName" placeholder="Bijv. Groep 4b" maxlength="40"><button class="btn green">Toevoegen</button></form>
      ${classes.length ? '' : '<div class="row-btns"><button class="btn gold small" id="quick">⚡ Maak groep 1 t/m 8 aan</button></div>'}
    </div>

    <div class="card" id="koppelingen">
      <h2>🔌 Koppelingen</h2>
      <p class="lead">Stuur elke keuze automatisch door naar een ander platform (bijv. Zapier, Make, Power Automate of het eigen schoolsysteem) via een webhook. Alleen een admin kan dit instellen.</p>
      <form id="hook" class="inline"><input type="url" id="hookUrl" placeholder="https://…" value="${esc(settings.webhookUrl)}"><button class="btn green">Opslaan</button></form>
      <div class="row-btns"><button class="btn small" id="testHook" ${settings.webhookUrl ? '' : 'disabled'}>Test versturen</button></div>
    </div>`;

  $app.querySelector('#logout').addEventListener('click', () => { setToken(null); go('/'); });
  $app.querySelector('#school').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('settings', { method: 'PUT', body: { schoolName: $app.querySelector('#schoolName').value } });
      toast('Opgeslagen ✓');
    } catch (err) { toast(err.message, true); }
  });
  $app.querySelector('#newClass').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $app.querySelector('#newName').value.trim();
    if (!name) return;
    try {
      await api('classes', { method: 'POST', body: { name } });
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
    row.querySelector('[data-code]').addEventListener('click', async () => {
      const code = prompt(`Nieuwe beheercode voor ${c.name} (minimaal 4 tekens).\nLaat leeg om de code te verwijderen.`);
      if (code === null) return;
      try {
        await api(`classes/${encodeURIComponent(id)}/code`, { method: 'PUT', body: { code } });
        toast(code ? `Code voor ${c.name} ingesteld 🔑` : 'Code verwijderd');
      } catch (err) { toast(err.message, true); }
    });
    row.querySelector('[data-delete]').addEventListener('click', async () => {
      if (!confirm(`${c.name} verwijderen, inclusief alle namen, hapjes en keuzes?`)) return;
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
  $app.querySelector('#hook').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('settings', { method: 'PUT', body: { webhookUrl: $app.querySelector('#hookUrl').value.trim() } });
      toast('Koppeling opgeslagen ✓');
      renderAdmin();
    } catch (err) { toast(err.message, true); }
  });
  $app.querySelector('#testHook').addEventListener('click', async () => {
    try {
      const r = await api('settings/test-webhook', { method: 'POST' });
      toast(r.ok ? 'Test verstuurd ✓' : `Platform antwoordde met status ${r.status || 'geen verbinding'}`, !r.ok);
    } catch (err) { toast(err.message, true); }
  });
}

router();
