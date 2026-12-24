(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  let busy = false, outputs = [], libraryPromise;
  const previewUrls = new Set();
  function heicLibrary() {
    if (typeof window.heic2any === 'function') return Promise.resolve();
    if (!libraryPromise) libraryPromise = new Promise((resolve,reject) => {
      const script = document.createElement('script');
      const failed = () => reject(new Error('HEICの変換用プログラムを読み込めませんでした。通信環境を確認してページを開き直してください。'));
      const timer = setTimeout(failed, 30000);
      script.src = 'https://cdn.jsdelivr.net/npm/heic2any@0.0.4/dist/heic2any.min.js';
      script.integrity = 'sha384-OTofQ0MEeiSgh62havBcemCIK0gqj809wX6UA0uPISNMRnR6NZyCdGzX3SbLrgwL';
      script.crossOrigin = 'anonymous';
      script.onload = () => { clearTimeout(timer); typeof window.heic2any === 'function' ? resolve() : failed(); };
      script.onerror = () => { clearTimeout(timer); failed(); };
      document.head.append(script);
    });
    return libraryPromise;
  }
  function canShare() {
    try { return outputs.length > 0 && typeof navigator.share === 'function' && typeof navigator.canShare === 'function' && navigator.canShare({files:outputs.map(x => x.file)}); }
    catch (_) { return false; }
  }
  function controls() {
    $('choose').disabled = busy; $('files').disabled = busy;
    $('choose-note').hidden = !busy;
    $('choose').className = 'btn btn-wide ' + (outputs.length ? 'btn-secondary' : 'btn-primary');
    $('save-area').hidden = !$('results').children.length;
    $('save-all').disabled = busy || !outputs.length;
    $('clear').disabled = busy; $('clear-note').hidden = !busy;
    $('save-all').textContent = canShare() ? 'まとめて共有・保存' : '位置情報を消して保存';
    $('save-note').textContent = busy ? '処理が終わると保存できます。' : !outputs.length ? '保存できる写真がありません。別の写真を選んでください。' : canShare() ? '共有メニューで保存先を選んでください。iPhoneで「画像を保存」を選ぶと、写真アプリに保存されます。' : '位置情報を消した写真を、順番にダウンロードします。';
    for (const x of outputs) x.button.disabled = busy;
    for (const note of $('results').querySelectorAll('.saving-note')) note.hidden = !busy;
    $('results').setAttribute('aria-busy', String(busy));
  }
  function reset() {
    outputs.forEach(x => URL.revokeObjectURL(x.url)); outputs = [];
    previewUrls.forEach(url => URL.revokeObjectURL(url)); previewUrls.clear();
    $('results').replaceChildren(); $('empty').hidden = false; $('status').textContent = '';
  }
  function element(tag, text, className) {
    const el = document.createElement(tag); if (text) el.textContent = text; if (className) el.className = className; return el;
  }
  function download(x) {
    const a = document.createElement('a'); a.href = x.url; a.download = x.file.name;
    document.body.append(a); a.click(); a.remove();
    showComparison(x);
  }
  function showComparison(x) {
    x.comparison.textContent = x.heic ? '位置情報：確認できません → なし（JPGに変換しました）' : x.info.gps ? '位置情報：あり → なし（消しました）' : '位置情報：なし → なし（元からありません）';
    x.comparison.hidden = false;
  }
  function addPreview(li, blob, name) {
    const img = element('img', '', 'preview');
    img.width = 64; img.height = 64; img.alt = name + ' の小さな写真';
    const url = URL.createObjectURL(blob); previewUrls.add(url);
    const release = () => { if (previewUrls.delete(url)) URL.revokeObjectURL(url); };
    img.onload = release;
    img.onerror = () => { release(); img.replaceWith(element('p','小さな写真を表示できませんでした。','note')); };
    li.prepend(img); img.src = url;
  }
  function addInfo(li, info, heic) {
    const location = element('p', heic ? '位置情報：確認できません（HEICはJPGに変換して消します）' : '位置情報：' + (info.gps ? 'あり' : 'なし'), 'location' + (!heic && info.gps ? ' present' : ''));
    if (!heic && info.gps) {
      const known = info.latitude != null && info.longitude != null;
      location.append(element('span', known ? '緯度 ' + info.latitude.toFixed(6) + ' ／ 経度 ' + info.longitude.toFixed(6) : '緯度・経度の値は読み取れませんでした。', 'coordinates'));
      if (known) location.append(element('span', 'この場所が分かります', 'place-note'));
    }
    const dl = document.createElement('dl');
    for (const [label,value] of [['撮影日時',heic ? '確認できません' : PhotoGPS.formatCapturedDate(info.date)],['機種名',heic ? '確認できません' : info.model || '記録なし']]) dl.append(element('dt',label),element('dd',value));
    li.append(location,dl);
    if (info.sourceOrientation && info.sourceOrientation !== 1) li.append(element('p','このPNGは写真の向きが変わることがあります。保存後の向きを確認してください。','note'));
  }
  async function prepare(file) {
    const a = new Uint8Array(await file.arrayBuffer());
    const native = (a[0] === 255 && a[1] === 216) || (a[0] === 137 && a[1] === 80);
    const heic = !native && a.length >= 12 && String.fromCharCode(...a.subarray(4,8)) === 'ftyp' && (/\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf]/i.test(file.type));
    let source = a;
    if (heic) {
      await heicLibrary();
      const converted = await window.heic2any({blob:file,toType:'image/jpeg',quality:0.92,multiple:false});
      const blob = Array.isArray(converted) ? converted[0] : converted;
      if (!(blob instanceof Blob)) throw new Error('HEICをJPGに変換できませんでした。');
      source = new Uint8Array(await blob.arrayBuffer());
    }
    const result = PhotoGPS.clean(source);
    // 保存するBlob自体を読み直す。元ファイルの検査だけでは保存を許可しない。
    const blob = new Blob([result.bytes], {type:result.type});
    const saved = PhotoGPS.inspect(new Uint8Array(await blob.arrayBuffer()));
    if (saved.info.gps || saved.info.orientation !== result.info.orientation) throw new Error('削除後の位置情報を確認できませんでした。保存を止めました。');
    return {info:result.info,blob,heic,kind:result.kind};
  }
  async function run(list) {
    if (busy || !list.length) return;
    busy = true; reset(); $('empty').hidden = true; controls();
    const used = new Set(); let failed = 0;
    try {
      for (const file of Array.from(list)) {
        $('status').textContent = '写真を確認しています：' + file.name;
        const li = element('li', '', 'result'); li.append(element('h3', file.name)); $('results').append(li);
        try {
          const result = await prepare(file); addInfo(li,result.info,result.heic);
          addPreview(li,result.blob,file.name);
          const base = (file.name.replace(/\.[^.]+$/, '') || 'photo') + '-no-gps';
          const ext = result.kind === 'png' ? '.png' : '.jpg';
          let name = base + ext, suffix = 2;
          while (used.has(name.toLowerCase())) name = base + '-' + suffix++ + ext;
          used.add(name.toLowerCase());
          const out = new File([result.blob],name,{type:result.blob.type});
          const button = element('button','この写真の位置情報を消して保存','btn btn-secondary'); button.type = 'button';
          button.setAttribute('aria-label', file.name + ' の位置情報を消して保存');
          const note = element('p','処理が終わると保存できます。','btn-note saving-note');
          note.id = 'saving-note-' + outputs.length; button.setAttribute('aria-describedby',note.id);
          const comparison = element('p','','verified comparison'); comparison.hidden = true; comparison.setAttribute('aria-live','polite');
          const item = {file:out, url:URL.createObjectURL(out),button,comparison,info:result.info,heic:result.heic}; outputs.push(item);
          button.addEventListener('click',() => { if (!busy) { download(item); $('status').textContent = '保存を開始しました。ダウンロード先を確認してください。'; } });
          li.append(element('p','保存用の写真：位置情報なしを確認済み','verified'),button,note,comparison);
        } catch (error) {
          failed++; li.append(element('p','位置情報：確認できません','location present'));
          li.append(element('p',error.message || '写真を読み取れませんでした。別の写真を選んでください。','error'));
        }
        controls();
        await new Promise(resolve => setTimeout(resolve,0));
      }
      $('status').textContent = '確認が終わりました。保存できる写真：' + outputs.length + '枚' + (failed ? ' ／ 確認・変換できない写真：' + failed + '枚' : '') + '。';
    } finally { busy = false; $('files').value = ''; controls(); }
  }
  $('choose').addEventListener('click',() => $('files').click());
  $('files').addEventListener('change',e => { run(e.target.files); });
  $('clear').addEventListener('click',() => { if (!busy) { reset(); controls(); } });
  $('save-all').addEventListener('click',async () => {
    if (busy || !outputs.length) return;
    const share = canShare(); busy = true; controls();
    try {
      if (share) {
        await navigator.share({files:outputs.map(x => x.file)});
        outputs.forEach(showComparison);
        $('status').textContent = '共有画面を閉じました。保存先で写真を確認してください。';
      } else {
        for (let i = 0; i < outputs.length; i++) {
          download(outputs[i]); $('status').textContent = (i + 1) + '枚の保存を開始しました。';
          await new Promise(resolve => setTimeout(resolve,600));
        }
        $('status').textContent = 'ダウンロード先を確認してください。保存が始まらない写真は、写真ごとの保存ボタンを押してください。';
      }
    } catch (error) {
      $('status').textContent = error.name === 'AbortError' ? '共有をキャンセルしました。写真ごとの保存ボタンも使えます。' : 'まとめて共有できませんでした。写真ごとの保存ボタンを使ってください。';
    } finally { busy = false; controls(); }
  });
  window.addEventListener('pagehide',e => { if (!e.persisted) { outputs.forEach(x => URL.revokeObjectURL(x.url)); previewUrls.forEach(url => URL.revokeObjectURL(url)); previewUrls.clear(); } });
  controls();
})();
