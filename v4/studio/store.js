// 어두운 역 v4 제작 도구 — 표 저장소. data/*.json 아홉 장을 읽고, 고친 표를 기억하고, 검사하고, 저장한다.
// 저장: Chrome·Edge 는 'data 폴더 연결'(File System Access API)로 그 자리에 바로 쓴다. 안 되면 고친 파일을 내려받는다.
// 고치는 중인 표는 브라우저에 임시 저장(localStorage)해서 새로고침해도 잃지 않는다 — 진짜 저장은 '저장' 단추뿐.
(function (root) {
  'use strict';
  const D4 = root.DS4;
  const DRAFT_KEY = 'ds4studio.draft.v1';
  const NAMES = Object.keys(D4.tables.FILES);           // phases numbers events people maps lines nightEvents objects identity

  const listeners = {};
  const S = {
    base: '../data/',
    raw: {},            // 표 이름 → 지금 값 (고친 것 포함)
    saved: {},          // 표 이름 → 마지막으로 읽거나 저장한 글
    file: {},           // 표 이름 → 파일 이름 (nightEvents.json 처럼 실제 있던 이름)
    style: {},          // 표 이름 → 'pretty' | 'rows' (phases 처럼 한 줄에 한 행)
    dirty: new Set(),
    dir: null,          // 연결한 data 폴더 (FileSystemDirectoryHandle)
    check: { errors: [], warnings: [] },
    manifest: null,     // img/manifest.json
    code: '',           // 엔진·화면 코드 글 (참조 검사가 '코드가 쓰는 이름'을 본다)
  };

  S.on = (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); };
  S.emit = (ev, a) => { for (const fn of listeners[ev] || []) try { fn(a); } catch (e) { console.error(e); } };

  async function fetchText(url) { const r = await fetch(url, { cache: 'no-cache' }); if (!r.ok) throw new Error(`${url} ${r.status}`); return r.text(); }

  S.load = async function () {
    for (const k of NAMES) {
      const names = D4.tables.ALT_FILES[k] ? [D4.tables.ALT_FILES[k], D4.tables.FILES[k]] : [D4.tables.FILES[k]];
      let text = null, used = null;
      for (const n of names) { try { text = await fetchText(S.base + n); used = n; break; } catch (e) { /* 다음 이름 */ } }
      if (text == null) throw new Error(`표 파일을 읽지 못했다: ${k}`);
      S.raw[k] = JSON.parse(text); S.saved[k] = text; S.file[k] = used; S.style[k] = detectStyle(text);
    }
    try { S.manifest = JSON.parse(await fetchText('../img/manifest.json')); } catch (e) { S.manifest = null; }
    const codeFiles = ['../engine/engine.js', '../engine/night.js', '../engine/effects.js', '../engine/identity.js', '../engine/ledger.js', '../engine/schema.js', '../game.js', '../ui.js', '../render.js'];
    S.code = (await Promise.all(codeFiles.map((f) => fetchText(f).catch(() => '')))).join('\n');
    S.dirty.clear();
    S.revalidate();
  };

  // 한 줄에 한 행인 표(phases)는 그 꼴을 지킨다 — 저장할 때 diff 가 커지지 않게
  function detectStyle(text) { const lines = text.trim().split('\n'); return lines.length > 2 && lines.slice(1, -1).every((l) => /^\s*\{.*\},?\s*$/.test(l)) ? 'rows' : 'pretty'; }
  S.format = function (k) {
    const v = S.raw[k];
    if (S.style[k] === 'rows' && Array.isArray(v)) return '[\n' + v.map((r) => '  ' + JSON.stringify(r).replace(/":/g, '": ').replace(/,"/g, ', "').replace(/^\{/, '{ ').replace(/\}$/, ' }')).join(',\n') + '\n]\n';
    return JSON.stringify(v, null, 2) + '\n';
  };

  // 표 하나를 통째로 바꾼다 (편집기는 늘 깊은 복사본을 고쳐서 넘긴다)
  S.set = function (k, value, why) {
    S.raw[k] = value;
    if (same(k)) S.dirty.delete(k); else S.dirty.add(k);
    S.revalidate();
    S.saveDraft();
    S.emit('change', { table: k, why: why || '' });
  };
  // 고쳤나 = 내용(JSON)이 마지막 저장과 다른가. 서식(정렬 공백)은 보지 않는다
  const same = (k) => { try { return JSON.stringify(S.raw[k]) === JSON.stringify(JSON.parse(S.saved[k])); } catch (e) { return false; } };
  S.clone = (k) => JSON.parse(JSON.stringify(S.raw[k]));

  S.revalidate = function () {
    let errors = [], warnings = [];
    try { errors = D4.tables.validate(S.raw); warnings = D4.tables.warnings(S.raw); } catch (e) { errors = [{ text: e.message }]; }
    S.check = { errors, warnings };
    S.emit('validate', S.check);
  };
  // 그 표·그 행의 오류·경고
  S.rowIssues = function (k, i) {
    const pre = `${k}[${i}]`;
    const hit = (x) => (x.table === k && x.row === i) || (typeof x.text === 'string' && (x.text.startsWith(pre + ' ') || x.text.startsWith(pre + ':')));
    return { errors: S.check.errors.filter(hit), warnings: S.check.warnings.filter(hit) };
  };

  // 지금 표로 엔진 db 를 만든다. 게임(engine/browser.js loadTables)과 같이 검증에 걸린 행은 빼고 읽는다 → S.dropped 에 남긴다
  S.dropped = [];
  S.db = function () {
    const out = JSON.parse(JSON.stringify(S.raw));
    S.dropped = [];
    // 원래 행 번호를 기억한다 (빼고 나면 번호가 밀린다)
    const origin = {};
    for (const k of NAMES) { const rows = k === 'identity' ? out.identity && out.identity.candidates : out[k]; if (Array.isArray(rows)) origin[k] = rows.map((r, i) => i); }
    // 표 검사는 단계별이라(앞 단계에 오류가 있으면 뒤 단계를 안 본다) 빼고 다시 읽기를 되풀이한다
    for (let round = 0; ; round++) {
      try { return D4.tables.load(out); }
      catch (e) {
        if (!e.errors || round >= 12) throw e;
        const bad = {};
        for (const err of e.errors) { const m = /^(\w+)\[(\d+)\]/.exec(err.text || ''); if (!m) throw e; (bad[m[1]] = bad[m[1]] || new Set()).add(Number(m[2])); }
        for (const [k, idx] of Object.entries(bad)) {
          const rows = k === 'identity' ? out.identity.candidates : out[k];
          if (!Array.isArray(rows) || !origin[k]) throw e;
          rows.forEach((r, i) => { if (idx.has(i)) S.dropped.push({ table: k, row: origin[k][i], id: r && r.id ? r.id : '' }); });
          const kept = rows.filter((r, i) => !idx.has(i));
          origin[k] = origin[k].filter((r, i) => !idx.has(i));
          if (k === 'identity') out.identity.candidates = kept; else out[k] = kept;
        }
      }
    }
  };

  // ── 임시 저장 ──
  S.saveDraft = function () {
    try {
      if (!S.dirty.size) { localStorage.removeItem(DRAFT_KEY); return; }
      const d = { at: Date.now(), tables: {} };
      for (const k of S.dirty) d.tables[k] = S.raw[k];
      localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
    } catch (e) { /* 저장소를 못 쓰는 창 — 무시 */ }
  };
  S.peekDraft = function () { try { const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return d && d.tables && Object.keys(d.tables).length ? d : null; } catch (e) { return null; } };
  S.restoreDraft = function (d) { for (const [k, v] of Object.entries(d.tables)) if (NAMES.includes(k)) { S.raw[k] = v; if (!same(k)) S.dirty.add(k); } S.revalidate(); S.emit('change', { table: '*', why: 'draft' }); };
  S.dropDraft = function () { try { localStorage.removeItem(DRAFT_KEY); } catch (e) { /* 무시 */ } };
  S.revert = function (k) { S.raw[k] = JSON.parse(S.saved[k]); S.dirty.delete(k); S.revalidate(); S.saveDraft(); S.emit('change', { table: k, why: 'revert' }); };

  // ── 저장 ──
  S.canConnect = () => typeof root.showDirectoryPicker === 'function';
  S.connect = async function () {
    const dir = await root.showDirectoryPicker({ id: 'ds4-data', mode: 'readwrite' });
    try { await dir.getFileHandle('events.json'); } catch (e) { throw new Error('고른 폴더에 events.json 이 없다 — v4/data 폴더를 고를 것'); }
    S.dir = dir;
    S.emit('connect', dir);
    return dir;
  };
  S.save = async function () {
    const list = Array.from(S.dirty);
    if (!list.length) return { saved: [], mode: 'none' };
    if (S.dir) {
      if (S.dir.requestPermission && (await S.dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('폴더 쓰기 권한이 없다');
      for (const k of list) {
        const text = S.format(k);
        const fh = await S.dir.getFileHandle(S.file[k], { create: true });
        const w = await fh.createWritable(); await w.write(text); await w.close();
        S.saved[k] = text; S.dirty.delete(k);
      }
      S.saveDraft(); S.emit('saved', list);
      return { saved: list, mode: 'folder' };
    }
    for (const k of list) download(S.file[k], S.format(k));
    return { saved: list, mode: 'download' };   // 내려받기는 '저장됨'으로 치지 않는다 — 파일을 data/ 에 덮어써야 끝
  };
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  S.download = (k) => download(S.file[k], S.format(k));

  S.NAMES = NAMES;
  S.LABEL = { phases: '단계', numbers: '수치', events: '사건', people: '사람', maps: '지도', lines: '대사', nightEvents: '밤 사건', objects: '물건', identity: '정체' };
  D4.studio = D4.studio || {};
  D4.studio.store = S;
})(typeof globalThis !== 'undefined' ? globalThis : this);
