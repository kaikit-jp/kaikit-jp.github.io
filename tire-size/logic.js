/* ブラウザと検算で同じ計算を使う。 */
(function (root) {
  'use strict';
  const widths = Array.from({length:41}, (_, i) => 135 + i * 5);
  const aspects = Array.from({length:13}, (_, i) => 25 + i * 5);
  const rims = Array.from({length:11}, (_, i) => 12 + i);
  const valid = t => t && widths.includes(t.width) && aspects.includes(t.aspect) && rims.includes(t.rim);
  const diameter = t => t.rim * 25.4 + t.width * t.aspect / 100 * 2;
  const name = t => `${t.width}/${t.aspect}R${t.rim}`;
  const fixed = n => (Math.round((Math.abs(n) + 1e-9) * 10) / 10).toFixed(1);
  function parse(text) {
    const normalized = text.normalize('NFKC').trim();
    const match = normalized.match(/^(\d{3})\s*\/\s*(\d{2})\s*(?:ZR|R)\s*(\d{2})(?=$|\s|\d{2,3}[A-Z])/i);
    if (!match) return null;
    const t = {width:Number(match[1]), aspect:Number(match[2]), rim:Number(match[3])};
    return valid(t) ? t : null;
  }
  function compare(current, target) {
    const before = diameter(current), after = diameter(target), diff = after - before;
    return {before, after, diff, percent:diff / before * 100, height:diff / 2,
      speeds:[40,60,80,100].map(display => ({display, actual:display * after / before}))};
  }
  function candidates(current, rim) {
    if (!valid(current) || !rims.includes(rim)) return [];
    const base = diameter(current), items = [];
    widths.forEach(width => aspects.forEach(aspect => {
      if (width < 155 || width > 285 || Math.abs(width - current.width) > 30 || aspect < 30 || aspect > 80) return;
      if (width === current.width && aspect === current.aspect && rim === current.rim) return;
      const t = {width,aspect,rim}, size = diameter(t), diff = size - base, percent = diff / base * 100;
      if (Math.abs(percent) <= 2 + 1e-10) items.push({...t, size, diff, percent});
    }));
    return items.sort((a,b) => Math.abs(a.diff)-Math.abs(b.diff) || a.width-b.width || a.aspect-b.aspect).slice(0,10);
  }
  const api = {widths,aspects,rims,valid,diameter,name,fixed,parse,compare,candidates};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.TireSize = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
