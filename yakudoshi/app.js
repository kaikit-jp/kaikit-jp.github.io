(() => {
  'use strict';
  const $ = id => document.getElementById(id), calc = window.Yakudoshi;
  const currentYear = new Date().getFullYear();
  let targetYear = currentYear, sex = 'male';
  const tabs = [...document.querySelectorAll('[role="tab"]')];
  tabs.forEach((tab, i) => { tab.textContent = (i ? '来年' : '今年') + '（' + (currentYear + i) + '年）'; });
  $('birth').max = String(currentYear);
  function updateEraOptions() {
    const maximum = {showa: 64, heisei: 31, reiwa: currentYear - 2018}[$('era').value] || 64;
    [...$('eraYear').options].forEach(option => { option.hidden = option.disabled = Number(option.value) > maximum; });
    if (Number($('eraYear').value) > maximum) $('eraYear').value = '';
  }
  function syncEra() {
    const y = Number($('birth').value);
    if (!Number.isInteger(y) || y < 1926 || y > currentYear) {
      $('era').value = ''; $('eraYear').value = ''; updateEraOptions(); return;
    }
    $('era').value = y >= 2019 ? 'reiwa' : y >= 1989 ? 'heisei' : 'showa';
    $('eraYear').value = String(y - (y >= 2019 ? 2019 : y >= 1989 ? 1989 : 1926) + 1);
    updateEraOptions();
  }
  function save() {
    try { localStorage.setItem('kaikit_yakudoshi', JSON.stringify({birth: $('birth').value, sex})); } catch (_) {}
  }
  function clearResult(message = '') {
    $('result').hidden = true; $('empty').hidden = false; $('error').textContent = message;
  }
  function show(reportError = false) {
    const birth = Number($('birth').value);
    if (!$('birth').value || !Number.isInteger(birth) || birth < 1926 || birth > currentYear) {
      clearResult(reportError ? '生まれ年は1926年から今年までの整数で入れてください。' : ''); return;
    }
    const data = calc.calculate(birth, sex, targetYear), hit = data.current;
    $('empty').hidden = true; $('result').hidden = false; $('error').textContent = '';
    $('resultYear').textContent = targetYear + '年の結果';
    $('status').textContent = hit ? (hit.major ? '大厄（本厄）' : hit.phase) : '厄年ではない';
    $('age').textContent = '数え年 ' + data.age + '歳';
    $('next').textContent = hit ? (hit.regional ? '女性の61歳は、地域によって厄年とします。' : '') : data.next ? '次の厄年は' + data.next.year + '年（数え年' + data.next.age + '歳・' + data.next.phase + '）' + (data.next.regional ? '。女性の61歳は、地域によって厄年とします。' : '') : 'この早見表にある厄年は、すべて過ぎています。';
    $('personalBody').replaceChildren();
    calc.ages[sex].forEach(mainAge => {
      const tr = document.createElement('tr');
      const heading = document.createElement('th'); heading.scope = 'row';
      heading.textContent = mainAge + '歳' + (mainAge === (sex === 'male' ? 42 : 33) ? '（大厄）' : '') + (sex === 'female' && mainAge === 61 ? '※' : '');
      tr.append(heading);
      data.list.filter(item => item.mainAge === mainAge).forEach(item => {
        const td = document.createElement('td'); td.textContent = calc.yearLabel(item.year);
        if (item.year === targetYear) { td.className = 'selected-year'; const mark = document.createElement('span'); mark.className = 'current-mark'; mark.textContent = '調べる年'; td.append(mark); }
        tr.append(td);
      });
      $('personalBody').append(tr);
    });
    $('regionalNote').hidden = sex !== 'female'; save();
  }
  $('birth').addEventListener('input', () => { syncEra(); show(); });
  function eraChanged() {
    updateEraOptions();
    // 元号と年がそろうまで、入力済みの西暦と結果を保つ。
    if (!$('era').value || !$('eraYear').value) {
      $('error').textContent = ''; return;
    }
    const y = calc.fromEra($('era').value, Number($('eraYear').value));
    if (y === null) return;
    $('birth').value = String(y);
    show();
  }
  $('era').addEventListener('change', eraChanged); $('eraYear').addEventListener('change', eraChanged);
  document.querySelectorAll('[data-sex]').forEach(button => button.addEventListener('click', () => {
    sex = button.dataset.sex;
    document.querySelectorAll('[data-sex]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
    show(); save();
  }));
  function selectTab(i) {
    targetYear = currentYear + i;
    tabs.forEach((tab, n) => { tab.setAttribute('aria-selected', String(n === i)); tab.tabIndex = n === i ? 0 : -1; });
    $('yearPanel').setAttribute('aria-labelledby', tabs[i].id); show();
  }
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => selectTab(i));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - i;
      selectTab(next); tabs[next].focus();
    });
  });
  $('form').addEventListener('submit', event => { event.preventDefault(); show(true); });
  try {
    const saved = JSON.parse(localStorage.getItem('kaikit_yakudoshi'));
    if (saved && Number.isInteger(Number(saved.birth)) && Number(saved.birth) >= 1926 && Number(saved.birth) <= currentYear) $('birth').value = saved.birth;
    if (saved && ['male', 'female'].includes(saved.sex)) sex = saved.sex;
  } catch (_) {}
  document.querySelectorAll('[data-sex]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sex === sex)));
  syncEra(); show();
})();
