'use strict';
(() => {
  const number = (value, optional = false) => {
    if (value === '' || value === null || value === undefined) return optional ? 0 : NaN;
    return Number(value);
  };
  function calculate(data) {
    const distance = number(data.distance), efficiency = number(data.efficiency), price = number(data.price);
    const people = number(data.people), unit = number(data.unit), other = number(data.other, true);
    if (![distance, efficiency, price, people, unit, other].every(Number.isFinite)) return null;
    if (!(distance > 0 && efficiency > 0 && price >= 0 && other >= 0 && Number.isInteger(other) && Number.isInteger(people) && people >= 1 && people <= 20 && [1, 10, 100].includes(unit))) return null;
    const km = distance * (data.roundtrip ? 2 : 1), liters = km / efficiency;
    const fuel = Math.round(liters * price);
    let toll = 0;
    for (const segment of data.segments || []) {
      const fare = number(segment.fare, true), back = number(segment.back, true);
      if (!Number.isInteger(fare) || fare < 0 || (data.roundtrip && !segment.same && (!Number.isInteger(back) || back < 0))) return null;
      toll += fare + (data.roundtrip ? (segment.same ? fare : back) : 0);
    }
    const payingPeople = people - (data.excludeDriver ? 1 : 0);
    if (payingPeople < 1) return null;
    const total = fuel + toll + other, perPerson = Math.ceil(total / payingPeople / unit) * unit;
    if (![km, liters, fuel, toll, total, perPerson, perPerson * payingPeople].every(Number.isFinite) || ![fuel, toll, total, perPerson, perPerson * payingPeople].every(Number.isSafeInteger)) return null;
    return {km, liters, fuel, toll, other, total, people:payingPeople, perPerson, surplus: perPerson * payingPeople - total};
  }
  function buildUrl(segment) {
    const start = String(segment.start || '').trim(), end = String(segment.end || '').trim();
    const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(segment.date || '');
    const time = /^(\d{2}):(\d{2})$/.exec(segment.time || '');
    if (!start || !end || !date || !time || !/^[0-4]$/.test(String(segment.carType))) return null;
    const [, year, month, day] = date, [, hour, minute] = time;
    const check = new Date(0); check.setFullYear(+year, +month - 1, +day); check.setHours(0, 0, 0, 0);
    if (check.getFullYear() !== +year || check.getMonth() !== +month - 1 || check.getDate() !== +day || +hour > 23 || +minute > 59) return null;
    const params = new URLSearchParams({encode:'utf8', startPlaceKana:start, arrivePlaceKana:end, carType:String(segment.carType), priority:'2', routeNum:'3', viwsapa:'0', searchYear:String(+year), searchMonth:String(+month), searchDay:String(+day), searchHour:String(+hour), searchMinute:String(+minute)});
    return 'https://www.driveplaza.com/SearchQuickOutside/?' + params.toString();
  }
  // 地図で高速代が分からず、まだ手でも入れていない
  const tollMissing = data => !!data.tollUnknown && (!data.segments.length || data.segments.some(s => s.fare === '' || (data.roundtrip && !s.same && s.back === '')));
  const fmt = value => value.toLocaleString('ja-JP');
  function copyText(data, result) {
    const routes = (data.segments || []).filter(s => s.start.trim() && s.end.trim());
    const route = data.place ? '（' + data.place + '）' : routes.length ? '（' + routes[0].start.trim() + '→' + routes[0].end.trim() + (routes.length > 1 ? ' ほか' : '') + '）' : '';
    const lines = ['ドライブ代の割り勘', `1人 ${fmt(result.perPerson)}円`, `ガソリン代 ${fmt(result.fuel)}円（${fmt(result.km)}km・${data.efficiency}km/L・${data.price}円/L${data.roundtrip ? '・往復' : ''}）`, tollMissing(data) ? `高速代 ${result.toll ? fmt(result.toll) + '円（入っていない分あり）' : 'まだ入っていません'}${route}` : `高速代 ${fmt(result.toll)}円${route}`];
    if (result.other) lines.push(`その他 ${fmt(result.other)}円`);
    if (data.excludeDriver) lines.push(`全員${data.people}人のうち、運転した人は払わない（払う人${result.people}人）`);
    lines.push(`合計 ${fmt(result.total)}円 ÷ ${result.people}人`);
    if (result.surplus) lines.push(`集めると余る分 ${fmt(result.surplus)}円`);
    return lines.join('\n');
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {calculate, buildUrl, copyText};
  if (typeof document === 'undefined') return;
  const $ = id => document.getElementById(id);
  const touched = new Set();
  function fieldError(el, message) {
    let note = $(el.id + '-error');
    if (!note) {
      note = document.createElement('p'); note.id = el.id + '-error'; note.className = 'field-error';
      (el.parentElement.classList.contains('people') ? el.parentElement : el).insertAdjacentElement('afterend', note);
      el.setAttribute('aria-describedby', [el.getAttribute('aria-describedby'), note.id].filter(Boolean).join(' '));
    }
    const show = message && (el.value !== '' || touched.has(el.id));
    note.textContent = show ? message : '';
    el.setAttribute('aria-invalid', String(!!show));
  }
  let roundtrip = false, nextId = 0, latest = null, place = '', tollUnknown = false, stale = false, fareEdited = false;
  function newSegment() {
    const now = new Date(), pad = n => String(n).padStart(2, '0');
    return {start:'', end:'', carType:'1', date:`${now.getFullYear()}-${pad(now.getMonth()+1)}-${pad(now.getDate())}`, time:`${pad(now.getHours())}:${pad(now.getMinutes())}`, fare:'', same:true, back:''};
  }
  function readSegment(row) {
    const segment = {};
    row.querySelectorAll('[data-field]').forEach(el => { segment[el.dataset.field] = el.type === 'checkbox' ? el.checked : el.value; });
    return segment;
  }
  function read() {
    const data = {roundtrip, place, tollUnknown, excludeDriver:$('exclude-driver').checked, segments:Array.from($('segments').children, readSegment)};
    ['distance','efficiency','price','other','people','unit'].forEach(id => { data[id] = $(id).value; });
    return data;
  }
  function addSegment(value = newSegment()) {
    const id = 'segment-' + nextId++;
    const row = document.createElement('section'); row.className = 'segment'; row.setAttribute('aria-labelledby', id + '-title');
    row.innerHTML = `<div class="segment-head"><h3 id="${id}-title"></h3><button type="button" class="btn btn-secondary" data-action="remove">削除</button></div>
      <label for="${id}-fare" data-fare-label>料金（円）</label><input id="${id}-fare" data-field="fare" type="number" min="0" step="1" inputmode="numeric" placeholder="0"><p class="note">金額が分かっているなら、ここだけ直せばOKです。</p>
      <div data-return hidden><label class="check" for="${id}-same"><input id="${id}-same" data-field="same" type="checkbox" checked>帰りも同じ料金</label><div data-back hidden><label for="${id}-back">帰りの料金（円）</label><input id="${id}-back" data-field="back" type="number" min="0" step="1" inputmode="numeric" placeholder="0"></div></div>
      <details><summary>分からないときは、ドラぷらで調べる</summary>
      <div class="row"><div><label for="${id}-start">高速に乗る場所（IC）</label><input id="${id}-start" data-field="start" type="text" placeholder="例：港北"></div><div><label for="${id}-end">高速を降りる場所（IC）</label><input id="${id}-end" data-field="end" type="text" placeholder="例：仙台南"></div></div>
      <div class="btn-row"><button type="button" class="btn btn-secondary" data-action="swap" aria-label="乗る場所と降りる場所を入れ替える">⇅ 入れ替え</button></div>
      <label for="${id}-car">車種</label><select id="${id}-car" data-field="carType"><option value="0">軽自動車等</option><option value="1">普通車</option><option value="2">中型車</option><option value="3">大型車</option><option value="4">特大車</option></select>
      <div class="row"><div><label for="${id}-date">利用する日</label><input id="${id}-date" data-field="date" type="date"></div><div><label for="${id}-time">利用する時刻</label><input id="${id}-time" data-field="time" type="time" step="60"></div></div>
      <button type="button" class="btn btn-secondary search" data-action="search" aria-describedby="${id}-search-note" disabled>公式サイトで料金を調べる（外部）</button><p class="btn-note" id="${id}-search-note" data-note>乗る場所と降りる場所を入れると押せます</p>
      <p class="note">NEXCO東日本の「ドラぷら」が新しいタブで開きます。車種を変えただけでは金額は変わりません。出てきた料金を、上の「料金」に入れてください。</p></details>`;
    row.querySelectorAll('[data-field]').forEach(el => { if (value[el.dataset.field] !== undefined) { if (el.type === 'checkbox') el.checked = value[el.dataset.field]; else el.value = value[el.dataset.field]; } });
    $('segments').append(row);
    return row;
  }
  function update() {
    const count = number($('people').value);
    $('exclude-driver').disabled = !Number.isInteger(count) || count < 2 || count > 20;
    if ($('exclude-driver').disabled) $('exclude-driver').checked = false;
    $('driver-note').textContent = $('exclude-driver').disabled ? '人数が2人以上になると選べます。' : 'オンにすると、全員の人数から1人引いて割ります。';
    const data = read(); latest = calculate(data);
    const checks = {
      distance:[number(data.distance) > 0 && Number.isFinite(number(data.distance)), '距離は0より大きい数で入れてください。'],
      efficiency:[number(data.efficiency) > 0 && Number.isFinite(number(data.efficiency)), '燃費は0より大きい数で入れてください。'],
      price:[number(data.price) >= 0 && Number.isFinite(number(data.price)), 'ガソリンの値段は0以上の数で入れてください。'],
      other:[Number.isSafeInteger(number(data.other,true)) && number(data.other,true) >= 0, 'その他は0以上の整数で入れてください。'],
      people:[Number.isInteger(count) && count >= 1 && count <= 20, '人数は1〜20人で入れてください。']
    };
    Object.entries(checks).forEach(([id, [valid, message]]) => fieldError($(id), valid ? '' : message));
    $('oneway').setAttribute('aria-selected', String(!roundtrip)); $('roundtrip').setAttribute('aria-selected', String(roundtrip));
    $('oneway').tabIndex = roundtrip ? -1 : 0; $('roundtrip').tabIndex = roundtrip ? 0 : -1;
    Array.from($('segments').children).forEach((row, i) => {
      const s = data.segments[i], url = buildUrl(s);
      row.querySelector('h3').textContent = `区間 ${i + 1}`;
      row.querySelector('[data-action="remove"]').setAttribute('aria-label', `区間${i + 1}を削除`);
      row.querySelector('[data-action="search"]').disabled = !url;
      const note = row.querySelector('[data-note]'); note.hidden = !!url;
      note.textContent = !s.start.trim() || !s.end.trim() ? '乗る場所と降りる場所を入れると押せます' : '利用する日時と車種を確認してください。';
      row.querySelector('[data-return]').hidden = !roundtrip;
      row.querySelector('[data-back]').hidden = !roundtrip || s.same;
      row.querySelector('[data-fare-label]').textContent = roundtrip ? '行きの料金（円）' : '料金（円）';
      ['fare','back'].forEach(key => {
        const el = row.querySelector(`[data-field="${key}"]`), value = number(el.value,true);
        const active = key === 'fare' || (roundtrip && !s.same);
        fieldError(el, active && (!Number.isSafeInteger(value) || value < 0) ? '料金は0以上の整数で入れてください。' : '');
      });
      ['start','end','date','time','carType'].forEach(key => {
        const el = row.querySelector(`[data-field="${key}"]`);
        let message = '';
        if (!el.value.trim()) message = {start:'高速に乗る場所を入れてください。',end:'高速を降りる場所を入れてください。',date:'利用する日を入れてください。',time:'時刻を入れてください。',carType:'車種を選んでください。'}[key];
        else if (['date','time'].includes(key) && !buildUrl({start:'確認',end:'確認',carType:'1',date:key === 'date' ? s.date : '2026-12-24',time:key === 'time' ? s.time : '12:00'})) message = key === 'date' ? '利用する日を確認してください。' : '時刻を確認してください。';
        fieldError(el,message);
      });
    });
    const people = number(data.people);
    $('minus').disabled = !Number.isInteger(people) || people <= 1 || people > 20;
    $('plus').disabled = !Number.isInteger(people) || people >= 20 || people < 1;
    $('empty').hidden = !!latest;
    $('empty').textContent = !data.distance || !data.people ? '距離と人数を入れると、ここに1人分が出ます。' : '入力欄を確認してください。金額が大きすぎる場合は、小さくしてください。';
    $('result-values').hidden = !latest; $('stale').hidden = !stale; $('copy').disabled = !latest || stale; $('copy-note').hidden = !!latest && !stale;
    $('copy-note').textContent = stale ? 'ルートを調べ直すと押せます。' : '距離と人数を入れて結果が出ると押せます。';
    $('copy-status').textContent = ''; $('manual-copy').hidden = true;
    if (latest) {
      ['fuel','toll','other','total'].forEach(key => { $(key + '-result').textContent = fmt(latest[key]) + '円'; });
      if (tollMissing(data)) $('toll-result').textContent = latest.toll ? fmt(latest.toll) + '円（入っていない分あり）' : 'まだ入っていません';
      $('liters-result').textContent = `走る距離 ${fmt(latest.km)}km・使うガソリン 約${latest.liters.toLocaleString('ja-JP', {maximumFractionDigits:2})}L`;
      $('person-result').innerHTML = `<small>${count === 1 ? '合計' : '1人あたり'}</small> ${fmt(latest.perPerson)}円`;
      $('surplus-result').textContent = count === 1 ? 'まだ1人です。人数を入れると、1人分が出ます。' : `${data.excludeDriver ? '運転した人を除く' : ''}${latest.people}人で割っています。${latest.surplus ? `全員から集めると、${fmt(latest.surplus)}円余ります。` : ''}`;
      $('settings-result').textContent = `燃費 1Lで${data.efficiency}km、ガソリン1L ${data.price}円で計算しています。`;
    }
  }
  function setTrip(value) { if (roundtrip === value) return; roundtrip = value; update(); document.dispatchEvent(new CustomEvent('kaikit:trip', {detail:value})); }
  $('oneway').addEventListener('click', () => setTrip(false)); $('roundtrip').addEventListener('click', () => setTrip(true));
  $('oneway').parentElement.addEventListener('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault(); setTrip(event.key === 'Home' ? false : event.key === 'End' ? true : !roundtrip); $(roundtrip ? 'roundtrip' : 'oneway').focus();
  });
  $('cost-form').addEventListener('submit', e => e.preventDefault());
  const onEdit = event => {
    touched.add(event.target.id);
    // 距離や高速代を手で直したら、その金額で計算する（調べ直しを待たない）
    if (['fare','back'].includes(event.target.dataset.field)) fareEdited = true;
    if (stale && (event.target.id === 'distance' || ['fare','back'].includes(event.target.dataset.field))) { stale = false; place = ''; }
    update();
  };
  document.addEventListener('kaikit:stale', () => { stale = true; update(); });
  $('cost-form').addEventListener('input', onEdit); $('cost-form').addEventListener('change', onEdit);
  $('add-segment').addEventListener('click', () => { const row = addSegment(); update(); row.querySelector('input').focus(); });
  $('segments').addEventListener('click', event => {
    const button = event.target.closest('[data-action]'); if (!button) return;
    const row = button.closest('.segment');
    if (button.dataset.action === 'remove') { row.remove(); update(); $('add-segment').focus(); }
    if (button.dataset.action === 'swap') { const start = row.querySelector('[data-field="start"]'), end = row.querySelector('[data-field="end"]'); [start.value, end.value] = [end.value, start.value]; update(); }
    if (button.dataset.action === 'search') { const url = buildUrl(readSegment(row)); if (url) window.open(url, '_blank', 'noopener,noreferrer'); }
  });
  ['minus','plus'].forEach(id => $(id).addEventListener('click', () => { $('people').value = number($('people').value) + (id === 'minus' ? -1 : 1); update(); }));
  $('copy').addEventListener('click', async () => {
    if (!latest) return;
    const text = copyText(read(), latest);
    try { await navigator.clipboard.writeText(text); $('copy-status').textContent = 'コピーしました。LINEなどに貼ってください。'; }
    catch (_) { $('manual-copy').hidden = false; $('copy-text').value = text; $('copy-text').focus(); $('copy-text').select(); $('copy-status').textContent = '下の文を選んでコピーしてください。'; }
  });
  // 地図で調べたルートを受け取る（detailが空なら、前のルートの金額を消す）。高速代はルート全体の金額なので、区間は1つに作り直す（足し過ぎ防止）
  document.addEventListener('kaikit:route', ({detail}) => {
    if (!detail && !place) { stale = false; update(); return; } // 手で入れた数字は消さない
    const yen = value => value === null || value === undefined ? '' : String(value);
    place = detail ? detail.text : ''; tollUnknown = !!detail && (detail.toll === null || detail.back === null);
    $('toll-reset').hidden = !(detail && fareEdited); fareEdited = false; stale = false;
    $('distance').value = detail ? detail.km : '';
    $('segments').replaceChildren(); addSegment(detail ? {...newSegment(), fare:yen(detail.toll), same:detail.back === undefined, back:yen(detail.back)} : newSegment());
    update();
  });
  addSegment(); update();
})();
