/* 深夜割引の新旧くらべ。
   計算の決まり：https://www.driveplaza.com/etc/dis/etc_dis_night/calculation-method.html
   上限距離：    https://www.driveplaza.com/etc/dis/etc_dis_night/upper-limit-distance.html
   区間の料金：ドラぷらで 2026-12-27 に調べた ETC料金（平日12時・1番目のルート）。n=2027-02-04 からの料金 */
(function (root) {
  // [区間, 入口IC, 出口IC, km, 分, 普通車{今, 今の休日, 新, 新の休日}, 軽{同じ}]
  const ROUTES = [
    ['東京 → 静岡', '東京', '静岡', 161.8, 103, [4300, 3320, 4300, 3320], [3470, 2680, 3470, 2680]],
    ['東京 → 名古屋', '東京', '名古屋', 314.6, 186, [7320, 5400, 7320, 5400], [5890, 4340, 5890, 4340]],
    ['東京 → 京都', '東京', '京都南', 441.4, 267, [10300, 7580, 10200, 7510], [8310, 6110, 8230, 6050]],
    ['東京 → 大阪', '東京', '豊中', 478.1, 292, [11140, 8450, 10940, 8290], [8990, 6800, 8830, 6680]],
    ['東京 → 甲府', '八王子', '甲府昭和', 87.4, 67, [2530, 1770, 2530, 1770], [2060, 1440, 2060, 1440]],
    ['東京 → 松本', '八王子', '松本', 182.1, 137, [4540, 3180, 4540, 3180], [3660, 2560, 3660, 2560]],
    ['東京 → 長野', '練馬', '須坂長野東', 213.4, 144, [5340, 4070, 5340, 4070], [4300, 3280, 4300, 3280]],
    ['東京 → 新潟', '練馬', '新潟西', 297.6, 200, [6920, 5160, 6920, 5160], [5570, 4150, 5570, 4150]],
    ['東京 → 金沢', '練馬', '金沢東', 454.5, 301, [9890, 7220, 9740, 7110], [7940, 5800, 7820, 5710]],
    ['埼玉 → 仙台', '岩槻', '仙台宮城', 321.9, 194, [7310, 5300, 7310, 5300], [5880, 4260, 5880, 4260]],
    ['埼玉 → 盛岡', '岩槻', '盛岡', 501.6, 305, [10700, 7670, 10400, 7470], [8600, 6160, 8380, 6000]],
    ['名古屋 → 大阪', '一宮', '豊中', 169.2, 114, [4630, 3680, 4630, 3680], [3740, 2970, 3740, 2970]],
    ['名古屋 → 金沢', '一宮', '金沢西', 222.6, 147, [5440, 3810, 5440, 3810], [4380, 3070, 4380, 3070]],
    ['大阪 → 岡山', '豊中', '岡山', 200.4, 133, [5130, 3990, 5130, 3990], [4140, 3210, 4140, 3210]],
    ['大阪 → 広島', '豊中', '広島', 349.1, 232, [7930, 5910, 7930, 5910], [6370, 4750, 6370, 4750]],
    ['大阪 → 福岡', '豊中', '太宰府', 637.5, 430, [13470, 9790, 12770, 9320], [10870, 7910, 10370, 7530]],
    ['福岡 → 熊本', '太宰府', '熊本', 91.2, 56, [2630, 1840, 2630, 1840], [2140, 1500, 2140, 1500]],
    ['福岡 → 鹿児島', '太宰府', '鹿児島', 266.1, 182, [6110, 4280, 6110, 4280], [4920, 3440, 4920, 3440]]
  ];
  const DAY = 1440, round10 = yen => Math.round(yen / 10 + 1e-9) * 10;

  // 夜の時間帯 [from, to)（分）と、start から minutes 走ったときの重なり。夜ごとに返す
  function overlaps(start, minutes, from, to) {
    const out = [];
    for (let day = -1; day * DAY + from < start + minutes; day++) {
      const m = Math.min(start + minutes, day * DAY + to) - Math.max(start, day * DAY + from);
      if (m > 0) out.push(m);
    }
    return out;
  }
  // 割引になる距離の上限（普通車・軽）。1時間105km、4時間を超えたら最大30分の休憩分を引く
  const capKm = minutes => 105 * (minutes / 60 - Math.min(Math.max(minutes / 60 - 4, 0), 0.5));

  // 400kmを超える分の値下げ（長距離逓減の拡充）。区間を自分で入れたときだけ使う目安
  function longTripToll(toll, km, kei) {
    const band = (from, to, off) => Math.max(0, Math.min(km, to) - from) * off;
    return round10(toll - (band(400, 600, .1) + band(600, 800, .15) + band(800, Infinity, .2)) * 24.6 * 1.1 * (kei ? .8 : 1));
  }

  /* d = {toll, holiday?, newToll, newHoliday?, km, start(0〜1439分), minutes}
     holiday を渡すと「休日割引がつく日」として計算する */
  function compare(d) {
    if (![d.toll, d.newToll, d.km, d.minutes].every(v => Number.isFinite(v) && v > 0) || !Number.isInteger(d.start) || d.start < 0 || d.start >= DAY) return null;
    const night = overlaps(d.start, d.minutes, 22 * 60, 29 * 60);
    if (night.length > 1 || d.km > 1000) return {unsupported: true};
    const oldHit = overlaps(d.start, d.minutes, 0, 4 * 60).length > 0;
    const old = Math.min(oldHit ? round10(d.toll * .7) : d.toll, d.holiday || Infinity);

    const nightMinutes = night[0] || 0, end = (d.start + d.minutes) % DAY;
    const rate = end >= 22 * 60 && end < 23 * 60 ? .2 : .3;
    const drivenKm = d.km * nightMinutes / d.minutes, nightKm = Math.min(drivenKm, capKm(nightMinutes));
    let nightPrice = round10(d.newToll * (1 - nightKm / d.km * rate));
    if (nightKm > 0 && nightPrice === d.newToll) nightPrice -= 10;
    const gate = Math.min(d.newToll, d.newHoliday || Infinity), refund = Math.max(0, gate - nightPrice);
    return {old, gate, refund, net: gate - refund, nightMinutes, share: nightMinutes / d.minutes, rate, capped: nightKm < drivenKm - .05, oldHit};
  }

  // 変更後の金額がいちばん安くなる、入口を通る時刻の範囲（10分きざみ。last は範囲の最後の時刻）
  function cheapest(d) {
    const all = [];
    for (let start = 0; start < DAY; start += 10) {
      const r = compare({...d, start});
      if (!r || r.unsupported) return null;
      all.push({start, net: r.net});
    }
    const net = Math.min(...all.map(a => a.net));
    if (all.every(a => a.net === net)) return {net, same: true};
    const hit = all.map(a => a.net === net);
    const runs = [];
    hit.forEach((ok, i) => { if (ok && !hit[(i + hit.length - 1) % hit.length]) { let n = 0; while (hit[(i + n + 1) % hit.length]) n++; runs.push({from: all[i].start, last: all[(i + n - 1) % all.length].start}); } });
    return {net, runs};
  }
  const api = {ROUTES, compare, cheapest, capKm, longTripToll, overlaps};
  if (typeof module === 'object' && module.exports) module.exports = api; else root.NightDiscount = api;
})(typeof window === 'object' ? window : globalThis);
