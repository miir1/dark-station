// 어두운 역 v4 제작 도구 — 화면 도우미 (DOM 만들기 · 알림 · JSON 칸 · 조건식 칸)
(function (root) {
  'use strict';
  const D4 = root.DS4;

  // h('div.cls#id', {attrs, on:{click}}, ...children)
  function h(sel, attrs, ...kids) {
    const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(sel) || [];
    const el = document.createElement(m[1] || 'div');
    for (const part of (m[2] || '').match(/[.#][\w-]+/g) || []) { if (part[0] === '.') el.classList.add(part.slice(1)); else el.id = part.slice(1); }
    if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = null; }
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'on') for (const [e, fn] of Object.entries(v)) el.addEventListener(e, fn);
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
      else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden' || k === 'selected') el[k] = v;
      else el.setAttribute(k, v === true ? '' : v);
    }
    add(el, kids);
    return el;
  }
  function add(el, kids) { for (const k of kids.flat(Infinity)) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k))); return el; }
  const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };

  let toastT = 0;
  function toast(msg, ms) {
    const t = document.getElementById('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, ms || 2600);
  }
  function debounce(fn, ms) { let t = 0; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const clip = (s, n) => { s = String(s == null ? '' : s).replace(/\s+/g, ' '); return Array.from(s).length > n ? Array.from(s).slice(0, n).join('') + '…' : s; };

  // JSON 칸: 값 → 들여쓴 글. 틀린 JSON 이면 빨간 줄, 맞으면 onChange(값)
  function jsonArea(value, onChange, opts) {
    opts = opts || {};
    const text = value === undefined ? '' : JSON.stringify(value, null, opts.compact ? 0 : 2);
    const msg = h('div.msgs');
    const ta = h('textarea.json', { rows: Math.min(opts.maxRows || 18, Math.max(opts.minRows || 2, text.split('\n').length + 1)), spellcheck: false, value: text });
    ta.addEventListener('input', () => {
      const s = ta.value.trim();
      if (s === '') { msg.textContent = ''; onChange(undefined); return; }
      try { const v = JSON.parse(s); msg.textContent = ''; ta.style.borderColor = ''; onChange(v); }
      catch (e) { msg.innerHTML = ''; msg.append(h('div.err', 'JSON 오류: ' + e.message)); ta.style.borderColor = 'var(--err)'; }
    });
    return h('div', ta, msg);
  }

  // 조건식 칸: 해석 결과 + 이름 칩(참조 검사 condIssues) — kind = event·night·target·line·phase·identity
  function condInput(value, onChange, kind, store) {
    const inp = h('input.cond', { value: value == null ? '' : String(value), spellcheck: false, placeholder: '비우면 늘 참 · 예) day==3 & phase==night & !flag:x' });
    const out = h('div.msgs');
    const show = () => {
      out.innerHTML = '';
      const src = inp.value;
      if (!src.trim()) { out.append(h('div.dim', '늘 참')); return; }
      let tree;
      try { tree = D4.cond.parse(src); } catch (e) { out.append(h('div.err', e.message)); inp.style.borderColor = 'var(--err)'; return; }
      inp.style.borderColor = '';
      const probs = D4.studioRefs.condIssues(store.raw, src, kind, { code: store.code });
      const chips = h('div.chips');
      for (const n of Array.from(new Set(D4.cond.names(tree)))) {
        const isBad = probs.some((p) => p.msg.includes(n));
        chips.append(h('span.chip.' + (isBad ? 'bad' : 'good'), n));
      }
      out.append(chips);
      for (const p of probs) out.append(h('div.' + (p.level === 'error' ? 'err' : 'warn'), p.msg));
    };
    const later = debounce(show, 250);
    inp.addEventListener('input', () => { onChange(inp.value); later(); });
    show();
    return h('div', inp, out);
  }

  // 글자 수 세는 글 칸
  function textArea(value, onChange, opts) {
    opts = opts || {};
    const ta = h(opts.single ? 'input' : 'textarea', { value: value == null ? '' : String(value), rows: opts.rows || 3, placeholder: opts.placeholder || '' });
    const cnt = h('div.counter');
    const upd = () => { const n = Array.from(ta.value).length; cnt.textContent = opts.max ? `${n} / ${opts.max}자` : `${n}자`; cnt.classList.toggle('over', !!opts.max && n > opts.max); };
    ta.addEventListener('input', () => { upd(); onChange(ta.value); });
    upd();
    return h('div', ta, (opts.max || !opts.single) ? cnt : null);
  }

  D4.studio = D4.studio || {};
  D4.studio.ui = { h, add, clear, toast, debounce, isObj, clip, jsonArea, condInput, textArea };
})(typeof globalThis !== 'undefined' ? globalThis : this);
