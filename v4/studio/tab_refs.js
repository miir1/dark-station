// 어두운 역 v4 제작 도구 — 참조 검사 탭. refs.js 분석을 보여 준다: 요약 숫자 · 문제 목록 · 깃발 표(세우는 곳·읽는 곳).
// 어느 줄이든 누르면 표 편집기의 그 행으로 간다.
(function (root) {
  'use strict';
  const D4 = root.DS4;
  const S = D4.studio.store, U = D4.studio.ui, h = U.h;
  const el = document.getElementById('tab-refs');

  let view = 'issues', levels = { error: true, warn: true, info: false }, q = '', flagSel = null, flagFilter = 'problem';
  let res = null, stale = true;

  const goto = (s) => { if (s && s.table && s.table !== '_probe' && s.row >= 0) D4.studio.tables.open(s.table, s.row); };
  const where = (s) => h('span.link', { on: { click: () => goto(s) } }, `${s.table}[${s.row}] ${s.id || ''}`, s.where ? h('span.dim', ' · ' + s.where) : null);

  function analyze() { res = D4.studioRefs.analyze(S.raw, { manifest: S.manifest, code: S.code }); stale = false; }

  function render() {
    if (stale || !res) analyze();
    U.clear(el);
    const body = h('div.body');
    el.append(body);
    const st = res.stats;
    const cnt = (l) => res.issues.filter((x) => x.level === l).length;
    body.append(h('div.stats',
      stat(S.check.errors.length, '표 검사 오류', S.check.errors.length ? 'err' : 'ok'),
      stat(cnt('warn'), '참조 경고', cnt('warn') ? 'warn' : 'ok'),
      stat(cnt('info'), '알림', ''),
      stat(st.rows.events, '사건'), stat(st.rows.lines, '대사'), stat(st.rows.nightEvents, '밤 사건'),
      stat(`${st.flags.ok}/${st.flags.total}`, '이어진 깃발'), stat(st.chars.toLocaleString(), '글자 수')));
    body.append(h('div.muted', { style: { fontSize: '12px', marginBottom: '10px' } },
      '사건 ', Object.entries(st.eventsByKind).map(([k, n]) => `${k} ${n}`).join(' · '), '  ·  대사 화자 ', Object.entries(st.linesBySpeaker).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(' · ')));
    body.append(h('div.row', { style: { marginBottom: '10px' } },
      h('button' + (view === 'issues' ? '.on' : ''), { on: { click: () => { view = 'issues'; render(); } } }, '문제 목록'),
      h('button' + (view === 'flags' ? '.on' : ''), { on: { click: () => { view = 'flags'; render(); } } }, `깃발 (${st.flags.total})`),
      h('button' + (view === 'schema' ? '.on' : ''), { on: { click: () => { view = 'schema'; render(); } } }, `표 검사 (${S.check.errors.length + S.check.warnings.length})`),
      h('span.sp'),
      h('button', { title: 'node tools/refs.js 와 같은 분석을 다시', on: { click: () => { stale = true; render(); } } }, '다시 검사')));
    if (view === 'issues') body.append(issues());
    else if (view === 'flags') body.append(flags());
    else body.append(schema());
  }
  function stat(n, label, cls) { return h('div.stat', h('b' + (cls ? '.' + cls : ''), String(n)), h('span', label)); }

  function issues() {
    const wrap = h('div');
    wrap.append(h('div.row', { style: { marginBottom: '8px' } },
      ...['error', 'warn', 'info'].map((l) => h('label', h('input', { type: 'checkbox', checked: levels[l], on: { change: (e) => { levels[l] = e.target.checked; render(); } } }), ' ', { error: '오류', warn: '경고', info: '알림' }[l])),
      h('input.grow', { placeholder: '거르기', value: q, on: { input: U.debounce((e) => { q = e.target.value; const t = el.querySelector('table'); if (t) t.replaceWith(issueTable()); }, 200) } })));
    wrap.append(issueTable());
    return wrap;
  }
  function issueTable() {
    const f = q.trim().toLowerCase();
    const list = res.issues.filter((x) => levels[x.level] && (!f || `${x.table} ${x.id} ${x.where} ${x.msg}`.toLowerCase().includes(f)));
    const t = h('table.grid', h('tr', h('th', ''), h('th', '종류'), h('th', '어디'), h('th', '내용')));
    for (const x of list.slice(0, 800)) t.append(h('tr.click', { on: { click: () => goto(x) } },
      h('td.' + (x.level === 'error' ? 'err' : x.level === 'warn' ? 'warn' : 'info'), x.level === 'error' ? '✖' : x.level === 'warn' ? '▲' : '·'),
      h('td.dim', x.kind), h('td.mono', `${x.table}[${x.row}] ${x.id || ''}`, x.where ? h('div.dim', x.where) : null), h('td', x.msg)));
    if (!list.length) t.append(h('tr', h('td', { colspan: 4 }, h('div.empty', '문제 없음'))));
    return t;
  }

  function flags() {
    const wrap = h('div', { style: { display: 'grid', gridTemplateColumns: 'minmax(320px, 1fr) minmax(320px, 1fr)', gap: '18px' } });
    const left = h('div');
    left.append(h('div.row', { style: { marginBottom: '8px' } },
      h('select', { on: { change: (e) => { flagFilter = e.target.value; render(); } } },
        [['problem', '문제 있는 것'], ['all', '전부'], ['never_set', '아무도 안 세움'], ['never_read', '아무도 안 읽음']].map(([v, t]) => h('option', { value: v, selected: flagFilter === v }, t))),
      h('input.grow', { placeholder: '깃발 이름', value: q, on: { input: U.debounce((e) => { q = e.target.value; render(); }, 200) } })));
    const f = q.trim().toLowerCase();
    const rows = res.flags.filter((x) => (flagFilter === 'all' || (flagFilter === 'problem' ? x.status !== 'ok' : x.status === flagFilter)) && (!f || x.name.includes(f)));
    const t = h('table.grid', h('tr', h('th', '깃발'), h('th', '세움'), h('th', '읽음'), h('th', '')));
    for (const x of rows) t.append(h('tr.click', { style: x.name === flagSel ? { background: 'var(--bg3)' } : null, on: { click: () => { flagSel = x.name; render(); } } },
      h('td.mono', x.name), h('td', x.set.length), h('td', x.read.length),
      h('td', x.status === 'ok' ? h('span.ok', '✓') : x.status === 'never_set' ? h('span.warn', '안 세움') : h('span.info', '안 읽음'), x.code ? h('span.dim', ' 코드') : null)));
    left.append(t);
    const right = h('div');
    const sel = res.flags.find((x) => x.name === flagSel);
    if (sel) {
      U.add(right, [h('h2.mono', sel.name), sel.family ? h('div.muted', `무리 ${sel.family} (x_actor·x_target·x_<사람>은 같은 무리로 본다)`) : null, sel.code ? h('div.muted', '엔진·화면 코드에도 나오는 이름') : null]);
      right.append(h('h3', `세우는 곳 ${sel.set.length}`), sel.set.length ? h('div', sel.set.map((s) => h('div', s.on === false ? h('span.err', '끔 ') : h('span.ok', '켬 '), where(s)))) : h('div.dim', '없음'));
      right.append(h('h3', `읽는 곳 ${sel.read.length}`), sel.read.length ? h('div', sel.read.map((s) => h('div', where(s)))) : h('div.dim', '없음'));
    } else right.append(h('div.empty', '왼쪽에서 깃발을 고르면 세우는 곳·읽는 곳이 나온다'));
    wrap.append(left, right);
    return wrap;
  }

  function schema() {
    const t = h('table.grid', h('tr', h('th', ''), h('th', '내용')));
    const go = (x) => { const m = /^(\w+)\[(\d+)\]/.exec(x.text || ''); if (x.table && x.row >= 0) D4.studio.tables.open(x.table, x.row); else if (m) D4.studio.tables.open(m[1], Number(m[2])); };
    for (const e of S.check.errors) t.append(h('tr.click', { on: { click: () => go(e) } }, h('td.err', '✖'), h('td.mono', e.text)));
    for (const w of S.check.warnings) t.append(h('tr.click', { on: { click: () => go(w) } }, h('td.warn', '▲'), h('td.mono', w.text || w.msg)));
    if (!S.check.errors.length && !S.check.warnings.length) t.append(h('tr', h('td', { colspan: 2 }, h('div.empty', '표 검사(schema.js) 통과 — 오류·경고 없음'))));
    return t;
  }

  S.on('change', () => { stale = true; if (D4.studio.app && D4.studio.app.current() === 'refs') render(); });
  D4.studio.refs = { show: render };
})(typeof globalThis !== 'undefined' ? globalThis : this);
