// Kern van de API, los van Netlify zodat hij ook lokaal (dev-server.mjs) draait.
//
// Opslag (sleutel -> JSON):
//   settings            { schoolName, eventName, homeIntro }
//   class/<id>          { id, name, order, codeHash, accessHash, accessVer, children[], items[], mode, locked, ...teksten }
//   choice/<id>/<child> { childId, itemId, label, updatedAt, keyHash }
//
// Rollen:
//   admin   - wachtwoord uit ADMIN_PASSWORD; beheert alle groepen en de startpagina.
//   teacher - groepsbeheerder met de beheercode van één groep; stelt in die groep alles in.
//   access  - (optioneel) toegangswachtwoord van een groep; zonder dat is de boom niet te zien.
//   ouder   - geen login. Kiest één keer per kind; alleen datzelfde toestel (bewerksleutel)
//             of de groepsbeheerder kan een gemaakte keuze nog wijzigen.

import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 24 * 60 * 60 * 1000; // ouders hoeven het groepswachtwoord maar af en toe in te vullen
const MAX_CHILDREN = 60;
const MAX_ITEMS = 80;

// Alle teksten die per groep instelbaar zijn, met hun standaardwaarde en maximale lengte.
export const CLASS_TEXTS = {
  title: ['', 80], // leeg = "<eventName> <groepsnaam>"
  intro: ['Kijk even wat er al komt, dan wordt het een gevarieerd ontbijt!', 240],
  itemSingular: ['hapje', 30],
  itemPlural: ['hapjes', 30],
  question: ['Wat neemt {naam} mee?', 80],
  listTitle: ['Wie neemt wat mee?', 60],
  customLabel: ['Iets anders…', 40],
  customPlaceholder: ['Bijv. zelfgebakken kerstkoekjes', 60],
  doneMessage: ['Top! {naam} hangt in de boom 🎄', 80],
};

export const SETTINGS_TEXTS = {
  schoolName: ['', 80],
  eventName: ['Kerstontbijt', 40],
  homeIntro: ['Tik op de groep van je kind. Daarna zie je de kerstboom en kies je wat je kind meeneemt.', 240],
};

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

// ---------- hulpfuncties ----------

const clean = (v, max = 120) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function slugify(name) {
  return (
    clean(name)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'groep'
  );
}

const RESERVED = new Set(['beheer', 'api', 'index-html', 'app-js', 'styles-css']);
const newId = () => randomBytes(6).toString('base64url');
const sha = (s) => createHash('sha256').update(String(s)).digest('base64url');

function hashCode(code) {
  const salt = randomBytes(16);
  const hash = scryptSync(code, salt, 32);
  return `${salt.toString('base64')}:${hash.toString('base64')}`;
}

function checkCode(code, stored) {
  if (!stored || !code) return false;
  const [salt, hash] = stored.split(':');
  const want = Buffer.from(hash, 'base64');
  const got = scryptSync(code, Buffer.from(salt, 'base64'), want.length);
  return timingSafeEqual(want, got);
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

function validCode(code) {
  const c = String(code || '').trim();
  if (c.length < 4) throw new HttpError(400, 'Kies een beheercode van minimaal 4 tekens.');
  return c;
}

// ---------- tokens ----------

function secret(env) {
  const s = env.TOKEN_SECRET || env.ADMIN_PASSWORD;
  if (!s) throw new HttpError(500, 'De server is nog niet ingesteld: ADMIN_PASSWORD ontbreekt.');
  return `kerstboom:${s}`;
}

function sign(payload, env, ttl = TOKEN_TTL_MS) {
  const body = Buffer.from(JSON.stringify({ ...payload, exp: Date.now() + ttl })).toString('base64url');
  const mac = createHmac('sha256', secret(env)).update(body).digest('base64url');
  return `${body}.${mac}`;
}

function verify(token, env) {
  if (!token || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  let expected;
  try {
    expected = createHmac('sha256', secret(env)).update(body).digest('base64url');
  } catch {
    return null;
  }
  if (!safeEqual(mac, expected)) return null;
  const data = JSON.parse(Buffer.from(body, 'base64url').toString());
  return data.exp > Date.now() ? data : null;
}

function auth(req, env) {
  const h = req.headers.get('authorization') || '';
  return verify(h.replace(/^Bearer\s+/i, ''), env);
}

const canManage = (who, classId) =>
  who && (who.role === 'admin' || (who.role === 'teacher' && who.classId === classId));

function requireAdmin(who, message = 'Alleen de beheerder van de school kan dit doen.') {
  if (!who || who.role !== 'admin') throw new HttpError(403, message);
}

// Groepswachtwoord: beheerders mogen altijd; anders is een geldig toegangstoken nodig.
// Wijzigt de beheerder het wachtwoord, dan verandert accessVer en vervallen oude tokens.
function hasAccess(req, env, c, who) {
  if (!c.accessHash || canManage(who, c.id)) return true;
  const t = verify(req.headers.get('x-access-token'), env);
  return !!t && t.role === 'access' && t.classId === c.id && t.v === c.accessVer;
}

function requireAccess(req, env, c, who) {
  if (!hasAccess(req, env, c, who)) {
    throw new HttpError(401, `De pagina van ${c.name} is afgeschermd met een wachtwoord.`, {
      needsAccess: true,
      name: c.name,
      hasCode: !!c.codeHash,
    });
  }
}

function requireManager(who, classId) {
  if (!canManage(who, classId)) throw new HttpError(403, 'Log eerst in als beheerder van deze groep.');
}

// ---------- opslag ----------

async function getClass(store, id) {
  const c = await store.get(`class/${id}`);
  if (!c) throw new HttpError(404, 'Deze groep bestaat niet (meer).');
  return c;
}

async function getChoices(store, id) {
  const keys = await store.list(`choice/${id}/`);
  const list = await Promise.all(keys.map((k) => store.get(k)));
  const out = {};
  for (const c of list) if (c) out[c.childId] = c;
  return out;
}

async function allClasses(store) {
  const keys = await store.list('class/');
  const list = (await Promise.all(keys.map((k) => store.get(k)))).filter(Boolean);
  return list.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.name.localeCompare(b.name, 'nl', { numeric: true }));
}

// Hoe ouders kiezen: 'free' = zelf invullen, 'list' = uit vaste lijst, 'both' = combinatie.
const MODES = ['free', 'list', 'both'];
const modeOf = (c) => (MODES.includes(c.mode) ? c.mode : c.allowCustom === false ? 'list' : c.allowCustom ? 'both' : 'free');

const withTexts = (obj, spec) => Object.fromEntries(Object.entries(spec).map(([k, [def]]) => [k, obj?.[k] ?? def]));

function publicChoices(choices) {
  const out = {};
  for (const [k, { keyHash, ...rest }] of Object.entries(choices)) out[k] = rest;
  return out;
}

function publicClass(c, choices) {
  return {
    id: c.id,
    name: c.name,
    ...withTexts(c, CLASS_TEXTS),
    mode: modeOf(c),
    locked: !!c.locked,
    hasCode: !!c.codeHash,
    protected: !!c.accessHash,
    children: c.children,
    items: c.items,
    choices: publicChoices(choices),
  };
}

// ---------- validatie ----------

function normalizeList(list, max, mapper) {
  if (!Array.isArray(list)) throw new HttpError(400, 'Ongeldige lijst.');
  if (list.length > max) throw new HttpError(400, `Maximaal ${max} regels toegestaan.`);
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const item = mapper(raw);
    if (!item.name) continue;
    if (!item.id || seen.has(item.id)) item.id = newId();
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

const normChildren = (list) =>
  normalizeList(list, MAX_CHILDREN, (r) => ({ id: clean(r?.id, 20), name: clean(r?.name, 40) }));

const normItems = (list) =>
  normalizeList(list, MAX_ITEMS, (r) => {
    const max = Math.max(0, Math.min(99, parseInt(r?.max, 10) || 0));
    return { id: clean(r?.id, 20), name: clean(r?.name, 60), max };
  });

function applyTexts(target, body, spec) {
  for (const [k, [, max]] of Object.entries(spec)) if (k in body) target[k] = clean(body[k], max);
}

// ---------- routes ----------

async function route(req, store, env) {
  const url = new URL(req.url);
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const method = req.method;
  const body = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? await req.json().catch(() => ({})) : {};
  const who = auth(req, env);

  // --- inloggen ---
  if (parts[0] === 'login' && method === 'POST') {
    if (body.classId && 'access' in body) {
      const c = await getClass(store, clean(body.classId, 40));
      if (!c.accessHash) return json(200, { token: null });
      if (!checkCode(String(body.access || '').trim(), c.accessHash)) throw new HttpError(401, 'Dat wachtwoord klopt niet.');
      return json(200, { token: sign({ role: 'access', classId: c.id, v: c.accessVer }, env, ACCESS_TTL_MS) });
    }
    if (body.classId) {
      const c = await getClass(store, clean(body.classId, 40));
      if (!c.codeHash) throw new HttpError(400, 'Voor deze groep is nog geen beheercode ingesteld. Vraag het aan de beheerder van de school.');
      if (!checkCode(String(body.code || '').trim(), c.codeHash)) throw new HttpError(401, 'Die beheercode klopt niet.');
      return json(200, { token: sign({ role: 'teacher', classId: c.id }, env), role: 'teacher', classId: c.id });
    }
    if (!env.ADMIN_PASSWORD) throw new HttpError(500, 'De server is nog niet ingesteld: ADMIN_PASSWORD ontbreekt.');
    if (!safeEqual(String(body.password || ''), env.ADMIN_PASSWORD)) throw new HttpError(401, 'Dat wachtwoord klopt niet.');
    return json(200, { token: sign({ role: 'admin' }, env), role: 'admin' });
  }

  if (parts[0] === 'me' && method === 'GET') {
    return json(200, who ? { role: who.role, classId: who.classId || null } : { role: null });
  }

  // --- startpagina-instellingen ---
  if (parts[0] === 'settings') {
    const settings = (await store.get('settings')) || {};
    if (method === 'GET') return json(200, withTexts(settings, SETTINGS_TEXTS));
    if (method === 'PUT') {
      requireAdmin(who);
      const next = {};
      for (const k of Object.keys(SETTINGS_TEXTS)) if (k in settings) next[k] = settings[k];
      applyTexts(next, body, SETTINGS_TEXTS);
      await store.set('settings', next);
      return json(200, withTexts(next, SETTINGS_TEXTS));
    }
  }

  // --- groepen ---
  if (parts[0] === 'classes') {
    const id = parts[1];

    if (!id && method === 'GET') {
      const list = await allClasses(store);
      const out = await Promise.all(
        list.map(async (c) => {
          const choices = await store.list(`choice/${c.id}/`);
          const ids = new Set(c.children.map((k) => k.id));
          const chosen = choices.filter((k) => ids.has(k.split('/').pop())).length;
          return {
            id: c.id,
            name: c.name,
            total: c.children.length,
            chosen,
            locked: !!c.locked,
            protected: !!c.accessHash,
            ...(who?.role === 'admin' ? { hasCode: !!c.codeHash } : {}),
          };
        })
      );
      return json(200, out);
    }

    if (!id && method === 'POST') {
      requireAdmin(who);
      const name = clean(body.name, 40);
      if (!name) throw new HttpError(400, 'Geef de groep een naam.');
      const base = slugify(name);
      let slug = RESERVED.has(base) ? `${base}-groep` : base;
      for (let i = 2; await store.get(`class/${slug}`); i++) slug = `${base}-${i}`;
      const existing = await allClasses(store);
      const c = {
        id: slug,
        name,
        children: [],
        items: [],
        mode: 'free',
        locked: false,
        order: existing.length,
        codeHash: body.code ? hashCode(validCode(body.code)) : null,
      };
      await store.set(`class/${slug}`, c);
      return json(201, publicClass(c, {}));
    }

    if (id && parts.length === 2) {
      if (method === 'GET') {
        const c = await getClass(store, id);
        requireAccess(req, env, c, who);
        return json(200, publicClass(c, await getChoices(store, id)));
      }
      if (method === 'PUT') {
        requireManager(who, id);
        const c = await getClass(store, id);
        if ('name' in body) c.name = clean(body.name, 40) || c.name;
        applyTexts(c, body, CLASS_TEXTS);
        if ('mode' in body) {
          if (!MODES.includes(body.mode)) throw new HttpError(400, 'Ongeldige keuzemanier.');
          c.mode = body.mode;
          delete c.allowCustom;
        }
        if ('locked' in body) c.locked = !!body.locked;
        if ('items' in body) c.items = normItems(body.items);
        if ('children' in body) {
          c.children = normChildren(body.children);
          // Keuzes van verwijderde kinderen opruimen.
          const keep = new Set(c.children.map((k) => k.id));
          const keys = await store.list(`choice/${id}/`);
          await Promise.all(keys.filter((k) => !keep.has(k.split('/').pop())).map((k) => store.delete(k)));
        }
        if ('order' in body && who.role === 'admin') c.order = Number(body.order) || 0;
        await store.set(`class/${id}`, c);
        return json(200, publicClass(c, await getChoices(store, id)));
      }
      if (method === 'DELETE') {
        requireAdmin(who);
        const keys = await store.list(`choice/${id}/`);
        await Promise.all(keys.map((k) => store.delete(k)));
        await store.delete(`class/${id}`);
        return json(200, { ok: true });
      }
    }

    // Beheercode instellen: de admin voor elke groep, de groepsbeheerder voor de eigen groep.
    if (id && parts[2] === 'code' && method === 'PUT') {
      requireManager(who, id);
      const c = await getClass(store, id);
      if (who.role !== 'admin' && !body.code) throw new HttpError(400, 'Vul een nieuwe beheercode in.');
      c.codeHash = body.code ? hashCode(validCode(body.code)) : null;
      await store.set(`class/${id}`, c);
      return json(200, { ok: true, hasCode: !!c.codeHash });
    }

    // Toegangswachtwoord voor de pagina instellen of verwijderen (groepsbeheerder of admin).
    if (id && parts[2] === 'access' && method === 'PUT') {
      requireManager(who, id);
      const c = await getClass(store, id);
      const pw = String(body.password || '').trim();
      if (pw && pw.length < 4) throw new HttpError(400, 'Kies een wachtwoord van minimaal 4 tekens.');
      c.accessHash = pw ? hashCode(pw) : null;
      c.accessVer = pw ? newId() : null;
      await store.set(`class/${id}`, c);
      return json(200, { ok: true, protected: !!c.accessHash });
    }

    if (id && parts[2] === 'reset' && method === 'POST') {
      requireManager(who, id);
      const keys = await store.list(`choice/${id}/`);
      await Promise.all(keys.map((k) => store.delete(k)));
      return json(200, { ok: true });
    }

    // Een ouder koppelt een kind aan een activiteit/hapje.
    if (id && parts[2] === 'choices' && parts[3]) {
      const childId = parts[3];
      const c = await getClass(store, id);
      const t = withTexts(c, CLASS_TEXTS);
      const child = c.children.find((k) => k.id === childId);
      if (!child) throw new HttpError(404, 'Dit kind staat niet (meer) in de boom.');
      const manager = canManage(who, id);
      requireAccess(req, env, c, who);
      if (c.locked && !manager) throw new HttpError(423, 'De keuzes voor deze groep zijn gesloten.');
      const key = `choice/${id}/${childId}`;
      const existing = await store.get(key);

      // Overschrijven mag niet: alleen het toestel dat koos (bewerksleutel) of de groepsbeheerder.
      if (existing && !manager) {
        const ok = existing.keyHash && body.editKey && safeEqual(sha(body.editKey), existing.keyHash);
        if (!ok) {
          throw new HttpError(
            409,
            `Voor ${child.name} is al gekozen. Klopt dat niet? Vraag de beheerder van de groep om het aan te passen.`
          );
        }
      }

      if (method === 'DELETE') {
        await store.delete(key);
        return json(200, { ok: true });
      }

      if (method === 'PUT') {
        let choice;
        const mode = modeOf(c);
        if (body.itemId) {
          if (mode === 'free') throw new HttpError(400, 'Vul zelf in wat je meeneemt.');
          const item = c.items.find((i) => i.id === body.itemId);
          if (!item) throw new HttpError(400, `Dit ${t.itemSingular} staat niet meer op de lijst.`);
          if (item.max > 0) {
            const choices = await getChoices(store, id);
            const taken = Object.values(choices).filter((x) => x.itemId === item.id && x.childId !== childId).length;
            if (taken >= item.max) throw new HttpError(409, `"${item.name}" is net door iemand anders gekozen. Kies iets anders.`);
          }
          choice = { childId, itemId: item.id, label: item.name };
        } else {
          if (mode === 'list') throw new HttpError(400, `Kies een ${t.itemSingular} uit de lijst.`);
          const label = clean(body.custom, 60);
          if (!label) throw new HttpError(400, 'Vul in wat je meeneemt.');
          choice = { childId, itemId: null, label };
        }
        choice.updatedAt = new Date().toISOString();
        // Ouder (eerste keuze) krijgt een bewerksleutel; bij wijzigen blijft de oude sleutel geldig.
        let editKey = null;
        if (existing?.keyHash) {
          choice.keyHash = existing.keyHash;
        } else if (!manager) {
          editKey = randomBytes(18).toString('base64url');
          choice.keyHash = sha(editKey);
        }
        await store.set(key, choice);
        const { keyHash, ...pub } = choice;
        return json(200, { ...pub, editKey });
      }
    }
  }

  throw new HttpError(404, 'Onbekende aanvraag.');
}

export async function handle(req, store, env) {
  try {
    return await route(req, store, env);
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message, ...e.extra });
    console.error(e);
    return json(500, { error: 'Er ging iets mis op de server. Probeer het zo nog eens.' });
  }
}
