// テスト曲（16小節・100BPM・ハ長調）：Aメロ8小節＋サビ8小節
// ドラム・ベース・ギター・リード・ボーカル（ハミング）をその場で合成し、ステレオ [L, R] で返す
// 音の尻は曲の頭へ回り込ませて書くので、ループ再生してもつなぎ目で途切れない
function renderDemo(sr) {
  sr = sr || 44100;
  const TAU = 2 * Math.PI, beat = 0.6, len = Math.round(sr * beat * 64);
  const L = new Float32Array(len), R = new Float32Array(len), y = new Float64Array(sr * 3);
  let seed = 22222;
  const rnd = () => { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed / 2147483648; };
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const human = () => rnd() * 0.004; // 人の手のずれ（±4ms）

  // 波形 w[0..m) を t0 秒の位置に足す。すべての音の頭と尻を短くフェードしてプチ音を防ぐ
  const mix = (w, t0, m, gain, pan, att, rel) => {
    const gl = gain * Math.min(1, 1 - pan), gr = gain * Math.min(1, 1 + pan), na = att * sr, nr = rel * sr;
    let j = ((Math.round(t0 * sr) % len) + len) % len;
    for (let i = 0; i < m; i++) {
      let v = w[i];
      if (i < na) v *= i / na;
      if (m - i < nr) v *= (m - i) / nr;
      L[j] += v * gl; R[j] += v * gr;
      if (++j === len) j = 0;
    }
  };

  // 1周期ぶんの波形表。a: 各倍音の強さ（基音から）。同じ音の表は使い回す
  const N = 2048, SIN = new Float32Array(N), TABLES = {};
  for (let i = 0; i < N; i++) SIN[i] = Math.sin(TAU * i / N);
  const table = (key, f, a) => {
    if (TABLES[key]) return TABLES[key];
    const T = new Float32Array(N + 1);
    for (let k = 1; k <= a.length && k * f < 0.45 * sr; k++) if (a[k - 1]) for (let i = 0; i < N; i++) T[i] += a[k - 1] * SIN[(k * i) & (N - 1)];
    T[N] = T[0];
    return (TABLES[key] = T);
  };
  // 波形表を読んで音を y に書き、長さを返す（消えたらそこで止める）
  // T1: 長く残る成分、T2: 立ち上がりだけの明るい成分、d1/d2: それぞれが減る速さ（1/秒）、vib: ビブラートの深さ
  const tone = (m, f, T1, d1, T2, d2, vib) => {
    const inc = f * N / sr, g1 = Math.exp(-d1 / sr), g2 = Math.exp(-d2 / sr), lw = TAU * 4.5 / sr, lcw = Math.cos(lw), lsw = Math.sin(lw);
    let ph = 0, e1 = 1, e2 = 1, lc = 1, ls = 0;
    for (let i = 0; i < m; i++) {
      const k = ph | 0, fr = ph - k;
      y[i] = (T1[k] + (T1[k + 1] - T1[k]) * fr) * e1 + (T2[k] + (T2[k + 1] - T2[k]) * fr) * e2;
      e1 *= g1; e2 *= g2;
      // 位相は毎サンプル足していくので、ビブラートの揺れ幅は時間がたっても一定
      if (vib) { const l2 = ls * lcw + lc * lsw; lc = lc * lcw - ls * lsw; ls = l2; ph += inc * (1 + vib * Math.min(1, Math.max(0, (i / sr - 0.3) / 0.5)) * ls); }
      else ph += inc;
      if (ph >= N) ph -= N;
      if (e1 < 1e-4) { m = i + 1; break; }
    }
    return m;
  };

  // 減衰する雑音を y に書く（hp: 低い音を削る周波数、lp: 高い音を削る周波数）
  const noise = (m, hp, tau, lp) => {
    const a = 1 / (1 + TAU * hp / sr), b = 1 - Math.exp(-TAU * lp / sr), dk = Math.exp(-1 / (tau * sr));
    let x0 = 0, h1 = 0, h1p = 0, h2 = 0, o = 0, env = 1;
    for (let i = 0; i < m; i++) {
      const x = rnd(); h1 = a * (h1 + x - x0); x0 = x; h2 = a * (h2 + h1 - h1p); h1p = h1;
      o += b * (h2 - o); y[i] = o * env; env *= dk;
    }
  };

  // ---- 楽器 ----
  // キックとスネアは3種類ずつ先に作って使い回す
  const KICK = [], SNARE = [];
  for (let n = 0; n < 3; n++) {
    let m = Math.round(0.45 * sr), w = new Float32Array(m), ph = 0, lp = 0;
    for (let i = 0; i < m; i++) {
      const t = i / sr; ph += TAU * (46 + 90 * Math.exp(-t / 0.03)) / sr; lp += 0.3 * (rnd() - lp);
      w[i] = Math.sin(ph) * Math.exp(-t / 0.22) + 0.4 * lp * Math.exp(-t / 0.004);
    }
    KICK.push(w);
    m = Math.round(0.3 * sr); noise(m, 1200, 0.1, 8000); w = new Float32Array(m);
    for (let i = 0; i < m; i++) { const t = i / sr; w[i] = 1.3 * y[i] + (0.5 * Math.sin(TAU * 185 * t) + 0.2 * Math.sin(TAU * 330 * t)) * Math.exp(-t / 0.05); }
    SNARE.push(w);
  }
  let hit = 0;
  const kick = (t0, v) => { const w = KICK[hit++ % 3]; mix(w, t0, w.length, 0.9 * v, 0, 0.001, 0.03); };
  const snare = (t0, v) => { const w = SNARE[hit++ % 3]; mix(w, t0, w.length, 0.5 * v, 0, 0.001, 0.03); };
  const hat = (t0, v, open) => { const m = Math.round((open ? 0.35 : 0.08) * sr); noise(m, 7000, open ? 0.12 : 0.022, 16000); mix(y, t0, m, 0.45 * v, 0, 0.001, 0.01); };
  const crash = (t0, v) => { const m = Math.round(2.2 * sr); noise(m, 4500, 0.7, 14000); mix(y, t0, m, 0.35 * v, 0, 0.002, 0.2); };
  // 倍音を「長く残る成分」と「立ち上がりだけの明るい成分」に分ける（soft: 何倍音目から明るい側に回すか）
  const split = (key, f, a, soft) => [table(key + 'b', f, a.map((x, k) => x / (1 + ((k + 1) / soft) ** 2))), table(key + 'h', f, a.map((x, k) => x - x / (1 + ((k + 1) / soft) ** 2)))];
  // ベース：基音が太く、上の倍音は弱い。はじく立ち上がりは付けない
  const bass = (t0, n, dur) => {
    const [b, h] = split('B' + n, hz(n), [1, 0.45, 0.2, 0.1, 0.05], 3);
    const m = tone(Math.round(dur * sr), hz(n), b, 1.2, h, 6, 0); mix(y, t0, m, 0.32, 0, 0.008, 0.03);
  };
  // ギター：ミュートぎみのクリーン。高い倍音ほど弱く、早く消える（ローパス相当）
  const guitar = (t0, n, dur, v, mute) => {
    const f = hz(n), a = [];
    for (let k = 1; k <= 8; k++) a.push(Math.sin(Math.PI * k * 0.13) / k / (1 + (k * f / 2200) ** 2));
    const [b, h] = split('G' + n, f, a, 2.5);
    const m = tone(Math.round(dur * sr), f, b, mute + 2, h, mute + 25, 0); mix(y, t0, m, 0.75 * v, -0.4, 0.005, 0.02);
  };
  // リード：柔らかいエレピ風。倍音少なめ
  const lead = (t0, n, dur) => {
    const [b, h] = split('L' + n, hz(n), [1, 0.35, 0.12, 0.06, 0.03], 2);
    const m = tone(Math.round(dur * sr), hz(n), b, 1.2, h, 5, 0); mix(y, t0, m, 0.32, 0.4, 0.01, 0.06);
  };
  // ボーカル：フォルマントで「うー」「あー」のハミング。遅く浅いビブラート（±10セント）
  const VOWEL = {
    u: [[330, 1, 90], [1300, 0.25, 140], [2400, 0.12, 220], [3300, 0.06, 300]],
    a: [[800, 1, 120], [1200, 0.5, 140], [2700, 0.25, 220], [3400, 0.12, 300]],
  };
  const SILENT = new Float32Array(N + 1);
  const vocal = (t0, n, dur, vw) => {
    const f = hz(n), a = [];
    for (let k = 1; k * f < 4500; k++) {
      let w = 0.01; for (const [F, A, B] of VOWEL[vw]) w += A / (1 + ((k * f - F) / B) ** 2);
      a.push(w / k);
    }
    const nrm = Math.hypot(...a);
    const m = tone(Math.round(dur * sr), f, table('V' + vw + n, f, a.map(x => x / nrm)), 0.4, SILENT, 0, 0.006); mix(y, t0, m, 0.32, 0, 0.05, 0.08);
  };

  // ---- 譜面 ----
  const CH = ['C', 'G', 'Am', 'Em', 'F', 'C', 'F', 'G', 'F', 'G', 'Em', 'Am', 'Dm', 'G', 'C', 'G'];
  const ROOT = { C: 36, G: 31, Am: 33, Em: 40, F: 41, Dm: 38 };
  const VOICE = { C: [48, 52, 55, 60, 64], G: [43, 47, 50, 55, 59], Am: [45, 52, 57, 60, 64], Em: [40, 47, 52, 55, 59], F: [41, 48, 53, 57, 60], Dm: [50, 53, 57, 62, 65] };
  const ARP = [0, 2, 3, 4, 3, 2, 1, 2];
  const STRUM = [[0, 1, 1], [1.5, 0, 0.55], [2, 1, 0.8], [3, 1, 0.65], [3.5, 0, 0.5]]; // [拍, 1=ダウン, 強さ]
  const MELODY = [ // [拍, 音, 長さ]
    [0, 64, 1.5], [1.5, 64, 0.5], [2, 67, 1], [3, 64, 1], [4, 62, 2], [6, 59, 1], [7, 62, 1],
    [8, 60, 1.5], [9.5, 60, 0.5], [10, 64, 1], [11, 67, 1], [12, 67, 2], [14, 64, 2],
    [16, 65, 1.5], [17.5, 64, 0.5], [18, 62, 1], [19, 60, 1], [20, 64, 2], [22, 60, 2],
    [24, 60, 1], [25, 62, 1], [26, 65, 1], [27, 64, 1], [28, 62, 3],
    [32, 69, 1.5], [33.5, 67, 0.5], [34, 65, 1], [35, 69, 1], [36, 71, 1.5], [37.5, 69, 0.5], [38, 67, 2],
    [40, 64, 1], [41, 67, 1], [42, 71, 1.5], [43.5, 69, 0.5], [44, 72, 2], [46, 69, 2],
    [48, 69, 1.5], [49.5, 67, 0.5], [50, 65, 1], [51, 69, 1], [52, 71, 1.5], [53.5, 69, 0.5], [54, 67, 2],
    [56, 67, 1], [57, 64, 1], [58, 72, 2], [60, 71, 2], [62, 67, 1.5],
  ];
  const FILLS = [[14, 76, 0.5], [14.5, 79, 0.5], [15, 83, 1], [22.5, 72, 0.5], [23, 76, 0.5], [23.5, 79, 0.5], [30, 79, 0.5], [30.5, 77, 0.5], [31, 74, 0.5], [31.5, 71, 0.5]];

  for (let bar = 0; bar < 16; bar++) {
    const b0 = bar * 4 * beat, ch = CH[bar], chorus = bar >= 8, at = x => b0 + x * beat;
    const vel = () => 1 + 0.08 * rnd();
    // ドラム
    for (const k of chorus ? [0, 1.5, 2, 3.5] : bar % 2 ? [0, 2, 2.5] : [0, 2]) kick(at(k) + human(), vel());
    const sn = bar === 15 ? [[1, 1], [3, 0.6], [3.25, 0.7], [3.5, 0.8], [3.75, 0.9]] : bar === 7 ? [[1, 1], [3, 1], [3.5, 0.35]] : [[1, 1], [3, 1]];
    for (const [k, v] of sn) snare(at(k) + human(), v * vel());
    for (let h = 0; h < 8; h++) hat(at(h / 2) + human(), (h % 2 ? 0.55 : 0.85) * vel(), chorus && h === 7);
    if (bar === 0 || bar === 8) crash(b0, bar ? 1 : 0.6);
    // ベース
    const r = ROOT[ch];
    if (chorus) for (let e = 0; e < 8; e++) bass(at(e / 2), e === 7 ? r + 7 : r, beat * 0.45);
    else for (const [k, l] of [[0, 1.4], [1.5, 0.45], [2, 1.4], [3.5, 0.45]]) bass(at(k), r, beat * l);
    // ギター（Aメロはアルペジオ、サビは軽いストローク）
    const vc = VOICE[ch];
    if (!chorus) for (let e = 0; e < 8; e++) guitar(at(e / 2) + human(), vc[ARP[e]], 0.55, 0.9 * vel(), 4);
    else STRUM.forEach(([k, down, v], i) => {
      const next = i + 1 < STRUM.length ? STRUM[i + 1][0] : 4, dur = Math.min(0.6, (next - k) * beat + 0.05);
      const notes = down ? vc : vc.slice(-3).reverse();
      notes.forEach((n, j) => guitar(at(k) + j * 0.012, n, dur - j * 0.012, v * 0.6 * vel(), 7));
    });
  }
  for (const [k, n, l] of MELODY) {
    vocal(k * beat, n, l * beat + 0.04, k < 32 ? 'u' : 'a');
    if (k >= 32) lead(k * beat, n + 12, l * beat);
  }
  for (const [k, n, l] of FILLS) lead(k * beat, n, l * beat + 0.15);

  let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < len; i++) { L[i] *= 0.5 / peak; R[i] *= 0.5 / peak; }
  return [L, R];
}
