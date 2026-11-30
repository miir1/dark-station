// 제작 도구 — 참조 검사(studio/refs.js). 픽스처 표에 일부러 끊긴 참조를 넣고 잡아내는지 본다.
const test = require('node:test');
const assert = require('node:assert');
const H = require('./helpers.js');
const R = require('../studio/refs.js');

const find = (res, kind, re) => res.issues.filter((x) => x.kind === kind && re.test(x.msg));

test('픽스처 표: 오류·경고 없음', () => {
  const res = R.analyze(H.rawTables());
  assert.deepStrictEqual(res.issues.filter((x) => x.level !== 'info'), []);
  assert.strictEqual(res.stats.rows.events, 4);
});

test('읽기만 하는 깃발 = never_set 경고, 세우기만 하는 깃발 = never_read 알림', () => {
  const t = H.rawTables();
  t.events[0].when = 'day==0 & phase==day & !flag:nobody_sets';
  const res = R.analyze(t);
  const f = res.flags.find((x) => x.name === 'nobody_sets');
  assert.strictEqual(f.status, 'never_set');
  assert.strictEqual(find(res, 'flag', /nobody_sets/)[0].level, 'warn');
  assert.strictEqual(res.flags.find((x) => x.name === 'notebook').status, 'never_read');
});

test('x_actor 로 세우고 x_<사람> 으로 읽으면 이어진 것', () => {
  const t = H.rawTables();
  t.nightEvents[0].effects = [{ verb: 'flag', id: 'was_here_actor', set: 1 }];
  t.events[0].when = 'day==0 & flag:was_here_gicheol';
  const res = R.analyze(t);
  assert.strictEqual(res.flags.find((x) => x.name === 'was_here_gicheol').status, 'ok');
  assert.strictEqual(res.flags.find((x) => x.name === 'was_here_actor').status, 'ok');
});

test('엔진이 세우는 깃발(treated_·board_·_finger)은 never_set 이 아니다', () => {
  const t = H.rawTables();
  t.events[0].when = 'flag:treated_gicheol | flag:board_mari | flag:you_finger';
  const res = R.analyze(t);
  for (const n of ['treated_gicheol', 'board_mari', 'you_finger']) assert.strictEqual(res.flags.find((x) => x.name === n).status, 'ok', n);
});

test('조건식 오타·없는 값을 잡는다', () => {
  const t = H.rawTables();
  t.events[0].when = 'dya==0 & map==statoin & phase==nite & trace:crate_food==opne & talk:nobody & inspect:ghost';
  const res = R.analyze(t);
  assert.ok(find(res, 'name', /"dya"/).length, '맨이름 오타');
  assert.ok(find(res, 'value', /map==statoin/).length, '지도 값');
  assert.ok(find(res, 'value', /phase==nite/).length, '단계 값');
  assert.ok(find(res, 'value', /crate_food==opne/).length, '물건 상태 값');
  assert.ok(find(res, 'name', /talk:nobody/).length, '사람');
  assert.ok(find(res, 'name', /inspect:ghost/).length, '물건');
});

test('지도에 없는 물건을 inspect 하는 사건 = 걸릴 수 없음', () => {
  const t = H.rawTables();
  for (const m of t.maps) m.objects = (m.objects || []).filter((o) => o.id !== 'crate_food');
  t.events[0].when = 'inspect:crate_food';
  const res = R.analyze(t);
  assert.ok(find(res, 'unreachable', /crate_food/).length);
});

test('그림 목록에 없는 image 는 알림, 사건 id 그림이 있으면 통과', () => {
  const t = H.rawTables();
  t.events[0].image = 'no_such_pic';
  t.events[1].image = 'other_pic';
  const res = R.analyze(t, { manifest: ['cg/' + t.events[1].id] });
  assert.ok(find(res, 'image', /no_such_pic/).length);
  assert.ok(!find(res, 'image', /other_pic/).length);
});

test('코드 글에 이름이 나오면 쓰인 수치·깃발로 본다', () => {
  const t = H.rawTables();
  const plain = R.analyze(t);
  assert.ok(find(plain, 'unused', /"treat_meds"/).length);
  const withCode = R.analyze(t, { code: "if (db.numbers.treat_meds) s.flags['notebook']" });
  assert.ok(!find(withCode, 'unused', /"treat_meds"/).length);
  assert.strictEqual(withCode.flags.find((x) => x.name === 'notebook').status, 'ok');
});

test('실제 표(data/): 참조 오류 0', () => {
  const fs = require('fs'), path = require('path');
  const T = require('../engine/tables.js');
  const dir = path.join(__dirname, '..', 'data');
  const raw = {};
  for (const [k, f] of Object.entries(T.FILES)) { let p = path.join(dir, f); if (!fs.existsSync(p) && T.ALT_FILES[k]) p = path.join(dir, T.ALT_FILES[k]); raw[k] = JSON.parse(fs.readFileSync(p, 'utf8')); }
  const res = R.analyze(raw);
  assert.deepStrictEqual(res.issues.filter((x) => x.level === 'error'), []);
});
