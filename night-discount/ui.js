(function () {
  const N = window.NightDiscount, $ = id => document.getElementById(id), yen = v => v.toLocaleString('ja-JP') + '円';
  const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const long = m => (m >= 60 ? Math.floor(m / 60) + '時間' : '') + (m % 60 ? m % 60 + '分' : '');
  const text = id => $(id).value.normalize('NFKC').replace(/,|円|km|\s/gi, ''), num = id => text(id) === '' ? NaN : Number(text(id));
  const route = $('route'), bars = $('bars');
  let handMinutes = false, sayTimer;

  N.ROUTES.forEach((r, i) => route.add(new Option(`${r[0]}（${r[1]}IC〜${r[2]}IC）`, i)));
  route.add(new Option('ほかの区間（料金と距離を自分で入れる）', 'own'));
  route.value = '1';
  for (let h = 0; h <= 14; h++) $('hours').add(new Option(h + '時間', h));
  for (let m = 0; m < 60; m += 10) $('mins').add(new Option(m + '分', m));
  for (let h = 0; h < 24; h++) { const b = document.createElement('div'); b.className = 'bar'; b.innerHTML = '<i></i><u></u>'; bars.append(b); }
  const own = () => route.value === 'own', kei = () => $('car').value === 'kei';

  function setMinutes(minutes) {
    const m = Math.min(Math.ceil(minutes / 10) * 10, 890);
    $('hours').value = Math.floor(m / 60); $('mins').value = m % 60;
  }
  function read() {
    const [h, m] = $('time').value.split(':').map(Number), base = {start: h * 60 + m, minutes: +$('hours').value * 60 + +$('mins').value};
    if (own()) return {...base, toll: num('toll'), km: num('km'), newToll: N.longTripToll(num('toll'), num('km'), kei())};
    const r = N.ROUTES[route.value], p = r[kei() ? 6 : 5], on = $('holiday').checked;
    return {...base, km: r[3], toll: p[0], newToll: p[2], holiday: on ? p[1] : 0, newHoliday: on ? p[3] : 0};
  }
  function problem(d) {
    if (own()) {
      for (const [id, name] of [['toll', '通常料金'], ['km', '距離']]) {
        if (text(id) === '') return `${name}を入れると、ここに結果が出ます。`;
        if (!(num(id) > 0)) return `${name}は、0より大きい数字で入れてください。`;
      }
      if (d.toll < 100) return '通常料金は、100円以上で入れてください。';
      if (d.km > 1000) return '1,000kmを超えるときは、ここでは計算できません。下にある公式のシミュレーションを使ってください。';
    }
    if (!Number.isInteger(d.start)) return '入口を通る時刻を入れてください。';
    if (!d.minutes) return '高速に乗っている時間を選んでください。';
    if (d.km / d.minutes * 60 > 120) return '距離のわりに、乗っている時間が短すぎるようです。時間を長くしてみてください。';
    return '';
  }
  function reasons(d, r) {
    const out = [];
    if (!r.nightMinutes) out.push('夜22時〜朝5時に走らないので、深夜割引はつきません。');
    else if (!r.refund) out.push('休日割引のほうが安いので、深夜割引で戻る分はありません。');
    else {
      out.push(`${long(d.minutes)}のうち、夜22時〜朝5時に走るのは約${Math.round(r.share * 100)}%。その分だけが${r.rate * 10}割引になります。`);
      if (r.rate === .2) out.push('22時台に高速を出ると、3割引ではなく2割引です。');
      if (r.capped) out.push('割引になる距離には上限（1時間に105kmまで）があるので、少し減っています。');
      if (d.holiday) out.push('料金所で休日割引の金額を払い、深夜割引との差額だけが戻ります。');
    }
    if (r.oldHit && r.share < 1 && r.old < d.toll && !d.holiday) out.push('今は、0時〜4時に少しでも走れば全部が3割引です。');
    if (d.newToll < d.toll) out.push(`400kmを超える分の値下げで、割引前の料金は${yen(d.toll)}から${yen(d.newToll)}に下がります${own() ? '（目安）' : ''}。`);
    return out.join('');
  }
  const change = v => v ? `今より${yen(Math.abs(v))}${v > 0 ? '高く' : '安く'}なります` : '今と同じ金額です';

  function update() {
    $('own').hidden = !own(); $('holiday-box').hidden = own();
    $('time-note').textContent = own() ? '距離を入れると、時間の目安が入ります。休むなら、その分も足してください。' : 'すいているときの時間が入っています。休むなら、その分も足してください。';
    const d = read(), msg = problem(d), r = msg ? null : N.compare(d);
    $('msg').textContent = msg; $('msg').hidden = !msg; $('out').hidden = $('best-card').hidden = !r;
    clearTimeout(sayTimer);
    if (!r) return;
    $('trip').textContent = `${hm(d.start)}に入って、${hm((d.start + d.minutes) % 1440)}に出る場合${d.holiday ? '（休日割引がつく日）' : ''}`;
    $('old').textContent = yen(r.old); $('net').textContent = yen(r.net); $('diff').textContent = change(r.net - r.old);
    $('gate').textContent = yen(r.gate); $('refund').textContent = yen(r.refund);
    $('warn').hidden = !r.refund;
    $('warn-yen').textContent = `${yen(r.refund)}は戻らず、${yen(r.gate)}のまま`; $('warn-diff').textContent = change(r.gate - r.old);
    $('why').textContent = reasons(d, r);
    sayTimer = setTimeout(() => { $('say').textContent = `${hm(d.start)}に入ると、今は${yen(r.old)}、変更後は${yen(r.net)}です。`; }, 900);

    const best = N.cheapest(d);
    $('best').textContent = best.same ? `何時に入っても、${yen(best.net)}で同じです。走りやすい時間に出かけてOKです。` : `いちばん安いのは、${best.runs.map(x => x.from === x.last ? hm(x.from) + 'ごろ' : hm(x.from) + '〜' + hm(x.last)).join('か、')}に入ったときで、${yen(best.net)}です。`;
    $('picked').innerHTML = `${hm(d.start)}に入ると<br>変更後 ${yen(r.net)}（今は${yen(r.old)}）`;
    const max = Math.max(d.toll, d.newToll), hour = Math.floor(d.start / 60);
    $('axis-max').textContent = yen(max);
    $('rows').innerHTML = [...bars.children].map((b, h) => {
      const x = N.compare({...d, start: h * 60}), shown = h === hour ? r : x;
      b.firstChild.style.height = shown.net / max * 100 + '%'; b.lastChild.style.bottom = shown.old / max * 100 + '%';
      b.classList.toggle('on', h === hour);
      return `<tr><th scope="row">${h}:00</th><td>${yen(x.old)}</td><td>${yen(x.net)}</td></tr>`;
    }).join('');
  }
  bars.onclick = e => {
    const box = bars.getBoundingClientRect(), h = Math.min(23, Math.max(0, Math.floor((e.clientX - box.left) / box.width * 24)));
    $('time').value = String(h).padStart(2, '0') + ':00'; update();
  };
  route.onchange = () => { handMinutes = false; if (!own()) setMinutes(N.ROUTES[route.value][4]); else if (num('km') > 0) setMinutes(num('km') / 90 * 60); update(); };
  ['time', 'car', 'holiday'].forEach(id => $(id).addEventListener('change', update));
  ['hours', 'mins'].forEach(id => $(id).addEventListener('change', () => { handMinutes = true; update(); }));
  $('toll').addEventListener('input', update);
  $('km').addEventListener('input', () => { if (!handMinutes && num('km') > 0) setMinutes(num('km') / 90 * 60); update(); });
  setMinutes(N.ROUTES[1][4]); update();
})();
