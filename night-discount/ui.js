(function () {
  const N = window.NightDiscount, $ = id => document.getElementById(id), yen = v => v.toLocaleString('ja-JP') + '円';
  const hm = m => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
  const num = id => { const v = $(id).value.normalize('NFKC').replace(/[,，円]/g, '').trim(); return v === '' ? NaN : Number(v); };
  const route = $('route'), bars = $('bars');
  N.ROUTES.forEach((r, i) => route.add(new Option(`${r[0]}（${r[1]}IC〜${r[2]}IC）`, i)));
  route.add(new Option('ほかの区間（料金と距離を自分で入れる）', 'own'));
  route.value = '1';
  for (let h = 0; h <= 14; h++) $('hours').add(new Option(h + '時間', h));
  for (let m = 0; m < 60; m += 10) $('mins').add(new Option(m + '分', m));
  for (let h = 0; h < 24; h++) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'bar'; b.innerHTML = '<i></i><u></u>';
    b.onclick = () => { $('time').value = String(h).padStart(2, '0') + ':00'; update(); };
    bars.append(b);
  }
  const own = () => route.value === 'own', kei = () => $('kei').getAttribute('aria-selected') === 'true';

  function setMinutes(minutes) {
    const m = Math.ceil(minutes / 10) * 10;
    $('hours').value = Math.floor(m / 60); $('mins').value = m % 60;
  }
  function read() {
    const [h, m] = $('time').value.split(':').map(Number), minutes = +$('hours').value * 60 + +$('mins').value;
    const base = {start: h * 60 + m, minutes};
    if (own()) {
      const toll = num('toll'), km = num('km');
      return {...base, toll, km, newToll: N.longTripToll(toll, km, kei())};
    }
    const r = N.ROUTES[route.value], p = r[kei() ? 6 : 5], holiday = $('holiday').checked;
    return {...base, km: r[3], toll: p[0], newToll: p[2], holiday: holiday ? p[1] : 0, newHoliday: holiday ? p[3] : 0};
  }
  function message(d) {
    if (!Number.isInteger(d.start)) return '入口を通る時刻を入れてください。';
    if (own() && !(d.toll > 0 && d.km > 0)) return '通常料金と距離を入れると、ここに結果が出ます。';
    if (!d.minutes) return '高速に乗っている時間を選んでください。';
    if (d.km / d.minutes * 60 > 120) return '距離のわりに、乗っている時間が短すぎるようです。時間を長くしてみてください。';
    return '';
  }
  function update() {
    $('own').hidden = !own(); $('holiday-box').hidden = own();
    const d = read(), msg = message(d), r = msg ? null : N.compare(d), bad = r && r.unsupported;
    $('msg').textContent = bad ? '1,000kmを超えるときや、2晩にまたがるときは、ここでは計算できません。下にある公式のシミュレーションを使ってください。' : msg;
    $('msg').hidden = !(msg || bad); $('out').hidden = !r || bad;
    if (!r || bad) return;
    const end = (d.start + d.minutes) % 1440, diff = r.net - r.old;
    $('trip').textContent = `${hm(d.start)}に入って、${hm(end)}に出る場合${d.holiday ? '（休日割引がつく日）' : ''}`;
    $('old').textContent = yen(r.old); $('net').textContent = yen(r.net);
    $('gate').textContent = yen(r.gate); $('refund').textContent = r.refund ? '−' + yen(r.refund) : '0円';
    $('diff').textContent = diff ? `今より${yen(Math.abs(diff))}${diff > 0 ? '高く' : '安く'}なります` : '実質の金額は、今と同じです';
    const part = Math.round(r.share * 100), why = [];
    if (!r.nightMinutes) why.push('夜22時〜朝5時に走らないので、深夜割引はつきません。');
    else {
      why.push(`夜22時〜朝5時に走るのは、${Math.floor(d.minutes / 60) ? Math.floor(d.minutes / 60) + '時間' : ''}${d.minutes % 60 ? d.minutes % 60 + '分' : ''}のうち約${part}%。その分だけが${r.rate * 10}割引になります。`);
      if (r.rate === .2) why.push('22時台に高速を出ると、3割引ではなく2割引です。23時を過ぎてから出ると3割引になります。');
      if (r.capped) why.push('割引になる距離には上限（1時間に105kmまで）があるので、少し減っています。');
      if (!r.refund) why.push('休日割引のほうが安いので、あとから戻る分はありません。');
    }
    if (r.oldHit && r.share < 1) why.push('今は、0時〜4時に少しでも走れば全部が3割引です。');
    if (d.newToll < d.toll) why.push(`400kmを超える分の値下げで、割引前の料金は${yen(d.toll)}から${yen(d.newToll)}に下がります${own() ? '（目安）' : ''}。`);
    $('why').textContent = why.join('');
    $('warn').hidden = !r.refund;
    $('warn-yen').textContent = yen(r.refund);

    const best = N.cheapest(d);
    $('best').textContent = best ? `いちばん安いのは、${best.runs.map(x => x.from === x.to ? hm(x.from) + 'ごろ' : hm(x.from) + '〜' + hm((x.to + 1430) % 1440)).join('、')}に入ったときで、実質${yen(best.net)}です。` : 'この条件では、どの時刻に入っても実質の金額は同じか、計算できない時刻があります。';
    const max = Math.max(d.toll, d.newToll), rows = [];
    [...bars.children].forEach((b, h) => {
      const x = N.compare({...d, start: h * 60}), ok = x && !x.unsupported;
      b.disabled = !ok; if (!ok) return;
      b.firstChild.style.height = x.net / max * 100 + '%'; b.lastChild.style.bottom = x.old / max * 100 + '%';
      b.classList.toggle('on', h === Math.floor(d.start / 60));
      b.setAttribute('aria-pressed', h === Math.floor(d.start / 60));
      b.setAttribute('aria-label', `${h}時に入る：変更後の実質${yen(x.net)}、今${yen(x.old)}`); b.title = `${h}:00に入ると　変更後 ${yen(x.net)}／今 ${yen(x.old)}`;
      rows.push(`<tr><th scope="row">${h}:00</th><td>${yen(x.old)}</td><td>${yen(x.net)}</td></tr>`);
    });
    $('axis-max').textContent = yen(max); $('rows').innerHTML = rows.join('');
  }
  route.onchange = () => { if (!own()) setMinutes(N.ROUTES[route.value][4]); update(); };
  ['time', 'hours', 'mins', 'holiday'].forEach(id => $(id).addEventListener('change', update));
  ['toll', 'km'].forEach(id => $(id).addEventListener('input', () => { if (id === 'km' && num('km') > 0) setMinutes(Math.min(num('km') / 90 * 60, 840)); update(); }));
  const tabs = [$('futsu'), $('kei')];
  tabs.forEach((t, i) => {
    const pick = x => { tabs.forEach(o => { o.setAttribute('aria-selected', o === x); o.tabIndex = o === x ? 0 : -1; }); update(); };
    t.onclick = () => pick(t);
    t.onkeydown = e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { tabs[1 - i].focus(); pick(tabs[1 - i]); } };
  });
  setMinutes(N.ROUTES[1][4]); update();
})();
