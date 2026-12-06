// テスト曲3つ。renderDemo(sr) は [L, R] を返す
const DEMOS = [
{ name: "ポップ", render: (() => {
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

return renderDemo;
})() },
{ name: "シティポップ", render: (() => {
// EQテスト曲 候補B：シティポップ寄り（104BPM・16小節＝Aメロ8＋サビ8、ループでつながる）
// renderDemo(sr) → [L, R]（Float32Array、ピーク0.5）
function renderDemo(sr) {
  sr = sr || 44100;
  const TAU = 2 * Math.PI, beat = 60 / 104, step = beat / 4;
  const len = Math.round(64 * beat * sr), N = len + 3 * sr; // 余白3秒は最後に頭へ折り返す（ループの継ぎ目を消す）
  const L = new Float32Array(N), R = new Float32Array(N), S = new Float32Array(N); // S＝リバーブへ送る量
  const SCR = new Float32Array(2 * sr), CACHE = {};
  // 同じ音（和音・打ち方が同じもの）は1回だけ合成して使い回す
  const cached = (key, dur, draw) => CACHE[key] || (CACHE[key] = (y => (draw(y), y))(new Float32Array(Math.round(dur * sr))));
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  const panL = p => Math.cos((p + 1) * Math.PI / 4), panR = p => Math.sin((p + 1) * Math.PI / 4);

  // 1周期の波形表（倍音の強さの配列から作る）
  const TS = 2048;
  const table = amp => {
    const t = new Float32Array(TS + 1);
    amp.forEach((g, k) => { if (g) for (let i = 0; i <= TS; i++) t[i] += g * Math.sin(TAU * (k + 1) * i / TS); });
    return t;
  };

  // 音程のある音：表Aの音色から表Bへxf秒で移り、tau秒で減衰。立ち上がりatt秒、離したあとrel秒でフェード
  // ビブラートは位相を足し合わせて作る（振れ幅vibは一定、時間で大きくならない）
  const tone = (t, gate, f, o) => {
    const a = Math.round(t * sr), m = Math.round(gate * sr), rl = Math.round((o.rel || 0.01) * sr);
    const n = Math.min(N - a, m + rl), A = o.A, B = o.B || o.A, at = (o.att || 0.004) * sr;
    const kd = o.tau ? Math.exp(-1 / (o.tau * sr)) : 1, kx = Math.exp(-1 / ((o.xf || 1) * sr));
    const p = o.pan || 0, gl = o.amp * panL(p), gr = o.amp * panR(p), gs = o.amp * (o.send || 0);
    const inc = f * TS / sr, vd = o.vib || 0, vw = TAU * 4.5 / sr;
    const l = o.to || L, r = o.to ? SCR : R, snd = o.to ? SCR : S; // o.to があればそこへ（使い回す音の下書き）
    const vc = Math.cos(vw), vs = Math.sin(vw);
    let ph = 0, env = 1, w = 1, qs = 0, qc = 1; // qs＝ビブラートのsin（回転で求める）
    for (let i = 0; i < n; i++) {
      const j = ph | 0, fr = ph - j;
      const sa = A[j] + fr * (A[j + 1] - A[j]), sb = B[j] + fr * (B[j + 1] - B[j]);
      let g = i < at ? env * i / at : env;
      if (i >= m) g *= 1 - (i - m) / rl;
      const v = g * (sb + w * (sa - sb));
      l[a + i] += v * gl; r[a + i] += v * gr; snd[a + i] += v * gs;
      env *= kd; w *= kx;
      if (vd) { const t2 = qs * vc + qc * vs; qc = qc * vc - qs * vs; qs = t2; ph += inc * (1 + vd * qs); } else ph += inc;
      if (ph >= TS) ph -= TS;
    }
  };

  // 打楽器（中央）：1打ぶんを先に作り、強さを変えて貼る（ドラムマシンと同じ）。立ち上がり2ms・終わり4msのフェード
  const rec = (dur, fn) => {
    const m = Math.round(dur * sr), y = new Float32Array(m), at = 0.002 * sr, r = 0.004 * sr;
    for (let i = 0; i < m; i++) y[i] = fn(i / sr) * Math.min(1, i / at, (m - i) / r);
    return y;
  };
  const put = (t, y, amp, send, pan = 0) => {
    const a = Math.round(t * sr), cl = amp * panL(pan), cr = amp * panR(pan), cs = amp * send;
    for (let i = 0; i < y.length; i++) { const v = y[i]; L[a + i] += cl * v; R[a + i] += cr * v; S[a + i] += cs * v; }
  };
  const hiss = () => { let p1 = 0, p2 = 0; return () => { const n = rnd(), d1 = n - p1, d2 = d1 - p2; p1 = n; p2 = d1; return d2; }; }; // 高い音だけのノイズ
  const KICK = rec(0.4, s => Math.sin(TAU * (48 * s + 90 * 0.03 * (1 - Math.exp(-s / 0.03)))) * Math.exp(-s / 0.2));
  let p = 0, lp = 0;
  const SNARE = rec(0.25, s => {
    const n = rnd(), d = n - p; p = n; lp += 0.8 * (d - lp);
    return 0.4 * lp * Math.exp(-s / 0.09) + 0.45 * (Math.sin(TAU * 185 * s) + 0.5 * Math.sin(TAU * 330 * s)) * Math.exp(-s / 0.045);
  });
  const HATS = [0, 1, 2, 3].map(() => { const h = hiss(); return rec(0.06, s => 0.26 * h() * Math.exp(-s / 0.016)); });
  const OHAT = (h => rec(0.35, s => 0.2 * h() * Math.exp(-s / 0.1)))(hiss());
  const CRASH = (h => rec(1.8, s => 0.06 * h() * Math.exp(-s / 0.5)))(hiss());
  // シェイカー：ふわっと立ち上がる「シャッ」（4.5kHzあたりを中心に広く）
  const fq = 2 * Math.sin(Math.PI * 4500 / sr);
  const SHAKER = [0, 1].map(() => { let lo = 0, bd = 0; return rec(0.1, s => { const hi = rnd() - lo - bd; bd += fq * hi; lo += fq * bd; return 0.35 * bd * Math.min(1, s / 0.008) * Math.exp(-s / 0.03); }); });
  let hn = 0;
  const kick = (t, v) => put(t, KICK, v, 0), snare = (t, v) => put(t, SNARE, v, 0.2);
  const hat = (t, v, open) => put(t, open ? OHAT : HATS[hn++ % 4], v, 0.05), crash = t => put(t, CRASH, 1, 0.2);
  const shaker = (t, v, k) => put(t, SHAKER[k], v, 0.1);

  // 音色（倍音を少なめにして、はじく音の金属っぽさを出さない）
  const BASS = table([1, 0.55, 0.3, 0.16, 0.08, 0.04]), BASS_D = table([1, 0.22, 0.05]);
  const GTR = table([1, 0.6, 0.5, 0.4, 0.32, 0.25, 0.18, 0.12, 0.08, 0.05]), GTR_D = table([1, 0.3, 0.1]);
  const EP = table([1, 0.35, 0.12, 0.05]), EP_D = table([1, 0.08]);
  const LEAD = table([1, 0.45, 0.3, 0.18, 0.1, 0.06, 0.03]), LEAD_D = table([1, 0.3, 0.1]);

  // ボーカル（ハミング）：声帯の音の倍音に、母音のフォルマントの山をかけた波形表
  const VOWEL = {
    a: [[800, 80, 1], [1150, 90, 0.5], [2900, 140, 0.32], [3700, 160, 0.2]],
    u: [[350, 60, 1], [600, 60, 0.4], [2500, 120, 0.12], [3400, 140, 0.08]],
  };
  const voxCache = {};
  const voxTable = (m, v) => voxCache[m + v] || (voxCache[m + v] = (() => {
    const f = hz(m), amp = [];
    for (let k = 1; k * f < 7000; k++) {
      let g = 0.02;
      for (const [F, bw, a] of VOWEL[v]) g += a / (1 + ((k * f - F) / bw) ** 2);
      amp.push(g / k ** 0.6);
    }
    const t = table(amp);
    let rms = 0; for (let i = 0; i < TS; i++) rms += t[i] * t[i];
    rms = Math.sqrt(rms / TS); for (let i = 0; i <= TS; i++) t[i] /= rms * 1.41;
    return t;
  })());

  // コード：[ベースの根音, エレピの和音, ギターの和音]
  const C = {
    F: [41, [57, 60, 64, 67], [64, 69, 72]], Em: [40, [55, 59, 62, 64], [62, 67, 71]],
    Dm: [38, [53, 57, 60, 64], [60, 65, 69]], C: [36, [52, 55, 59, 62], [64, 67, 71]],
    A7: [45, [55, 61, 64, 69], [64, 67, 73]], G7s: [43, [53, 57, 60, 62], [65, 67, 72]],
    G7: [43, [53, 57, 59, 64], [65, 71, 74]], E7: [40, [56, 59, 62, 66], [64, 68, 74]],
    Am: [45, [55, 59, 60, 64], [64, 67, 72]], Gm: [43, [58, 62, 65, 69], [65, 70, 74]],
    C7: [36, [58, 62, 64, 67], [64, 70, 72]], D7: [38, [54, 57, 60, 64], [66, 72, 74]],
  };
  const BARS = ['F', 'Em', 'Dm', 'C', 'F', 'Em A7', 'Dm', 'G7s G7',
    'F', 'E7', 'Am', 'Gm C7', 'F', 'E7', 'Am D7', 'Dm G7'].map(s => s.split(' '));
  const GTR_PAT = ['..x.x.m...x.x.m.', '.mx.xmx..mx.xmxm']; // x＝カッティング、m＝ミュート（Aメロ／サビ）

  BARS.forEach((chs, bar) => {
    const t0 = bar * 4 * beat, chorus = bar >= 8, at = s => t0 + s * step;
    const chord = s => C[chs[chs.length > 1 && s >= 8 ? 1 : 0]];

    // ドラム
    const kicks = chorus ? [0, 3, 8, 10] : [0, 7, 10], fill = bar % 8 === 7;
    if (bar === 8) crash(t0);
    for (let s = 0; s < 16; s++) {
      if (kicks.includes(s)) kick(at(s), s % 8 ? 0.7 : 0.85);
      if (s === 4 || s === 12) snare(at(s), 1);
      else if (fill && s >= 13) snare(at(s), 0.25 + 0.15 * (s - 13));
      else if (chorus && (s === 9 || s === 15)) snare(at(s), 0.12);
      const open = chorus && s === 14;
      hat(at(s), open ? 0.5 : [0.9, 0.35, 0.6, 0.35][s % 4], open);
      if (s % 2 || chorus) shaker(at(s) + 0.004, s % 2 ? 0.8 : 0.5, s % 2);
    }

    // ベース（指弾きの丸い音、16分のシンコペーション）
    const halves = chs.length > 1;
    const pat = halves ? [[0, 2.5, 0], [3, 0.7, 0], [6, 1.5, 12], [8, 2.5, 0], [11, 0.7, 0], [14, 1.5, 12]]
      : [[0, 2.5, 0], [3, 0.7, 0], [6, 1.5, 12], [8, 1.8, 0], [10, 0.7, 7], [11, 2, 12], [14, 1.5, 'ap']];
    const nextRoot = C[BARS[(bar + 1) % 16][0]][0];
    for (const [s, l, iv] of pat) {
      const r = chord(s)[0];
      const m = iv === 'ap' ? (Math.abs(nextRoot - r) > 1 ? nextRoot - 1 : r + 12) : r + iv;
      tone(at(s), l * step * 0.9, hz(m), { A: BASS, B: BASS_D, xf: 0.15, tau: 0.5, att: 0.008, rel: 0.02, amp: l < 1 ? 0.25 : 0.42 });
    }

    // エレピ（1小節に2回、6/16拍ずつ。和音ごとに1回だけ合成して使い回す）
    (halves ? [0, 8] : [0, 6]).forEach(s => {
      const name = chs[chs.length > 1 && s >= 8 ? 1 : 0];
      put(at(s), cached('ep' + name, 6 * step + 0.1, y => C[name][1].forEach((m, j) =>
        tone(j * 0.004, 6 * step, hz(m), { to: y, A: EP, B: EP_D, xf: 0.25, tau: 1.0, att: 0.004, rel: 0.06, amp: 1 }))), 0.07, 0.25, 0.15);
    });

    // ギター（クリーンなカッティング、左寄り。偶数の16分はダウン、奇数はアップ）
    const gp = GTR_PAT[chorus ? 1 : 0];
    for (let s = 0; s < 16; s++) {
      if (gp[s] === '.') continue;
      const name = chs[chs.length > 1 && s >= 8 ? 1 : 0], stab = gp[s] === 'x', up = s % 2;
      const y = cached('gt' + name + stab + up, 0.2, y => {
        const notes = C[name][2], order = up ? notes.slice().reverse() : notes;
        order.forEach((m, j) => tone(j * 0.005, stab ? step * 0.9 : 0.03, hz(m),
          { to: y, A: GTR, B: GTR_D, xf: 0.08, tau: stab ? 0.12 : 0.02, att: 0.003, rel: 0.012, amp: 1 }));
      });
      put(at(s), y, stab ? 0.14 : 0.05, 0.15, -0.35);
    }
  });

  // ボーカル（ハミング：Aメロ「うー」、サビ「あー」）[拍, 音, 長さ]
  const VOX = [
    [1, 69, 0.5], [1.5, 67, 0.5], [2, 69, 1.5], [3.5, 72, 0.5],
    [4, 71, 1.5], [5.5, 69, 0.5], [6, 67, 1.5],
    [9, 65, 0.5], [9.5, 67, 0.5], [10, 69, 1], [11, 72, 1],
    [12, 71, 2.5], [14.5, 67, 1],
    [17, 69, 0.5], [17.5, 67, 0.5], [18, 69, 1], [19, 72, 0.5], [19.5, 74, 0.5],
    [20, 76, 1.5], [21.5, 74, 0.5], [22, 73, 1.5],
    [24, 74, 2], [26, 72, 0.5], [26.5, 69, 1],
    [28, 67, 1], [29, 69, 0.5], [30, 71, 1], [31.5, 72, 0.5],
    [32, 76, 1.5], [33.5, 74, 0.5], [34, 72, 1], [35, 69, 1],
    [36, 71, 1.5], [37.5, 68, 0.5], [38, 71, 1], [39, 74, 1],
    [40, 72, 2], [42, 76, 0.5], [42.5, 74, 0.5], [43, 72, 1],
    [44, 70, 1], [45, 69, 1], [46, 67, 1], [47, 64, 0.5], [47.5, 72, 0.5],
    [48, 76, 1.5], [49.5, 77, 0.5], [50, 76, 1], [51, 72, 1],
    [52, 71, 1], [53, 74, 1], [54, 76, 1.5], [55.5, 74, 0.5],
    [56, 72, 1.5], [57.5, 71, 0.5], [58, 72, 1], [59, 69, 1],
    [60, 69, 1.5], [61.5, 67, 0.5], [62, 71, 1.5],
  ];
  for (const [b, m, l] of VOX) {
    tone(b * beat, l * beat, hz(m), { A: voxTable(m, b < 31.5 ? 'u' : 'a'), att: 0.025, rel: 0.05, amp: 0.17, vib: 0.006, send: 0.3 });
  }

  // メロディー（やわらかいリード、右寄り。歌の合間に短く答える。歌と同じ音は重ねない）
  const LEAD_NOTES = [
    [0, 76, 0.75], [7.5, 76, 0.5], [8, 79, 0.5], [8.5, 77, 1],
    [15.5, 76, 0.5], [16, 77, 0.5], [16.5, 79, 0.5],
    [30.5, 77, 0.25], [30.75, 79, 0.25], [31, 81, 0.5],
    [33, 79, 0.5], [40.5, 79, 0.5], [41, 76, 0.5], [41.5, 79, 0.5],
    [46.5, 82, 0.5], [49, 81, 0.5], [57, 79, 0.5],
    [61, 77, 0.5], [63, 79, 0.5], [63.5, 77, 0.5],
  ];
  for (const [b, m, l] of LEAD_NOTES) {
    tone(b * beat, l * beat * 0.9, hz(m), { A: LEAD, B: LEAD_D, xf: 0.3, tau: 1.5, att: 0.012, rel: 0.04, amp: 0.09, pan: 0.35, send: 0.35 });
  }

  // 小さなリバーブ（くし形4本は左右共通、オールパス2本で左右を少し変える）
  const y = new Float32Array(N);
  for (const d of [1116, 1188, 1277, 1356]) {
    const buf = new Float32Array(d); let k = 0, lp = 0;
    for (let i = 0; i < N; i++) {
      const o = buf[k]; lp = o + 0.3 * (lp - o); buf[k] = S[i] + 0.78 * lp;
      y[i] += o; if (++k === d) k = 0;
    }
  }
  [[L, 556, 441], [R, 579, 464]].forEach(([out, ...ds]) => {
    const z = y.slice();
    for (const d of ds) {
      const buf = new Float32Array(d); let k = 0;
      for (let i = 0; i < N; i++) { const b = buf[k], v = z[i]; buf[k] = v + 0.5 * b; z[i] = b - 0.5 * v; if (++k === d) k = 0; }
    }
    for (let i = 0; i < N; i++) out[i] += 0.12 * z[i];
  });

  // 余白を頭へ折り返し、ピーク0.5にそろえる
  const outL = L.slice(0, len), outR = R.slice(0, len);
  for (let i = len; i < N; i++) { outL[i - len] += L[i]; outR[i - len] += R[i]; }
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(outL[i]), Math.abs(outR[i]));
  for (let i = 0; i < len; i++) { outL[i] *= 0.5 / peak; outR[i] *= 0.5 / peak; }
  return [outL, outR];
}

return renderDemo;
})() },
{ name: "エレクトロ", render: (() => {
// テスト曲C（エレクトロポップ・120BPM・16小節＝32秒・Am）
// Aメロ8小節（ボーカル前半「うー」後半「あー」＋リードの合いの手）→ サビ8小節（ボーカル「あー」＋リードがオクターブ上で重ねる）
// 戻り値はステレオ [L, R]。音はループの頭へ回り込むので、つなぎ目で途切れない
function renderDemo(sr) {
  sr = sr || 44100;
  const beat = 0.5, len = Math.round(sr * beat) * 64, TAU = 2 * Math.PI;
  const hz = m => 440 * Math.pow(2, (m - 69) / 12);
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 1073741823.5 - 1;
  const drums = new Float32Array(len), bass = new Float32Array(len), gtr = new Float32Array(len), lead = new Float32Array(len), vox = new Float32Array(len);

  // 1音ぶんの配列。始まりと終わりを数msフェードしてプチ音を防ぐ
  const note = (dur, fadeIn, fadeOut) => ({ y: new Float32Array(Math.round(dur * sr)), fi: fadeIn * sr, fo: fadeOut * sr });
  const done = n => { const { y, fi, fo } = n, m = y.length; for (let i = 0; i < m; i++) { let g = 1; if (i < fi) g = i / fi; if (m - i < fo) g = Math.min(g, (m - i) / fo); y[i] *= g; } return y; };
  // 曲に書き込む。終わりをまたいだ分は頭へ回す
  const out = (buf, t0, y, g) => { for (let i = 0, j = Math.round(t0 * sr) % len; i < y.length; i++, j++) { if (j >= len) j -= len; buf[j] += g * y[i]; } };
  const memo = fn => { const c = {}; return (...a) => c[a.join()] || (c[a.join()] = fn(...a)); };
  // 帯域制限したノコギリ波（PolyBLEP）。折り返しのザラつきを抑える
  const saw = (p, dt) => {
    let v = 2 * p - 1;
    if (p < dt) { const x = p / dt; v -= x + x - x * x - 1; } else if (p > 1 - dt) { const x = (p - 1) / dt; v -= x * x + x + x + 1; }
    return v;
  };

  // ---- ドラム（中央） ----
  const KICK = (() => {
    const n = note(0.38, 0.002, 0.02), y = n.y, d1 = Math.exp(-1 / (0.028 * sr)), d2 = Math.exp(-1 / (0.22 * sr)); let ph = 0, e1 = 1, e2 = 1;
    for (let i = 0; i < y.length; i++) { ph += TAU * (48 + 110 * e1) / sr; e1 *= d1; e2 *= d2; y[i] = e2 * Math.sin(ph); }
    return done(n);
  })();
  const CLAP = (() => { // 手拍子＋スネアの胴鳴り
    const n = note(0.3, 0.002, 0.02), y = n.y; let prev = 0, lp = 0;
    for (let i = 0; i < y.length; i++) {
      const s = i / sr, r = rnd(), hp = r - prev; prev = r; lp += 0.6 * (hp - lp);
      const burst = s < 0.03 ? 0.6 + 0.4 * Math.cos(TAU * s / 0.01) : 1;
      y[i] = 0.6 * lp * burst * Math.exp(-s / 0.11) + 0.3 * Math.sin(TAU * 185 * s) * Math.exp(-s / 0.045);
    }
    return done(n);
  })();
  const hat = memo((decay, dur) => { // ノイズの2階差分＝高域だけ残す
    const n = note(dur, 0.002, 0.01), y = n.y; let p1 = 0, p2 = 0;
    for (let i = 0; i < y.length; i++) { const r = rnd(), d1 = r - p1, d2 = d1 - p2; p1 = r; p2 = d1; y[i] = d2 * Math.exp(-i / sr / decay); }
    return done(n);
  });

  // ---- ベース（中央）：ノコギリ波を2段のローパスで丸め、サイン波で下を足す ----
  const bassNote = memo(m => {
    const n = note(beat / 2 - 0.01, 0.003, 0.012), y = n.y, f = hz(m), dt = f / sr, de = Math.exp(-1 / (0.07 * sr)); let p = 0, y1 = 0, y2 = 0, e = 1;
    for (let i = 0; i < y.length; i++) {
      p += dt; if (p >= 1) p -= 1;
      const k = TAU * (300 + 700 * e) / sr; e *= de;
      y1 += k * (saw(p, dt) - y1); y2 += k * (y1 - y2);
      y[i] = 0.6 * y2 + 0.55 * Math.sin(TAU * f * i / sr);
    }
    return done(n);
  });

  // ---- ギター（左）：倍音ごとに減衰するサイン波の重ね。弦をはじく雑音は使わない ----
  const GH = [1, 0.5, 0.4, 0.26, 0.18, 0.11, 0.07, 0.04];
  const gtrNote = memo(m => {
    const n = note(0.6, 0.004, 0.03), y = n.y, f = hz(m);
    GH.forEach((a, k) => { // 減衰するサイン波を漸化式で作る（三角関数を毎回呼ばない）
      const w = TAU * f * (k + 1) / sr, r = Math.exp(-1 / (sr * 0.7 / Math.pow(k + 1, 0.8))), c = 2 * r * Math.cos(w), q = r * r;
      let y1 = 0, y2 = -a * Math.sin(w) / r;
      for (let i = 0; i < y.length; i++) { const v = c * y1 - q * y2; y2 = y1; y1 = v; y[i] += v; }
    });
    return done(n);
  });

  // ---- リード（右）：ノコギリ波2本で矩形寄りの波を作り、ローパスで角を取る ----
  const leadNote = (m, dur) => {
    const n = note(dur, 0.008, 0.05), y = n.y, dt = hz(m) / sr, de = Math.exp(-1 / (0.15 * sr)); let p = 0, y1 = 0, y2 = 0, e = 1;
    for (let i = 0; i < y.length; i++) {
      p += dt; if (p >= 1) p -= 1;
      const p2 = p < 0.5 ? p + 0.5 : p - 0.5, w = TAU * (3200 + 1800 * e) / sr, k = w / (1 + w); e *= de;
      y1 += k * (saw(p, dt) - 0.45 * saw(p2, dt) - y1); y2 += k * (y1 - y2);
      y[i] = y2 * (0.75 + 0.25 * e);
    }
    return done(n);
  };

  // ---- ボーカル（中央）：ノコギリ波を4つのフォルマントに通したハミング ----
  // ビブラートは 4.6Hz・±10セントで一定。位相は周波数を足し上げて作る（揺れが育たない）
  const VOWEL = { a: [[800, 80], [1200, 90], [2600, 120], [3400, 160]], u: [[350, 60], [1300, 90], [2400, 120], [3300, 160]] };
  const voxNote = (m, dur, vowel, fromM) => {
    const n = note(dur + 0.06, 0.04, 0.07), y = n.y, f = hz(m), dg = Math.exp(-1 / (0.025 * sr)), vw = TAU * 4.6 / sr;
    const A1 = [], A2 = [], G = [], Y1 = [0, 0, 0, 0], Y2 = [0, 0, 0, 0];
    VOWEL[vowel].forEach(([F, B], k) => { const r = Math.exp(-Math.PI * B / sr); A1[k] = 2 * r * Math.cos(TAU * F / sr); A2[k] = r * r; G[k] = 1 - A1[k] + A2[k]; });
    let p = 0, glide = hz(fromM) - f;
    for (let i = 0; i < y.length; i++) {
      const dt = (f + glide) * (1 + 0.006 * Math.sin(vw * i)) / sr; glide *= dg;
      p += dt; if (p >= 1) p -= 1;
      let x = saw(p, dt);
      for (let k = 0; k < 4; k++) { const v = G[k] * x + A1[k] * Y1[k] - A2[k] * Y2[k]; Y2[k] = Y1[k]; Y1[k] = v; x = v; }
      y[i] = x;
    }
    return done(n);
  };

  // ---- 譜面 ----
  const PROG = ['Am', 'F', 'C', 'G', 'Am', 'F', 'G', 'G', 'F', 'G', 'Em', 'Am', 'F', 'G', 'C', 'G'];
  const ROOT = { Am: 33, F: 29, C: 36, G: 31, Em: 28 };
  const GV = { Am: [57, 64, 69, 72], F: [53, 60, 65, 69], C: [55, 60, 64, 67], G: [55, 62, 67, 71], Em: [52, 59, 64, 67] };
  const ARP = [0, 1, 2, 3, 1, 2, 3, 2];
  const VOX = [ // [拍, 音, 長さ]  0〜31拍 Aメロ、32〜63拍 サビ
    [0, 64, 1.5], [1.5, 67, .5], [2, 69, 1], [3, 67, .5], [3.5, 64, .5], [4, 65, 2],
    [8, 64, 1.5], [9.5, 67, .5], [10, 72, 1], [11, 71, .5], [11.5, 67, .5], [12, 67, 2],
    [16, 64, 1.5], [17.5, 67, .5], [18, 69, 1], [19, 72, .5], [19.5, 71, .5], [20, 69, 1], [21, 65, 1.5],
    [24, 67, 1], [25, 69, .5], [25.5, 71, .5], [26, 72, 1], [27, 71, 1], [28, 74, 3],
    [32, 72, 1.5], [33.5, 69, .5], [34, 72, 1], [35, 74, 1], [36, 74, 1.5], [37.5, 71, .5], [38, 67, 2],
    [40, 71, 1.5], [41.5, 72, .5], [42, 71, 1], [43, 67, 1], [44, 69, 3],
    [48, 72, 1.5], [49.5, 74, .5], [50, 76, 1], [51, 77, 1], [52, 74, 1.5], [53.5, 76, .5], [54, 74, 1], [55, 71, 1],
    [56, 76, 2], [58, 74, 1], [59, 72, 1], [60, 71, 1.5], [61.5, 74, .5], [62, 71, 1],
  ];
  const ANSWER = [ // Aメロの合いの手（リード）
    [6, 81, .5], [6.5, 79, .5], [7, 77, .5], [7.5, 76, .5],
    [14, 74, .5], [14.5, 79, .5], [15, 83, .5], [15.5, 86, .5],
    [22.5, 81, .5], [23, 84, .5], [23.5, 81, .5],
    [31, 79, .25], [31.25, 83, .25], [31.5, 86, .25], [31.75, 91, .25],
  ];

  for (let bar = 0; bar < 16; bar++) {
    const b0 = bar * 4, ch = PROG[bar], chorus = bar >= 8;
    for (let k = 0; k < 4; k++) {
      const t = (b0 + k) * beat;
      out(drums, t, KICK, 0.85);
      if (k % 2) out(drums, t, CLAP, 0.5);
      out(drums, t + beat / 2, hat(0.03, 0.08), chorus ? 0.1 : 0.13);
      if (chorus) { out(drums, t + beat / 2, hat(0.09, 0.22), 0.09); out(drums, t + beat / 4, hat(0.02, 0.06), 0.05); out(drums, t + beat * 3 / 4, hat(0.02, 0.06), 0.05); }
      else out(drums, t, hat(0.02, 0.06), 0.065);
      out(bass, t, bassNote(ROOT[ch]), 0.7);
      out(bass, t + beat / 2, bassNote(ROOT[ch] + (chorus ? 12 : 0)), 0.7); // サビはオクターブで跳ねる
    }
    for (let e = 0; e < 8; e++) out(gtr, (b0 + e / 2) * beat, gtrNote(GV[ch][ARP[e]]), chorus ? 0.13 : 0.14);
  }
  [3.25, 3.5, 3.75].forEach((at, i) => out(drums, (28 + at) * beat, CLAP, 0.25 + 0.1 * i)); // 8小節目のフィル
  out(drums, 32 * beat, hat(1.1, 2.2), 0.1); // サビ頭のシンバル
  VOX.forEach(([at, m, l], i) => { // 前の音とつながっていれば、そこから25msでなめらかに移る
    const prev = VOX[(i + VOX.length - 1) % VOX.length], legato = Math.abs((prev[0] + prev[2]) % 64 - at) < 0.01;
    out(vox, at * beat, voxNote(m, l * beat, at < 16 ? 'u' : 'a', legato ? prev[1] : m), at < 16 ? 0.13 : 0.085);
  });
  ANSWER.forEach(([at, m, l]) => out(lead, at * beat, leadNote(m, l * beat * 0.9), 0.2));
  VOX.forEach(([at, m, l]) => { if (at >= 32) out(lead, at * beat, leadNote(m + 12, l * beat * 0.92), 0.09); });

  // ---- ミックス：キックに合わせてベースとギターを少し沈める（四つ打ちのうねり）。定位と、リード・ボーカルの短いやまびこ ----
  const L = new Float32Array(len), R = new Float32Array(len), B = Math.round(beat * sr), C = Math.SQRT1_2;
  const pan = p => [Math.cos((p + 1) * Math.PI / 4), Math.sin((p + 1) * Math.PI / 4)];
  const [gL, gR] = pan(-0.35), [lL, lR] = pan(0.35);
  const DUCK = new Float32Array(B).map((_, i) => { const d = i / sr; return 1 - 0.35 * (d < 0.01 ? d / 0.01 : Math.exp(-(d - 0.01) / 0.09)); });
  const D1 = Math.round(0.375 * sr), D2 = Math.round(0.75 * sr), D3 = Math.round(0.25 * sr);
  for (let i = 0; i < len; i++) {
    const duck = DUCK[i % B], g = gtr[i] * duck, ld = lead[i], mid = C * (drums[i] + bass[i] * duck + vox[i]);
    const i1 = i >= D1 ? i - D1 : i - D1 + len, i2 = i >= D2 ? i - D2 : i - D2 + len, i3 = i >= D3 ? i - D3 : i - D3 + len;
    L[i] = mid + gL * g + lL * ld + 0.3 * lead[i1] + 0.12 * vox[i3];
    R[i] = mid + gR * g + lR * ld + 0.15 * lead[i2] + 0.12 * vox[i1];
  }
  let peak = 0; for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < len; i++) { L[i] *= 0.5 / peak; R[i] *= 0.5 / peak; }
  return [L, R];
}

return renderDemo;
})() },
];
