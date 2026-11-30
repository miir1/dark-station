// 어두운 역 v4 제작 도구 — 지도 편집기. maps 표의 rows(글자 칸)를 칠하고, 물건·시작점·화로·잠자리·출구·물 차는 칸을 놓는다.
// 고친 것은 바로 maps 표에 들어가고(표 검사도 다시 돈다), Ctrl+Z 로 되돌린다.
(function (root) {
  'use strict';
  const D4 = root.DS4;
  const S = D4.studio.store, U = D4.studio.ui, h = U.h;

  // 칸 글자 뜻 (game.js·render.js 가 읽는 그대로)
  const TILES = {
    '#': ['벽', '#3a332c'], '.': ['바닥', '#5a5247'], ',': ['승강장', '#4c463c'], '=': ['승강장 끝선', '#a08a3c'], '~': ['선로', '#2a2622'],
    'w': ['물', '#2f5560'], 'd': ['통로', '#6b6152'], 't': ['개찰구', '#7a6a8a'], 'k': ['사무실 문', '#8a6a4a'], 'S': ['창고 자리', '#686a62'],
    'A': ['출구 A', '#b5793a'], 'B': ['출구 B', '#b5793a'], 'R': ['잔해', '#7d5a48'], 'C': ['멈춘 전동차', '#4a4f58'], 'E': ['계단·문', '#c9a050'],
    'v': ['내려가는 계단', '#a08850'], 'h': ['좌석', '#55606e'], 'D': ['계기판', '#3f4a52'],
  };
  const TOOLS = [['paint', '칠하기', 'P'], ['object', '물건', 'O'], ['start', '시작점', 'S'], ['fire', '화로', 'F'], ['bed', '잠자리', 'B'], ['exit', '출구', 'X'], ['flood', '물 차는 칸', 'W'], ['pick', '스포이트', 'I']];

  let mapId = null, tool = 'paint', brush = '.', zoom = 24, showChars = true, showGrid = true;
  let selObj = -1, placeId = '', hover = null, drag = null;
  const undo = [], redo = [];
  const el = document.getElementById('tab-map');
  let cv, side, info, issuesEl;

  const maps = () => S.raw.maps || [];
  const idx = () => maps().findIndex((m) => m.id === mapId);
  const cur = () => maps()[idx()];
  const W = (m) => Math.max(...m.rows.map((r) => r.length), 1);
  const tileAt = (m, x, y) => (m.rows[y] || '')[x] || ' ';
  const isPt = (p) => Array.isArray(p) && p.length === 2 && p[0] >= 0 && p[1] >= 0;

  // 지도 하나를 바꾼다: fn(복사본) → 표에 넣기. 되돌리기 쌓기
  function edit(fn, quiet) {
    const i = idx(); if (i < 0) return;
    const all = S.clone('maps');
    undo.push(JSON.stringify(all[i])); if (undo.length > 200) undo.shift(); redo.length = 0;
    fn(all[i]);
    S.set('maps', all, 'map');
    if (!quiet) draw();
  }
  function restore(from, to) {
    const i = idx(); if (i < 0 || !from.length) return;
    const all = S.clone('maps');
    to.push(JSON.stringify(all[i]));
    all[i] = JSON.parse(from.pop());
    S.set('maps', all, 'map'); renderSide(); draw();
  }

  function build() {
    U.clear(el);
    if (!mapId || idx() < 0) mapId = maps().length ? maps()[0].id : null;
    side = h('div.side');
    cv = h('canvas#mapCanvas');
    info = h('div.kv.mapInfo');
    issuesEl = h('div');
    el.append(side, h('div.mapWrap', h('div.row', { style: { marginBottom: '8px' } }, info), cv, issuesEl));
    cv.addEventListener('mousedown', down);
    cv.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    cv.addEventListener('mouseleave', () => { hover = null; showInfo(); draw(); });
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    renderSide(); draw();
  }

  function renderSide() {
    U.clear(side);
    const m = cur();
    const head = h('div.head');
    head.append(h('div.row', h('select.grow', { on: { change: (e) => { mapId = e.target.value; selObj = -1; undo.length = redo.length = 0; renderSide(); draw(); } } },
      maps().map((x) => h('option', { value: x.id, selected: x.id === mapId }, `${x.id} — ${x.displayName || ''}`))),
      h('button.small', { title: '표 편집기에서 이 지도 행 열기 (이름·어둠 등)', on: { click: () => D4.studio.tables.open('maps', idx()) } }, '표')));
    if (!m) { side.append(head, h('div.empty', '지도가 없다. 표 편집 → 지도 → + 새 행')); return; }
    head.append(h('div.row', h('span.muted', `${W(m)}×${m.rows.length}`), h('span.sp'),
      h('button.small', { title: 'Ctrl+Z', on: { click: () => restore(undo, redo) } }, '↶'), h('button.small', { title: 'Ctrl+Y', on: { click: () => restore(redo, undo) } }, '↷'),
      h('select', { on: { change: (e) => { zoom = Number(e.target.value); draw(); } } }, [16, 20, 24, 32, 40].map((z) => h('option', { value: z, selected: z === zoom }, z + 'px')))));
    head.append(h('div.row', h('label', h('input', { type: 'checkbox', checked: showChars, on: { change: (e) => { showChars = e.target.checked; draw(); } } }), ' 글자'),
      h('label', h('input', { type: 'checkbox', checked: showGrid, on: { change: (e) => { showGrid = e.target.checked; draw(); } } }), ' 칸줄')));
    side.append(head);
    const body = h('div.list', { style: { padding: '10px' } });
    side.append(body);

    body.append(h('h3', { style: { marginTop: 0 } }, '도구'), h('div.tools', TOOLS.map(([id, name, key]) => h('button.small' + (tool === id ? '.on' : ''), { title: `단축키 ${key}`, on: { click: () => setTool(id) } }, name))));
    const toolHelp = {
      paint: '왼쪽 = 칠하기 · 오른쪽 = 스포이트 · 끌어서 여러 칸', object: '물건을 끌어서 옮긴다. 아래에서 고른 물건을 빈 곳에 클릭하면 놓는다. Delete = 지우기',
      start: '들어올 때 서는 칸', fire: '화로 칸 (다시 누르면 없앰)', bed: '잠자리 더하기/빼기 (순서 = 담요 순서)', exit: '출구 칸: 그 칸 글자(A·B·E·v·S·R…)가 열쇠', flood: '물이 차오르는 칸 더하기/빼기', pick: '칸 글자를 붓으로',
    };
    body.append(h('div.help.dim', { style: { fontSize: '12px', margin: '4px 0' } }, toolHelp[tool]));

    // 붓
    const chars = Array.from(new Set(Object.keys(TILES).concat(maps().flatMap((x) => Array.from(x.rows.join(''))))));
    body.append(h('h3', '붓 (칸 글자)'), h('div.palette', chars.map((c) => {
      const [name, col] = TILES[c] || ['?', '#777'];
      return h('button' + (brush === c ? '.on' : ''), { title: `${c} ${name}`, on: { click: () => { brush = c; if (tool !== 'paint') tool = 'paint'; renderSide(); } } }, h('span.sw', { style: { background: col } }), c, h('small', name));
    })), h('div.row', { style: { marginTop: '4px' } }, h('span.muted', '다른 글자'), h('input.mono', { maxLength: 1, style: { width: '40px' }, on: { input: (e) => { if (e.target.value) { brush = e.target.value; tool = 'paint'; renderSide(); } } } })));

    // 물건
    body.append(h('h3', `물건 (${(m.objects || []).length})`));
    const objs = (S.raw.objects || []).map((o) => o.id);
    body.append(h('div.row', h('span.muted', '놓을 물건'), h('input.mono.grow', { list: 'dl-objects', value: placeId, placeholder: 'objects id', on: { input: (e) => { placeId = e.target.value; if (tool !== 'object') setTool('object'); } } })));
    if (placeId && !objs.includes(placeId)) body.append(h('div.msgs.warn', 'objects 표에 없는 id'));
    const ol = h('div', { style: { maxHeight: '220px', overflow: 'auto', marginTop: '6px' } });
    (m.objects || []).forEach((o, i) => {
      ol.append(h('div.item' + (i === selObj ? '.on' : ''), { on: { click: () => { selObj = i; tool = 'object'; renderSide(); draw(); } } },
        h('span.id', o.id), h('span.sum', `(${o.x}, ${o.y}) ${tileAt(m, o.x, o.y)}`), objs.includes(o.id) ? null : h('span.dot.e')));
    });
    body.append(ol);
    if (selObj >= 0 && m.objects[selObj]) {
      const o = m.objects[selObj];
      const def = (S.raw.objects || []).find((x) => x.id === o.id);
      body.append(h('div.card', h('div.row', h('b.mono', o.id), h('span.sp'), h('button.small.danger', { on: { click: delSel } }, '지우기')),
        def ? h('div.muted', `${def.name} · ${def.states.join('/')}${def.solid ? ' · 단단함' : ''}${def.light ? ' · 빛 ' + def.light : ''}`) : h('div.err', 'objects 표에 없음'),
        h('div.row', 'x ', h('input', { type: 'number', value: o.x, style: { width: '64px' }, on: { change: (e) => edit((mm) => { mm.objects[selObj].x = Number(e.target.value); }) } }),
          ' y ', h('input', { type: 'number', value: o.y, style: { width: '64px' }, on: { change: (e) => edit((mm) => { mm.objects[selObj].y = Number(e.target.value); }) } }),
          def ? h('button.small', { on: { click: () => D4.studio.tables.open('objects', (S.raw.objects || []).indexOf(def)) } }, '물건 표') : null)));
    }

    // 크기
    body.append(h('h3', '크기'), h('div', { style: { display: 'grid', gridTemplateColumns: 'auto 1fr 1fr', gap: '4px', alignItems: 'center', fontSize: '12px' } },
      ...[['위', 0, -1], ['아래', 0, 1], ['왼쪽', -1, 0], ['오른쪽', 1, 0]].flatMap(([n, dx, dy]) => [h('span.muted', n), h('button.small', { on: { click: () => resize(dx, dy, 1) } }, '+ 한 줄'), h('button.small', { on: { click: () => resize(dx, dy, -1) } }, '− 한 줄')])));
    body.append(h('div.help.dim', { style: { fontSize: '12px', marginTop: '4px' } }, '위·왼쪽을 늘리고 줄이면 물건·시작점·출구 좌표도 같이 옮긴다'));
  }
  function setTool(t) { tool = t; renderSide(); draw(); }

  function resize(dx, dy, n) {
    edit((m) => {
      const w = W(m);
      const fill = '#';
      if (dy) {
        if (n > 0) { const line = fill.repeat(w); if (dy < 0) { m.rows.unshift(line); shift(m, 0, 1); } else m.rows.push(line); }
        else if (m.rows.length > 1) { if (dy < 0) { m.rows.shift(); shift(m, 0, -1); } else m.rows.pop(); }
      } else {
        if (n > 0) { m.rows = m.rows.map((r) => (dx < 0 ? fill + r : r.padEnd(w, fill) + fill)); if (dx < 0) shift(m, 1, 0); }
        else if (w > 1) { m.rows = m.rows.map((r) => (dx < 0 ? r.slice(1) : r.slice(0, w - 1))); if (dx < 0) shift(m, -1, 0); }
      }
    });
    renderSide();
  }
  // 좌표가 있는 칸 전부 옮기기
  function shift(m, dx, dy) {
    const mv = (p) => (isPt(p) ? [p[0] + dx, p[1] + dy] : p);
    m.start = mv(m.start); m.fire = mv(m.fire);
    if (Array.isArray(m.beds)) m.beds = m.beds.map(mv);
    if (Array.isArray(m.floodRows)) m.floodRows = m.floodRows.map(mv);
    if (U.isObj(m.exits)) for (const k of Object.keys(m.exits)) m.exits[k] = mv(m.exits[k]);
    for (const o of m.objects || []) { o.x += dx; o.y += dy; }
  }

  // ── 마우스 ──
  function cellOf(e) { const r = cv.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / zoom), Math.floor((e.clientY - r.top) / zoom)]; }
  function inside(m, x, y) { return y >= 0 && y < m.rows.length && x >= 0 && x < W(m); }
  function objAt(m, x, y) { const os = m.objects || []; for (let i = os.length - 1; i >= 0; i--) if (os[i].x === x && os[i].y === y) return i; return -1; }
  const same = (a, b) => isPt(a) && a[0] === b[0] && a[1] === b[1];
  function togglePt(list, p) { const i = list.findIndex((q) => same(q, p)); if (i >= 0) list.splice(i, 1); else list.push(p); return list; }

  function down(e) {
    const m = cur(); if (!m) return;
    const [x, y] = cellOf(e);
    if (!inside(m, x, y)) return;
    if (e.button === 2 || tool === 'pick') { brush = tileAt(m, x, y); tool = 'paint'; renderSide(); draw(); return; }
    if (tool === 'paint') { drag = { kind: 'paint', painted: new Set() }; const all = S.clone('maps'); undo.push(JSON.stringify(all[idx()])); redo.length = 0; paintAt(x, y); return; }
    if (tool === 'object') {
      const i = objAt(m, x, y);
      if (i >= 0) { selObj = i; drag = { kind: 'obj', i, from: [x, y], moved: false }; renderSide(); draw(); return; }
      if (placeId) { edit((mm) => { mm.objects = mm.objects || []; mm.objects.push({ id: placeId, x, y }); selObj = mm.objects.length - 1; }); renderSide(); return; }
      selObj = -1; renderSide(); draw(); return;
    }
    if (tool === 'start') edit((mm) => { mm.start = [x, y]; });
    if (tool === 'fire') edit((mm) => { mm.fire = same(mm.fire, [x, y]) ? [-1, -1] : [x, y]; });
    if (tool === 'bed') edit((mm) => { mm.beds = togglePt(mm.beds || [], [x, y]); });
    if (tool === 'flood') edit((mm) => { mm.floodRows = togglePt(mm.floodRows || [], [x, y]); });
    if (tool === 'exit') edit((mm) => { const c = tileAt(mm, x, y); mm.exits = mm.exits || {}; if (same(mm.exits[c], [x, y])) delete mm.exits[c]; else mm.exits[c] = [x, y]; });
  }
  function move(e) {
    const m = cur(); if (!m) return;
    const [x, y] = cellOf(e);
    hover = inside(m, x, y) ? [x, y] : null;
    if (drag && drag.kind === 'paint' && hover) paintAt(x, y);
    if (drag && drag.kind === 'obj' && hover && (x !== drag.from[0] || y !== drag.from[1])) {
      if (!drag.moved) { const all = S.clone('maps'); undo.push(JSON.stringify(all[idx()])); redo.length = 0; drag.moved = true; }
      const all = S.clone('maps'); const mm = all[idx()]; mm.objects[drag.i].x = x; mm.objects[drag.i].y = y; drag.from = [x, y];
      S.set('maps', all, 'map');
    }
    showInfo(); draw();
  }
  function up() {
    if (!drag) return;
    const was = drag; drag = null;
    if (was.kind === 'paint' && !was.painted.size) undo.pop();
    if (was.kind === 'obj' && was.moved) renderSide();
  }
  function paintAt(x, y) {
    const key = x + ',' + y;
    if (drag.painted.has(key)) return;
    const m = cur();
    if (tileAt(m, x, y) === brush) return;
    drag.painted.add(key);
    const all = S.clone('maps'); const mm = all[idx()];
    const r = mm.rows[y].padEnd(W(mm), '#');
    mm.rows[y] = r.slice(0, x) + brush + r.slice(x + 1);
    S.set('maps', all, 'map');
  }
  function delSel() { if (selObj < 0) return; edit((mm) => { mm.objects.splice(selObj, 1); }); selObj = -1; renderSide(); }

  function showInfo() {
    const m = cur();
    if (!m || !hover) { info.textContent = m ? `${m.id} · ${m.displayName || ''} · 어둠 ${m.dark ?? '-'}` : ''; return; }
    const [x, y] = hover; const c = tileAt(m, x, y);
    const os = (m.objects || []).filter((o) => o.x === x && o.y === y).map((o) => o.id);
    const marks = [];
    if (same(m.start, [x, y])) marks.push('시작점'); if (same(m.fire, [x, y])) marks.push('화로');
    (m.beds || []).forEach((b, i) => { if (same(b, [x, y])) marks.push('잠자리 ' + (i + 1)); });
    for (const [k, p] of Object.entries(m.exits || {})) if (same(p, [x, y])) marks.push('출구 ' + k);
    if ((m.floodRows || []).some((p) => same(p, [x, y]))) marks.push('물 참');
    info.textContent = `(${x}, ${y})  '${c}' ${(TILES[c] || ['?'])[0]}${os.length ? '  · 물건 ' + os.join(', ') : ''}${marks.length ? '  · ' + marks.join(', ') : ''}`;
  }

  // ── 그리기 ──
  function draw() {
    const m = cur();
    if (!cv) return;
    showIssues();
    if (!m) { cv.width = cv.height = 0; return; }
    const w = W(m), hgt = m.rows.length, T = zoom;
    cv.width = w * T; cv.height = hgt * T;
    const g = cv.getContext('2d');
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) {
      const c = tileAt(m, x, y);
      g.fillStyle = (TILES[c] || [0, '#777'])[1]; g.fillRect(x * T, y * T, T, T);
      if (showChars && c !== '#' && c !== '.') { g.fillStyle = 'rgba(255,255,255,.55)'; g.font = `${Math.round(T * 0.55)}px monospace`; g.fillText(c, x * T + T / 2, y * T + T / 2 + 1); }
    }
    if (showGrid) { g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 1; g.beginPath(); for (let x = 0; x <= w; x++) { g.moveTo(x * T + .5, 0); g.lineTo(x * T + .5, hgt * T); } for (let y = 0; y <= hgt; y++) { g.moveTo(0, y * T + .5); g.lineTo(w * T, y * T + .5); } g.stroke(); }
    // 물 차는 칸
    for (const p of m.floodRows || []) if (isPt(p)) { g.fillStyle = 'rgba(80,160,220,.35)'; g.fillRect(p[0] * T, p[1] * T, T, T); g.strokeStyle = '#6ab0e0'; g.setLineDash([3, 3]); g.strokeRect(p[0] * T + 1.5, p[1] * T + 1.5, T - 3, T - 3); g.setLineDash([]); }
    const ring = (p, col, label) => { if (!isPt(p)) return; g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.arc(p[0] * T + T / 2, p[1] * T + T / 2, T * 0.38, 0, Math.PI * 2); g.stroke(); g.lineWidth = 1; if (label) { g.fillStyle = col; g.font = `bold ${Math.round(T * 0.42)}px system-ui`; g.fillText(label, p[0] * T + T / 2, p[1] * T + T / 2 + 1); } };
    (m.beds || []).forEach((b, i) => ring(b, '#d6b4f0', String(i + 1)));
    for (const p of Object.values(m.exits || {})) { if (!isPt(p)) continue; g.strokeStyle = '#ffd27a'; g.lineWidth = 2; g.strokeRect(p[0] * T + 2, p[1] * T + 2, T - 4, T - 4); g.lineWidth = 1; }
    ring(m.fire, '#ff7a3a', '불');
    ring(m.start, '#7fe07a', '▶');
    // 물건
    const known = new Set((S.raw.objects || []).map((o) => o.id));
    (m.objects || []).forEach((o, i) => {
      const X = o.x * T, Y = o.y * T, on = i === selObj;
      g.fillStyle = known.has(o.id) ? (on ? 'rgba(224,164,88,.75)' : 'rgba(224,164,88,.38)') : 'rgba(224,90,80,.6)';
      g.fillRect(X + 3, Y + 3, T - 6, T - 6);
      if (on) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.strokeRect(X + 2, Y + 2, T - 4, T - 4); g.lineWidth = 1; }
    });
    // 물건 이름(고른 것·마우스 아래)
    const label = (o) => { g.font = '11px system-ui'; const tw = g.measureText(o.id).width + 8; const X = Math.min(o.x * T, cv.width - tw), Y = Math.max(0, o.y * T - 15); g.fillStyle = 'rgba(0,0,0,.8)'; g.fillRect(X, Y, tw, 14); g.fillStyle = '#ffd9a6'; g.textAlign = 'left'; g.fillText(o.id, X + 4, Y + 7.5); g.textAlign = 'center'; };
    (m.objects || []).forEach((o, i) => { if (i === selObj || (hover && hover[0] === o.x && hover[1] === o.y)) label(o); });
    if (hover) { g.strokeStyle = '#fff'; g.strokeRect(hover[0] * T + .5, hover[1] * T + .5, T - 1, T - 1); }
  }
  function showIssues() {
    if (!issuesEl) return;
    U.clear(issuesEl);
    const i = idx(); if (i < 0) return;
    const is = S.rowIssues('maps', i);
    if (!is.errors.length && !is.warnings.length) { issuesEl.append(h('div.msgs.ok', { style: { marginTop: '8px' } }, '✓ 이 지도 표 검사 통과')); return; }
    const box = h('div.issues');
    for (const e of is.errors) box.append(h('div.e', e.msg || e.text));
    for (const w of is.warnings) box.append(h('div.w', w.msg || w.text));
    issuesEl.append(box);
  }

  // 단축키 (지도 탭이 보일 때만)
  window.addEventListener('keydown', (e) => {
    if (!D4.studio.app || D4.studio.app.current() !== 'map') return;
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); restore(e.shiftKey ? redo : undo, e.shiftKey ? undo : redo); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); restore(redo, undo); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selObj >= 0) { e.preventDefault(); delSel(); return; }
    const t = TOOLS.find((x) => x[2].toLowerCase() === e.key.toLowerCase());
    if (t) setTool(t[0]);
  });

  let built = false;
  S.on('change', (ev) => { if (ev.table === 'maps' && ev.why !== 'map' && built) { if (idx() < 0) mapId = null; if (D4.studio.app.current() === 'map') build(); else built = false; } });
  D4.studio.map = {
    show() { if (!built) { built = true; build(); } else { renderSide(); draw(); } },
    open(id) { mapId = id; selObj = -1; undo.length = redo.length = 0; built = true; build(); D4.studio.app.show('map'); },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
