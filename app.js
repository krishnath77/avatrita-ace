/* AvaTrita ACE app — three tracks, flow charts with drill-down, capability map, notes, editable progress tracker. */
(function () {
  'use strict';
  const SEED = window.ACE_SEED;
  const clone = o => JSON.parse(JSON.stringify(o));
  let D = null;
  const undoStack = [];
  const ui = { editing: false, cap: null, sort: [{ k: 'start', dir: 1 }], group: 'pillar', q: '', st: '', hist: [], goingBack: false };

  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = p => (p || 'x') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const KIND = { go: 'Start', step: 'Step', ask: 'Question', end: 'Finish' };
  const STATUS = { todo: 'Not started', doing: 'In progress', done: 'Done', blocked: 'Late or blocked' };
  const CAPST = ['Have', 'Partial', 'Gap', 'Not needed'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fmt = iso => { if (!iso) return '–'; const [y, m, d] = iso.split('-').map(Number); return d + ' ' + MON[m - 1]; };
  const todayIso = () => { const t = new Date(); return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0'); };
  const dnum = iso => Date.UTC(...iso.split('-').map((v, i) => i === 1 ? v - 1 : +v)) / 864e5;
  const nowStamp = () => new Date().toISOString();
  const stampTxt = s => { const d = new Date(s); return d.getDate() + ' ' + MON[d.getMonth()] + ', ' + d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); };

  /* ---------- saving and undo ---------- */
  function persist() { if (!window.AceStore.save(D)) toast('Could not save in this browser'); }
  function commit(fn, msg, rerender = true) {
    undoStack.push(JSON.stringify(D)); if (undoStack.length > 40) undoStack.shift();
    fn(); persist(); if (rerender) render(); if (msg) toast(msg, true);
  }
  function undo() {
    if (!undoStack.length) { toast('Nothing to undo'); return; }
    D = JSON.parse(undoStack.pop()); persist(); render(); toast('Undone');
  }

  /* ---------- finding things ---------- */
  const track = id => D.tracks.find(t => t.id === id);
  function walk(list, fn, path = [], where = 'flow') {
    for (let i = 0; i < list.length; i++) {
      const n = list[i];
      if (fn(n, list, i, path, where) === false) return false;
      if (n.children && walk(n.children, fn, path.concat(n), where) === false) return false;
    }
  }
  function findNode(t, id) {
    let r = null;
    for (const where of ['flow', 'along']) {
      walk(t[where], (n, list, i, path) => { if (n.id === id) { r = { node: n, list, index: i, path, where }; return false; } }, [], where);
      if (r) break;
    }
    return r;
  }
  function allNodes(t) { const out = []; for (const w of ['flow', 'along']) walk(t[w], (n, l, i, path) => { out.push({ n, path, where: w }); }); return out; }
  function rollNeeds(n) { const s = new Set(n.needs || []); (n.children || []).forEach(c => rollNeeds(c).forEach(x => s.add(x))); return s; }
  function countDeep(n) { let c = 0; walk(n.children || [], () => { c++; }); return c; }

  /* ---------- routes ---------- */
  function parse() {
    const h = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
    if (!h.length) return { view: 'home' };
    if (h[0] === 't' && track(h[1])) {
      const tid = h[1];
      if (h[2] === 'n' && h[3]) return { view: 'node', tid, id: h[3] };
      if (h[2] === 'progress') return { view: 'progress', tid };
      if (h[2] === 'notes') return { view: 'notes', tid };
      return { view: 'flow', tid };
    }
    return { view: 'home' };
  }
  function parentHash(r) {
    if (r.view === 'node') { const t = track(r.tid); const f = findNode(t, r.id); if (f && f.path.length) return '#/t/' + r.tid + '/n/' + f.path[f.path.length - 1].id; return '#/t/' + r.tid; }
    if (r.view === 'progress' || r.view === 'notes') return '#/t/' + r.tid;
    return '#/';
  }
  function goBack() {
    const r = parse();
    if (ui.hist.length > 1) { ui.hist.pop(); ui.goingBack = true; location.hash = ui.hist[ui.hist.length - 1]; }
    else location.hash = parentHash(r);
  }

  /* ---------- header and bar ---------- */
  function renderTabs(r) {
    $('#trackTabs').innerHTML = D.tracks.map(t => `<a href="#/t/${t.id}" class="${r.tid === t.id ? 'on' : ''}">${esc(t.short)}</a>`).join('');
  }
  function renderBar(r) {
    const crumbs = ['<a href="#/">Home</a>'];
    let sub = '';
    if (r.tid) {
      const t = track(r.tid);
      crumbs.push(`<a href="#/t/${t.id}">${esc(t.name)}</a>`);
      if (r.view === 'node') {
        const f = findNode(t, r.id);
        if (f) { if (f.where === 'along') crumbs.push('<span class="muted">Running alongside</span>'); f.path.forEach(p => crumbs.push(`<a href="#/t/${t.id}/n/${p.id}">${esc(short(p.title))}</a>`)); crumbs.push(`<span class="here">${esc(short(f.node.title))}</span>`); }
      } else if (r.view === 'progress') crumbs.push('<span class="here">Progress tracker</span>');
      else if (r.view === 'notes') crumbs.push('<span class="here">Notes</span>');
      else { crumbs[crumbs.length - 1] = `<span class="here">${esc(t.name)}</span>`; }
      const on = v => (r.view === v || (v === 'flow' && r.view === 'node')) ? 'on' : '';
      sub = `<nav class="subtabs" aria-label="Track pages"><a class="${on('flow')}" href="#/t/${t.id}">Flow chart</a><a class="${on('progress')}" href="#/t/${t.id}/progress">Progress tracker</a><a class="${on('notes')}" href="#/t/${t.id}/notes">Notes</a></nav>`;
    } else crumbs[0] = '<span class="here">Home</span>';
    const sep = '<span class="sep">›</span>';
    $('#bar').innerHTML = `<button class="btn sm" id="backBtn" ${r.view === 'home' ? 'disabled' : ''} aria-label="Back">← Back</button><a class="btn sm" href="#/" aria-label="Home">⌂ Home</a>${r.tid ? '<button class="btn sm capbtn" id="capBtn">Capability map</button>' : ''}<div class="crumbs">${crumbs.join(sep)}</div>${sub}`;
  }
  const short = s => s.length > 42 ? s.slice(0, 40) + '…' : s;

  /* ---------- capability map ---------- */
  function renderCapmap(t) {
    const caps = t.caps;
    const c = k => caps.filter(x => x.now === k).length;
    const phases = D.phases.concat(caps.some(x => !D.phases.includes(x.phase)) ? ['Other'] : []);
    $('#capmap').innerHTML = `<h2>Capability map</h2><p class="small muted" style="margin:4px 0 0">What ${esc(t.short.toLowerCase())} needs, by stage. Tap one to see where it is used.</p>
      <div class="capsum"><span class="chip Have">Have ${c('Have')}</span><span class="chip Partial">Partial ${c('Partial')}</span><span class="chip Gap">Gap ${c('Gap')}</span></div>
      ${phases.map(ph => { const list = caps.filter(x => ph === 'Other' ? !D.phases.includes(x.phase) : x.phase === ph);
        return `<div class="phase"><h3><span>${esc(ph)}</span><button data-act="cap-add" data-phase="${esc(ph)}" aria-label="Add a capability to ${esc(ph)}">+ Add</button></h3><div class="chips">${list.length ? list.map(x => `<button class="chip ${esc(x.now)} ${ui.cap === x.id ? 'sel' : ''}" data-act="cap" data-id="${esc(x.id)}" title="${esc(x.text || x.now)}">${esc(x.name)}</button>`).join('') : '<span class="small muted">None yet</span>'}</div></div>`; }).join('')}
      ${ui.cap ? '<button class="btn sm" data-act="cap-clear" style="margin-top:10px">Clear highlight</button>' : ''}`;
  }

  /* ---------- flow chart ---------- */
  function nodeCard(t, n, i, arrows) {
    const needs = rollNeeds(n); const deep = (n.children || []).length;
    const hl = ui.cap ? (needs.has(ui.cap) ? 'hl' : 'dim') : '';
    const notes = (n.notes || []).length;
    return `<div class="node ${n.kind} ${hl}" role="link" tabindex="0" data-act="open" data-id="${n.id}" data-i="${i}" aria-label="${esc(KIND[n.kind] || 'Step')}: ${esc(n.title)}">
      <span class="dot ${n.status || 'todo'}" title="${STATUS[n.status || 'todo']}"></span>
      <span class="num">${esc(KIND[n.kind] || 'Step')} ${arrows ? i + 1 : ''}${n.from ? ' · shared' : ''}</span>
      <span class="t">${esc(n.title)}</span>
      ${n.kind === 'ask' && n.side ? `<span class="side"><em>${esc(n.sideLabel || 'No')}</em>${esc(n.side)}</span>` : ''}
      <span class="foot"><span>${notes ? '✎ ' + notes : ''}${needs.size ? (notes ? ' · ' : '') + needs.size + ' needs' : ''}</span><b>${deep ? deep + ' inside ›' : 'Open ›'}</b></span>
      <span class="ectl" data-stop="1">
        <button data-act="mv" data-d="-1" data-id="${n.id}" title="Move earlier" aria-label="Move earlier">◀</button>
        <button data-act="mv" data-d="1" data-id="${n.id}" title="Move later" aria-label="Move later">▶</button>
        <button data-act="ins" data-id="${n.id}" title="Add a step after this" aria-label="Add a step after this">＋</button>
        <button data-act="del" data-id="${n.id}" class="del" title="Delete" aria-label="Delete">🗑</button>
      </span></div>`;
  }
  function flowHtml(t, list, key, arrows = true) {
    return `<div class="flow ${arrows ? '' : 'noarrows'}" data-flow="${key}" data-arrows="${arrows ? 1 : 0}">${list.map((n, i) => nodeCard(t, n, i, arrows)).join('')}<button class="addcell" data-act="addend" data-flow="${key}">+ Add a step</button></div>`;
  }
  function layoutFlows() {
    document.querySelectorAll('.flow').forEach(f => {
      const w = f.clientWidth; const arrows = f.dataset.arrows === '1';
      const cols = Math.max(1, Math.min(arrows ? 5 : 4, Math.floor((w + 46) / (200 + 46))));
      f.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      const items = [...f.children].filter(x => x.classList.contains('node') || (x.classList.contains('addcell') && ui.editing));
      const total = items.length;
      items.forEach((el, i) => {
        const r = Math.floor(i / cols), c = i % cols; const rev = arrows && r % 2 === 1;
        el.style.gridRow = r + 1; el.style.gridColumn = (rev ? cols - c : c + 1);
        el.classList.remove('ar-r', 'ar-l', 'ar-d');
        if (!arrows || i === total - 1 || !el.classList.contains('node')) return;
        const nextIsNode = items[i + 1] && items[i + 1].classList.contains('node');
        if (!nextIsNode) return;
        if (c === cols - 1) el.classList.add('ar-d'); else el.classList.add(rev ? 'ar-l' : 'ar-r');
      });
    });
  }
  function flowList(t, key) {
    if (key === 'flow' || key === 'along') return t[key];
    const f = findNode(t, key); if (!f) return null; f.node.children = f.node.children || []; return f.node.children;
  }
  function newNode(kind) { return { id: uid('n'), title: kind === 'ask' ? 'A new question?' : 'A new step', kind: kind || 'step', children: [], status: 'todo' }; }

  /* ---------- views ---------- */
  function viewHome() {
    const today = todayIso();
    const cards = D.tracks.map(t => {
      const done = t.tasks.filter(x => x.status === 'done').length;
      const pct = t.tasks.length ? Math.round(t.tasks.reduce((a, x) => a + (+x.progress || 0), 0) / t.tasks.length) : 0;
      const have = t.caps.filter(x => x.now === 'Have').length;
      const late = t.tasks.filter(x => x.status !== 'done' && x.due < today).length;
      return `<a class="glass trackcard" href="#/t/${t.id}"><span class="kicker">Track</span><h2>${esc(t.name)}</h2>
        <dl class="kv"><dt>Teachers</dt><dd>${esc(t.teachers)}</dd><dt>Live session</dt><dd>${esc(t.session)}</dd><dt>Price</dt><dd>${esc(t.price)}</dd></dl>
        <div><div class="stat"><span>Plan tasks</span><b>${done} of ${t.tasks.length} done${late ? ' · ' + late + ' late' : ''}</b></div><div class="prog"><i style="width:${pct}%"></i></div></div>
        <div><div class="stat"><span>Capabilities ready</span><b>${have} of ${t.caps.length}</b></div><div class="prog"><i style="width:${t.caps.length ? have / t.caps.length * 100 : 0}%"></i></div></div>
        <span class="btn pri" style="align-self:flex-start">Open the flow chart ›</span></a>`;
    }).join('');
    const cps = D.checkpoints.map(c => `<div class="cp ${c.date < today ? 'past' : ''}"><span class="small muted">${fmt(c.date)}</span><b>${esc(c.name)}</b><span class="small">${esc(c.text)}</span></div>`).join('');
    const notes = [];
    D.tracks.forEach(t => { allNodes(t).forEach(({ n }) => (n.notes || []).forEach(x => notes.push({ t, n, x }))); (t.notes || []).forEach(x => notes.push({ t, n: null, x })); });
    notes.sort((a, b) => b.x.at.localeCompare(a.x.at));
    return `<div class="head"><div><span class="kicker">AvaTrita Heal Smart</span><h1>ACE Centre of Excellence</h1><p>Three tracks run in parallel on the same path, calendar and equipment, with different teachers. Open a track to see its flow chart, drill into any step, and keep notes and progress up to date.</p></div></div>
      <div class="grid g3">${cards}</div>
      <div class="section glass card"><h2>Shared checkpoints</h2><div class="cps" style="margin-top:10px">${cps}</div></div>
      <div class="section glass card"><h2>Latest notes <span class="count">${notes.length}</span></h2>${notes.length ? `<div class="list" style="margin-top:8px">${notes.slice(0, 6).map(o => `<a class="item" href="#/t/${o.t.id}${o.n ? '/n/' + o.n.id : '/notes'}"><span class="small muted">${esc(o.t.short)}${o.n ? ' · ' + esc(short(o.n.title)) : ''} · ${stampTxt(o.x.at)}</span><br>${esc(o.x.text)}</a>`).join('')}</div>` : '<p class="muted">No notes yet. Add one on any step.</p>'}</div>`;
  }
  function editBar(label) {
    return `<div class="editbar"><button class="btn ${ui.editing ? 'gold' : ''}" data-act="edit">${ui.editing ? '✓ Done editing' : '✎ Edit ' + label}</button><span class="edithint">Use ◀ ▶ to move, ＋ to add after, 🗑 to delete. Tap a step to open it.</span></div>`;
  }
  const legend = `<div class="legend"><span><i style="background:var(--ok)"></i>Done</span><span><i style="background:var(--doing)"></i>In progress</span><span><i style="background:var(--none)"></i>Not started</span><span><i style="background:var(--bad)"></i>Late or blocked</span></div>`;
  function viewFlow(t) {
    return `<div class="head"><div><span class="kicker">Track · flow chart</span><h1>${esc(t.name)}</h1><p>${esc(t.teachers)} · live session ${esc(t.session)} · ${esc(t.price)}. Each box opens its details; boxes with “inside” have their own flow chart.</p></div>${editBar('flow')}</div>
      <div class="glass flowwrap ${ui.editing ? 'editing' : ''}"><div class="head" style="margin-bottom:6px"><h2>The ${esc(t.learner)}’s journey</h2>${legend}</div>${flowHtml(t, t.flow, 'flow')}</div>
      <div class="section glass flowwrap ${ui.editing ? 'editing' : ''}"><h2 style="margin-bottom:12px">Running alongside every week</h2>${flowHtml(t, t.along, 'along', false)}</div>`;
  }
  function viewNode(t, id) {
    const f = findNode(t, id);
    if (!f) return `<div class="empty">This step was deleted or moved. <a href="#/t/${t.id}">Back to the flow chart</a></div>`;
    const n = f.node; n.children = n.children || [];
    const needs = (n.needs || []).map(cid => t.caps.find(c => c.id === cid)).filter(Boolean);
    const free = t.caps.filter(c => !(n.needs || []).includes(c.id));
    const inherited = [...rollNeeds(n)].filter(x => !(n.needs || []).includes(x)).map(cid => t.caps.find(c => c.id === cid)).filter(Boolean);
    return `<div class="head" style="align-items:flex-start"><div style="flex:1"><span class="kicker">${esc(KIND[n.kind] || 'Step')}${n.from ? ' · ' + esc(n.from) + ' (edit it for this track)' : ''}${n.activity && n.activity !== n.title ? ' · activity: ' + esc(n.activity) : ''}</span>
        <input class="titleedit" data-f="title" value="${esc(n.title)}" aria-label="Title"></div></div>
      <div class="grid g2">
        <div class="glass card"><h2 style="margin-bottom:12px">Details</h2><div class="facts">
          <div class="field"><label for="fk">Type of box</label><select id="fk" data-f="kind">${Object.keys(KIND).map(k => `<option value="${k}" ${n.kind === k ? 'selected' : ''}>${KIND[k]}</option>`).join('')}</select></div>
          <div class="field"><label for="fs">Status</label><select id="fs" data-f="status">${Object.keys(STATUS).map(k => `<option value="${k}" ${(n.status || 'todo') === k ? 'selected' : ''}>${STATUS[k]}</option>`).join('')}</select></div>
          <div class="field"><label for="fp">Progress: <span id="pv">${+n.progress || 0}%</span></label><input id="fp" type="range" min="0" max="100" step="5" data-f="progress" value="${+n.progress || 0}"></div>
          <div class="field"><label for="fo">Who</label><input id="fo" data-f="owner" value="${esc(n.owner || '')}" placeholder="Name"></div>
          <div class="field"><label for="fsd">Start</label><input id="fsd" type="date" data-f="start" value="${esc(n.start || '')}"></div>
          <div class="field"><label for="fdd">Due</label><input id="fdd" type="date" data-f="due" value="${esc(n.due || '')}"></div>
        </div>
        ${n.kind === 'ask' ? `<div class="facts" style="margin-top:12px"><div class="field"><label for="fsl">Side path answer</label><input id="fsl" data-f="sideLabel" value="${esc(n.sideLabel || 'No')}"></div><div class="field" style="grid-column:span 2"><label for="fsp">What happens on the side path</label><input id="fsp" data-f="side" value="${esc(n.side || '')}"></div></div>` : ''}
        <div class="field" style="margin-top:12px"><label for="fm">Description, who, rules</label><textarea id="fm" data-f="meta" placeholder="What happens here, who does it, when it is done">${esc(n.meta || '')}</textarea></div></div>
        <div class="glass card"><h2 style="margin-bottom:10px">Capability needs</h2>
          <div class="chips">${needs.map(c => `<span class="chip ${esc(c.now)}" data-act="cap" data-id="${esc(c.id)}">${esc(c.name)}<button class="x" data-act="need-rm" data-id="${esc(c.id)}" aria-label="Remove ${esc(c.name)}">×</button></span>`).join('') || '<span class="small muted">None on this box.</span>'}</div>
          ${inherited.length ? `<p class="small muted" style="margin:12px 0 6px">Needed by the steps inside:</p><div class="chips">${inherited.map(c => `<button class="chip ${esc(c.now)}" data-act="cap" data-id="${esc(c.id)}">${esc(c.name)}</button>`).join('')}</div>` : ''}
          <div class="field" style="margin-top:14px"><label for="addneed">Add a need</label><select id="addneed" data-act-change="need-add"><option value="">Choose a capability…</option>${free.map(c => `<option value="${esc(c.id)}">${esc(c.name)} (${esc(c.now)})</option>`).join('')}</select></div>
          <div class="actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap"><button class="btn danger sm" data-act="del" data-id="${n.id}" data-after="up">🗑 Delete this box</button></div>
        </div>
      </div>
      <div class="section glass flowwrap ${ui.editing ? 'editing' : ''}"><div class="head" style="margin-bottom:8px"><h2>${n.children.length ? 'What happens inside' : 'Drill down'} <span class="count">${n.children.length ? n.children.length + ' boxes' : ''}</span></h2>${n.children.length ? editBar('these steps') : ''}</div>
        ${n.children.length ? flowHtml(t, n.children, n.id) : `<div class="empty">No steps inside this box yet. <button class="btn pri sm" data-act="first" data-id="${n.id}">+ Add the first step inside</button></div>`}</div>
      ${notesHtml(n.notes || [], 'node', n.id)}`;
  }
  function notesHtml(list, scope, id) {
    const sorted = list.slice().sort((a, b) => b.at.localeCompare(a.at));
    return `<div class="section glass card"><h2>Notes <span class="count">${list.length}</span></h2>
      <div class="noteadd"><textarea id="noteTxt" placeholder="Write a note or an amendment…" aria-label="New note"></textarea><button class="btn pri" data-act="note-add" data-scope="${scope}" data-id="${esc(id)}">Add note</button></div>
      <div class="notes" style="margin-top:12px">${sorted.map(x => `<div class="note"><div class="meta"><span>${stampTxt(x.at)}${x.edited ? ' · edited' : ''}</span><span><button data-act="note-edit" data-scope="${scope}" data-id="${esc(id)}" data-nid="${x.id}">Edit</button> <button data-act="note-del" data-scope="${scope}" data-id="${esc(id)}" data-nid="${x.id}">Delete</button></span></div><p>${esc(x.text)}</p></div>`).join('')}</div></div>`;
  }
  function viewNotes(t) {
    const rows = [];
    allNodes(t).forEach(({ n, path }) => (n.notes || []).forEach(x => rows.push({ n, path, x })));
    rows.sort((a, b) => b.x.at.localeCompare(a.x.at));
    return `<div class="head"><div><span class="kicker">Track · notes</span><h1>Notes for ${esc(t.short.toLowerCase())}</h1><p>General notes for the track, and every note written on a step.</p></div></div>
      ${notesHtml(t.notes || [], 'track', t.id)}
      <div class="section glass card"><h2>Notes on steps <span class="count">${rows.length}</span></h2>${rows.length ? `<div class="list" style="margin-top:8px">${rows.map(o => `<a class="item" href="#/t/${t.id}/n/${o.n.id}"><span class="small muted">${o.path.map(p => esc(short(p.title))).concat(esc(short(o.n.title))).join(' › ')} · ${stampTxt(o.x.at)}</span><br>${esc(o.x.text)}</a>`).join('')}</div>` : '<p class="muted">No notes on steps yet.</p>'}</div>`;
  }
  /* progress tracker */
  const TCOLS = [['title', 'Task'], ['pillar', 'Pillar'], ['owner', 'Who'], ['start', 'Start'], ['due', 'Due'], ['status', 'Status'], ['progress', 'Done']];
  function viewProgress(t) {
    const today = todayIso();
    let rows = t.tasks.slice();
    if (ui.q) rows = rows.filter(x => (x.title + ' ' + x.owner + ' ' + x.pillar).toLowerCase().includes(ui.q.toLowerCase()));
    if (ui.st) rows = rows.filter(x => ui.st === 'late' ? (x.status !== 'done' && x.due < today) : x.status === ui.st);
    const val = (x, k) => k === 'progress' ? +x.progress || 0 : k === 'status' ? ['blocked', 'doing', 'todo', 'done'].indexOf(x.status) : String(x[k] || '').toLowerCase();
    rows.sort((a, b) => { for (const s of ui.sort) { const va = val(a, s.k), vb = val(b, s.k); if (va < vb) return -s.dir; if (va > vb) return s.dir; } return 0; });
    const dates = t.tasks.flatMap(x => [x.start, x.due]).concat(D.checkpoints.map(c => c.date), [today]).filter(Boolean).sort();
    const lo = dnum(dates[0]) - 2, hi = dnum(dates[dates.length - 1]) + 3, span = hi - lo;
    const pos = iso => ((dnum(iso) - lo) / span * 100).toFixed(2) + '%';
    const ticks = []; for (let d = lo; d <= hi; d += 7) { const dt = new Date(d * 864e5); ticks.push(`<span style="left:${((d - lo) / span * 100).toFixed(2)}%">${dt.getUTCDate()} ${MON[dt.getUTCMonth()]}</span>`); }
    const cpMarks = D.checkpoints.map(c => `<i class="gcp" style="left:${pos(c.date)}" title="${esc(c.name)}: ${esc(c.text)}"></i>`).join('');
    const arrow = k => { const i = ui.sort.findIndex(s => s.k === k); return i < 0 ? '' : `<span class="ar">${ui.sort[i].dir > 0 ? '▲' : '▼'}${ui.sort.length > 1 ? i + 1 : ''}</span>`; };
    const rowHtml = x => { const late = x.status !== 'done' && x.due < today; return `<tr class="row" data-act="task" data-id="${x.id}"><td>${esc(x.title)}</td><td>${esc(x.pillar)}</td><td>${esc(x.owner)}</td><td>${fmt(x.start)}</td><td>${fmt(x.due)}</td><td><span class="st ${late ? 'blocked' : x.status}">${late ? 'Late' : STATUS[x.status]}</span></td><td>${+x.progress || 0}%</td><td class="gcell"><i class="gtoday" style="left:${pos(today)}"></i>${cpMarks}<i class="gbar ${late ? 'blocked' : x.status}" style="left:${pos(x.start)};width:calc(${pos(x.due)} - ${pos(x.start)} + 1%)" title="${fmt(x.start)} to ${fmt(x.due)}"></i></td></tr>`; };
    let body = '';
    if (ui.group) { const groups = {}; rows.forEach(x => { const g = ui.group === 'status' ? STATUS[x.status] : (x[ui.group] || '–'); (groups[g] = groups[g] || []).push(x); });
      Object.keys(groups).forEach(g => { body += `<tr class="grp"><td colspan="8">${esc(g)} · ${groups[g].length}</td></tr>` + groups[g].map(rowHtml).join(''); }); }
    else body = rows.map(rowHtml).join('');
    const done = t.tasks.filter(x => x.status === 'done').length, late = t.tasks.filter(x => x.status !== 'done' && x.due < today).length;
    return `<div class="head"><div><span class="kicker">Track · progress tracker</span><h1>${done} of ${t.tasks.length} tasks done${late ? ', ' + late + ' late' : ''}</h1><p>Tap a row to change it. Tap a column title to sort; tap another to sort within it. Diamonds are the shared checkpoints; the orange line is today.</p></div><button class="btn pri" data-act="task-add">+ Add a task</button></div>
      <div class="glass card"><div class="ptools">
        <label>Search <input id="pq" value="${esc(ui.q)}" placeholder="Task, person or pillar"></label>
        <label>Show <select id="pst"><option value="">All</option>${Object.keys(STATUS).map(k => `<option value="${k}" ${ui.st === k ? 'selected' : ''}>${STATUS[k]}</option>`).join('')}<option value="late" ${ui.st === 'late' ? 'selected' : ''}>Late only</option></select></label>
        <label>Group by <select id="pgr"><option value="">Nothing</option>${[['pillar', 'Pillar'], ['owner', 'Who'], ['status', 'Status']].map(([k, l]) => `<option value="${k}" ${ui.group === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
        <button class="btn sm" data-act="sort-clear">Clear sorting</button>${legend}</div>
      <div class="tablewrap"><table><thead><tr>${TCOLS.map(([k, l]) => `<th data-act="sort" data-k="${k}" aria-sort="${ui.sort[0] && ui.sort[0].k === k ? (ui.sort[0].dir > 0 ? 'ascending' : 'descending') : 'none'}">${l}${arrow(k)}</th>`).join('')}<th class="gh"><div class="gscale">${ticks.join('')}</div></th></tr></thead><tbody>${body || '<tr><td colspan="8" class="muted">No tasks match.</td></tr>'}</tbody></table></div></div>`;
  }

  /* ---------- render ---------- */
  function render() {
    if (!D) return;
    const r = parse();
    renderTabs(r); renderBar(r);
    const t = r.tid ? track(r.tid) : null;
    const shell = $('#shell');
    shell.classList.toggle('nocap', !t || r.view === 'progress');
    if (t) renderCapmap(t);
    let html = '';
    if (r.view === 'home') html = viewHome();
    else if (r.view === 'flow') html = viewFlow(t);
    else if (r.view === 'node') html = viewNode(t, r.id);
    else if (r.view === 'progress') html = viewProgress(t);
    else if (r.view === 'notes') html = viewNotes(t);
    $('#main').innerHTML = html;
    layoutFlows();
    const titles = { home: 'Home', flow: t && t.name, node: 'Step', progress: 'Progress tracker', notes: 'Notes' };
    document.title = 'AvaTrita ACE · ' + (titles[r.view] || '');
  }

  /* ---------- drawer, modal, toast ---------- */
  function openDrawer(html) { const d = $('#drawer'); d.innerHTML = html; d.hidden = false; $('#scrim').hidden = false; const f = d.querySelector('input,select,textarea,button'); if (f) f.focus(); }
  function closeDrawer() { $('#drawer').hidden = true; $('#scrim').hidden = true; }
  function confirmBox(text, ok) {
    return new Promise(res => {
      const m = $('#modal'); m.innerHTML = `<p>${esc(text)}</p><div class="actions"><button class="btn" data-r="0">Keep it</button><button class="btn pri" data-r="1">${esc(ok)}</button></div>`;
      m.hidden = false; $('#scrim').hidden = false; m.querySelector('[data-r="0"]').focus();
      m.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; m.hidden = true; if ($('#drawer').hidden) $('#scrim').hidden = true; res(b.dataset.r === '1'); };
    });
  }
  let toastT;
  function toast(msg, withUndo) {
    const el = $('#toast'); el.innerHTML = esc(msg) + (withUndo ? ' <button data-act="undo">Undo</button>' : ''); el.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), 4000);
  }

  /* capability drawer */
  function capDrawer(t, id, phase) {
    const c = id ? t.caps.find(x => x.id === id) : { id: '', name: '', phase: phase === 'Other' ? D.phases[0] : phase, now: 'Gap', target: 'Have', text: '' };
    if (!c) return;
    const used = id ? allNodes(t).filter(({ n }) => (n.needs || []).includes(id)) : [];
    openDrawer(`<div class="dh"><div><span class="kicker">Capability</span><h2 id="drTitle">${id ? esc(c.name) : 'Add a capability'}</h2></div><button class="icon" data-act="dclose" aria-label="Close">×</button></div>
      <div class="field"><label for="cn">Name</label><input id="cn" value="${esc(c.name)}"></div>
      <div class="facts"><div class="field"><label for="cp">Stage</label><select id="cp">${D.phases.map(p => `<option ${c.phase === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="cnow">Today</label><select id="cnow">${CAPST.map(s => `<option ${c.now === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div>
      <div class="field"><label for="ctg">Aim</label><select id="ctg">${CAPST.map(s => `<option ${c.target === s ? 'selected' : ''}>${s}</option>`).join('')}</select></div></div>
      <div class="field"><label for="ctx">What it means, by when</label><textarea id="ctx">${esc(c.text)}</textarea></div>
      <div class="actions"><button class="btn pri" data-act="cap-save" data-id="${esc(id)}">Save</button>${id ? `<button class="btn danger" data-act="cap-del" data-id="${esc(id)}">🗑 Delete</button>` : ''}</div>
      ${id ? `<div><h3 style="margin:8px 0">Used by ${used.length} box${used.length === 1 ? '' : 'es'}</h3><div class="list">${used.map(({ n, path }) => `<a class="item" href="#/t/${t.id}/n/${n.id}" data-act="dclose-nav">${path.map(p => esc(short(p.title))).concat('<b>' + esc(n.title) + '</b>').join(' › ')}</a>`).join('') || '<span class="muted small">Not linked to any box yet. Add it from a box’s “Add a need”.</span>'}</div></div>` : ''}`);
  }
  function taskDrawer(t, id) {
    const x = id ? t.tasks.find(k => k.id === id) : { id: '', title: '', pillar: D.pillars[2], owner: 'Krishnath', start: todayIso(), due: todayIso(), status: 'todo', progress: 0 };
    if (!x) return;
    openDrawer(`<div class="dh"><div><span class="kicker">Plan task</span><h2 id="drTitle">${id ? 'Change this task' : 'Add a task'}</h2></div><button class="icon" data-act="dclose" aria-label="Close">×</button></div>
      <div class="field"><label for="tt">Task</label><input id="tt" value="${esc(x.title)}"></div>
      <div class="facts"><div class="field"><label for="tpl">Pillar</label><select id="tpl">${D.pillars.map(p => `<option ${x.pillar === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
      <div class="field"><label for="tow">Who</label><input id="tow" value="${esc(x.owner)}"></div>
      <div class="field"><label for="tsd">Start</label><input id="tsd" type="date" value="${esc(x.start)}"></div>
      <div class="field"><label for="tdd">Due</label><input id="tdd" type="date" value="${esc(x.due)}"></div>
      <div class="field"><label for="tst">Status</label><select id="tst">${Object.keys(STATUS).map(k => `<option value="${k}" ${x.status === k ? 'selected' : ''}>${STATUS[k]}</option>`).join('')}</select></div>
      <div class="field"><label for="tpr">Done: <span id="tpv">${+x.progress || 0}%</span></label><input id="tpr" type="range" min="0" max="100" step="5" value="${+x.progress || 0}"></div></div>
      <div class="actions"><button class="btn pri" data-act="task-save" data-id="${esc(id)}">Save</button>${id ? `<button class="btn danger" data-act="task-del" data-id="${esc(id)}">🗑 Delete</button>` : ''}</div>`);
  }

  /* ---------- events ---------- */
  document.addEventListener('click', async e => {
    const a = e.target.closest('[data-act]');
    if (e.target.closest('#menuBtn')) { const m = $('#menu'); m.hidden = !m.hidden; return; }
    if (!e.target.closest('#menu')) $('#menu').hidden = true;
    if (e.target.id === 'backBtn') { goBack(); return; }
    if (e.target.id === 'capBtn') { $('#shell').classList.toggle('showcap'); return; }
    if (e.target.id === 'undoBtn') { undo(); return; }
    if (e.target.id === 'themeBtn') { const th = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = th; $('#themeBtn').textContent = th === 'dark' ? '☀' : '☾'; try { localStorage.setItem('ace-theme', th); } catch (er) {} return; }
    if (e.target.id === 'scrim') { closeDrawer(); return; }
    if (!a) return;
    const r = parse(); const t = r.tid ? track(r.tid) : null; const act = a.dataset.act; const id = a.dataset.id;
    switch (act) {
      case 'undo': undo(); break;
      case 'signout': window.AceStore.signOut(); break;
      case 'export': { const blob = new Blob([JSON.stringify(D, null, 1)], { type: 'application/json' }); const u = URL.createObjectURL(blob); const l = document.createElement('a'); l.href = u; l.download = 'avatrita-ace-data-' + todayIso() + '.json'; l.click(); URL.revokeObjectURL(u); $('#menu').hidden = true; break; }
      case 'import': $('#fileIn').click(); $('#menu').hidden = true; break;
      case 'reset': $('#menu').hidden = true; if (await confirmBox('Start again from the original plan? Every note and change made here is replaced. You can press Undo straight after.', 'Start again')) commit(() => { D = clone(SEED); }, 'Back to the original plan'); break;
      case 'open': if (e.target.closest('.ectl')) return; location.hash = '#/t/' + r.tid + '/n/' + id; break;
      case 'edit': ui.editing = !ui.editing; render(); break;
      case 'mv': { const f = findNode(t, id); const j = f.index + (+a.dataset.d); if (j < 0 || j >= f.list.length) return; commit(() => { const [n] = f.list.splice(f.index, 1); f.list.splice(j, 0, n); }, 'Moved'); break; }
      case 'ins': { const f = findNode(t, id); const n = newNode(); commit(() => { f.list.splice(f.index + 1, 0, n); }, 'Step added. Tap it to name it'); break; }
      case 'addend': { const list = flowList(t, a.dataset.flow); const n = newNode(); commit(() => { list.push(n); }, 'Step added. Tap it to name it'); break; }
      case 'first': { const f = findNode(t, id); const n = newNode('go'); n.title = 'Where it starts'; commit(() => { f.node.children = [n]; ui.editing = true; }, 'First step added'); break; }
      case 'del': { const f = findNode(t, id); const inside = countDeep(f.node);
        if (!await confirmBox(`Delete “${f.node.title}”${inside ? ' and the ' + inside + ' boxes inside it' : ''}? Its notes go too. You can press Undo straight after.`, 'Delete')) return;
        const up = a.dataset.after === 'up' ? parentHash(r) : null;
        commit(() => { f.list.splice(f.index, 1); }, 'Deleted'); if (up) location.hash = up; break; }
      case 'cap': if (!t) return; if (a.closest('.capmap')) { if (ui.cap === id) { ui.cap = null; render(); break; } ui.cap = id; render(); } capDrawer(t, id); break;
      case 'cap-clear': ui.cap = null; render(); break;
      case 'cap-add': capDrawer(t, null, a.dataset.phase); break;
      case 'cap-save': { const name = $('#cn').value.trim(); if (!name) { $('#cn').focus(); return; }
        commit(() => { let c = id ? t.caps.find(x => x.id === id) : null; if (!c) { c = { id: t.id + '-' + uid('c') }; t.caps.push(c); } Object.assign(c, { name, phase: $('#cp').value, now: $('#cnow').value, target: $('#ctg').value, text: $('#ctx').value.trim() }); }, 'Capability saved'); closeDrawer(); break; }
      case 'cap-del': { const c = t.caps.find(x => x.id === id); if (!await confirmBox(`Delete the capability “${c.name}”? It is also taken off every box that needs it.`, 'Delete')) return;
        commit(() => { t.caps = t.caps.filter(x => x.id !== id); allNodes(t).forEach(({ n }) => { if (n.needs) n.needs = n.needs.filter(x => x !== id); }); if (ui.cap === id) ui.cap = null; }, 'Capability deleted'); closeDrawer(); break; }
      case 'need-rm': { const f = findNode(t, r.id); commit(() => { f.node.needs = (f.node.needs || []).filter(x => x !== id); }, 'Need removed'); break; }
      case 'dclose': closeDrawer(); break;
      case 'dclose-nav': closeDrawer(); break;
      case 'note-add': { const txt = $('#noteTxt').value.trim(); if (!txt) { $('#noteTxt').focus(); return; }
        const list = a.dataset.scope === 'track' ? (t.notes = t.notes || []) : (() => { const f = findNode(t, id); return f.node.notes = f.node.notes || []; })();
        commit(() => { list.push({ id: uid('m'), text: txt, at: nowStamp() }); }, 'Note added'); break; }
      case 'note-del': case 'note-edit': {
        const list = a.dataset.scope === 'track' ? t.notes : findNode(t, id).node.notes; const k = list.findIndex(x => x.id === a.dataset.nid); if (k < 0) return;
        if (act === 'note-del') { if (!await confirmBox('Delete this note?', 'Delete')) return; commit(() => { list.splice(k, 1); }, 'Note deleted'); }
        else openDrawer(`<div class="dh"><div><span class="kicker">Note</span><h2 id="drTitle">Change this note</h2></div><button class="icon" data-act="dclose" aria-label="Close">×</button></div><div class="field"><textarea id="ned" style="min-height:160px" aria-label="Note text">${esc(list[k].text)}</textarea></div><div class="actions"><button class="btn pri" data-act="note-save" data-scope="${a.dataset.scope}" data-id="${esc(id)}" data-nid="${a.dataset.nid}">Save</button></div>`);
        break; }
      case 'note-save': { const list = a.dataset.scope === 'track' ? t.notes : findNode(t, id).node.notes; const x = list.find(z => z.id === a.dataset.nid); const txt = $('#ned').value.trim(); if (!txt) return;
        commit(() => { x.text = txt; x.edited = nowStamp(); }, 'Note saved'); closeDrawer(); break; }
      case 'task': taskDrawer(t, id); break;
      case 'task-add': taskDrawer(t, null); break;
      case 'task-save': { const title = $('#tt').value.trim(); if (!title) { $('#tt').focus(); return; } let s = $('#tsd').value || todayIso(), d = $('#tdd').value || s; if (d < s) d = s;
        commit(() => { let x = id ? t.tasks.find(k => k.id === id) : null; if (!x) { x = { id: uid('t') }; t.tasks.push(x); } Object.assign(x, { title, pillar: $('#tpl').value, owner: $('#tow').value.trim(), start: s, due: d, status: $('#tst').value, progress: +$('#tpr').value }); if (x.status === 'done') x.progress = 100; }, 'Task saved'); closeDrawer(); break; }
      case 'task-del': { const x = t.tasks.find(k => k.id === id); if (!await confirmBox(`Delete the task “${x.title}”?`, 'Delete')) return; commit(() => { t.tasks = t.tasks.filter(k => k.id !== id); }, 'Task deleted'); closeDrawer(); break; }
      case 'sort': { const k = a.dataset.k; const i = ui.sort.findIndex(s => s.k === k);
        if (i === 0) ui.sort[0].dir *= -1; else if (i > 0) ui.sort[i].dir *= -1; else ui.sort.push({ k, dir: 1 }); render(); break; }
      case 'sort-clear': ui.sort = [{ k: 'start', dir: 1 }]; render(); break;
    }
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if (!$('#modal').hidden) return; closeDrawer(); $('#menu').hidden = true; }
    if ((e.key === 'Enter' || e.key === ' ') && e.target.classList && e.target.classList.contains('node')) { e.preventDefault(); e.target.click(); }
    if ((e.ctrlKey || e.metaKey) && e.key === 'z' && !/INPUT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); undo(); }
  });
  /* field edits on the step page save as you go */
  document.addEventListener('change', e => {
    const el = e.target; const r = parse(); const t = r.tid ? track(r.tid) : null;
    if (el.id === 'fileIn') { const f = el.files[0]; if (!f) return; f.text().then(txt => { try { const nd = JSON.parse(txt); if (!nd.tracks) throw 0; commit(() => { D = nd; }, 'Data loaded'); } catch (er) { toast('That file is not an ACE data copy'); } el.value = ''; }); return; }
    if (el.id === 'pst') { ui.st = el.value; render(); return; }
    if (el.id === 'pgr') { ui.group = el.value; render(); return; }
    if (el.dataset.actChange === 'need-add' && el.value) { const f = findNode(t, r.id); const v = el.value; commit(() => { f.node.needs = (f.node.needs || []).concat(v); }, 'Need added'); return; }
    if (el.dataset.f && r.view === 'node') {
      const f = findNode(t, r.id); if (!f) return; const k = el.dataset.f; let v = el.value;
      if (k === 'progress') v = +v;
      if (k === 'title' && !v.trim()) { el.value = f.node.title; return; }
      const full = ['kind', 'status'].includes(k);
      commit(() => { f.node[k] = v; if (k === 'status' && v === 'done') f.node.progress = 100; }, 'Saved', full);
      if (!full) renderBar(r);
    }
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'fp') $('#pv').textContent = e.target.value + '%';
    if (e.target.id === 'tpr') $('#tpv').textContent = e.target.value + '%';
    if (e.target.id === 'pq') { ui.q = e.target.value; const pos = e.target.selectionStart; render(); const q = $('#pq'); q.focus(); q.setSelectionRange(pos, pos); }
  });
  window.addEventListener('hashchange', () => {
    const h = location.hash || '#/';
    if (ui.goingBack) ui.goingBack = false; else if (ui.hist[ui.hist.length - 1] !== h) ui.hist.push(h);
    ui.editing = false; ui.cap = ui.cap && parse().tid ? ui.cap : null; closeDrawer(); $('#shell').classList.remove('showcap');
    render(); window.scrollTo(0, 0); $('#main').focus({ preventScroll: true });
  });
  let rt; window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(layoutFlows, 80); });
  ui.hist.push(location.hash || '#/');
  $('#themeBtn').textContent = document.documentElement.dataset.theme === 'dark' ? '☀' : '☾';
  function showLogin(signIn) {
    $('#trackTabs').innerHTML = ''; $('#bar').innerHTML = ''; $('#shell').classList.add('nocap');
    $('#main').innerHTML = `<div class="glass card" style="max-width:420px;margin:40px auto"><span class="kicker">AvaTrita ACE</span><h1 style="margin:4px 0 14px">Sign in</h1>
      <form id="loginF"><div class="field"><label for="le">Email</label><input id="le" type="email" autocomplete="username" required></div>
      <div class="field" style="margin-top:10px"><label for="lp">Password</label><input id="lp" type="password" autocomplete="current-password" required></div>
      <p id="lerr" class="small" style="color:var(--bad);min-height:20px"></p><button class="btn pri" type="submit">Sign in</button></form>
      <p class="small muted" style="margin-top:12px">Use the same login as the CoE control centre.</p></div>`;
    $('#loginF').onsubmit = async ev => { ev.preventDefault(); $('#lerr').textContent = '';
      try { await signIn($('#le').value.trim(), $('#lp').value); } catch (er) { $('#lerr').textContent = 'That email and password did not work.'; } };
    $('#le').focus();
  }
  window.addEventListener('ace-save-failed', e => toast('Not saved: ' + e.detail));
  window.AceStore.onRemote((nd, by) => {
    const busy = !$('#drawer').hidden || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '');
    D = nd; if (!busy) render(); toast('Updated by ' + by);
  });
  if (window.AceStore.shared) { const sb = document.createElement('button'); sb.dataset.act = 'signout'; sb.textContent = 'Sign out'; $('#menu').appendChild(sb); }
  $('#main').innerHTML = '<p class="muted">Loading…</p>';
  window.AceStore.start(showLogin).then(r => { D = r.data || clone(SEED); if (!r.data) persist(); render(); })
    .catch(er => { $('#main').innerHTML = '<div class="empty">Could not open the app: ' + esc(er.message) + '. Check the internet connection and reload.</div>'; });
})();
