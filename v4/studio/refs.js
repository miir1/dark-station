// 어두운 역 v4 — 제작 도구: 참조 검사(깃발·조건식·그림·수치·물건). 표 검사(schema.js)가 '꼴'을 본다면 이것은 '이어짐'을 본다.
//  · 깃발: 어디서 세우고(효과 flag) 어디서 읽나(조건식 flag:x · req.flag · metFlag · rope.blind). 읽기만 하고 아무도 안 세우는 깃발 = 영영 안 열리는 조건
//  · 조건식 이름: 표에 없는 이름(오타) · 없는 지도·단계·정체·사람·물건 상태 값과의 비교
//  · inspect:x 인데 x 가 어느 지도에도 없다 = 걸릴 수 없는 사건
//  · 그림: 사건·결과의 image 가 img/manifest.json 에 없다(v3 대체가 있을 수 있어 알림)
//  · 수치·물건: 정의만 있고 아무 데서도 안 쓴다
// 브라우저(DS4.studioRefs) · Node(require) 겸용. 표는 원본(raw) 그대로 받는다 — 안에서 tables.normalizeTables 로 정규화한다.
(function (root) {
  'use strict';
  const isNode = typeof module !== 'undefined' && module.exports;
  const C = isNode ? require('../engine/cond.js') : root.DS4.cond;
  const T = isNode ? require('../engine/tables.js') : root.DS4.tables;

  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const arr = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]);

  // 엔진(코드)이 스스로 세우는 깃발 — 데이터에 세우는 곳이 없어도 '세워진다'
  //  treated_<who>(engine treat) · board_<who>(결말 태우기) · <who>_<finger|leg|ear>(effects permanent)
  const CODE_FLAGS = [/^treated_[a-z0-9_]+$/, /^board_[a-z0-9_]+$/, /_(finger|leg|ear)$/];
  const ROLE_TAIL = /_(actor|target|\{actor\}|\{target\})$/;
  // 조건식의 맨이름 가운데 엔진이 늘 넣는 것 (phaseCtx · worldCtx · roleCtx · targetCtx · lineCtx)
  const BASE_NAMES = ['day', 'phase', 'map', 'region', 'floor', 'identity', 'self', 'bond', 'secret', 'secretFlag', 'injury'];
  const PREFIXES = ['flag', 'inspect', 'talk', 'trace', 'alive', 'status', 'fired'];

  function analyze(raw, opts) {
    opts = opts || {};
    let t;
    try { t = T.normalizeTables(raw); } catch (e) { t = JSON.parse(JSON.stringify(raw)); }
    const issues = [];
    const flags = {};               // 이름 → { set:[site], read:[site] }
    const numUse = {};              // 수치 id → 쓰인 횟수
    const objUse = {};              // 물건 id → 쓰인 곳 수(지도 배치 제외)
    const images = [];              // { image, site }
    const site = (table, row, id, where) => ({ table, row, id, where });
    const issue = (level, kind, s, msg) => issues.push({ level, kind, table: s.table, row: s.row, id: s.id, where: s.where, msg });
    const F = (name) => (flags[name] = flags[name] || { set: [], read: [] });

    const people = arr(t.people).filter(isObj);
    const pids = people.map((p) => p.id);
    const objects = arr(t.objects).filter(isObj);
    const objById = Object.fromEntries(objects.map((o) => [o.id, o]));
    const numbers = arr(t.numbers).filter(isObj);
    const numById = Object.fromEntries(numbers.map((n) => [n.id, n]));
    const personNums = numbers.filter((n) => n.owner === 'person').map((n) => n.id);
    const maps = arr(t.maps).filter(isObj);
    const mapIds = maps.map((m) => m.id);
    const phaseIds = arr(t.phases).filter(isObj).map((p) => p.id);
    const evIds = arr(t.events).filter(isObj).map((e) => e.id);
    const idn = isObj(t.identity) ? t.identity : { axes: [], candidates: [] };
    const axes = arr(idn.axes);
    const candIds = arr(idn.candidates).filter(isObj).map((c) => c.id || c.candidate);
    const placed = new Set();
    for (const m of maps) for (const o of arr(m.objects)) if (isObj(o)) placed.add(o.id);
    const ROLE_WORDS = pids.concat(['actor', 'target', 'you']);

    // 물건 id 가 사람 꼬리 자리표시(x_actor·x_target·x_{actor})면 그 꼴의 물건이 하나라도 있나
    const objFamily = (o) => {
      if (objById[o]) return [o];
      if (!ROLE_TAIL.test(o)) return [];
      const head = o.replace(ROLE_TAIL, '');
      return pids.map((p) => head + '_' + p).filter((x) => objById[x]);
    };
    // 깃발 무리: x_actor·x_target·x_<사람> 은 같은 무리 x_*
    const familyOf = (f) => {
      if (ROLE_TAIL.test(f)) return f.replace(ROLE_TAIL, '_*');
      for (const p of pids) if (f.length > p.length + 1 && f.endsWith('_' + p)) return f.slice(0, -p.length) + '*';
      return null;
    };

    // ── 효과(정규화된 객체 꼴) 훑기 ──
    function walkEffects(eff, s) {
      if (!isObj(eff)) return;
      for (const [k, v] of Object.entries(eff)) {
        if (k === 'flag') { if (isObj(v)) for (const [f, on] of Object.entries(v)) F(f).set.push(Object.assign({ on: !!on }, s)); }
        else if (k === 'trace') { if (isObj(v)) for (const o of Object.keys(v)) for (const x of objFamily(o)) objUse[x] = (objUse[x] || 0) + 1; }
        else if (k === 'axis') { if (isObj(v)) for (const a of Object.keys(v)) numUse[a] = (numUse[a] || 0) + 1; }
        else if (k === 'permanent') { for (const x of arr(v)) if (isObj(x) && x.kind) numUse[x.kind] = (numUse[x.kind] || 0) + 1; }
        else if (k === 'injure' || k === 'kill') { /* 사람 — 꼴은 schema 가 본다 */ }
        else numUse[k] = (numUse[k] || 0) + 1;
      }
    }
    function walkOutcome(o, s) {
      if (!isObj(o)) return;
      walkEffects(o.effects, s);
      if (typeof o.image === 'string' && o.image) images.push({ image: o.image, site: s });
    }

    // ── 조건식 훑기 ──
    // kind: event · target · night · line · phase · identity · req (선택지 잠금 = event 와 같은 환경)
    function walkCond(src, s, kind) {
      if (src == null || src === '' || src === '-') return;
      let tree;
      try { tree = C.compile(String(src)); } catch (e) { issue('error', 'cond', s, `조건식 해석 불가: ${e.message}`); return; }
      const cmps = [];
      (function collect(n) { if (!n) return; if (n.op === 'cmp' || n.op === 'truthy') cmps.push(n); collect(n.a); collect(n.b); })(tree);
      for (const n of cmps) checkName(n, s, kind);
    }
    function checkName(n, s, kind) {
      const name = n.name;
      const val = n.op === 'cmp' ? n.value : undefined;
      const c = name.indexOf(':');
      if (c > 0) {
        const p = name.slice(0, c), rest = name.slice(c + 1);
        if (p === 'flag') { F(rest).read.push(s); return; }
        if (p === 'inspect') {
          if (!objById[rest]) issue('warn', 'name', s, `inspect:${rest} — objects 표에 없는 물건`);
          else if (!placed.has(rest)) issue('warn', 'unreachable', s, `inspect:${rest} — 어느 지도에도 놓이지 않은 물건이라 이 조건은 참이 될 수 없다`);
          objUse[rest] = (objUse[rest] || 0) + 1; return;
        }
        if (p === 'talk' || p === 'alive' || p === 'status') { if (!pids.includes(rest)) issue('warn', 'name', s, `${p}:${rest} — people 표에 없는 사람`); return; }
        if (p === 'fired') { if (!evIds.includes(rest)) issue('warn', 'name', s, `fired:${rest} — events 표에 없는 사건`); return; }
        if (p === 'trace') {
          const fam = objFamily(rest);
          if (!fam.length) { issue('warn', 'name', s, `trace:${rest} — objects 표에 없는 물건`); return; }
          for (const x of fam) objUse[x] = (objUse[x] || 0) + 1;
          if (typeof val === 'string' && val !== '' && !fam.some((x) => objById[x].states.includes(val))) issue('warn', 'value', s, `trace:${rest}==${val} — 그 물건의 상태(${objById[fam[0]].states.join('/')})에 없는 값`);
          return;
        }
        issue('warn', 'name', s, `"${p}:" — 모르는 접두 (${PREFIXES.join('·')})`);
        return;
      }
      const last = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : name;
      // 값 비교 검사
      if (typeof val === 'string' && val !== '') {
        const want = { map: [mapIds, 'maps'], phase: [phaseIds, 'phases'], identity: [candIds, 'identity 후보'], self: [pids, 'people'], bond: [pids, 'people'] }[last];
        if (want && !want[0].includes(val)) issue('warn', 'value', s, `${name}==${val} — ${want[1]} 에 없는 값`);
      }
      if (axes.includes(last)) { numUse[last] = (numUse[last] || 0) + 1; return; }
      if (BASE_NAMES.includes(last)) return;
      if (numById[last]) { numUse[last] = (numUse[last] || 0) + 1; return; }
      // <사람 수치>_<사람|actor|target|you>
      for (const pn of personNums) if (last.startsWith(pn + '_') && ROLE_WORDS.includes(last.slice(pn.length + 1))) { numUse[pn] = (numUse[pn] || 0) + 1; return; }
      // 밤 사건: 물건 id 맨이름(= 그 상태) · <물건머리>_actor/target
      if (kind === 'night' || kind === 'target') {
        if (objFamily(last).length) { for (const x of objFamily(last)) objUse[x] = (objUse[x] || 0) + 1; return; }
      }
      issue('warn', 'name', s, `"${name}" — 표에 없는 이름 (수치·축·${BASE_NAMES.slice(0, 5).join('·')}… 가 아니다). 오타가 아니면 늘 0/거짓`);
    }

    // ── 표마다 ──
    arr(t.phases).forEach((p, i) => { if (isObj(p)) walkCond(p.skipIf, site('phases', i, p.id, 'skipIf'), 'phase'); });
    arr(t.events).forEach((ev, i) => {
      if (!isObj(ev)) return;
      const S0 = (w) => site('events', i, ev.id, w);
      walkCond(ev.when, S0('when'), 'event');
      walkCond(ev.targetIf, S0('targetIf'), 'target');
      if (typeof ev.image === 'string' && ev.image) images.push({ image: ev.image, site: S0('image'), event: ev.id });
      arr(ev.choices).forEach((c, k) => {
        if (!isObj(c)) return;
        const forms = [[c, `choices[${k}]`]].concat(arr(c.swap).map((v, j) => [v, `choices[${k}].swap[${j}]`]));
        for (const [x, w] of forms) {
          if (!isObj(x)) continue;
          if (x.when != null) walkCond(x.when, S0(w + '.when'), 'event');
          if (isObj(x.req)) {
            if (typeof x.req.flag === 'string' && x.req.flag) F(x.req.flag).read.push(S0(w + '.req.flag'));
            walkCond(x.req.cond, S0(w + '.req.cond'), 'event');
          }
          if (isObj(x.cost)) for (const n of Object.keys(x.cost)) numUse[n] = (numUse[n] || 0) + 1;
          for (const key of ['out', 'ok', 'fail']) walkOutcome(x[key], S0(`${w}.${key}`));
        }
        if (isObj(c.rope)) {
          const b = c.rope.blind;     // 1 = 기본 깃발 strike_blind · 글 = 그 깃발 (schema ropeBlindFlag)
          if (b) F(typeof b === 'string' ? b : 'strike_blind').read.push(S0(`choices[${k}].rope.blind`));
          walkOutcome(c.rope.fail, S0(`choices[${k}].rope.fail`));
        }
      });
    });
    arr(t.nightEvents).forEach((n, i) => {
      if (!isObj(n)) return;
      const S0 = (w) => site('nightEvents', i, n.id, w);
      walkCond(n.cond, S0('cond'), 'night');
      walkEffects(n.effects, S0('effects'));
      for (const key of ['missed', 'caught']) if (isObj(n[key])) walkEffects(n[key].effects, S0(key + '.effects'));
      if (isObj(n.trace)) for (const o of Object.keys(n.trace)) for (const x of objFamily(o)) objUse[x] = (objUse[x] || 0) + 1;
      for (const r of ['actor', 'target']) if (typeof n[r] === 'string' && pids.includes(n[r])) { /* 사람 지정 */ }
    });
    if (opts.probe) walkCond(opts.probe.src, site('_probe', 0, '', ''), opts.probe.kind || 'event');   // condIssues: 조건식 하나만 시험
    objects.forEach((o, i) => { if (isObj(o.holds)) walkEffects(o.holds.effects, site('objects', i, o.id, 'holds.effects')); });
    arr(t.lines).forEach((l, i) => { if (isObj(l)) walkCond(l.context, site('lines', i, l.id, 'context'), 'line'); });
    arr(idn.candidates).forEach((c, i) => { if (isObj(c)) walkCond(c.rule, site('identity', i, c.id || c.candidate, 'rule'), 'identity'); });
    people.forEach((p, i) => {
      if (typeof p.metFlag === 'string' && p.metFlag && p.metFlag !== '-') F(p.metFlag).read.push(site('people', i, p.id, 'metFlag'));
    });

    // ── 깃발 결론 ──
    const setFamilies = new Set();
    for (const [f, v] of Object.entries(flags)) if (v.set.length) { const fam = familyOf(f); if (fam) setFamilies.add(fam); }
    const readFamilies = new Set();
    for (const [f, v] of Object.entries(flags)) if (v.read.length) { const fam = familyOf(f); if (fam) readFamilies.add(fam); }
    // opts.code = 엔진·화면 코드 글(선택). 그 안에 '이름' 으로 나오는 깃발·수치는 코드가 쓴다고 본다
    const code = typeof opts.code === 'string' ? opts.code : '';
    const inCode = (id) => { if (!code) return false; const k = id.replace(/[^a-z0-9_]/g, ''); return new RegExp(`['"\`]${k}['"\`]|\\.${k}\\b`).test(code); };
    const codeSet = (f) => CODE_FLAGS.some((re) => re.test(f));
    const flagRows = [];
    for (const [name, v] of Object.entries(flags).sort((a, b) => a[0].localeCompare(b[0]))) {
      const fam = familyOf(name);
      const byCode = inCode(name);
      const isSet = v.set.length > 0 || (fam && setFamilies.has(fam)) || codeSet(name) || byCode;
      const isRead = v.read.length > 0 || (fam && readFamilies.has(fam)) || byCode;
      const status = isSet && isRead ? 'ok' : !isSet ? 'never_set' : 'never_read';
      flagRows.push({ name, family: fam, set: v.set, read: v.read, code: codeSet(name) || byCode, status });
      if (status === 'never_set') for (const s of v.read) issue('warn', 'flag', s, `깃발 "${name}" — 읽지만 세우는 곳이 없다(엔진이 세우는 꼴도 아님). 이 조건은 늘 거짓`);
      if (status === 'never_read') issue('info', 'flag', v.set[0], `깃발 "${name}" — 세우지만 읽는 조건이 없다 (기록용이면 무시)`);
    }

    // ── 그림 ──
    if (opts.manifest) {
      const have = new Set(arr(opts.manifest));
      for (const im of images) {
        if (have.has('cg/' + im.image)) continue;
        if (im.event && have.has('cg/' + im.event)) continue;
        if (/^death_/.test(im.image) && have.has('cg/' + im.image)) continue;
        issue('info', 'image', im.site, `그림 "${im.image}" — v4 img/cg 에 없다 (art.js 의 v3 대체가 없으면 글만 나온다)`);
      }
    }

    // ── 안 쓰는 수치·물건 ──
    const ENGINE_NUMS = /^(day|ration_|rope_|max_per_night|sign_|karma)/;   // 엔진이 이름으로 읽는 조절 손잡이 · 엔진 상태
    numbers.forEach((n, i) => { if (!numUse[n.id] && !ENGINE_NUMS.test(n.id) && !inCode(n.id)) issue('info', 'unused', site('numbers', i, n.id, 'id'), `수치 "${n.id}" — 효과·조건·비용 어디에도 안 쓴다 (엔진이 이름으로 읽는 손잡이면 무시)`); });
    objects.forEach((o, i) => { if (!placed.has(o.id) && !objUse[o.id]) issue('info', 'unused', site('objects', i, o.id, 'id'), `물건 "${o.id}" — 어느 지도에도 없고 효과·조건에서도 안 쓴다`); });

    // ── 통계 ──
    const textLen = (s) => (typeof s === 'string' ? Array.from(s).length : 0);
    let chars = 0;
    arr(t.events).forEach((e) => { if (!isObj(e)) return; chars += textLen(e.text); arr(e.choices).forEach((c) => { if (!isObj(c)) return; chars += textLen(c.label); for (const k of ['out', 'ok', 'fail']) if (isObj(c[k])) chars += textLen(c[k].text); }); });
    arr(t.lines).forEach((l) => { if (isObj(l)) chars += textLen(l.text); });
    arr(t.nightEvents).forEach((n) => { if (isObj(n)) chars += textLen(n.text); });
    const byKind = {};
    arr(t.events).forEach((e) => { if (isObj(e)) byKind[e.kind] = (byKind[e.kind] || 0) + 1; });
    const bySpeaker = {};
    arr(t.lines).forEach((l) => { if (isObj(l)) bySpeaker[l.speaker] = (bySpeaker[l.speaker] || 0) + 1; });
    const stats = {
      rows: Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Array.isArray(v) ? v.length : isObj(v) && Array.isArray(v.candidates) ? v.candidates.length : 0])),
      eventsByKind: byKind, linesBySpeaker: bySpeaker, chars,
      flags: { total: flagRows.length, ok: flagRows.filter((f) => f.status === 'ok').length, never_set: flagRows.filter((f) => f.status === 'never_set').length, never_read: flagRows.filter((f) => f.status === 'never_read').length },
    };
    const order = { error: 0, warn: 1, info: 2 };
    issues.sort((a, b) => order[a.level] - order[b.level] || String(a.table).localeCompare(String(b.table)) || a.row - b.row);
    return { issues, flags: flagRows, stats };
  }

  // 조건식 하나의 문제(오타·없는 값·아무도 안 세우는 깃발). 편집기 입력칸이 쓴다. kind = event·night·target·line·phase·identity
  function condIssues(raw, src, kind, opts) {
    const res = analyze(raw, Object.assign({}, opts || {}, { probe: { src, kind } }));
    const out = res.issues.filter((x) => x.table === '_probe').map((x) => ({ level: x.level, kind: x.kind, msg: x.msg }));
    return out;
  }

  const API = { analyze, condIssues, CODE_FLAGS };
  if (isNode) module.exports = API;
  else (root.DS4 = root.DS4 || {}).studioRefs = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
