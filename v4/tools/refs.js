#!/usr/bin/env node
// 어두운 역 v4 — 참조 검사 명령줄판 (제작 도구함 studio 의 '참조' 탭과 같은 분석, v4/studio/refs.js).
//   node tools/refs.js                 요약 + 경고 이상
//   node tools/refs.js --all           알림(info)까지
//   node tools/refs.js --flags         깃발 표(세우는 곳·읽는 곳 수)
//   node tools/refs.js --flag <이름>   그 깃발을 세우는 곳·읽는 곳 전부
//   node tools/refs.js --json          분석 결과 전부를 JSON 으로
//   node tools/refs.js --data <폴더>   다른 표 폴더 (기본 v4/data)
// 오류(error)가 있으면 종료 코드 1, 아니면 0. 경고는 종료 코드에 넣지 않는다 (--strict 면 경고도 1).
'use strict';
const fs = require('fs');
const path = require('path');
const T = require('../engine/tables.js');
const R = require('../studio/refs.js');

const argv = process.argv.slice(2);
const has = (k) => argv.includes(k);
const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
const V4 = path.join(__dirname, '..');
const dir = val('--data') || path.join(V4, 'data');

function readTables(d) {
  const raw = {};
  for (const [k, f] of Object.entries(T.FILES)) {
    let p = path.join(d, f);
    if (!fs.existsSync(p) && T.ALT_FILES[k]) p = path.join(d, T.ALT_FILES[k]);
    raw[k] = JSON.parse(fs.readFileSync(p, 'utf8'));
  }
  return raw;
}
const raw = readTables(dir);
const mf = path.join(V4, 'img', 'manifest.json');
const manifest = fs.existsSync(mf) ? JSON.parse(fs.readFileSync(mf, 'utf8')) : null;
// 엔진·화면 코드 글 — 코드가 이름으로 쓰는 깃발·수치를 '쓰임'으로 본다
const codeFiles = ['engine/engine.js', 'engine/night.js', 'engine/effects.js', 'engine/identity.js', 'engine/ledger.js', 'engine/schema.js', 'game.js', 'ui.js', 'render.js'];
const code = codeFiles.map((f) => path.join(V4, f)).filter((p) => fs.existsSync(p)).map((p) => fs.readFileSync(p, 'utf8')).join('\n');
const res = R.analyze(raw, { manifest, code });
const schemaErrors = T.validate(raw);

if (has('--json')) { process.stdout.write(JSON.stringify(Object.assign({ schemaErrors }, res), null, 2) + '\n'); process.exit(schemaErrors.length || res.issues.some((x) => x.level === 'error') ? 1 : 0); }

const at = (s) => `${s.table}[${s.row}] ${s.id || ''}${s.where ? ' · ' + s.where : ''}`;
const mark = { error: '✖', warn: '▲', info: '·' };

if (val('--flag')) {
  const name = val('--flag');
  const f = res.flags.find((x) => x.name === name);
  if (!f) { console.log(`깃발 "${name}" 을(를) 어디서도 쓰지 않는다`); process.exit(0); }
  console.log(`깃발 ${name}  [${f.status}]${f.family ? '  무리 ' + f.family : ''}${f.code ? '  (코드에서도 씀)' : ''}`);
  console.log(`  세우는 곳 ${f.set.length}`); for (const s of f.set) console.log(`    ${s.on === false ? '끔 ' : '켬 '}${at(s)}`);
  console.log(`  읽는 곳 ${f.read.length}`); for (const s of f.read) console.log(`    ${at(s)}`);
  process.exit(0);
}
if (has('--flags')) {
  const w = Math.max(...res.flags.map((f) => f.name.length), 4);
  for (const f of res.flags) console.log(`${f.name.padEnd(w)}  세움 ${String(f.set.length).padStart(2)}  읽음 ${String(f.read.length).padStart(2)}  ${f.status === 'ok' ? '' : f.status === 'never_set' ? '▲ 아무도 안 세움' : '· 아무도 안 읽음'}`);
  process.exit(0);
}

const st = res.stats;
console.log(`표 ${dir}`);
console.log(`  행: ${Object.entries(st.rows).map(([k, n]) => `${k} ${n}`).join(' · ')}`);
console.log(`  사건 종류: ${Object.entries(st.eventsByKind).map(([k, n]) => `${k} ${n}`).join(' · ')}  ·  글 ${st.chars.toLocaleString()}자`);
console.log(`  깃발 ${st.flags.total}: 이어짐 ${st.flags.ok} · 안 세움 ${st.flags.never_set} · 안 읽음 ${st.flags.never_read}`);
console.log(`  표 검사(schema): ${schemaErrors.length ? '오류 ' + schemaErrors.length : '통과'}`);
for (const e of schemaErrors) console.log(`    ✖ ${e.text}`);
const show = res.issues.filter((x) => has('--all') || x.level !== 'info');
const cnt = (l) => res.issues.filter((x) => x.level === l).length;
console.log(`  참조: 오류 ${cnt('error')} · 경고 ${cnt('warn')} · 알림 ${cnt('info')}${has('--all') ? '' : ' (알림은 --all)'}`);
for (const x of show) console.log(`    ${mark[x.level]} ${at(x)}: ${x.msg}`);
const bad = schemaErrors.length || cnt('error') || (has('--strict') && cnt('warn'));
process.exit(bad ? 1 : 0);
