// 어두운 역 v4 제작 도구 — 표 편집기. 표 아홉 장의 행을 고르고, 스키마(schema.js TABLES)대로 만든 폼이나 JSON 으로 고친다.
// 고칠 때마다 표 검사(schema)와 참조 검사(refs)를 다시 돌려 그 행의 문제를 바로 보여 준다.
(function (root) {
  'use strict';
  const D4 = root.DS4;
  const S = D4.studio.store, U = D4.studio.ui, h = U.h;
  const SC = D4.schema;

  // 열 설명 (폼 아래 작은 글)
  const HELP = {
    'events.kind': 'fixed 고정 · trial 시험 · trip 원정 · ending 결말',
    'events.when': '이 조건이 참일 때 걸린다. 표에서 앞에 있는 사건이 먼저 걸린다',
    'events.grade': 'fixed = 반드시 보는 장면',
    'events.explicit': '1 = 적나라한 장면 (그림이 없으면 cg/<사건 id> 를 찾는다)',
    'events.once': '0 = 되풀이 사건 (미룬다 류). 비우면 fixed·trial·ending 은 한 번만',
    'events.target': '사람 id · any · randomSleeper · mostInjured · bond · most:<사람 수치>',
    'events.targetIf': '대상 후보 조건 — 그 사람의 수치·self·flag:x_target',
    'events.image': 'img/cg/<그림 id>.png',
    'lines.context': '여러 행이 맞으면 표에서 뒤에 있는 행',
    'lines.grade': 'normal · fixed · toast · choice',
    'nightEvents.actor': '행위자: 사람 id 또는 조건식(needs.hunger>=7 처럼 행위자 수치)',
    'nightEvents.weight': '1~10, 클수록 자주',
    'nightEvents.side': '1 = 곁가지(한 밤 상한 밖에서 weight/10 확률)',
    'nightEvents.public': '1 = 굴리는 즉시 모두가 안다',
    'objects.states': '첫 상태 = 처음 상태. 최대 4개',
    'objects.resetOn': 'never · inspect(본 뒤 다음 날) · morning',
    'objects.holds': '{ text, effects, state } — 닫힌 채 조사하면 열리며 얻는다',
    'people.metFlag': '이 깃발이 서기 전엔 안 만난 사람',
    'maps.rows': '지도 탭에서 그림으로 고칠 수 있다',
    'numbers.visible': 'always · inspect · never',
    'phases.skipIf': '참이면 이 단계를 건너뛴다',
  };
  const COND_KIND = { 'events.when': 'event', 'events.targetIf': 'target', 'nightEvents.cond': 'night', 'lines.context': 'line', 'phases.skipIf': 'phase', 'identity.rule': 'identity' };
  const DL = { 'people.metFlag': 'dl-flags', 'objects.map': 'dl-maps', 'events.image': 'dl-images', 'events.target': 'dl-who', 'nightEvents.target': 'dl-who', 'lines.speaker': 'dl-people' };
  const SKILLS = [['', '판정 없음'], ['obs', '관찰 obs'], ['str', '완력 str'], ['tech', '기술 tech'], ['talk', '말솜씨 talk']];
  // 효과 한 줄: [키, 자리표시, datalist]
  const VERBS = {
    number: [['id', '수치', 'dl-numbers'], ['n', '±n'], ['who', '누구 (빈칸=행위자)', 'dl-who']],
    flag: [['id', '깃발', 'dl-flags'], ['set', '1 켬 / 0 끔']],
    trace: [['id', '물건', 'dl-objects'], ['state', '상태']],
    axis: [['id', '축', 'dl-axes'], ['n', '±n']],
    injure: [['who', '누구', 'dl-who'], ['n', '±1~3']],
    kill: [['who', '누구', 'dl-who'], ['how', 'dead·ascended·stayed']],
    permanent: [['who', '누구', 'dl-who'], ['kind', 'finger·leg·ear']],
  };
  const NUMERIC = ['n', 'set'];

  let table = 'events', sel = 0, mode = 'form', filter = '';
  let work = null;                        // 고치는 중인 행(깊은 복사)
  let refsCache = null;
  const root_ = document.getElementById('tab-tables');
  let listEl, bodyEl, issuesEl, pickEl;

  const rowsOf = (k) => { const v = S.raw[k]; return k === 'identity' ? (v && v.candidates) || [] : v || []; };
  function setRows(k, rows, why) { if (k === 'identity') { const v = S.clone('identity'); v.candidates = rows; S.set(k, v, why); } else S.set(k, rows, why); }
  const colsOf = (k) => (k === 'identity' ? SC.IDENTITY_COLS : SC.TABLES[k].cols);
  const clone = (v) => JSON.parse(JSON.stringify(v));

  function summary(k, r) {
    if (!U.isObj(r)) return '';
    switch (k) {
      case 'events': return `[${r.kind}] ${r.text || ''}`;
      case 'lines': return `${r.speaker}: ${r.text || ''}`;
      case 'people': return `${r.name || ''} ${r.bio ? '· ' + r.bio : ''}`;
      case 'maps': return `${r.displayName || ''} ${Array.isArray(r.rows) ? (r.rows[0] || '').length + '×' + r.rows.length : ''}`;
      case 'objects': return `${r.name || ''} (${(r.states || []).join('/')})`;
      case 'numbers': return `${r.name || ''} ${r.owner} ${r.min}~${r.max}`;
      case 'phases': return `${r.order}. ${(r.actions || []).join(' ')}`;
      case 'nightEvents': return `${r.kind} · ${r.actor || ''}${r.target && r.target !== '-' ? ' → ' + r.target : ''} ${r.text || ''}`;
      case 'identity': return `${r.name || r.callName || ''} · ${r.rule || ''}`;
      default: return '';
    }
  }

  // ── 바탕 ──
  function build() {
    U.clear(root_);
    pickEl = h('div.tablePick');
    const search = h('input', { placeholder: '찾기 (id·글·조건 어디든)', value: filter, on: { input: (e) => { filter = e.target.value; renderList(); } } });
    const btns = h('div.row',
      h('button.small', { title: '새 행', on: { click: addRow } }, '+ 새 행'),
      h('button.small', { title: '고른 행 복제', on: { click: dupRow } }, '복제'),
      h('button.small', { title: '위로 (표 순서 = 사건 우선순위·대사 고르기 순서)', on: { click: () => moveRow(-1) } }, '↑'),
      h('button.small', { title: '아래로', on: { click: () => moveRow(1) } }, '↓'),
      h('span.sp'),
      h('button.small.danger', { on: { click: delRow } }, '삭제'));
    listEl = h('div.list');
    bodyEl = h('div.body');
    root_.append(h('div.side', h('div.head', pickEl, search, btns), listEl), bodyEl);
    renderPick(); renderList(); renderEditor();
  }
  function renderPick() {
    U.clear(pickEl);
    for (const k of S.NAMES) {
      const n = rowsOf(k).length;
      const errs = S.check.errors.filter((e) => e.table === k || (e.text || '').startsWith(k + '[')).length;
      pickEl.append(h('button' + (k === table ? '.on' : '') + (S.dirty.has(k) ? '.dirty' : ''), { title: `${k} — ${n}행${errs ? ` · 오류 ${errs}` : ''}`, on: { click: () => open(k, 0) } },
        S.LABEL[k], h('span.dim', ' ' + n), errs ? h('span.err', ' !') : null));
    }
  }
  function renderList() {
    U.clear(listEl);
    const rows = rowsOf(table);
    const f = filter.trim().toLowerCase();
    let shown = 0;
    rows.forEach((r, i) => {
      if (f && !JSON.stringify(r).toLowerCase().includes(f)) return;
      shown++;
      const is = S.rowIssues(table, i);
      const rf = refsFor(table, i).filter((x) => x.level !== 'info');
      const dot = is.errors.length ? h('span.dot.e') : is.warnings.length || rf.length ? h('span.dot.w') : null;
      const it = h('div.item' + (i === sel ? '.on' : ''), { on: { click: () => select(i) } },
        h('span.dim', { style: { fontSize: '11px', minWidth: '24px' } }, i), h('span.id', (r && r.id) || '(id 없음)'), h('span.sum', U.clip(summary(table, r), 60)), dot);
      listEl.append(it);
    });
    if (!shown) listEl.append(h('div.empty', f ? '맞는 행 없음' : '빈 표'));
    const on = listEl.querySelector('.item.on'); if (on && on.scrollIntoViewIfNeeded) on.scrollIntoViewIfNeeded(false);
  }
  function refsFor(k, i) {
    if (!refsCache) refsCache = D4.studioRefs.analyze(S.raw, { manifest: S.manifest, code: S.code });
    return refsCache.issues.filter((x) => x.table === k && x.row === i);
  }

  // ── 행 고르기 · 고치기 ──
  function select(i) { flush(); sel = i; work = clone(rowsOf(table)[i]); renderList(); renderEditor(); }
  function open(k, i) {
    flush();
    if (k !== table) filter = '';
    table = k; sel = Math.max(0, Math.min(i || 0, rowsOf(k).length - 1));
    work = rowsOf(k).length ? clone(rowsOf(k)[sel]) : null;
    build();
  }
  // 고친 행을 표에 넣는다 (입력마다 부르면 느리니 잠깐 모아서)
  let pend = false;
  const commitSoon = U.debounce(() => flush(), 220);
  function touch() { pend = true; commitSoon(); }
  function flush() {
    if (!pend || work == null) return;
    pend = false;
    const rows = clone(rowsOf(table)); rows[sel] = clone(work);
    setRows(table, rows, 'edit');
  }

  function renderEditor() {
    U.clear(bodyEl);
    const rows = rowsOf(table);
    if (!rows.length || work == null) { bodyEl.append(h('div.empty', '행이 없다. 왼쪽 "+ 새 행"')); return; }
    const head = h('div.row',
      h('h2', { style: { margin: 0 } }, `${table}[${sel}] `, h('span.mono', work.id || '')),
      h('span.sp'),
      table === 'events' ? h('button', { title: '시험 실행 탭에서 이 사건을 바로 띄운다', on: { click: () => { flush(); D4.studio.play.forceEvent(work.id); } } }, '▶ 시험 실행') : null,
      table === 'maps' ? h('button', { on: { click: () => { flush(); D4.studio.map.open(work.id); } } }, '지도 편집기에서 열기') : null,
      h('div.tabsmall', h('button.small' + (mode === 'form' ? '.on' : ''), { on: { click: () => { mode = 'form'; renderEditor(); } } }, '폼'), h('button.small' + (mode === 'json' ? '.on' : ''), { on: { click: () => { mode = 'json'; renderEditor(); } } }, 'JSON')));
    issuesEl = h('div');
    bodyEl.append(head, issuesEl);
    renderIssues();
    if (mode === 'json') { bodyEl.append(U.jsonArea(work, (v) => { if (v !== undefined) { work = v; touch(); } }, { maxRows: 60 })); return; }
    if (table === 'identity') bodyEl.append(h('details', h('summary', '표 머리 (axes · thresholds · note)'), identityHead()));
    bodyEl.append(form(work, colsOf(table), table));
  }
  function renderIssues() {
    if (!issuesEl) return;
    U.clear(issuesEl);
    const is = S.rowIssues(table, sel);
    const rf = refsFor(table, sel);
    if (!is.errors.length && !is.warnings.length && !rf.length) { issuesEl.append(h('div.msgs.ok', '✓ 표 검사·참조 검사 통과')); return; }
    const box = h('div.issues');
    for (const e of is.errors) box.append(h('div.e', e.msg || e.text));
    for (const w of is.warnings) box.append(h('div.w', w.msg || w.text));
    for (const r of rf) box.append(h('div.' + (r.level === 'error' ? 'e' : r.level === 'warn' ? 'w' : 'i'), `${r.where ? r.where + ': ' : ''}${r.msg}`));
    issuesEl.append(box);
  }
  function identityHead() {
    const v = S.raw.identity;
    const head = { axes: v.axes, thresholds: v.thresholds, note: v.note };
    return U.jsonArea(head, (nv) => { if (!U.isObj(nv)) return; const t = S.clone('identity'); Object.assign(t, nv); S.set('identity', t, 'edit'); });
  }

  // ── 폼 ──
  function form(obj, cols, k) {
    const wrap = h('div');
    const keys = Object.keys(cols).concat(Object.keys(obj).filter((x) => !(x in cols)));
    for (const col of keys) {
      const def = cols[col] || { type: 'any' };
      const path = `${k}.${col}`;
      const set = (v) => { if (v === undefined) delete obj[col]; else obj[col] = v; touch(); };
      let w;
      if (k === 'events' && col === 'choices') { wrap.append(h('h3', `선택지 (${(obj.choices || []).length})`), choicesEditor(obj)); continue; }
      if (def.type === 'cond' || COND_KIND[path]) w = U.condInput(obj[col], set, COND_KIND[path] || 'event', S);
      else if (col === 'effects' && (Array.isArray(obj[col]) || obj[col] === undefined)) w = effectsEditor(obj, col);
      else if (col === 'text' || col === 'bio') w = U.textArea(obj[col], set, { rows: k === 'events' ? 5 : 3 });
      else if (def.type === 'str' || def.type === 'id') {
        w = h('input' + (def.type === 'id' || /target|actor|image|Flag|map|speaker/.test(col) ? '.mono' : ''), { value: obj[col] == null ? '' : obj[col], list: DL[path] || null, maxLength: def.maxLen || null, on: { input: (e) => set(e.target.value) } });
        if (DL[path]) w.setAttribute('list', DL[path]);
        if (path === 'events.image') w = h('div.row', w, imagePreview(obj[col]));
      }
      else if (def.type === 'int' || def.type === 'num') w = h('input', { type: 'number', step: def.type === 'int' ? 1 : 0.05, min: def.min, max: def.max, value: obj[col] == null ? '' : obj[col], style: { width: '110px' }, on: { input: (e) => set(e.target.value === '' ? undefined : Number(e.target.value)) } });
      else if (def.type === 'bool01') w = h('label', h('input', { type: 'checkbox', checked: obj[col] === 1 || obj[col] === true, on: { change: (e) => set(e.target.checked ? 1 : 0) } }), ' 켬 (1)');
      else if (def.type === 'enum') {
        w = h('select', { on: { change: (e) => set(e.target.value || (def.req ? e.target.value : '')) } }, def.req ? null : h('option', { value: '' }, '—'), def.enum.map((x) => h('option', { value: x, selected: obj[col] === x }, x)));
        if (obj[col] != null && obj[col] !== '' && !def.enum.includes(obj[col])) w.append(h('option', { value: obj[col], selected: true }, obj[col] + ' (모르는 값)'));
      }
      else if (def.type === 'list' && def.ofId !== undefined && def.ofId) w = h('input.mono', { value: (obj[col] || []).join(', '), on: { input: (e) => set(e.target.value.split(',').map((x) => x.trim()).filter(Boolean)) } });
      else if (def.type === 'list' && def.ofAction) w = h('input.mono', { value: (obj[col] || []).join(', '), on: { input: (e) => set(e.target.value.split(',').map((x) => x.trim()).filter(Boolean)) } });
      else if (k === 'maps' && col === 'rows') w = h('textarea.json', { rows: Math.min(24, (obj.rows || []).length + 1), spellcheck: false, value: (obj.rows || []).join('\n'), style: { whiteSpace: 'pre', lineHeight: '1.15' }, on: { input: (e) => set(e.target.value.split('\n')) } });
      else w = U.jsonArea(obj[col], set, { minRows: 1, maxRows: 14 });
      const help = HELP[path] || (def.enum && def.type !== 'enum' ? def.enum.join(' · ') : '');
      wrap.append(h('div.field', h('label', col, def.req ? h('b', ' *') : null, cols[col] ? null : h('span.warn', ' ?')), w, help ? h('div.help', help) : null));
    }
    return wrap;
  }
  function imagePreview(id) {
    if (!id || !S.manifest || !S.manifest.includes('cg/' + id)) return h('span.dim', id ? '(그림 없음)' : '');
    return h('img', { src: `../img/cg/${id}.png`, style: { height: '48px', borderRadius: '4px', imageRendering: 'pixelated' }, alt: id });
  }

  // ── 선택지 ──
  function blankOut() { return { text: '', effects: [], ledger: '' }; }
  function blankChoice() { return { label: '', check: null, cost: {}, req: {}, taboo: '', warn: '', out: blankOut() }; }
  function choicesEditor(ev) {
    const wrap = h('div');
    ev.choices = ev.choices || [];
    const redraw = () => { const nw = choicesEditor(ev); wrap.replaceWith(nw); };
    ev.choices.forEach((c, i) => {
      const card = h('div.card');
      const mv = (d) => { const j = i + d; if (j < 0 || j >= ev.choices.length) return; [ev.choices[i], ev.choices[j]] = [ev.choices[j], ev.choices[i]]; touch(); redraw(); };
      card.append(h('div.row',
        h('b', `${i + 1}.`),
        h('div.grow', U.textArea(c.label, (v) => { c.label = v; touch(); }, { single: true, max: 18, placeholder: '선택지 글 (18자)' })),
        h('button.small', { on: { click: () => mv(-1) } }, '↑'), h('button.small', { on: { click: () => mv(1) } }, '↓'),
        h('button.small', { on: { click: () => { ev.choices.splice(i + 1, 0, clone(c)); touch(); redraw(); } } }, '복제'),
        h('button.small.danger', { on: { click: () => { if (ev.choices.length <= 1) return U.toast('선택지는 하나 이상'); ev.choices.splice(i, 1); touch(); redraw(); } } }, '삭제')));
      // 판정
      const chk = U.isObj(c.check) ? c.check : null;
      const skillSel = h('select', { on: { change: (e) => {
        const sk = e.target.value;
        if (!sk) { c.out = c.out || c.ok || blankOut(); delete c.ok; delete c.fail; c.check = null; }
        else { if (!chk) { c.ok = c.out || blankOut(); c.fail = blankOut(); delete c.out; } c.check = { skill: sk, base: chk ? chk.base : 50 }; }
        touch(); redraw();
      } } }, SKILLS.map(([v, t]) => h('option', { value: v, selected: (chk ? chk.skill : '') === v }, t)));
      card.append(h('div.row', h('span.muted', '판정'), skillSel, chk ? h('span', ' 기본 ', h('input', { type: 'number', min: 0, max: 100, value: chk.base, style: { width: '70px' }, on: { input: (e) => { c.check.base = Number(e.target.value); touch(); } } }), '%') : null));
      // 결과
      if (chk) { card.append(outcomeEditor(c, 'ok', '성공 ok'), outcomeEditor(c, 'fail', '실패 fail')); }
      else card.append(outcomeEditor(c, 'out', '결과 out'));
      // 나머지 칸
      const KNOWN = ['label', 'check', 'out', 'ok', 'fail'];
      const rest = {}; for (const [k2, v] of Object.entries(c)) if (!KNOWN.includes(k2)) rest[k2] = v;
      const restKeys = Object.entries(rest).filter(([, v]) => !(v == null || v === '' || (U.isObj(v) && !Object.keys(v).length))).map(([k2]) => k2);
      card.append(h('details', h('summary', `잠금·비용·경고·swap·rope ${restKeys.length ? '— ' + restKeys.join(', ') : ''}`),
        h('div.help.dim', 'req {flag, cond, why, permanent, notPermanent, target} · cost {수치: n} · taboo·warn·hint 글 · swap 조건부 변형 · rope 줄타기'),
        U.jsonArea(rest, (v) => { if (!U.isObj(v)) return; for (const k2 of Object.keys(c)) if (!KNOWN.includes(k2)) delete c[k2]; Object.assign(c, v); touch(); }, { maxRows: 30 })));
      wrap.append(card);
    });
    wrap.append(h('button', { on: { click: () => { ev.choices.push(blankChoice()); touch(); redraw(); } } }, '+ 선택지'));
    return wrap;
  }
  function outcomeEditor(c, key, title) {
    const o = c[key] = U.isObj(c[key]) ? c[key] : blankOut();
    const box = h('div.outcome.' + (key === 'fail' ? 'fail' : key === 'ok' ? 'ok' : 'out'), h('div.ttl', title));
    box.append(U.textArea(o.text, (v) => { o.text = v; touch(); }, { rows: 3, placeholder: '결과 글' }));
    box.append(h('div.ttl', '효과'), effectsEditor(o, 'effects'));
    box.append(h('div.row', { style: { marginTop: '4px' } },
      h('span.muted', '그림'), h('input.mono', { list: 'dl-images', value: o.image || '', placeholder: '(없음)', style: { width: '150px' }, on: { input: (e) => { if (e.target.value) o.image = e.target.value; else delete o.image; touch(); } } }),
      h('span.muted', '대상'), h('input.mono', { list: 'dl-who', value: o.target || '', placeholder: '(사건 대상)', style: { width: '120px' }, on: { input: (e) => { if (e.target.value) o.target = e.target.value; else delete o.target; touch(); } } })));
    box.append(h('details', h('summary', `명부 ledger ${o.ledger && o.ledger !== '' ? '— 있음' : ''}`), h('div.help.dim', '글 한 줄 또는 {who, status: dead·ascended·boarded·stayed·walked, day: "{day}", cause, text} (목록 가능)'),
      U.jsonArea(o.ledger === undefined ? '' : o.ledger, (v) => { o.ledger = v === undefined ? '' : v; touch(); }, { compact: false, maxRows: 10 })));
    return box;
  }

  // ── 효과 목록 (배열 꼴 [{verb, …}]) ──
  function effectsEditor(obj, key) {
    if (obj[key] !== undefined && !Array.isArray(obj[key])) return U.jsonArea(obj[key], (v) => { obj[key] = v; touch(); });   // 객체 꼴은 JSON 으로
    const list = obj[key] = obj[key] || [];
    const wrap = h('div');
    const redraw = () => wrap.replaceWith(effectsEditor(obj, key));
    list.forEach((e, i) => {
      const spec = VERBS[e.verb] || [['id', 'id'], ['n', 'n'], ['who', 'who']];
      const verbSel = h('select', { on: { change: (ev) => { const nv = ev.target.value; const keep = {}; for (const [k2] of VERBS[nv]) if (e[k2] !== undefined) keep[k2] = e[k2]; list[i] = Object.assign({ verb: nv }, keep); if (nv === 'flag' && list[i].set === undefined) list[i].set = 1; touch(); redraw(); } } },
        Object.keys(VERBS).map((v) => h('option', { value: v, selected: v === e.verb }, v)), VERBS[e.verb] ? null : h('option', { selected: true }, e.verb));
      const cells = [0, 1, 2].map((j) => {
        const f = spec[j];
        if (!f) return h('span');
        const [k2, ph, dl] = f;
        let dlid = dl;
        if (e.verb === 'trace' && k2 === 'state') { dlid = 'dl-states-' + e.id; ensureStates(e.id, dlid); }
        const inp = h('input' + (NUMERIC.includes(k2) ? '' : '.mono'), { value: e[k2] == null ? '' : e[k2], placeholder: ph, title: ph, type: NUMERIC.includes(k2) ? 'number' : 'text', on: { input: (ev) => { const v = ev.target.value; if (v === '') delete e[k2]; else e[k2] = NUMERIC.includes(k2) ? Number(v) : v; touch(); } } });
        if (dlid) inp.setAttribute('list', dlid);
        return inp;
      });
      wrap.append(h('div.fx', verbSel, cells[0], cells[1], cells[2], h('button.small.danger', { title: '빼기', on: { click: () => { list.splice(i, 1); touch(); redraw(); } } }, '×')));
    });
    wrap.append(h('button.small', { on: { click: () => { list.push({ verb: 'number', id: '', n: 1 }); touch(); redraw(); } } }, '+ 효과'));
    return wrap;
  }
  function ensureStates(objId, dlid) {
    let dl = document.getElementById(dlid);
    if (!dl) { dl = h('datalist', { id: dlid }); document.body.append(dl); }
    const o = (S.raw.objects || []).find((x) => x.id === objId || (x.id && objId && x.id.replace(/_[a-z]+$/, '_actor') === objId) || (x.id && objId && x.id.replace(/_[a-z]+$/, '_target') === objId));
    U.clear(dl); for (const st of (o && o.states) || []) dl.append(h('option', { value: st }));
  }

  // ── 행 더하기 · 빼기 · 옮기기 ──
  function uniqueId(base) { const ids = new Set(rowsOf(table).map((r) => r && r.id)); let n = 1, id = base; while (ids.has(id)) id = `${base}_${++n}`; return id.slice(0, 24); }
  function blankLike(r) {
    if (Array.isArray(r)) return [];
    if (U.isObj(r)) { const o = {}; for (const [k2, v] of Object.entries(r)) o[k2] = blankLike(v); return o; }
    return typeof r === 'number' ? 0 : typeof r === 'string' ? '' : r;
  }
  function template() {
    if (table === 'events') return { id: '', kind: 'fixed', when: '', grade: 'normal', explicit: 0, image: '', text: '', choices: [blankChoice()] };
    if (table === 'lines') return { id: '', speaker: 'narrator', context: '', grade: 'normal', text: '' };
    if (table === 'objects') return { id: '', name: '', states: ['normal'], overlay: {}, inspectLine: {}, ledgerFact: {}, solid: 0, light: 0, resetOn: 'never' };
    if (table === 'maps') return { id: '', displayName: '', rows: ['##########', '#........#', '#........#', '##########'], start: [1, 1], fire: [], beds: [], exits: {}, objects: [], floodRows: [], dark: 0.5 };
    const rows = rowsOf(table);
    const t = rows.length ? blankLike(rows[0]) : {};
    for (const [col, def] of Object.entries(colsOf(table))) if (def.req && (t[col] === undefined || t[col] === '' || t[col] === 0)) { if (def.type === 'enum') t[col] = def.enum[0]; else if (def.type === 'int') t[col] = def.min != null ? Math.max(def.min, 0) : 0; }
    return t;
  }
  function addRow() {
    flush();
    const r = template();
    r.id = uniqueId(table === 'lines' ? 'new_line' : 'new_' + (table === 'nightEvents' ? 'night' : table.replace(/s$/, '')));
    const rows = clone(rowsOf(table));
    const at = rows.length ? sel + 1 : 0;
    rows.splice(at, 0, r);
    setRows(table, rows, 'add');
    sel = at; work = clone(r); filter = ''; build();
    U.toast(`${r.id} 행을 더했다`);
  }
  function dupRow() {
    flush();
    const rows = clone(rowsOf(table)); if (!rows.length) return;
    const r = clone(rows[sel]);
    if (table !== 'lines') r.id = uniqueId((r.id || 'copy') + '_copy');
    rows.splice(sel + 1, 0, r); setRows(table, rows, 'add');
    sel += 1; work = clone(r); build();
  }
  function delRow() {
    const rows = clone(rowsOf(table)); if (!rows.length) return;
    if (!confirm(`${table}[${sel}] ${rows[sel] && rows[sel].id} 행을 지울까?`)) return;
    pend = false;
    rows.splice(sel, 1); setRows(table, rows, 'del');
    sel = Math.max(0, Math.min(sel, rows.length - 1)); work = rows.length ? clone(rows[sel]) : null; build();
  }
  function moveRow(d) {
    flush();
    const rows = clone(rowsOf(table)); const j = sel + d;
    if (j < 0 || j >= rows.length) return;
    [rows[sel], rows[j]] = [rows[j], rows[sel]]; setRows(table, rows, 'move'); sel = j; build();
  }

  // 다른 곳(되돌리기·임시 저장 복구·지도 편집기)에서 표가 바뀌면 고치는 중인 행을 다시 읽는다. 내가 고친 것(edit)이면 목록·문제만.
  S.on('change', (ev) => {
    refsCache = null;
    if (ev.why === 'edit' && (ev.table === table || ev.table === '*')) { renderPick(); renderList(); renderIssues(); return; }
    if (ev.table === table || ev.table === '*') { const rows = rowsOf(table); sel = Math.min(sel, Math.max(0, rows.length - 1)); work = rows.length ? clone(rows[sel]) : null; pend = false; if (D4.studio.app && D4.studio.app.current() === 'tables') build(); else built = false; }
    else if (pickEl) renderPick();
  });
  let built = false;
  D4.studio.tables = {
    show() { if (!built) { built = true; if (work == null && rowsOf(table).length) work = clone(rowsOf(table)[sel]); build(); } else { renderPick(); renderList(); renderIssues(); } },
    open(k, i) { built = true; open(k, i); D4.studio.app.show('tables'); },
    flush,
    current: () => ({ table, row: sel }),
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
