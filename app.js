'use strict';

const SEEN_KEY = 'birds.seen.v1';      // { speciesId: ISO timestamp }
const TEAM_KEY = 'birds.team.v1';           // { name }
const CUSTOM_KEY = 'birds.custom.v1';       // { next, items: [{ id, name, addedAt }] }
const COLLAPSED_KEY = 'birds.collapsed.v1'; // { groupKey: true }
const EXPORT_KEY = 'birds.export.v1';       // { at: ISO, total, fileName }

const LOC_KEY = 'birds.loc.v1';               // { speciesId | ownGenusId: { lat, lon, x, y } }

const LAST_KEY = 'birds.lastloc.v1';          // last saved place: { lat, lon, x, y, title, at }
const INTRO_KEY = 'birds.intro.v1';           // { done: true } once the short guide was closed

const load = (key) => {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch (e) { return {}; }
};

// The installed app and a browser tab share this storage, but each keeps its own copy in memory.
// `known` is what this copy last read or wrote; if storage holds something else, another copy changed it.
const DATA_KEYS = [SEEN_KEY, LOC_KEY, CUSTOM_KEY, TEAM_KEY];
const raw = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
const known = Object.fromEntries(DATA_KEYS.map((k) => [k, raw(k)]));
const unsaved = new Map();   // writes the phone refused (storage full or blocked); retried with every later save
let reloading = false;
function reloadIfChangedElsewhere() {
  if (!reloading && !unsaved.size && DATA_KEYS.some((k) => raw(k) !== known[k])) {
    reloading = true;
    location.reload();
  }
  return reloading;
}
window.addEventListener('storage', reloadIfChangedElsewhere);
window.addEventListener('pageshow', reloadIfChangedElsewhere);
document.addEventListener('visibilitychange', () => { if (!document.hidden) reloadIfChangedElsewhere(); });

function save(key, value) {
  if (reloadIfChangedElsewhere()) return;     // never overwrite newer data with this older copy
  unsaved.set(key, value);
  for (const [k, v] of unsaved) {
    try {
      const text = JSON.stringify(v);
      localStorage.setItem(k, text);
      known[k] = text;
      unsaved.delete(k);
    } catch (e) { /* stays in unsaved, the warning below is shown */ }
  }
  document.getElementById('saveWarn').hidden = unsaved.size === 0;
}

const seen = load(SEEN_KEY);
const collapsed = load(COLLAPSED_KEY);
const locs = load(LOC_KEY);
const custom = load(CUSTOM_KEY);   // genera the teams typed in themselves
if (!Array.isArray(custom.items)) custom.items = [];
if (!custom.next) custom.next = 1 + custom.items.length;
try { localStorage.setItem('birds.test', '1'); localStorage.removeItem('birds.test'); } catch (e) { save(COLLAPSED_KEY, collapsed); }   // warns right away

const toastEl = document.getElementById('toast');
const listEl = document.getElementById('list');
const countEl = document.getElementById('count');
const countLabelEl = document.querySelector('.count-label');
const searchEl = document.getElementById('search');
const emptyEl = document.getElementById('empty');
const emptyBoxEl = document.getElementById('emptyBox');
const emptyAddEl = document.getElementById('emptyAdd');
const customListEl = document.getElementById('customList');

// Lowercase and strip diacritics so "zasis" finds "žąsis".
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const titleCase = (s) => s.charAt(0) + s.slice(1).toLowerCase();

const rows = []; // { id, el, key }
const groups = []; // { el, parent, rows }

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

let toastTimer;
function hideToast() {
  clearTimeout(toastTimer);
  toastEl.hidden = true;
  toastEl.replaceChildren();
}
// Optional onUndo adds an "Atšaukti" button that reverts the change.
function toast(message, onUndo) {
  hideToast();
  toastEl.append(el('span', 'toast-text', message));
  if (onUndo) {
    const undo = el('button', 'toast-undo', 'Atšaukti');
    undo.type = 'button';
    undo.addEventListener('click', () => { hideToast(); onUndo(); });
    toastEl.append(undo);
  }
  toastEl.hidden = false;
  toastTimer = setTimeout(hideToast, onUndo ? 7000 : 2800);
}

// Pin next to the tick mark: orange "?" = no location yet, green = location saved.
const PIN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 22s-7.5-7.2-7.5-12.5a7.5 7.5 0 0 1 15 0C19.5 14.800 12 22 12 22z"/><text x="12" y="13.5">?</text><circle cx="12" cy="9.5" r="2.8"/></svg>';
function paintPin(b, key) {
  b.classList.toggle('has-loc', !!locs[key]);
  b.closest('.species')?.classList.toggle('has-place', !!locs[key]);
  b.setAttribute('aria-label', locs[key] ? 'Vieta pažymėta. Keisti' : 'Vieta nepažymėta. Pažymėti žemėlapyje');
}
function repaintPins(key) {
  document.querySelectorAll('.pin').forEach((p) => { if (p.dataset.key === key) paintPin(p, key); });
}
function makePin(key, title) {
  const b = el('button', 'pin');
  b.type = 'button';
  b.innerHTML = PIN_SVG;
  paintPin(b, key);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    hideToast();
    MapPicker.open({ title, point: locs[key], last: load(LAST_KEY), save: (spot) => {
      locs[key] = spot;
      save(LOC_KEY, locs);
      repaintPins(key);
      save(LAST_KEY, { ...spot, title, at: new Date().toISOString() });
      b.classList.add('just-saved');      // the pin itself confirms; no message over the list
      setTimeout(() => b.classList.remove('just-saved'), 900);
      updateSendInfo();
    } });
  });
  b.dataset.key = key;
  return b;
}
// Unticking forgets the location; the returned function puts it back (for "Atšaukti").
function dropLoc(key) {
  const was = locs[key];
  delete locs[key];
  save(LOC_KEY, locs);
  repaintPins(key);
  return () => {
    if (was) { locs[key] = was; save(LOC_KEY, locs); }
    repaintPins(key);
  };
}

// An unticked bird offers "Atšaukti" inside its own row, so nothing covers the other birds. Until the offer ends,
// tapping the row again brings back the original time and place. In the list it ends after 30 s; in the
// "Tikrinti sąrašą" view it stays (rows must not jump under the finger) until the view is closed.
const undoable = new Map();   // species id -> { row, was, restore, timer }
function offerUndo(id, row, was, restore) {
  row.classList.add('removed');
  const timer = setTimeout(() => { if (!onlyChecked) endUndo(id); }, 30000);
  undoable.set(id, { row, was, restore, timer });
}
function endUndo(id) {
  const u = undoable.get(id);
  if (!u) return;
  clearTimeout(u.timer);
  u.row.classList.remove('removed');
  undoable.delete(id);
}

// A tappable row that may hold the pin button (a <button> cannot contain another).
function makeRow(className) {
  const b = el('div', className);
  b.tabIndex = 0;
  b.setAttribute('role', 'button');
  b.addEventListener('keydown', (e) => {
    if (e.target === b && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); b.click(); }
  });
  return b;
}

function makeGroup(kind, key, label) {
  const wrap = el('section', `group ${kind}`);
  const head = el('div', 'group-head');
  const main = el('button', 'head-main');
  main.type = 'button';
  main.append(el('span', 'toggle'), el('span', 'group-title', label));
  head.append(main);
  const body = el('div', 'group-body');
  wrap.append(head, body);
  wrap.dataset.key = key;
  main.addEventListener('click', () => {
    if (collapsed[key]) delete collapsed[key]; else collapsed[key] = true;
    save(COLLAPSED_KEY, collapsed);
    applyCollapse(wrap);
  });
  applyCollapse(wrap);
  return { wrap, head, body };
}

function applyCollapse(wrap) {
  const open = !collapsed[wrap.dataset.key] || searchEl.value.trim() !== '';
  wrap.classList.toggle('open', open);
  wrap.querySelector(':scope > .group-head > .head-main').setAttribute('aria-expanded', String(open));
}

function makeSpecies(sp) {
  const b = makeRow('species');
  const names = el('span', 'names');
  names.append(el('span', 'lt', sp.lt), el('span', 'la', sp.la));
  b.append(names, el('span', 'row-undo', 'Atšaukti'), makePin(sp.id, sp.lt), el('span', 'check'));
  b.classList.toggle('has-place', !!locs[sp.id]);
  b.classList.toggle('seen', !!seen[sp.id]);
  b.setAttribute('aria-pressed', String(!!seen[sp.id]));
  b.addEventListener('click', () => {
    hideToast();
    if (genusTaken(genusOf(sp))) {
      toast(`Pridėta gentis ${genusOf(sp)}, todėl jos rūšių žymėti negalima`);
      return;
    }
    if (seen[sp.id]) {
      const was = seen[sp.id];
      delete seen[sp.id];
      offerUndo(sp.id, b, was, dropLoc(sp.id));
    } else if (undoable.has(sp.id)) {
      const { was, restore } = undoable.get(sp.id);
      endUndo(sp.id);
      seen[sp.id] = was;
      restore();
    } else {
      seen[sp.id] = new Date().toISOString();
    }
    save(SEEN_KEY, seen);
    b.classList.toggle('seen', !!seen[sp.id]);
    b.setAttribute('aria-pressed', String(!!seen[sp.id]));
    updateCount();
  });
  rows.push({ id: sp.id, genus: genusOf(sp), el: b, text: norm(`${sp.lt} ${sp.la}`) });
  return b;
}

let speciesData = null;

function build(data) {
  speciesData = data;
  for (const o of data.main) for (const f of o.families) for (const sp of f.species) {
    const name = genusOf(sp);
    if (!genera.has(norm(name))) genera.set(norm(name), { name, species: [] });
    genera.get(norm(name)).species.push(sp);
  }
  // drop saved entries that are not genera of the list (typed before this rule)
  custom.items = custom.items.filter((i) => genera.has(norm(i.name)));
  const sections = [
    { prefix: 'm', orders: data.main, divider: false },
    { prefix: 'x', orders: data.extra, divider: true },
  ];
  for (const sec of sections) {
    if (sec.divider) listEl.append(el('div', 'section-title'));
    for (const order of sec.orders) {
      const o = makeGroup('order', `${sec.prefix}:${order.name}`, titleCase(order.name));
      o.wrap.querySelector('.group-title').textContent = order.name;
      for (const fam of order.families) {
        const famKey = `${sec.prefix}:${order.name}:${fam.name}`;
        const f = makeGroup('family', famKey, fam.name);
        const frows = fam.species.map((sp) => makeSpecies(sp));
        f.body.append(...frows);
        o.body.append(f.wrap);
        groups.push({ wrap: f.wrap, parent: o.wrap, rows: frows });
      }
      listEl.append(o.wrap);
    }
  }
}

// Lithuanian plural: 1, 21 → one · 2-9, 22-29 → few · 0, 10-20, 30… → many
function plural(n, one, few, many) {
  const last = n % 10;
  if (n % 100 >= 10 && n % 100 <= 20 || last === 0) return many;
  return last === 1 ? one : few;
}
const speciesWord = (n) => plural(n, 'Rūšis', 'Rūšys', 'Rūšių');

const checkedTotal = () => Object.keys(seen).length + custom.items.length;

function updateCount() {
  const total = checkedTotal();
  countEl.textContent = total;
  countLabelEl.textContent = speciesWord(total);
  lockRows();
  refreshEmpty();
  updateSendInfo();
}

// Tapping the counter shows only the ticked species.
let onlyChecked = false;
let mainScroll = 0;
const countBtn = document.getElementById('countBtn');
countBtn.addEventListener('click', () => {
  hideToast();
  if (!onlyChecked) mainScroll = window.scrollY; // remember place in the full list
  if (!onlyChecked && searchEl.value) { searchEl.value = ''; applySearch(); } // search bar is hidden in this mode
  onlyChecked = !onlyChecked;
  for (const id of [...undoable.keys()]) endUndo(id);
  showOnlyMissing(false);
  listEl.classList.toggle('only-checked', onlyChecked);
  document.body.classList.toggle('checked-mode', onlyChecked);
  countBtn.classList.toggle('active', onlyChecked);
  countBtn.textContent = onlyChecked ? 'Grįžti prie sąrašo' : 'Tikrinti sąrašą';
  countBtn.setAttribute('aria-pressed', String(onlyChecked));
  refreshEmpty();
  updateSendInfo();
  window.scrollTo(0, onlyChecked ? 0 : mainScroll);
});

// Short guide: shown on the first visit, later from "Kaip naudotis".
const introEl = document.getElementById('intro');
document.getElementById('helpBtn').addEventListener('click', () => { introEl.hidden = !introEl.hidden; window.scrollTo(0, 0); });
document.getElementById('introOk').addEventListener('click', () => { introEl.hidden = true; save(INTRO_KEY, { done: true }); });

let searchEmpty = false;
function refreshEmpty() {
  const nothingChecked = onlyChecked && searchEl.value.trim() === '' && checkedTotal() === 0;
  emptyEl.textContent = nothingChecked ? 'Dar nieko nepažymėta. Grįžkite prie sąrašo ir pažymėkite pastebėtus paukščius.' : 'Nieko nerasta';
  emptyBoxEl.hidden = !(searchEmpty || nothingChecked);
  emptyAddEl.hidden = true;
}

function applySearch() {
  const q = norm(searchEl.value.trim());
  let any = false;
  const orderHits = new Map();
  for (const r of rows) r.el.hidden = q !== '' && !r.text.includes(q);
  for (const g of groups) {
    const hit = g.rows.some((e) => !e.hidden);
    g.wrap.hidden = !hit;
    if (hit) orderHits.set(g.parent, true);
    if (hit) any = true;
  }
  for (const o of listEl.querySelectorAll('.order')) {
    o.hidden = q !== '' && !orderHits.has(o);
  }
  listEl.classList.toggle('searching', q !== '');
  introEl.classList.toggle('away', q !== '');
  document.querySelectorAll('.group').forEach(applyCollapse);
  searchEmpty = q !== '' && !any;
  refreshEmpty();
}

searchEl.addEventListener('input', applySearch);
// The phone keyboard's search/enter key closes the keyboard.
searchEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); searchEl.blur(); }
});

// ---- Export: <Team>.zip with <Team>/<Team>.json and <Team>/<Team>.txt ----
const teamEl = document.getElementById('teamName');
const sendInfoEl = document.getElementById('sendInfo');
teamEl.value = load(TEAM_KEY).name || '';
teamEl.addEventListener('input', () => save(TEAM_KEY, { name: teamEl.value }));
teamEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); teamEl.blur(); }
});

// "Be vietos: 3" shows just the birds that still need a place; each one leaves the list once marked.
const missBtn = document.getElementById('missBtn');
let onlyMissing = false;
function showOnlyMissing(on) {
  onlyMissing = on;
  document.body.classList.toggle('only-missing', on);
  missBtn.setAttribute('aria-pressed', String(on));
}
function renderMissing() {
  const n = checkedKeys().filter((k) => !locs[k]).length;
  if (!n && onlyMissing) { showOnlyMissing(false); if (checkedTotal()) toast('Visų paukščių vietos pažymėtos'); }
  missBtn.hidden = !n;
  missBtn.textContent = onlyMissing ? `Be vietos liko: ${n}. Rodyti visus` : `Be vietos: ${n}. Rodyti tik juos`;
}
missBtn.addEventListener('click', () => { showOnlyMissing(!onlyMissing); renderMissing(); });

function updateSendInfo() {
  const ns = Object.keys(seen).length;
  const nc = custom.items.length;
  let text = `${ns} ${speciesWord(ns).toLowerCase()}`;
  if (nc) text += ` · ${nc} ${plural(nc, 'gentis', 'gentys', 'genčių')}`;
  sendInfoEl.textContent = text;
  renderMissing();
  if (typeof renderExportInfo === 'function') renderExportInfo();
}

// ---- Teams' own genera (shown at the top of the "Tikrinti sąrašą" list) ----
const customNameEl = document.getElementById('customName');

function renderCustom() {
  customListEl.replaceChildren(...custom.items.map((item) => {
    const b = makeRow('species seen custom');
    const names = el('span', 'names');
    const lt = el('span', 'lt', item.name);
    lt.append(el('span', 'tag', 'Gentis'));
    names.append(lt);
    b.append(names, makePin(item.id, item.name), el('span', 'check'));
    b.classList.toggle('has-place', !!locs[item.id]);
    b.addEventListener('click', () => {
      hideToast();
      const idx = custom.items.indexOf(item);
      if (idx < 0) return;
      custom.items.splice(idx, 1);
      save(CUSTOM_KEY, custom);
      const restore = dropLoc(item.id);
      renderCustom();
      updateCount();
      toast(`Pašalinta: ${item.name}`, () => {
        if (genusHasSeen(item.name) || genusTaken(item.name)) return;
      custom.items.splice(Math.min(idx, custom.items.length), 0, item);
        restore();
        save(CUSTOM_KEY, custom);
        renderCustom();
        updateCount();
      });
    });
    return b;
  }));
}

// Genus = first word of the Latin name. A team's genus locks all its species, and the other way round.
const genera = new Map();   // normalised name -> { name, species: [] }   (main list only)
const genusOf = (sp) => sp.la.trim().split(/\s+/)[0];
const genusTaken = (genus) => custom.items.some((i) => i.name === genus);
const genusHasSeen = (genus) => rows.some((r) => r.genus === genus && seen[r.id]);
const lockRows = () => rows.forEach((r) => r.el.classList.toggle('locked', genusTaken(r.genus)));
const genusListEl = document.getElementById('genusList');

function renderSuggestions() {
  const q = norm(customNameEl.value.trim());
  const hits = !q ? [] : [...genera.entries()]
    .filter(([key, g]) => key.startsWith(q) || g.species.some((s) => norm(s.lt).includes(q) || norm(s.la).includes(q)))
    .slice(0, 8);
  genusListEl.replaceChildren(...hits.map(([, g]) => {
    const b = el('button', 'genus-option');
    b.type = 'button';
    const blocked = genusTaken(g.name) || genusHasSeen(g.name);
    b.classList.toggle('blocked', blocked);
    const names = g.species.slice(0, 3).map((s) => s.lt.trim()).join(', ') + (g.species.length > 3 ? '…' : '');
    b.append(el('b', '', g.name), el('span', '', genusTaken(g.name) ? 'jau pridėta' : blocked ? 'jau pažymėta šios genties rūšis' : names));
    b.addEventListener('click', () => addCustom(g.name));
    return b;
  }));
  if (q && !hits.length) genusListEl.append(el('p', 'genus-none', 'Tokios genties sąraše nėra'));
}
customNameEl.addEventListener('input', renderSuggestions);

function addCustom(raw = customNameEl.value) {
  hideToast();
  const g = genera.get(norm(raw.trim()));
  if (!raw.trim()) { toast('Įveskite genties pavadinimą'); return; }
  if (!g) { toast('Pasirinkite gentį iš sąrašo'); return; }
  if (genusTaken(g.name)) { toast('Ši gentis jau pridėta'); return; }
  if (genusHasSeen(g.name)) { toast(`Pirmiausia nuimkite ${g.name} genties rūšių žymes`); return; }
  custom.items.unshift({ id: `U${custom.next++}`, name: g.name, addedAt: new Date().toISOString() });
  save(CUSTOM_KEY, custom);
  customNameEl.value = '';
  customNameEl.blur();
  renderSuggestions();
  renderCustom();
  updateCount();
  toast(`Pridėta gentis: ${g.name}`);
}

document.getElementById('addCustomBtn').addEventListener('click', () => addCustom());
customNameEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); addCustom(); }
});

// Name used for the folder and files: no characters that are illegal in file names.
function safeName(name) {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 60);
}

function pad(n) { return String(n).padStart(2, '0'); }

function buildExport(team, now) {
  const jsonSpecies = [];
  const lines = [];
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const nSeen = Object.keys(seen).length;
  const where = (key) => (locs[key] ? ` – X ${locs[key].x}, Y ${locs[key].y}` : ' – vieta nepažymėta');
  const items = [...custom.items].sort((a, b) => a.addedAt.localeCompare(b.addedAt));
  const nCus = items.length;
  const total = nSeen + nCus;
  const parts = [`${nSeen} ${speciesWord(nSeen).toLowerCase()}`];
  if (nCus) parts.push(`${nCus} ${plural(nCus, 'gentis', 'gentys', 'genčių')}`);
  const detail = parts.length > 1 ? ` (${parts.slice(0, -1).join(', ')} ir ${parts[parts.length - 1]})` : '';
  lines.push(`Komanda: ${team}`, `Data: ${stamp}`, `Iš viso: ${total} ${speciesWord(total).toLowerCase()}${detail}`, '');
  if (nCus) {
    lines.push('PRIDĖTOS GENTYS (komandos įrašytos)');
    for (const it of items) lines.push(`  ${it.id}. ${it.name} – gentis${where(it.id)}`);
    lines.push('');
  }

  const blocks = [{ prefix: 'm', orders: speciesData.main, title: null },
                  { prefix: 'x', orders: speciesData.extra, title: 'PAPILDOMAS SĄRAŠAS' }];
  for (const blk of blocks) {
    let titled = false;
    for (const order of blk.orders) {
      let orderLine = false;
      for (const fam of order.families) {
        const sps = fam.species.filter((sp) => seen[sp.id]);
        if (!sps.length) continue;
        if (blk.title && !titled) { lines.push(blk.title, ''); titled = true; }
        if (!orderLine) { lines.push(order.name); orderLine = true; }
        lines.push(`  ${fam.name}`);
        for (const sp of sps) {
          jsonSpecies.push({ id: sp.id, seenAt: seen[sp.id], ...locs[sp.id] });
          lines.push(`    ${sp.id}. ${sp.lt} (${sp.la})${where(sp.id)}`);
        }
      }
      if (orderLine) lines.push('');
    }
  }
  const json = { version: 1, teamName: team, exportedAt: now.toISOString(), species: jsonSpecies, families: [],
    custom: items.map((it) => ({ id: it.id, name: it.name, seenAt: it.addedAt, ...locs[it.id] })) };
  return { json, text: lines.join('\r\n') };
}

// The team name if there is something to export, otherwise says what is missing.
function exportTeam() {
  const team = safeName(teamEl.value);
  if (!team) { toast('Įveskite komandos pavadinimą'); teamEl.focus(); return null; }
  if (checkedTotal() === 0) { toast('Nieko nepažymėta'); return null; }
  return team;
}

function makeExportFile() {
  const team = exportTeam();
  if (!team) return null;
  const now = new Date();
  const { json, text } = buildExport(team, now);
  const enc = new TextEncoder();
  const bom = new Uint8Array([0xef, 0xbb, 0xbf]); // so Lithuanian letters open correctly in Notepad/Excel
  const txt = enc.encode(text);
  const txtBytes = new Uint8Array(bom.length + txt.length);
  txtBytes.set(bom); txtBytes.set(txt, bom.length);
  const blob = Zip.create([
    { name: `${team}/${team}.json`, data: enc.encode(JSON.stringify(json, null, 1)) },
    { name: `${team}/${team}.txt`, data: txtBytes },
  ], now);
  return { blob, fileName: `${team}.zip` };
}

function download({ blob, fileName }) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 600000);   // the phone may ask first; keep the file available meanwhile
}

const checkedKeys = () => [...Object.keys(seen), ...custom.items.map((i) => i.id)];
const locSignature = () => checkedKeys().map((k) => (locs[k] ? `${k}:${locs[k].x},${locs[k].y}` : k)).sort().join(';');

const exportInfoEl = document.getElementById('exportInfo');
function renderExportInfo() {
  const last = load(EXPORT_KEY);
  if (!last.at) { exportInfoEl.textContent = 'Failas dar neatsisiųstas.'; return; }
  const d = new Date(last.at);
  const stale = checkedTotal() !== last.total || last.sig !== locSignature();
  exportInfoEl.textContent = `Atsisiųsta ${pad(d.getHours())}:${pad(d.getMinutes())} (${last.total} ${speciesWord(last.total).toLowerCase()})`
    + (stale ? ' – po to sąrašas keitėsi, atsisiųskite iš naujo.' : `. Patikrinkite, ar failas „${last.fileName}“ yra telefono Atsisiuntimuose, ir nusiųskite jį organizatoriui.`);
  exportInfoEl.classList.toggle('stale', stale);
}

document.getElementById('downloadBtn').addEventListener('click', () => {
  const missing = checkedKeys().filter((k) => !locs[k]).length;
  if (safeName(teamEl.value) && missing
    && !window.confirm(`Be pažymėtos vietos: ${missing}. Ar vis tiek atsisiųsti?\n\nPaspaudę „Atšaukti“ matysite tik tuos paukščius.`)) {
    showOnlyMissing(true);
    renderMissing();
    return;
  }
  const file = makeExportFile();
  if (!file) return;
  download(file);
  save(EXPORT_KEY, { at: new Date().toISOString(), total: checkedTotal(), fileName: file.fileName, sig: locSignature() });
  renderExportInfo();
  toast(`Failas paruoštas: ${file.fileName}. Patikrinkite, ar jis atsirado Atsisiuntimuose.`);
});

// Backup way out when a phone or in-app browser does not save files: the same data as text.
// The organiser pastes it on the Duomenys page.
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* older browser or not allowed */ }
  const area = el('textarea');
  area.value = text;
  area.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
  document.body.append(area);
  area.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (e) { /* not supported */ }
  area.remove();
  return ok;
}
document.getElementById('copyBtn').addEventListener('click', async () => {
  const team = exportTeam();
  if (!team) return;
  const ok = await copyText(JSON.stringify(buildExport(team, new Date()).json));
  toast(ok ? 'Duomenys nukopijuoti. Įklijuokite juos į žinutę organizatoriui.' : 'Nepavyko nukopijuoti');
});

// Offline support: the service worker caches the app after the first visit.
// The line above the list tells the team whether that has finished.
const offlineEl = document.getElementById('offlineInfo');
function offlineStatus(state) {
  offlineEl.className = `offline-info ${state}`;
  offlineEl.textContent = {
    wait: 'Ruošiama darbui be interneto… Neuždarykite programos.',
    ready: '✓ Paruošta darbui be interneto',
    failed: 'Dar neparuošta darbui be interneto. Prisijunkite prie interneto ir atidarykite programą iš naujo.',
    none: 'Ši naršyklė neveiks be interneto. Atidarykite nuorodą per „Chrome“ arba „Safari“.',
  }[state];
}
async function prepareOffline() {
  offlineStatus('wait');
  try {
    // with no signal register() may fail although an earlier visit already saved everything
    const reg = await navigator.serviceWorker.register('sw.js').catch(() => navigator.serviceWorker.getRegistration());
    if (!reg) throw new Error('not registered');
    if (!reg.active) {
      const worker = reg.installing || reg.waiting;
      await new Promise((done, fail) => {
        const check = () => { if (worker.state === 'activated') done(); if (worker.state === 'redundant') fail(new Error('install failed')); };
        worker.addEventListener('statechange', check);
        check();
      });
    }
    // the phone can clear saved files on its own, so look for the largest one
    offlineStatus(await caches.match(new URL('data/map.json', location.href).href) ? 'ready' : 'failed');
  } catch (e) { offlineStatus('failed'); }
}
if (!('serviceWorker' in navigator)) offlineStatus('none');
else {
  window.addEventListener('load', prepareOffline);
  window.addEventListener('online', () => { if (offlineEl.classList.contains('failed')) prepareOffline(); });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

// Scroll-to-top button, shown once the list has been scrolled a bit.
const toTopEl = document.getElementById('toTop');
window.addEventListener('scroll', () => { toTopEl.hidden = window.scrollY < 400; }, { passive: true });
toTopEl.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

fetch('data/species.json')
  .then((r) => r.json())
  .then((data) => {
    build(data);
    renderCustom();
    updateCount();
    applySearch();
    introEl.hidden = !!load(INTRO_KEY).done || checkedTotal() > 0;
  });
