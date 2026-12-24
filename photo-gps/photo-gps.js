/* 写真のバイト列だけを扱う。ブラウザとNodeの確認で同じ処理を使う。 */
(function (root) {
  'use strict';
  const fail = () => { throw new Error('撮影情報か写真のファイルを読み取れませんでした。'); };
  function formatCapturedDate(value) {
    if (!value) return '記録なし';
    const match = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(value);
    if (!match) return '読み取れません';
    const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
    const date = new Date(0);
    date.setUTCFullYear(year, month - 1, day); date.setUTCHours(hour, minute, second, 0);
    if (year < 1 || date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day || date.getUTCHours() !== hour || date.getUTCMinutes() !== minute || date.getUTCSeconds() !== second) return '読み取れません';
    return year + '年' + month + '月' + day + '日 ' + hour + ':' + match[5];
  }
  const ascii = (a, start, end) => String.fromCharCode(...a.subarray(start, end));
  const starts = (a, text) => a.length >= text.length && ascii(a, 0, text.length) === text;
  function join(parts) {
    const out = new Uint8Array(parts.reduce((n, a) => n + a.length, 0));
    let p = 0; for (const a of parts) { out.set(a, p); p += a.length; } return out;
  }
  function exif(a) {
    if (starts(a, 'Exif\0\0')) a = a.subarray(6);
    const v = new DataView(a.buffer, a.byteOffset, a.byteLength);
    function check(p, n) { if (!Number.isSafeInteger(p) || p < 0 || p + n > a.length) fail(); }
    check(0, 8);
    const order = ascii(a, 0, 2), little = order === 'II';
    if (!little && order !== 'MM') fail();
    const u16 = p => { check(p, 2); return v.getUint16(p, little); };
    const u32 = p => { check(p, 4); return v.getUint32(p, little); };
    if (u16(2) !== 42) fail();
    const out = {gps:false, orientation:1, date:'', model:''};
    const seen = new Set(); let entries = 0, orientationSeen = false;
    const sizes = {1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8,13:4};
    function directory(p, kind, depth) {
      if (!p) return;
      if (depth > 8 || seen.has(p)) fail(); seen.add(p);
      const n = u16(p); entries += n; if (entries > 4096) fail();
      check(p + 2, n * 12 + 4);
      const gps = {};
      for (let i = 0; i < n; i++) {
        const e = p + 2 + i * 12, tag = u16(e), type = u16(e + 2), count = u32(e + 4);
        const size = sizes[type]; if (!size) fail();
        const bytes = count * size, pos = bytes <= 4 ? e + 8 : u32(e + 8); check(pos, bytes);
        const text = () => { if (type !== 2 || count > 4096) fail(); return ascii(a, pos, pos + count).replace(/\0.*$/s, '').trim(); };
        const pointer = () => { if ((type !== 4 && type !== 13) || count !== 1) fail(); return u32(pos); };
        if (kind === 'gps') {
          if (tag === 1 || tag === 3) gps[tag] = text();
          if (tag === 2 || tag === 4) {
            if (type !== 5 || count !== 3) continue;
            const parts = [];
            for (let k = 0; k < 3; k++) { const d = u32(pos + k * 8 + 4); parts.push(d ? u32(pos + k * 8) / d : NaN); }
            gps[tag] = parts;
          }
        } else {
          if (tag === 0x112 && kind === 'main') {
            if (type !== 3 || count !== 1) fail(); const o = u16(pos);
            if (o < 1 || o > 8 || (orientationSeen && o !== out.orientation)) fail();
            out.orientation = o; orientationSeen = true;
          }
          if (tag === 0x110 && kind === 'main') out.model = text();
          if (tag === 0x132 && !out.date) out.date = text();
          if (tag === 0x9003) out.date = text();
          if (tag === 0x8825) { out.gps = true; directory(pointer(), 'gps', depth + 1); }
          if (tag === 0x8769 || tag === 0xa005) directory(pointer(), 'extra', depth + 1);
        }
      }
      if (kind === 'gps') {
        function coordinate(parts, ref, limit, negative, positive) {
          if (!parts || ![negative, positive].includes(ref) || parts.some(x => !Number.isFinite(x) || x < 0) || parts[1] >= 60 || parts[2] >= 60) return null;
          const x = parts[0] + parts[1] / 60 + parts[2] / 3600;
          return x <= limit ? x * (ref === negative ? -1 : 1) : null;
        }
        out.latitude = coordinate(gps[2], gps[1], 90, 'S', 'N');
        out.longitude = coordinate(gps[4], gps[3], 180, 'W', 'E');
      }
      const next = u32(p + 2 + n * 12);
      if (next) directory(next, 'thumbnail', depth + 1);
    }
    directory(u32(4), 'main', 0); return out;
  }
  function orientationExif(o) {
    return new Uint8Array([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,o,0,0,0,0,0,0,0]);
  }
  function jpeg(a) {
    if (a[0] !== 255 || a[1] !== 216) fail();
    const parts = [a.subarray(0, 2)], infos = []; let p = 2, ended = false, scans = 0;
    while (p < a.length) {
      const start = p;
      if (a[p++] !== 255) fail(); while (a[p] === 255) p++;
      const marker = a[p++];
      if (marker === 217) { parts.push(a.subarray(start, p)); ended = true; break; }
      if (marker === 0 || marker === 216 || marker === undefined) fail();
      if (marker === 1 || (marker >= 208 && marker <= 215)) { parts.push(a.subarray(start, p)); continue; }
      if (p + 2 > a.length) fail();
      const length = (a[p] << 8) | a[p + 1], end = p + length;
      if (length < 2 || end > a.length) fail();
      const payload = a.subarray(p + 2, end);
      if (marker === 225 && starts(payload, 'Exif\0\0')) infos.push(exif(payload));
      // APP1はExif・通常/拡張XMPを含めて除去。APP13はPhotoshop/IPTC。
      if (marker !== 225 && marker !== 237) parts.push(a.subarray(start, end));
      p = end;
      if (marker === 218) {
        scans++; const dataStart = p;
        while (p < a.length) {
          if (a[p] !== 255) { p++; continue; }
          let q = p + 1; while (a[q] === 255) q++;
          if (q >= a.length) fail();
          if (a[q] === 0 || (a[q] >= 208 && a[q] <= 215)) { p = q + 1; continue; }
          break;
        }
        parts.push(a.subarray(dataStart, p));
      }
    }
    if (!ended || !scans) fail();
    const info = {gps:false, orientation:1, date:'', model:''};
    if (infos.length) {
      Object.assign(info, infos[0]);
      for (const x of infos) {
        if (x.orientation !== info.orientation) fail();
        if (x.gps) Object.assign(info, {gps:true, latitude:x.latitude, longitude:x.longitude});
        if (!info.date) info.date = x.date; if (!info.model) info.model = x.model;
      }
    }
    if (info.orientation !== 1) parts.splice(1, 0, orientationExif(info.orientation));
    return {info, bytes:join(parts), kind:'jpeg', type:'image/jpeg'};
  }
  function crc32(a) {
    let c = 0xffffffff;
    for (const b of a) { c ^= b; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); }
    return (c ^ 0xffffffff) >>> 0;
  }
  function png(a) {
    if (a.length < 8 || ![137,80,78,71,13,10,26,10].every((x,i) => a[i] === x)) fail();
    const v = new DataView(a.buffer, a.byteOffset, a.byteLength), parts = [a.subarray(0,8)];
    const info = {gps:false,orientation:1,date:'',model:''}; let p = 8, ended = false, image = false, header = false;
    while (p + 12 <= a.length) {
      const n = v.getUint32(p), end = p + n + 12; if (end > a.length) fail();
      const name = ascii(a,p + 4,p + 8);
      if (!header && (name !== 'IHDR' || n !== 13)) fail(); header = true;
      if (crc32(a.subarray(p + 4,end - 4)) !== v.getUint32(end - 4)) fail();
      if (name === 'eXIf') {
        const x = exif(a.subarray(p + 8,end - 4));
        if (x.gps) Object.assign(info,{gps:true,latitude:x.latitude,longitude:x.longitude});
        if (!info.date) info.date = x.date; if (!info.model) info.model = x.model;
        info.sourceOrientation = x.orientation;
      }
      if (!['eXIf','tEXt','iTXt','zTXt'].includes(name)) parts.push(a.subarray(p,end));
      if (name === 'IDAT') image = true;
      p = end;
      if (name === 'IEND') { if (n !== 0) fail(); ended = true; break; }
    }
    if (!ended || !image) fail();
    return {info,bytes:join(parts),kind:'png',type:'image/png'};
  }
  function inspect(a) {
    if (!(a instanceof Uint8Array)) a = new Uint8Array(a);
    if (a[0] === 255 && a[1] === 216) return jpeg(a);
    if (a[0] === 137 && a[1] === 80) return png(a);
    fail();
  }
  function clean(a) {
    const result = inspect(a), verified = inspect(result.bytes);
    if (verified.info.gps || verified.info.orientation !== result.info.orientation) fail();
    // 付加情報の除去をもう一度適用しても、バイト列が変わらないことを確認する。
    if (verified.bytes.length !== result.bytes.length || verified.bytes.some((x,i) => x !== result.bytes[i])) fail();
    return result;
  }
  const api = {inspect,clean,exif,crc32,formatCapturedDate};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PhotoGPS = api;
})(typeof globalThis === 'undefined' ? this : globalThis);
