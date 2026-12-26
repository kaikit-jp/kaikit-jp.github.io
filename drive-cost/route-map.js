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
  const whenText = when => when === 'now' ? '今' : when.toLocaleString('ja-JP', {month:'numeric', day:'numeric', weekday:'short', hour:'numeric', minute:'2-digit'});
  // 結果の1文。back は帰りも調べたときだけ
  function summary(go, back) {
    const line = (r, label) => `${label} ${r.km.toLocaleString('ja-JP')}km・約${timeText(r.minutes)}・` + (r.toll === null ? '高速代は分かりませんでした' : r.toll ? `高速代 約${r.toll.toLocaleString('ja-JP')}円` : '高速代なし');
    const missing = go.toll === null || (back && back.toll === null);
    return line(go, back ? '行き' : '片道') + (back ? '／' + line(back, '帰り') : '') + '。' + (missing ? '分からなかった高速代は、下の「高速代を自分で入れる・直す」に入れてください。' : '');
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {readRoute, timeText, departure, summary};
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const names = {origin:'出発地', destination:'目的地'}, short = {origin:'出', destination:'着'};
  const picked = {origin:null, destination:null}, pins = {};
  let target = 'origin', avoid = false, roundtrip = false, busy = false, searched = false, filled = false;
  let map = null, lines = [], loading = null;
  const status = text => { $('route-status').textContent = text; };
  const send = detail => { filled = !!detail; document.dispatchEvent(new CustomEvent('kaikit:route', {detail})); };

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
    if (filled) send(null);
    status('今は地図を使えません。下の「走る距離」と「高速代」に自分で入れると、割り勘は計算できます。'); $('manual').open = true;
  }

  async function openMap() {
    if (map) return;
    await loadGoogle();
    const {Map} = await google.maps.importLibrary('maps');
    await google.maps.importLibrary('marker');
    if (map) return;
    $('map').hidden = false; $('open-map').hidden = true; $('map-hint').hidden = false;
    map = new Map($('map'), {center:{lat:36.2, lng:138.2}, zoom:5, gestureHandling:'cooperative', mapTypeControl:false, streetViewControl:false, clickableIcons:false, colorScheme:'FOLLOW_SYSTEM'});
    map.addListener('click', event => {
      const id = target;
      $(id).value = '地図で選んだ場所'; picked[id] = event.latLng.toJSON(); setPin(id, picked[id]);
      target = id === 'origin' ? 'destination' : 'origin'; refresh();
    });
  }
  // ponytail: 地図ID（クラウド側の設定）がいらない従来のMarkerを使う。廃止が決まったら AdvancedMarkerElement へ
  function setPin(id, position) {
    if (pins[id]) pins[id].setMap(null);
    pins[id] = position && map ? new google.maps.Marker({map, position, title:names[id], label:{text:short[id], color:'#fff', fontWeight:'700'}}) : null;
  }

  function refresh() {
    const ready = $('origin').value.trim() && $('destination').value.trim();
    $('search-route').disabled = busy || !ready; $('route-note').hidden = !!ready;
    $('map-hint').textContent = `地図をタップすると「${names[target]}」に入ります。`;
    $('use-highway').setAttribute('aria-selected', String(!avoid)); $('use-local').setAttribute('aria-selected', String(avoid));
    $('use-highway').tabIndex = avoid ? -1 : 0; $('use-local').tabIndex = avoid ? 0 : -1;
    $('return-box').hidden = !roundtrip;
    if (searched) status('条件が変わりました。もう一度「ルートを調べる」を押してください。');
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
    if (when === 'past') { status('出発する日時は、今よりあとにしてください。'); $('depart').focus(); return; }
    if (back && !(back > (when === 'now' ? new Date() : when))) { status('帰りの日時は、出発する日時よりあとにしてください。'); $('return').focus(); return; }
    const place = id => picked[id] || $(id).value.trim(), from = place('origin'), to = place('destination');
    const text = $('origin').value.trim() + '→' + $('destination').value.trim();
    busy = true; searched = false; refresh(); status('ルートを調べています…');
    let done = false;
    try {
      await openMap();
      const {Route} = await google.maps.importLibrary('routes');
      const [go, home] = await Promise.all([findRoute(Route, from, to, when), back ? findRoute(Route, to, from, back) : null]);
      if (!go || (back && !home)) { if (filled) send(null); status('ルートが見つかりませんでした。場所の名前を変えるか、住所で入れてみてください。'); return; }
      const a = readRoute(go), b = home ? readRoute(home) : null;
      lines.forEach(l => l.setMap(null)); lines = go.createPolylines(); lines.forEach(l => l.setMap(map));
      setPin('origin', go.path[0]); setPin('destination', go.path[go.path.length - 1]); map.fitBounds(go.viewport);
      // 帰りの距離が少し違うときは、行きと帰りの平均を「片道分」にする
      send({km:b ? Math.round((a.km + b.km) * 5) / 10 : a.km, toll:a.toll, back:b ? b.toll : undefined, text});
      status(summary(a, b) + `（${whenText(when)}${b ? '・帰り' + whenText(back) : ''}に出発、普通車・ETCの目安）`);
      if (a.toll === null || (b && b.toll === null)) $('manual').open = true;
      done = true;
    } catch (e) { console.warn(e); fail(); }
    finally { busy = false; refresh(); searched = done; }
  }

  ['origin','destination'].forEach(id => {
    $(id).addEventListener('focus', () => { target = id; $('map-hint').textContent = `地図をタップすると「${names[id]}」に入ります。`; });
    $(id).addEventListener('input', () => { picked[id] = null; setPin(id, null); refresh(); });
    $(id).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing && !$('search-route').disabled) { e.preventDefault(); search(); } });
  });
  $('open-map').addEventListener('click', () => openMap().catch(e => { console.warn(e); fail(); }));
  $('search-route').addEventListener('click', search);
  $('swap-place').addEventListener('click', () => {
    [$('origin').value, $('destination').value] = [$('destination').value, $('origin').value];
    [picked.origin, picked.destination] = [picked.destination, picked.origin];
    ['origin','destination'].forEach(id => setPin(id, picked[id])); refresh();
  });
  const setAvoid = value => { if (avoid !== value) { avoid = value; refresh(); } };
  $('use-highway').addEventListener('click', () => setAvoid(false)); $('use-local').addEventListener('click', () => setAvoid(true));
  $('use-highway').parentElement.addEventListener('keydown', e => {
    if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
    e.preventDefault(); setAvoid(!avoid); $(avoid ? 'use-local' : 'use-highway').focus();
  });
  ['depart','return'].forEach(id => $(id).addEventListener('input', refresh));
  // 片道・往復の切り替え。帰りの日時がなければ金額は2倍にするだけなので、調べ直しはいらない
  document.addEventListener('kaikit:trip', ({detail}) => {
    const keep = searched; roundtrip = detail; if (!$('return').value) searched = false; refresh(); searched = keep;
  });
  const now = new Date(); $('depart').value = new Date(now - now.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  refresh();
})();
