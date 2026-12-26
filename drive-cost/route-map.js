'use strict';
(() => {
  // Googleのルート1件から、距離(km)・高速代(円)・時間(分)を取り出す。toll が null なら「有料だが金額不明」
  function readRoute(route) {
    const info = route.travelAdvisory && route.travelAdvisory.tollInfo;
    let toll = 0;
    if (info) {
      const yen = Array.from(info.estimatedPrices || []).find(p => p.currencyCode === 'JPY');
      toll = yen ? Math.round(Number(yen.units || 0) + Number(yen.nanos || 0) / 1e9) : null;
    }
    return {km: Math.round(route.distanceMeters / 100) / 10, minutes: Math.round(route.durationMillis / 60000), toll};
  }
  // 出発日時。空か、今から10分以内の過去なら now（今出発）。それより前は past
  function departure(value, now = new Date()) {
    if (!value) return 'now';
    const time = new Date(value);
    if (Number.isNaN(+time)) return 'past';
    if (time > now) return time;
    return now - time <= 600000 ? 'now' : 'past';
  }
  const timeText = m => (m >= 60 ? Math.floor(m / 60) + '時間' : '') + (m % 60 || m < 60 ? m % 60 + '分' : '');
  const whenText = when => when === 'now' ? '今すぐ出発' : when.toLocaleString('ja-JP', {month:'numeric', day:'numeric', weekday:'short', hour:'numeric', minute:'2-digit'}) + '発';
  // 結果の文。back は帰りの日時を入れて別に調べたときだけ
  function summary(go, back, roundtrip) {
    const line = (r, label) => `${label}：` + (r.toll === null ? '高速代は分かりませんでした' : r.toll ? `高速代 約${r.toll.toLocaleString('ja-JP')}円` : '高速代なし') + `（${r.km.toLocaleString('ja-JP')}km・約${timeText(r.minutes)}・${whenText(r.when)}）`;
    const lines = [line(go, back || roundtrip ? '行き' : '片道')];
    if (back) lines.push(line(back, '帰り')); else if (roundtrip) lines.push(go.toll ? `帰りも同じ${go.toll.toLocaleString('ja-JP')}円で計算しています。帰る日や時間が違うなら、「帰りに出発する日時」も入れてください。` : '帰りも、行きと同じ道で計算しています。');
    if (go.toll === null || (back && back.toll === null)) lines.push('分からなかった高速代は、下の「高速代を自分で入れる・直す」に入れてください。');
    return lines.join('\n');
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {readRoute, timeText, departure, summary};
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const names = {origin:'出発地', destination:'目的地'}, short = {origin:'出', destination:'着'};
  const picked = {origin:null, destination:null}, pins = {};
  let target = 'origin', avoid = false, roundtrip = false, busy = false, picking = false, last = null;
  let map = null, lines = [], loading = null;
  const status = text => { $('route-status').textContent = text; };
  const send = detail => document.dispatchEvent(new CustomEvent('kaikit:route', {detail}));
  // 調べたあとに条件が変わった。古い線を消し、下の結果にも知らせる
  function outdated() {
    if (!last) return;
    last = null; clearLines(); $('next-step').hidden = true;
    status('条件が変わりました。もう一度「ルートを調べる」を押してください。');
    document.dispatchEvent(new Event('kaikit:stale'));
  }
  const clearLines = () => { lines.forEach(l => l.setMap(null)); lines = []; };
  function fieldError(id, text) { $(id + '-error').textContent = text; $(id).setAttribute('aria-invalid', String(!!text)); if (text) $(id).focus(); }

  function loadGoogle() {
    if (window.google && google.maps && google.maps.importLibrary) return Promise.resolve();
    return loading ||= new Promise((resolve, reject) => {
      if (!window.KAIKIT_MAP_KEY) return reject(new Error('no key'));
      window.kaikitMapReady = resolve;
      const s = document.createElement('script');
      s.src = 'https://maps.googleapis.com/maps/api/js?' + new URLSearchParams({key:window.KAIKIT_MAP_KEY, v:'weekly', loading:'async', callback:'kaikitMapReady', language:'ja', region:'JP'});
      s.onerror = () => reject(new Error('load')); document.head.append(s);
    }).catch(e => { loading = null; throw e; });
  }
  window.gm_authFailure = () => fail();
  function fail() {
    send(null); last = null; clearLines(); $('next-step').hidden = true;
    status('今は地図を使えません。下の「走る距離」と「高速代」に自分で入れると、割り勘は計算できます。'); $('manual').open = true;
  }

  async function openMap() {
    if (map) return;
    await loadGoogle();
    const {Map} = await google.maps.importLibrary('maps');
    await google.maps.importLibrary('marker');
    if (map) return;
    $('map').hidden = false;
    map = new Map($('map'), {center:{lat:36.2, lng:138.2}, zoom:5, gestureHandling:'cooperative', mapTypeControl:false, streetViewControl:false, clickableIcons:false, colorScheme:'FOLLOW_SYSTEM'});
    map.addListener('click', event => {
      if (!picking) return;
      const id = target;
      picked[id] = event.latLng.toJSON(); $(id).value = pickedText(id); setPin(id, picked[id]);
      if (id === 'origin') target = 'destination'; else picking = false;
      outdated(); refresh();
    });
  }
  const pickedText = id => `地図で選んだ${names[id]}`;
  // 「地図から選ぶ」を押したときだけ、タップで場所を入れる（見ているだけで消えないように）
  async function startPicking() {
    await openMap();
    picking = true; target = $('origin').value.trim() && !$('destination').value.trim() ? 'destination' : 'origin';
    refresh(); $('map').scrollIntoView({block:'center'});
  }
  // ponytail: 地図ID（クラウド側の設定）がいらない従来のMarkerを使う。廃止が決まったら AdvancedMarkerElement へ
  function setPin(id, position) {
    if (pins[id]) pins[id].setMap(null);
    pins[id] = position && map ? new google.maps.Marker({map, position, title:names[id], label:{text:short[id], color:'#fff', fontWeight:'700'}}) : null;
  }

  function refresh() {
    const ready = $('origin').value.trim() && $('destination').value.trim();
    $('search-route').disabled = !ready; $('search-route').setAttribute('aria-disabled', String(busy)); $('route-note').hidden = !!ready;
    $('map-hint').hidden = !picking;
    $('map-hint').textContent = `地図をタップして「${names[target]}」を選んでください。` + (target === 'destination' && $('destination').value.trim() ? 'そのままでよければ、「ルートを調べる」を押してください。' : '');
    $('use-highway').setAttribute('aria-selected', String(!avoid)); $('use-local').setAttribute('aria-selected', String(avoid));
    $('use-highway').tabIndex = avoid ? -1 : 0; $('use-local').tabIndex = avoid ? 0 : -1;
    $('return-box').hidden = !roundtrip;
  }

  async function findRoute(Route, origin, destination, when) {
    const {routes} = await Route.computeRoutes({
      origin, destination, travelMode:'DRIVING', region:'jp', language:'ja',
      routingPreference:'TRAFFIC_AWARE', ...(when === 'now' ? {} : {departureTime:when}),
      extraComputations:['TOLLS'], routeModifiers:{avoidTolls:avoid, tollPasses:['JP_ETC']},
      fields:['path','distanceMeters','durationMillis','travelAdvisory','viewport']
    });
    return routes && routes[0];
  }

  async function search() {
    if (busy) return;
    const when = departure($('depart').value), returnValue = roundtrip ? $('return').value : '';
    const back = returnValue ? new Date(returnValue) : null;
    fieldError('depart', ''); fieldError('return', '');
    if (when === 'past') { fieldError('depart', '過去の日時では調べられません。もう走ったあとなら、同じ曜日・同じ時刻の、これからの日を入れてみてください。近い金額が出ます。'); return; }
    if (back && !(back > (when === 'now' ? new Date() : when))) { fieldError('return', '帰りの日時は、出発する日時よりあとにしてください。'); return; }
    const place = id => picked[id] || $(id).value.trim(), from = place('origin'), to = place('destination');
    const text = $('origin').value.trim() + '→' + $('destination').value.trim();
    busy = true; picking = false; last = null; refresh(); status('ルートを調べています…');
    try {
      await openMap();
      const {Route} = await google.maps.importLibrary('routes');
      const [go, home] = await Promise.all([findRoute(Route, from, to, when), back ? findRoute(Route, to, from, back) : null]);
      if (!go || (back && !home)) { send(null); clearLines(); $('next-step').hidden = true; status('ルートが見つかりませんでした。場所の名前を変えるか、住所で入れてみてください。'); return; }
      const a = {...readRoute(go), when}, b = home ? {...readRoute(home), when:back} : null;
      clearLines(); lines = go.createPolylines(); lines.forEach(l => l.setMap(map));
      setPin('origin', go.path[0]); setPin('destination', go.path[go.path.length - 1]); map.fitBounds(go.viewport);
      // 帰りの距離が少し違うときは、行きと帰りの平均を「片道分」にする
      send({km:b ? Math.round((a.km + b.km) * 5) / 10 : a.km, toll:a.toll, back:b ? b.toll : undefined, text});
      last = {a, b}; status(summary(a, b, roundtrip)); $('next-step').hidden = false;
      if (a.toll === null || (b && b.toll === null)) $('manual').open = true;
      $('route-status').scrollIntoView({block:'center'});
    } catch (e) { console.warn(e); fail(); }
    finally { busy = false; refresh(); }
  }

  ['origin','destination'].forEach(id => {
    $(id).addEventListener('focus', () => { if (picking) { target = id; refresh(); } });
    $(id).addEventListener('input', () => { picked[id] = null; setPin(id, null); outdated(); refresh(); });
    $(id).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !$('search-route').disabled) { e.preventDefault(); search(); } });
  });
  $('open-map').addEventListener('click', () => startPicking().catch(e => { console.warn(e); fail(); }));
  $('search-route').addEventListener('click', search);
  $('fix-kei').addEventListener('click', () => { $('manual').open = true; });
  $('swap-place').addEventListener('click', () => {
    [$('origin').value, $('destination').value] = [$('destination').value, $('origin').value];
    [picked.origin, picked.destination] = [picked.destination, picked.origin];
    ['origin','destination'].forEach(id => { if (picked[id]) $(id).value = pickedText(id); setPin(id, picked[id]); }); outdated(); refresh();
  });
  const setAvoid = value => { if (avoid !== value) { avoid = value; outdated(); refresh(); } };
  $('use-highway').addEventListener('click', () => setAvoid(false)); $('use-local').addEventListener('click', () => setAvoid(true));
  $('use-highway').parentElement.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault(); setAvoid(!avoid); $(avoid ? 'use-local' : 'use-highway').focus();
  });
  ['depart','return'].forEach(id => $(id).addEventListener('input', () => { fieldError(id, ''); outdated(); refresh(); }));
  // 片道・往復の切り替え。帰りの日時がなければ金額は2倍にするだけなので、調べ直しはいらない
  document.addEventListener('kaikit:trip', ({detail}) => {
    roundtrip = detail;
    if ($('return').value) outdated(); else if (last) status(summary(last.a, last.b, roundtrip));
    refresh();
  });
  const now = new Date(); $('depart').value = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  refresh();
})();
