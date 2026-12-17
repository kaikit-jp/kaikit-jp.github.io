(function () {
  'use strict';
  const EPS = 1e-7;
  const presets = {
    sofa2: { dims: [160, 85, 80], upright: false },
    sofa3: { dims: [200, 90, 85], upright: false },
    fridge: { dims: [65, 70, 180], upright: true },
    drum: { dims: [64, 72, 106], upright: true },
    washer: { dims: [60, 60, 100], upright: true },
    frame: { dims: [200, 15, 3], upright: false },
    mattress: { dims: [97, 195, 20], upright: false }
  };
  const types = {
    door: { name: 'ドア・出入り口', fields: ['幅', '高さ'], defaults: [80, 200] },
    corner: { name: '廊下の曲がり角（L字）', fields: ['手前の廊下幅', '曲がった先の廊下幅', '天井の高さ'], defaults: [100, 100, 240] },
    straight: { name: '階段（まっすぐ）', fields: ['階段の幅', '段の先から天井までの高さ'], defaults: [90, 210] },
    stairs: { name: '階段（折り返し・曲がり）', fields: ['階段の幅', '踊り場（階段の途中の平らな所）の奥行き', '段の先から天井までの高さ'], defaults: [100, 100, 210] },
    elevator: { name: 'エレベーター', fields: ['扉の幅', '扉の高さ', 'エレベーターの中の幅', 'エレベーターの中の奥行き', 'エレベーターの中の高さ'], defaults: [80, 200, 140, 120, 220] }
  };
  function orientations(dims, upright) {
    const axes = dims.map((v, i) => ({ v, name: ['幅', '奥行き', '高さ'][i], i })).sort((a, b) => a.v - b.v);
    const result = [];
    axes.forEach(h => axes.filter(x => x !== h).forEach(w => {
      if (upright && h.i !== 2) return;
      const l = axes.find(x => x !== h && x !== w);
      result.push({ L: l.v, w: w.v, h: h.v, text: `${h.i === 2 ? '立てて' : h.i === 0 ? '横に倒して、幅を縦にし' : '横に倒して、奥行きを縦にし'}、${l.name}の側から入れる` });
    }));
    return result;
  }
  function maxLength(A, B, w) {
    if (A <= 0 || B <= 0 || w > Math.min(A, B) + EPS) return -Infinity;
    let best = Infinity;
    for (let i = 1; i < 900; i++) {
      const t = i * Math.PI / 1800, s = Math.sin(t), c = Math.cos(t);
      best = Math.min(best, A / s + B / c - w / (s * c));
    }
    // 幅と品目が接する場合は、開区間の端での極限も含める。
    if (Math.abs(A - w) < EPS) best = Math.min(best, B);
    if (Math.abs(B - w) < EPS) best = Math.min(best, A);
    return best;
  }
  function opening(os, W, H) {
    const o = os.find(o => o.w <= W + EPS && o.h <= H + EPS);
    return o ? { ok: true, text: o.text } : { ok: false };
  }
  function evaluate(dims, upright, point, margin, extra = 0) {
    const os = orientations(dims, upright), v = point.values;
    const width = x => x - margin + extra;
    if (point.type === 'door' || point.type === 'straight') return opening(os, width(v[0]), v[1] + extra);
    if (point.type === 'corner' || point.type === 'stairs') {
      const A = width(v[0]), B = width(point.type === 'stairs' ? Math.min(v[0], v[1]) : v[1]);
      const o = os.find(o => o.h <= v[2] + extra + EPS && o.w <= Math.min(A, B) + EPS && o.L <= maxLength(A, B, o.w) + EPS);
      return o ? { ok: true, text: o.text } : { ok: false };
    }
    const door = opening(os, width(v[0]), v[1] + extra);
    if (!door.ok) return { ok: false, reason: '扉の開口が足りません。' };
    const W = width(v[2]), D = width(v[3]), H = v[4] + extra;
    const o = os.find(o => o.w <= W + EPS && o.L <= D + EPS && o.h <= H + EPS);
    if (o) return { ok: true, text: `扉：${door.text}。エレベーター内：${o.text}` };
    if (!upright) {
      // 奥行き・高さの平面で傾けた箱の投影が両方に収まる場合だけ候補にする。
      for (const candidate of os) {
        if (candidate.w > W + EPS || Math.max(candidate.L, candidate.h) > Math.hypot(D, H) + EPS) continue;
        for (let i = 1; i < 900; i++) {
          const t = i * Math.PI / 1800;
          const depth = candidate.L * Math.cos(t) + candidate.h * Math.sin(t);
          const height = candidate.L * Math.sin(t) + candidate.h * Math.cos(t);
          if (depth <= D + EPS && height <= H + EPS) return { ok: true, possible: true, text: `エレベーターの中で傾ける必要があります。扉：${door.text}` };
        }
      }
    }
    return { ok: false, reason: 'エレベーター内の幅・奥行き・高さが足りません。' };
  }
  function judge(dims, upright, point, margin) {
    const normal = evaluate(dims, upright, point, margin);
    if (normal.ok) return { status: normal.possible ? '△' : '○', text: normal.text };
    const bare = evaluate(dims, upright, point, 0);
    if (bare.ok) return { status: '△', text: `手や壁を守るシートの余裕が足りません。${bare.text}` };
    if (point.type === 'door' || point.type === 'straight') {
      const candidates = orientations(dims, upright).map(o => ({ o, w: Math.max(0, o.w - point.values[0]), h: Math.max(0, o.h - point.values[1]) })).sort((a, b) => Math.max(a.w, a.h) - Math.max(b.w, b.h));
      const best = candidates[0];
      const format = n => (Math.ceil(n * 10 - EPS) / 10).toFixed(1).replace(/\.0$/, '');
      const missing = [best.w > EPS ? `幅があと${format(best.w)}cm` : '', best.h > EPS ? `高さがあと${format(best.h)}cm` : ''].filter(Boolean).join('、');
      return { status: '×', text: `${missing}足りません。${best.o.text}` };
    }
    let lo = 0, hi = Math.max(...dims) + margin;
    for (let i = 0; i < 35; i++) {
      const mid = (lo + hi) / 2;
      if (evaluate(dims, upright, point, 0, mid).ok) hi = mid; else lo = mid;
    }
    const shortage = (Math.ceil(hi * 10 - EPS) / 10).toFixed(1).replace(/\.0$/, '');
    return { status: '×', text: shortageText(dims, upright, point, hi) };
  }

  // 不足の表示だけを作る。通るかどうかの判定はevaluateのまま。
  function shortageText(dims, upright, point, extra) {
    const fields = types[point.type].fields;
    const subsets = Array.from({ length: (1 << fields.length) - 1 }, (_, i) => i + 1)
      .sort((a, b) => a.toString(2).replace(/0/g, '').length - b.toString(2).replace(/0/g, '').length);
    const expanded = (mask, amount) => ({ ...point, values: point.values.map((v, i) => v + ((mask & (1 << i)) ? amount : 0)) });
    const mask = subsets.find(mask => evaluate(dims, upright, expanded(mask, extra + 0.1), 0).ok);
    if (!mask) return '通り道の広さが足りません';
    const names = fields.filter((_, i) => mask & (1 << i));
    if (names.length > 1) return names.join('も') + 'も足りません';
    let lo = 0, hi = extra + 0.1;
    for (let i = 0; i < 35; i++) {
      const mid = (lo + hi) / 2;
      if (evaluate(dims, upright, expanded(mask, mid), 0).ok) hi = mid; else lo = mid;
    }
    return names[0] + 'があと' + (Math.ceil(hi * 10 - EPS) / 10).toFixed(1).replace(/\.0$/, '') + 'cm足りません';
  }

  const api = { orientations, maxLength, evaluate, judge };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  const key = 'kaikit_hannyu';
  const initial = document.body.dataset.preset || 'sofa2';
  const initialPreset = presets[initial];
  let state = { preset: initial, dims: [null, null, null], upright: initialPreset.upright, margin: 10, points: [
    { type: 'door', name: '玄関ドア', values: [null, null] },
    { type: 'corner', name: '廊下の曲がり角', values: [null, null, null] },
    { type: 'door', name: '部屋のドア', values: [null, null] }
  ] };
  // ページごとに保存し、品目ページの初期選択を別のページで上書きしない。
  const storageKey = key + (initial === 'sofa2' ? document.body.dataset.page === 'sofa' ? '_sofa' : '' : '_' + document.body.dataset.page);
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && presets[saved.preset] && Array.isArray(saved.dims) && saved.dims.length === 3 && typeof saved.upright === 'boolean' && Array.isArray(saved.points) && saved.points.length <= 50 && saved.points.every(p => types[p.type] && typeof p.name === 'string' && Array.isArray(p.values) && p.values.length === types[p.type].fields.length)) state = saved;
  } catch (_) { /* 保存できない環境でも計算を続ける。 */ }
  function numberInput(value, label, handler, placeholder) {
    const wrap = document.createElement('label');
    wrap.textContent = label + '（cm）';
    const input = document.createElement('input');
    Object.assign(input, { type: 'number', inputMode: 'decimal', min: '0.1', step: 'any', value, placeholder: '例：' + placeholder });
    input.addEventListener('input', () => { handler(input.value === '' ? null : Number(input.value)); calculate(); });
    wrap.append(input);
    return wrap;
  }
  function renderPoints() {
    $('points').replaceChildren();
    state.points.forEach((point, index) => {
      const box = document.createElement('fieldset'), legend = document.createElement('legend');
      legend.textContent = `${index + 1}. ${point.name}`;
      box.append(legend);
      const row = document.createElement('div'); row.className = 'row';
      types[point.type].fields.forEach((label, i) => row.append(numberInput(point.values[i] ?? '', label, value => { point.values[i] = value; }, types[point.type].defaults[i])));
      box.append(row);
      if (point.type === 'door') { const note = document.createElement('p'); note.className = 'note'; note.textContent = 'ドアを開けて、ドアノブなど一番出っ張った所から反対側の枠まで測ります。'; box.append(note); }
      const result = document.createElement('p'); result.className = 'msg'; result.id = `point-result-${index}`; box.append(result);
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-secondary'; remove.textContent = '削除'; remove.setAttribute('aria-label', `${index + 1}. ${point.name}を削除`);
      remove.onclick = () => { state.points.splice(index, 1); renderPoints(); calculate(); };
      box.append(remove); $('points').append(box);
    });
    $('add').disabled = state.points.length >= 50;
    $('add-note').hidden = !$('add').disabled;
  }
  function renderItem() {
    ['item-width', 'item-depth', 'item-height'].forEach((id, i) => { $(id).value = state.dims[i] ?? ''; });
    $('upright').checked = state.upright;
    $('margin').value = state.margin ?? '';
    document.querySelectorAll('[data-preset]').forEach(button => { if (button.tagName === 'BUTTON') button.setAttribute('aria-pressed', String(button.dataset.preset === state.preset)); });
    $('frame-note').hidden = state.preset !== 'frame';
  }
  const positive = v => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 100000;
  function calculate() {
    try { localStorage.setItem(storageKey, JSON.stringify(state)); } catch (_) { /* 保存なしで動作する。 */ }
    const validItem = state.dims.every(positive) && typeof state.margin === 'number' && Number.isFinite(state.margin) && state.margin >= 0 && state.margin <= 100000;
    let bad = !validItem || !state.points.length;
    const counts = { '○': 0, '△': 0, '×': 0 };
    $('route-orientations').replaceChildren();
    state.points.forEach((point, i) => {
      const valid = validItem && point.values.every(positive);
      const result = valid ? judge(state.dims, state.upright, point, state.margin) : null;
      const el = $(`point-result-${i}`);
      el.textContent = result ? result.status + ' ' + (result.status === '○' ? '通ります' : result.status === '△' ? (result.text.startsWith('手や') ? '手や壁を守るシートの余裕が足りません' : 'エレベーターの中で傾ける必要があります') : result.text.split('。')[0]) : '';
      if (result && result.status !== '×') {
        const li = document.createElement('li');
        li.textContent = point.name + '：' + result.text;
        $('route-orientations').append(li);
      }
      if (result) counts[result.status]++; else bad = true;
    });
    $('conclusion').textContent = bad ? '寸法と通り道を入れると、通るかどうかがここに出ます' : counts['×'] ? '× 通らない箇所があります' : counts['△'] ? '△ ぎりぎり・確認が必要です' : '○ 全ての通り道を通ります';
    $('conclusion').classList.toggle('empty', bad);
    $('orientation-panel').hidden = !$('route-orientations').children.length;
    ['○', '△', '×'].forEach((symbol, i) => { $(`count-${i}`).textContent = counts[symbol] + 'か所'; });
  }
  document.querySelectorAll('button[data-preset]').forEach(button => {
    button.onclick = () => {
      state.preset = button.dataset.preset;
      const preset = presets[state.preset];
      state.dims = preset.dims ? [...preset.dims] : [null, null, null];
      state.upright = preset.upright; renderItem(); calculate();
      $('preset-message').textContent = button.textContent + ' cmを入力しました。実物の寸法に直してください。';
    };
  });
  ['item-width', 'item-depth', 'item-height'].forEach((id, i) => $(id).addEventListener('input', () => { state.dims[i] = $(id).value === '' ? null : Number($(id).value); calculate(); }));
  $('margin').oninput = () => { state.margin = $('margin').value === '' ? null : Number($('margin').value); calculate(); };
  $('upright').onchange = () => { state.upright = $('upright').checked; calculate(); };
  $('add').onclick = () => {
    if (state.points.length >= 50) return;
    const type = $('point-type').value;
    state.points.push({ type, name: types[type].name, values: types[type].defaults.map(() => null) });
    renderPoints(); calculate();
    $('points').lastElementChild.querySelector('input').focus();
  };
  renderItem(); renderPoints(); calculate();
}());
