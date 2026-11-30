// 어두운 역 v4 제작 도구 — 시험 실행. 지금 고치는 표로 엔진(engine.js)을 그대로 돌린다. 화면·그림 없이 글과 수치만.
//  · 사건을 강제로 띄우기 · 지금 걸릴 수 있는 사건 목록 · 조건식 풀이(어느 항이 거짓인가)
//  · 수치·깃발·물건 상태를 손으로 바꾸기 · 한 걸음 되돌리기 · 상태 JSON 내보내기/불러오기
(function (root) {
  'use strict';
  const D4 = root.DS4;
  const S = D4.studio.store, U = D4.studio.ui, h = U.h;
  const E = D4.engine, C = D4.cond;
  const el = document.getElementById('tab-play');

  let db = null, s = null, seed = 1, stale = false, err = '', dropped = [];
  const hist = [];
  let explainId = '', lastMsg = '';
  let colL, colM, colR;

  function makeDb() {
    try { db = S.db(); err = ''; stale = false; dropped = S.dropped.slice(); return true; }
    catch (e) { db = null; err = e.message; dropped = []; return false; }
  }
  function newGame() {
    if (!makeDb()) { render(); return; }
    try { s = E.newGame(db, seed); hist.length = 0; lastMsg = `새 판 (시드 ${seed})`; }
    catch (e) { s = null; err = '새 판 실패: ' + e.message; }
    render();
  }
  // 표를 다시 읽고 지금 판을 이어간다 (엔진 normalize 로 새 표에 맞춘다)
  function reloadKeep() {
    if (!makeDb()) { render(); return; }
    if (s) { try { s = E.normalize(JSON.parse(JSON.stringify(s)), db); lastMsg = '표를 다시 읽었다 — 판은 이어진다'; } catch (e) { lastMsg = '이어가기 실패, 새 판: ' + e.message; s = E.newGame(db, seed); } }
    render();
  }
  const snap = () => { hist.push(JSON.stringify(s)); if (hist.length > 300) hist.shift(); };
  function act(a, quiet) {
    if (!s || !db) return { ok: false };
    snap();
    let r;
    try { r = E.dispatch(s, a, db); } catch (e) { r = { ok: false, error: '엔진 오류: ' + e.message }; console.error(e); }
    if (!r.ok) { hist.pop(); if (!quiet) U.toast(r.error || '할 수 없는 동작'); }
    else if (!quiet) lastMsg = `${a.type}${a.i != null ? ' ' + a.i : ''}${a.object ? ' ' + a.object : ''}${a.who ? ' ' + a.who : ''}`;
    if (!quiet) render();
    return r;
  }
  function back() { if (!hist.length) return U.toast('되돌릴 것이 없다'); s = JSON.parse(hist.pop()); lastMsg = '한 걸음 되돌림'; render(); }
  // 손으로 바꾸기 (되돌리기 가능)
  function poke(fn, msg) { if (!s) return; snap(); fn(s); lastMsg = msg || '상태를 손으로 바꿈'; render(); }

  // 엔진 phaseCtx 와 같은 모양 (사건 when·선택지 req.cond 가 보는 값)
  function ctxOf(st) {
    const ctx = Object.assign({}, st.world, { day: st.day });
    ctx.flags = st.flags; ctx.phase = st.phase || '';
    ctx.map = st.pos.map || ''; ctx.region = st.trip ? st.trip.region : ''; ctx.floor = st.trip ? st.trip.floor : 0;
    ctx.trace = {}; for (const [id, t] of Object.entries(st.traces)) ctx.trace[id] = t.st;
    ctx.alive = {}; for (const p of Object.values(st.people)) { ctx.alive[p.id] = p.status === 'home' || p.status === 'away' ? 1 : 0; for (const [k, v] of Object.entries(p.n)) ctx[`${k}_${p.id}`] = v; }
    Object.assign(ctx, st.people.you.n);
    ctx.inspect = {}; ctx.talk = {};
    ctx.fired = st.fired || {};
    return ctx;
  }
  // 지금 걸릴 수 있는 사건 (when 참 · 아직 안 끝남). 원정 사건은 원정 중에만 의미가 있다
  function eligible() {
    const ctx = ctxOf(s);
    return db.eventsList.filter((ev) => !Object.prototype.hasOwnProperty.call(s.done, ev.id) && (() => { try { return C.test(ev.when, ctx); } catch (e) { return false; } })());
  }

  function forceEvent(id) {
    if (!db || stale || !s) { if (!s) newGame(); else reloadKeep(); }
    if (!s || !db) { D4.studio.app.show('play'); return; }
    const ev = db.events[id];
    if (!ev) { U.toast(`사건 ${id} 이(가) 표에 없다 (표 검사 오류로 빠졌을 수 있다)`); D4.studio.app.show('play'); return; }
    snap();
    let target = null;
    if (ev.target) { try { target = E.eventTarget(s, db, ev.target, ev.targetIf); } catch (e) { target = null; } }
    s.pending = { id: ev.id, kind: ev.kind };
    if (target) s.pending.target = target;
    explainId = id;
    lastMsg = `사건 ${id} 을(를) 강제로 띄웠다${ev.target ? (target ? ` · 대상 ${target}` : ' · 대상을 못 정함') : ''}`;
    D4.studio.app.show('play');
  }

  // ── 자동 진행 ──
  function runUntilEvent() {
    for (let i = 0; i < 60 && s && !s.ended && !s.pending; i++) if (!act({ type: 'next' }, true).ok) break;
    lastMsg = s.pending ? `사건 ${s.pending.id} 에서 멈춤` : s.ended ? '판이 끝남' : '진행';
    render();
  }
  function runDay() {
    const d0 = s.day; let n = 0;
    while (s && !s.ended && s.day === d0 && n++ < 400) {
      if (s.pending) { const v = E.eventView(s, db); const i = v.choices.findIndex((c) => !c.locked); if (i < 0 || !act({ type: 'choose', i }, true).ok) break; }
      else if (!act({ type: 'next' }, true).ok) break;
    }
    lastMsg = `하루 진행 (첫 열린 선택지) — ${n}걸음`; render();
  }

  // ── 그리기 ──
  function render() {
    if (!D4.studio.app || D4.studio.app.current() !== 'play') return;
    U.clear(el);
    const bar = h('div.row', { style: { padding: '8px 12px', borderBottom: '1px solid var(--line)', background: 'var(--bg2)' } },
      h('span.muted', '시드'), h('input', { type: 'number', value: seed, style: { width: '90px' }, on: { change: (e) => { seed = Number(e.target.value) || 1; } } }),
      h('button.primary', { on: { click: newGame } }, '새 판'),
      h('button', { title: '고친 표를 다시 읽고 지금 판을 이어간다', on: { click: reloadKeep } }, '표 다시 읽기', stale ? h('span.warn', ' ●') : null),
      h('button', { on: { click: back }, disabled: !hist.length }, `↶ 되돌리기 ${hist.length ? '(' + hist.length + ')' : ''}`),
      h('span.dim', '|'),
      h('button', { on: { click: () => act({ type: 'next' }) }, disabled: !s || !!s.pending || !!s.ended }, '다음 단계'),
      h('button', { on: { click: runUntilEvent }, disabled: !s || !!s.pending || !!s.ended }, '사건까지 ▶▶'),
      h('button', { on: { click: runDay }, disabled: !s || !!s.ended }, '하루 넘기기'),
      h('span.sp'),
      h('span.muted', { style: { fontSize: '12px' } }, lastMsg));
    const grid = h('div.playGrid');
    colL = h('div'); colM = h('div'); colR = h('div', { style: { borderRight: 'none' } });
    grid.append(colL, colM, colR);
    el.append(h('div', { style: { display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0 } }, bar, grid));
    if (err) { colM.append(h('div.issues', h('div.e', err)), h('div.muted', '표를 엔진이 읽지 못했다. 위의 "검사" 배지를 눌러 고칠 곳을 본다.')); }
    if (dropped.length) colM.append(h('div.issues', h('div.w', `표 검사에 걸린 행 ${dropped.length}개를 빼고 돌린다 (게임도 그렇게 읽는다): `,
      dropped.map((d, i) => [i ? ', ' : '', h('span.link.mono', { on: { click: () => D4.studio.tables.open(d.table, d.row) } }, `${d.table}[${d.row}] ${d.id}`)]))));
    if (!s) { if (!err) colM.append(h('div.empty', '“새 판”을 누르면 지금 표로 한 판을 시작한다')); return; }
    renderState(); renderMain(); renderTools();
  }

  function renderState() {
    const v = E.view(s, db);
    colL.append(h('h2', `D${s.day} · ${s.phase || '-'}`, s.ended ? h('span.err', ' 끝') : null), h('div.muted', { style: { fontSize: '12px' } }, `지도 ${s.pos.map || '-'} (${s.pos.x}, ${s.pos.y})${s.trip ? ` · 원정 ${s.trip.region} ${s.trip.floor}층` : ''}`));
    // 세계 수치 — 화면에 보이는 것 먼저, 숨은 수치·조절 손잡이(visible never)는 접어 둔다
    const numRow = (d) => h('tr', h('td.mono', { title: d.name || '' }, d.id, d.name ? h('span.dim', ' ' + d.name) : null),
      h('td', h('input', { type: 'number', value: s.world[d.id], style: { width: '72px', padding: '0 4px' }, on: { change: (e) => poke((st) => { st.world[d.id] = Number(e.target.value); if (d.id === 'day') st.day = Number(e.target.value); }, `${d.id} = ${e.target.value}`) } })));
    const worldNums = db.numbersList.filter((x) => x.owner === 'world');
    const shownNums = worldNums.filter((x) => x.visible !== 'never'), hiddenNums = worldNums.filter((x) => x.visible === 'never');
    colL.append(h('h3', '세계 수치'), h('table.grid.ppl', shownNums.map(numRow)),
      h('details', h('summary', `숨은 수치·손잡이 (${hiddenNums.length})`), h('table.grid.ppl', hiddenNums.map(numRow))));
    // 사람
    colL.append(h('h3', '사람'));
    const pt = h('table.grid.ppl', h('tr', h('th', ''), h('th', '상태'), h('th', '수치')));
    for (const p of v.people) {
      const sp = s.people[p.id];
      pt.append(h('tr', h('td', p.name, h('div.dim.mono', p.id)), h('td', h('span.' + (p.status === 'home' ? 'ok' : p.status === 'dead' ? 'err' : 'warn'), p.status), p.met ? null : h('div.dim', '안 만남')),
        h('td.mono', { style: { fontSize: '11px' } }, Object.entries(sp.n).filter(([, x]) => x).map(([k, x]) => `${k} ${x}`).join(' · '), Object.keys(sp.permanent).length ? h('div.err', Object.keys(sp.permanent).join(' ')) : null)));
    }
    colL.append(pt);
    // 축
    colL.append(h('h3', '정체 축'), h('div.row', Object.keys(s.axes).map((a) => h('span', h('span.mono.muted', a + ' '), h('input', { type: 'number', value: s.axes[a], style: { width: '56px' }, on: { change: (e) => poke((st) => { st.axes[a] = Number(e.target.value); }, `${a} = ${e.target.value}`) } })))));
    // 깃발
    const fl = Object.keys(s.flags).filter((f) => s.flags[f]).sort();
    const add = h('input.mono.grow', { list: 'dl-flags', placeholder: '깃발 세우기' });
    colL.append(h('h3', `깃발 (${fl.length})`), h('div.row', add, h('button.small', { on: { click: () => { const f = add.value.trim(); if (f) poke((st) => { st.flags[f] = true; }, `깃발 ${f} 켬`); } } }, '켬')),
      h('div.chips', fl.map((f) => h('span.chip', f, ' ', h('span.link', { title: '끄기', on: { click: () => poke((st) => { delete st.flags[f]; }, `깃발 ${f} 끔`) } }, '×')))));
    // 바뀐 물건 상태
    const changed = Object.entries(s.traces).filter(([id, t]) => db.objects[id] && t.st !== db.objects[id].states[0]);
    colL.append(h('h3', `물건 상태 (처음과 다른 것 ${changed.length})`));
    const objSel = h('select.grow', db.raw.objects.map((o) => h('option', { value: o.id }, o.id)));
    const stSel = h('select');
    const fillSt = () => { U.clear(stSel); for (const x of db.objects[objSel.value].states) stSel.append(h('option', { value: x, selected: s.traces[objSel.value] && s.traces[objSel.value].st === x }, x)); };
    objSel.addEventListener('change', fillSt); fillSt();
    colL.append(h('div.row', objSel, stSel, h('button.small', { on: { click: () => poke((st) => { st.traces[objSel.value] = Object.assign({}, st.traces[objSel.value], { st: stSel.value, day: st.day }); }, `${objSel.value} = ${stSel.value}`) } }, '바꾸기')));
    colL.append(h('div.kv', changed.map(([id, t]) => h('div', `${id}: ${t.st}${t.by ? ' (' + t.by + ')' : ''}`))));
  }

  function fillWho(text, name) {
    return String(text || '').replace(/\{who(?::([^}]+))?\}/g, (m, josa) => {
      if (!josa) return name || '';
      const parts = josa.split('/'); const last = (name || '').charCodeAt((name || '').length - 1);
      const fin = last >= 0xac00 && last <= 0xd7a3 ? (last - 0xac00) % 28 !== 0 : false;
      return (name || '') + (parts.length === 1 ? parts[0] : fin ? parts[0] : parts[1]);
    });
  }

  function renderMain() {
    const v = E.view(s, db);
    if (s.ended) colM.append(h('div.issues', h('div.w', `판이 끝났다: ${JSON.stringify(s.ended).slice(0, 300)}`)));
    if (v.event) {
      const ev = v.event;
      const box = h('div.evbox');
      box.append(h('div.row', h('span.chip', ev.kind), h('span.chip', ev.grade), ev.explicit ? h('span.chip.bad', '적나라') : null, h('span.link.mono', { on: { click: () => D4.studio.tables.open('events', db.eventsList.findIndex((x) => x.id === ev.id)) } }, ev.id),
        ev.target ? h('span.muted', `대상 ${ev.targetName || ev.target}`) : null, h('span.sp'), ev.image ? h('span.dim.mono', '그림 ' + ev.image) : null));
      if (ev.image && S.manifest && S.manifest.includes('cg/' + ev.image)) box.append(h('img', { src: `../img/cg/${ev.image}.png`, style: { maxWidth: '100%', maxHeight: '220px', imageRendering: 'pixelated', borderRadius: '6px', marginTop: '8px' } }));
      box.append(h('div.text', fillWho(ev.text, ev.targetName)));
      ev.choices.forEach((c, i) => {
        box.append(h('button.choice', { disabled: c.locked, on: { click: () => act({ type: 'choose', i }) } },
          h('b', `${i + 1}. `), c.label, c.chance != null ? h('span.pct', `${c.chance}%`) : null,
          c.cost ? h('span.dim', ' 비용 ' + Object.entries(c.cost).map(([k, x]) => `${k} ${x}`).join(' ')) : null,
          c.locked ? h('span.why', '🔒 ' + c.reason) : null,
          c.warn || c.hint ? h('div.warn', { style: { fontSize: '12px' } }, [c.warn, c.hint].filter(Boolean).join(' · ')) : null,
          c.taboo ? h('span.err', ' 금기') : null));
      });
      box.append(h('div.row', { style: { marginTop: '8px' } }, h('button.small', { on: { click: () => poke((st) => { st.pending = null; }, '사건을 치웠다(고르지 않음)') } }, '고르지 않고 치우기')));
      colM.append(box);
    } else if (!s.ended) {
      colM.append(h('div.muted', '걸린 사건 없음 — 동작을 하거나 다음 단계로'));
      colM.append(actions(v));
    }
    const r = s.lastResult;
    if (r) {
      colM.append(h('h3', '방금 결과'), h('div.result',
        h('div.dim.mono', `${r.event || ''}${r.choice ? ' · ' + r.choice : ''}${r.roll ? ` · 판정 ${r.roll.chance}% ${r.roll.success ? '성공' : '실패'}` : ''}${r.swapped ? ' · swap' : ''}${r.roped ? ' · 줄타기' : ''}`),
        fillWho(r.text, r.target && s.people[r.target] ? s.people[r.target].name : ''),
        (r.lines || []).length ? h('div.kv', { style: { marginTop: '6px' } }, r.lines.map((l) => h('div', JSON.stringify(l)))) : null));
    }
    if (v.found) colM.append(h('h3', '연 수납'), h('div.result', `${v.found.object}: ${v.found.text}`));
    if (s.nightLog.length) colM.append(h('details', h('summary', `밤 사건 기록 (${s.nightLog.length})`), h('div.log', s.nightLog.slice(-30).reverse().map((n) => h('div', `D${n.day} ${n.id} ${n.actor || ''}${n.target ? '→' + n.target : ''} ${n.seen ? '(봄)' : ''}`)))));
    colM.append(h('details', h('summary', `기록 (${s.log.length})`), h('div.log', s.log.slice(0, 80).map((l) => h('div', `D${l.day} ${l.phase || ''} ${l.kind ? '[' + l.kind + '] ' : ''}${l.text}`)))));
  }
  function actions(v) {
    const box = h('div.card');
    box.append(h('div.muted', { style: { fontSize: '12px' } }, `이 단계에서 되는 동작: ${v.actions.join(' · ') || '-'}`));
    const has = (a) => v.actions.includes(a);
    const mapObjs = s.pos.map && db.maps[s.pos.map] ? (db.maps[s.pos.map].objects || []).map((o) => o.id) : [];
    if (has('inspect')) {
      const sel = h('select.grow', mapObjs.concat(db.raw.objects.map((o) => o.id).filter((x) => !mapObjs.includes(x))).map((id) => h('option', { value: id }, id + (mapObjs.includes(id) ? '' : ' (이 지도 밖)'))));
      box.append(h('div.row', h('b', '조사'), sel, h('button.small', { on: { click: () => act({ type: 'inspect', object: sel.value }) } }, '조사')));
    }
    if (has('talk')) {
      const sel = h('select.grow', Object.values(s.people).filter((p) => p.id !== 'you' && (p.status === 'home' || p.status === 'away')).map((p) => h('option', { value: p.id }, p.name)));
      box.append(h('div.row', h('b', '말 걸기'), sel, h('button.small', { on: { click: () => act({ type: 'talk', who: sel.value }) } }, '말 걸기')));
    }
    if (has('treat')) {
      const sel = h('select.grow', Object.values(s.people).filter((p) => p.status === 'home').map((p) => h('option', { value: p.id }, `${p.name} (부상 ${p.n.injury || 0})`)));
      box.append(h('div.row', h('b', '치료'), sel, h('button.small', { on: { click: () => act({ type: 'treat', who: sel.value }) } }, '치료')));
    }
    if (has('move')) {
      const sel = h('select.grow', Object.keys(db.maps).map((id) => h('option', { value: id, selected: id === s.pos.map }, id)));
      box.append(h('div.row', h('b', '이동'), sel, h('button.small', { on: { click: () => { const m = db.maps[sel.value]; act({ type: 'move', map: sel.value, x: m.start[0], y: m.start[1] }); } } }, '그 지도 시작점으로')));
    }
    if (has('trip')) {
      const reg = h('input.mono', { placeholder: '지역 (예 a · b)', style: { width: '120px' }, value: s.trip ? s.trip.region : '' });
      box.append(h('div.row', h('b', '원정'), reg, h('button.small', { on: { click: () => act(s.trip ? { type: 'trip', region: s.trip.region, floor: s.trip.floor + 1 } : { type: 'trip', region: reg.value.trim(), floor: 1 }) } }, s.trip ? `${s.trip.floor + 1}층으로` : '1층')));
    }
    if (has('setBowl') || has('ration')) {
      box.append(h('div.row', h('b', '배식'), h('button.small', { on: { click: () => { const b = {}; for (const p of Object.values(s.people)) if (p.status === 'home') b[p.id] = true; act({ type: 'ration', bowls: b }); } } }, '모두에게'), h('button.small', { on: { click: () => act({ type: 'ration', bowls: { you: true } }) } }, '나만')));
    }
    const raw = h('input.mono.grow', { placeholder: '{"type":"writeCause","who":"gicheol"} 같은 동작 JSON' });
    box.append(h('div.row', { style: { marginTop: '6px' } }, h('b', '동작'), raw, h('button.small', { on: { click: () => { try { act(JSON.parse(raw.value)); } catch (e) { U.toast('JSON 오류: ' + e.message); } } } }, '보내기')));
    return box;
  }

  // 오른쪽: 사건 띄우기 · 조건 풀이 · 걸릴 수 있는 사건 · 상태 JSON
  function renderTools() {
    const inp = h('input.mono.grow', { list: 'dl-events', value: explainId, placeholder: '사건 id' });
    colR.append(h('h3', { style: { marginTop: 0 } }, '사건 띄우기 · 조건 풀이'),
      h('div.row', inp, h('button.small', { on: { click: () => { explainId = inp.value.trim(); forceEvent(explainId); } } }, '띄우기'), h('button.small', { on: { click: () => { explainId = inp.value.trim(); render(); } } }, '풀이')));
    const ev = explainId && db.events[explainId];
    if (explainId && !ev) colR.append(h('div.err', '표에 없는 사건'));
    if (ev) {
      const ctx = ctxOf(s);
      colR.append(h('div.muted', { style: { fontSize: '12px', margin: '6px 0' } }, `${ev.kind} · ${Object.prototype.hasOwnProperty.call(s.done, ev.id) ? `D${s.done[ev.id]}에 끝남(once)` : '아직 안 끝남'}${s.fired[ev.id] ? ` · 고른 횟수 ${s.fired[ev.id]}` : ''}`));
      colR.append(h('div.mono', { style: { fontSize: '12px', color: 'var(--muted)' } }, 'when: ' + (ev.when || '(늘 참)')), explain(ev.when, ctx));
      if (ev.targetIf) colR.append(h('div.mono', { style: { fontSize: '12px', color: 'var(--muted)', marginTop: '6px' } }, `target ${ev.target} · targetIf ${ev.targetIf}`));
      ev.choices.forEach((c, i) => { if (c.req && c.req.cond) colR.append(h('div.mono', { style: { fontSize: '12px', color: 'var(--muted)', marginTop: '6px' } }, `선택지 ${i + 1} req.cond`), explain(c.req.cond, ctx)); });
    }
    const el2 = eligible();
    colR.append(h('h3', `지금 when 이 참인 사건 (${el2.length})`), h('div.help.dim', { style: { fontSize: '12px' } }, '원정(trip) 사건은 원정 층에 들어설 때만 · inspect:/talk: 조건은 그 조작 직후에만 참'),
      h('div', el2.slice(0, 60).map((x) => h('div.row', h('span.chip', x.kind), h('span.link.mono', { on: { click: () => { explainId = x.id; render(); } } }, x.id)))));
    colR.append(h('details', h('summary', '상태 JSON (내보내기·불러오기)'),
      h('div.row', h('button.small', { on: { click: () => { navigator.clipboard && navigator.clipboard.writeText(JSON.stringify(s)).then(() => U.toast('복사했다'), () => U.toast('복사 실패')); } } }, '복사'),
        h('button.small', { on: { click: () => { const t = prompt('상태 JSON 붙여넣기'); if (!t) return; try { const ns = E.normalize(JSON.parse(t), db); snap(); s = ns; lastMsg = '상태를 불러왔다'; render(); } catch (e) { U.toast('불러오기 실패: ' + e.message); } } } }, '불러오기')),
      h('pre.state', JSON.stringify(Object.assign({}, s, { log: `(${s.log.length}줄)` }), null, 1))));
  }
  // 조건식 트리 풀이: 각 항의 실제 값과 참/거짓
  function explain(src, ctx) {
    let tree;
    try { tree = C.parse(src); } catch (e) { return h('div.err', e.message); }
    const line = (n, depth) => {
      const ok = C.evalTree(n, ctx);
      const pad = { paddingLeft: depth * 14 + 'px' };
      const mark = h('span.' + (ok ? 't' : 'f'), ok ? '✓ ' : '✗ ');
      if (n.op === 'true') return [h('div', { style: pad }, mark, '늘 참')];
      if (n.op === 'and' || n.op === 'or') return [h('div', { style: pad }, mark, n.op === 'and' ? '모두 (&)' : '하나라도 (|)')].concat(flat(n, n.op).flatMap((x) => line(x, depth + 1)));
      if (n.op === 'not') return [h('div', { style: pad }, mark, '아님 (!)')].concat(line(n.a, depth + 1));
      const v = C.get(ctx, n.name);
      const note = /^(inspect|talk):/.test(n.name) ? ' (그 조작 직후에만)' : '';
      return [h('div', { style: pad }, mark, n.op === 'cmp' ? `${n.name} ${n.cmp} ${n.value === '' ? "''" : n.value}` : n.name, h('span.dim', `  지금 = ${v === undefined ? '없음' : JSON.stringify(v)}${note}`))];
    };
    // a & b & c 를 한 줄에 펼친다
    const flat = (n, op) => (n.op === op ? flat(n.a, op).concat(flat(n.b, op)) : [n]);
    return h('div.tree', line(tree, 0));
  }

  S.on('change', () => { if (db) stale = true; if (D4.studio.app && D4.studio.app.current() === 'play') render(); });
  D4.studio.play = { show() { if (!s && !err) newGame(); else render(); }, forceEvent };
})(typeof globalThis !== 'undefined' ? globalThis : this);
