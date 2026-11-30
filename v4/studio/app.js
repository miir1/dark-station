// 어두운 역 v4 제작 도구 — 바탕: 탭 · 머리 상태(검사·고친 표·저장) · 자동완성 목록 · 임시 저장 복구 · 단축키
(function (root) {
  'use strict';
  const D4 = root.DS4;
  const S = D4.studio.store, U = D4.studio.ui, h = U.h;
  const TABS = { tables: D4.studio.tables, map: D4.studio.map, refs: D4.studio.refs, play: D4.studio.play };
  let current = 'tables';

  function show(name) {
    if (!TABS[name]) return;
    if (current === 'tables' && name !== 'tables') D4.studio.tables.flush();
    current = name;
    for (const b of document.querySelectorAll('#tabs button')) b.classList.toggle('on', b.dataset.tab === name);
    for (const sec of document.querySelectorAll('.tab')) sec.classList.toggle('on', sec.id === 'tab-' + name);
    TABS[name].show();
    try { localStorage.setItem('ds4studio.tab', name); } catch (e) { /* 무시 */ }
  }
  D4.studio.app = { show, current: () => current };

  // ── 머리 ──
  const badge = document.getElementById('checkBadge');
  const panel = document.getElementById('checkPanel');
  function renderStatus() {
    const { errors, warnings } = S.check;
    badge.className = 'badge ' + (errors.length ? 'bad' : warnings.length ? 'meh' : 'good');
    badge.textContent = errors.length ? `표 검사 오류 ${errors.length}` : warnings.length ? `표 검사 경고 ${warnings.length}` : '표 검사 통과';
    const d = Array.from(S.dirty);
    document.getElementById('dirtyInfo').textContent = d.length ? `고침: ${d.map((k) => S.LABEL[k]).join(', ')}` : '고친 표 없음';
    const save = document.getElementById('btnSave');
    save.disabled = !d.length;
    save.textContent = S.dir ? `저장${d.length ? ' (' + d.length + ')' : ''}` : `내려받기${d.length ? ' (' + d.length + ')' : ''}`;
    save.title = S.dir ? 'Ctrl+S — 연결한 data 폴더에 바로 쓴다' : 'Ctrl+S — 고친 표 파일을 내려받는다 (data 폴더를 연결하면 바로 저장)';
    const con = document.getElementById('btnConnect');
    con.textContent = S.dir ? `연결됨: ${S.dir.name}` : 'data 폴더 연결';
    con.hidden = !S.canConnect();
    if (!panel.hidden) renderPanel();
  }
  function renderPanel() {
    U.clear(panel);
    const { errors, warnings } = S.check;
    if (!errors.length && !warnings.length) { panel.append(h('div.ok', '표 검사(schema.js) 통과')); return; }
    const go = (x) => { const m = /^(\w+)\[(\d+)\]/.exec(x.text || ''); if (x.table && x.row >= 0) D4.studio.tables.open(x.table, x.row); else if (m) D4.studio.tables.open(m[1], Number(m[2])); };
    for (const e of errors) panel.append(h('div.err', { on: { click: () => go(e) } }, '✖ ' + e.text));
    for (const w of warnings) panel.append(h('div.warn', { on: { click: () => go(w) } }, '▲ ' + (w.text || w.msg)));
  }
  badge.addEventListener('click', () => { panel.hidden = !panel.hidden; renderStatus(); });

  async function save() {
    D4.studio.tables.flush();
    if (S.check.errors.length && !confirm(`표 검사 오류가 ${S.check.errors.length}건 있다. 그래도 저장할까? (게임은 틀린 행을 빼고 읽는다)`)) return;
    try {
      const r = await S.save();
      if (r.mode === 'folder') U.toast(`저장했다: ${r.saved.map((k) => S.file[k]).join(', ')}`);
      else if (r.mode === 'download') U.toast(`내려받았다: ${r.saved.map((k) => S.file[k]).join(', ')} → v4/data/ 에 덮어쓸 것`, 5000);
    } catch (e) { U.toast('저장 실패: ' + e.message, 5000); }
    renderStatus();
  }
  document.getElementById('btnSave').addEventListener('click', save);
  document.getElementById('btnConnect').addEventListener('click', async () => {
    try { await S.connect(); U.toast(`연결했다: ${S.dir.name} — 이제 저장하면 바로 쓴다`); } catch (e) { if (e.name !== 'AbortError') U.toast(e.message, 5000); }
    renderStatus();
  });

  // ── 자동완성 목록 ──
  function fillLists() {
    const put = (id, vals) => { const dl = document.getElementById(id); U.clear(dl); for (const v of Array.from(new Set(vals)).filter(Boolean).sort()) dl.append(h('option', { value: v })); };
    const raw = S.raw;
    const people = (raw.people || []).map((p) => p.id);
    let flags = [];
    try { flags = D4.studioRefs.analyze(raw, {}).flags.map((f) => f.name); } catch (e) { flags = []; }
    put('dl-flags', flags);
    put('dl-numbers', (raw.numbers || []).map((n) => n.id));
    put('dl-objects', (raw.objects || []).map((o) => o.id));
    put('dl-people', people.concat(['narrator', 'ui']));
    put('dl-who', people.concat(D4.schema.WHO_WORDS, D4.schema.EVENT_TARGETS));
    put('dl-maps', (raw.maps || []).map((m) => m.id));
    put('dl-lines', (raw.lines || []).map((l) => l.id));
    put('dl-events', (raw.events || []).map((e) => e.id));
    put('dl-axes', (raw.identity && raw.identity.axes) || []);
    put('dl-images', (S.manifest || []).filter((x) => /^cg\//.test(x)).map((x) => x.slice(3)));
  }
  const fillSoon = U.debounce(fillLists, 600);

  // ── 단축키 ──
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    if (e.altKey && /^[1-4]$/.test(e.key)) { e.preventDefault(); show(['tables', 'map', 'refs', 'play'][Number(e.key) - 1]); return; }
    if (/INPUT|TEXTAREA|SELECT/.test(document.activeElement && document.activeElement.tagName)) return;
    if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[1-4]$/.test(e.key) && current !== 'map') show(['tables', 'map', 'refs', 'play'][Number(e.key) - 1]);
  });
  window.addEventListener('beforeunload', (e) => { if (S.dirty.size) { e.preventDefault(); e.returnValue = ''; } });
  for (const b of document.querySelectorAll('#tabs button')) b.addEventListener('click', () => show(b.dataset.tab));

  // ── 시작 ──
  (async function start() {
    try { await S.load(); }
    catch (e) {
      document.querySelector('main').append(h('div.empty', h('div.err', '표를 읽지 못했다: ' + e.message),
        h('p', '이 도구는 게임과 같은 로컬 서버로 열어야 한다: play.bat 을 켠 뒤 ', h('span.mono', 'http://localhost:8512/v4/studio/'), ' (파일을 바로 열면 브라우저가 data/*.json 읽기를 막는다)')));
      return;
    }
    S.on('change', () => { renderStatus(); fillSoon(); });
    S.on('validate', renderStatus);
    S.on('saved', renderStatus);
    fillLists(); renderStatus();
    const d = S.peekDraft();
    if (d && confirm(`저장하지 않은 고침이 있다 (${new Date(d.at).toLocaleString()} · ${Object.keys(d.tables).map((k) => S.LABEL[k] || k).join(', ')}). 되살릴까?\n취소하면 버린다.`)) S.restoreDraft(d);
    else if (d) S.dropDraft();
    let first = 'tables';
    try { first = localStorage.getItem('ds4studio.tab') || 'tables'; } catch (e) { /* 무시 */ }
    const q = new URLSearchParams(location.search);
    if (q.get('tab')) first = q.get('tab');
    show(TABS[first] ? first : 'tables');
    if (q.get('table')) D4.studio.tables.open(q.get('table'), Number(q.get('row') || 0));
  })();
})(typeof globalThis !== 'undefined' ? globalThis : this);
