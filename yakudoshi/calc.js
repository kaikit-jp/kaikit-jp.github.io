(function (root) {
  'use strict';
  const ages = {male: [25, 42, 61], female: [19, 33, 37, 61]};
  function wareki(year) {
    const [name, start] = year >= 2019 ? ['令和', 2019] : year >= 1989 ? ['平成', 1989] : year >= 1926 ? ['昭和', 1926] : ['', 0];
    if (!name) return '';
    const n = year - start + 1;
    return name + (n === 1 ? '元' : n) + '年';
  }
  function yearLabel(year) {
    const era = wareki(year);
    return year + '年' + (era ? '（' + era + '）' : '');
  }
  function fromEra(era, n) {
    const ranges = {showa: [1926, 64], heisei: [1989, 31], reiwa: [2019, Infinity]};
    const range = ranges[era];
    return range && Number.isInteger(n) && n >= 1 && n <= range[1] ? range[0] + n - 1 : null;
  }
  function timeline(birth, sex) {
    if (!Number.isInteger(birth) || !ages[sex]) throw new RangeError('入力を確認してください');
    return ages[sex].flatMap(mainAge => [-1, 0, 1].map(offset => ({
      year: birth + mainAge + offset - 1, age: mainAge + offset, mainAge,
      phase: offset === -1 ? '前厄' : offset === 1 ? '後厄' : '本厄',
      major: offset === 0 && mainAge === (sex === 'male' ? 42 : 33),
      regional: sex === 'female' && mainAge === 61
    })));
  }
  function calculate(birth, sex, year) {
    if (!Number.isInteger(year) || birth < 1926 || birth > year) throw new RangeError('生まれ年を確認してください');
    const list = timeline(birth, sex);
    return {age: year - birth + 1, current: list.find(item => item.year === year) || null,
      next: list.find(item => item.year > year) || null, list};
  }
  const api = {ages, wareki, yearLabel, fromEra, timeline, calculate};
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Yakudoshi = api;
})(typeof globalThis === 'object' ? globalThis : this);
