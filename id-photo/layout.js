(function (root) {
  'use strict';
  const DPI = 300, mm = value => value * DPI / 25.4;
  const paper = {width:1051, height:1500}, margin = Math.ceil(mm(4)), gap = Math.ceil(mm(2));
  // 下部は物差しと用途名のために確保。写真は回転せず、格子状に中央へそろえる。
  function layout(heightMM, widthMM) {
    if (![heightMM,widthMM].every(n => Number.isFinite(n) && n > 0)) return null;
    const width = Math.round(mm(widthMM)), height = Math.round(mm(heightMM));
    if (!width || !height) return null;
    const areaW = paper.width - margin * 2, areaH = paper.height - margin * 2 - Math.ceil(mm(4));
    const columns = Math.floor((areaW + gap) / (width + gap));
    const rows = Math.floor((areaH + gap) / (height + gap));
    const usedW = columns * width + (columns - 1) * gap;
    const usedH = rows * height + (rows - 1) * gap;
    const startX = margin + Math.floor((areaW - usedW) / 2);
    const startY = margin + Math.floor((areaH - usedH) / 2);
    const positions = [];
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        positions.push({x:startX + column * (width + gap),y:startY + row * (height + gap),width,height,rotated:false});
      }
    }
    return {width,height,positions,paper,margin,gap};
  }
  function cover(iw, ih, fw, fh, zoom, x, y) {
    const scale = Math.max(fw / iw,fh / ih) * zoom;
    const dx = Math.max(0,(iw * scale - fw) / 2), dy = Math.max(0,(ih * scale - fh) / 2);
    return {scale,x:Math.max(-dx,Math.min(dx,x)) || 0,y:Math.max(-dy,Math.min(dy,y)) || 0};
  }
  const api = {layout,cover,mm};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.IDPhoto = api;
})(typeof window === 'undefined' ? globalThis : window);
