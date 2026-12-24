(() => {
  'use strict';
  const $ = id => document.getElementById(id), {layout,cover,mm} = window.IDPhoto;
  const presets = {resume:[40,30,'履歴書'],license:[30,24,'運転免許の申請'],passport:[45,35,'パスポート'],myNumber:[45,35,'マイナンバーカード']};
  const crop = $('crop'), sheet = $('sheet'), single = document.createElement('canvas');
  let image = null, rotation = 0, zoom = 1, x = 0, y = 0, brightness = 1, plan = null;
  let busy = false, exporting = false, frame = 0, revision = 0, blobTimer, sheetBlob = null, singleBlob = null;
  const pointers = new Map(); let gesture = null;
  const libraryReady = new Promise(resolve => {
    if (typeof window.heic2any === 'function') { resolve(true); return; }
    const timer = setTimeout(() => resolve(false),30000);
    function finish() { clearTimeout(timer); resolve(typeof window.heic2any === 'function'); }
    $('heicLibrary').addEventListener('load',finish,{once:true});
    $('heicLibrary').addEventListener('error',finish,{once:true});
  });
  function size() { return presets[$('purpose').value] || [Number($('height-mm').value),Number($('width-mm').value),'自分で入力']; }
  function controls() {
    const ready = !!(image && plan && plan.positions.length && sheetBlob && singleBlob && !busy && !exporting);
    $('choose').disabled = busy || exporting; $('choose-note').hidden = !$('choose').disabled;
    $('choose-note').textContent = busy ? '写真を読み込んでいます。終わるまでお待ちください。' : '保存の処理が終わると写真を選べます。';
    $('choose').className = 'btn btn-wide ' + (image ? 'btn-secondary' : 'btn-primary');
    $('choose').textContent = image ? '写真を選び直す' : '写真を選ぶ';
    $('save-sheet').className = 'btn btn-wide ' + (image ? 'btn-primary' : 'btn-secondary');
    ['save-sheet','save-single'].forEach(id => { $(id).disabled = !ready; });
    $('save-note').hidden = ready; $('single-note').hidden = ready;
    const note = busy || exporting ? '処理が終わると保存できます。' : image && plan && plan.positions.length ? '保存用の画像を準備しています。' : '写真を選び、L判に入るサイズにすると保存できます。';
    $('save-note').textContent = note; $('single-note').textContent = note;
    $('share').hidden = !sheetBlob || !canShare(sheetBlob);
    $('share').disabled = !ready;
    $('minus').disabled = zoom <= 1; $('plus').disabled = zoom >= 5;
    $('minus').setAttribute('aria-describedby','zoom-note'); $('plus').setAttribute('aria-describedby','zoom-note');
    $('zoom-note').hidden = zoom < 5;
    $('zoom-note').textContent = zoom >= 5 ? 'これ以上は拡大できません。' : '';
    ['purpose','height-mm','width-mm','zoom','brightness','rotate','reset'].forEach(id => { $(id).disabled = busy || exporting; });
  }
  function canShare(blob) {
    try { return typeof navigator.canShare === 'function' && typeof navigator.share === 'function' && navigator.canShare({files:[new File([blob],filename(),{type:'image/jpeg'})]}); } catch (_) { return false; }
  }
  function dimensions() { const w = image.naturalWidth || image.width, h = image.naturalHeight || image.height; return rotation % 2 ? [h,w] : [w,h]; }
  function draw(ctx,w,h) {
    ctx.fillStyle = '#fff'; ctx.fillRect(0,0,w,h);
    const [iw,ih] = dimensions(), c = cover(iw,ih,crop.width,crop.height,zoom,x,y);
    x = c.x; y = c.y;
    ctx.save(); ctx.scale(w/crop.width,h/crop.height); ctx.translate(crop.width/2+x,crop.height/2+y);
    ctx.scale(c.scale,c.scale); ctx.rotate(rotation*Math.PI/2); ctx.filter = `brightness(${brightness})`;
    ctx.drawImage(image,-(image.naturalWidth || image.width)/2,-(image.naturalHeight || image.height)/2); ctx.restore();
  }
  function invalidate() {
    revision++; sheetBlob = null; singleBlob = null; clearTimeout(blobTimer); controls();
    if (!frame) frame = requestAnimationFrame(render);
  }
  function render() {
    frame = 0;
    if (!image || !plan || !plan.positions.length) return;
    draw(crop.getContext('2d'),crop.width,crop.height);
    single.width = plan.width; single.height = plan.height; draw(single.getContext('2d'),single.width,single.height);
    const ctx = sheet.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,sheet.width,sheet.height);
    for (const p of plan.positions) {
      ctx.drawImage(single,p.x,p.y);
      // 枠の外側に描く。写真だけの画像には線を入れない。
      ctx.strokeStyle = '#999'; ctx.lineWidth = 1; ctx.strokeRect(p.x-.5,p.y-.5,p.width+1,p.height+1);
    }
    const start = plan.margin, bottom = sheet.height - plan.margin, rulerY = bottom - mm(3);
    ctx.strokeStyle = '#555'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(start,rulerY); ctx.lineTo(start+mm(10),rulerY);
    for(let i=0;i<=10;i++){const rx=start+mm(i);ctx.moveTo(rx,rulerY);ctx.lineTo(rx,rulerY-(i%5===0?12:6));} ctx.stroke();
    ctx.fillStyle = '#444'; ctx.font = '18px sans-serif'; ctx.fillText('10mm',start,bottom-3);
    const [h,w,name] = size(); ctx.fillText(`${name} ${h}×${w}mm`,start+mm(15),bottom-3,sheet.width-plan.margin*2-mm(15));
    $('count').textContent = `${name}（縦${h}×横${w}mm）を ${plan.positions.length}枚 並べています。`;
    const version = revision;
    blobTimer = setTimeout(async () => {
      try {
        const [s,p] = await Promise.all([jpeg(sheet),jpeg(single)]);
        if (version !== revision) return;
        sheetBlob = s; singleBlob = p; controls();
      } catch (_) { if (version === revision) { $('status').textContent = '保存用の画像を作れませんでした。写真を選び直してみてください。'; controls(); } }
    },180);
  }
  async function jpeg(canvas) {
    const blob = await new Promise((resolve,reject) => canvas.toBlob(b => b && b.type === 'image/jpeg' ? resolve(b) : reject(new Error('jpeg')),'image/jpeg',.95));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // JFIF密度を300dpiにする。Canvas標準の96dpiを引き継がない。
    if(bytes[2]===255 && bytes[3]===224 && String.fromCharCode(...bytes.slice(6,11))==='JFIF\0') {
      bytes[13]=1; bytes[14]=1; bytes[15]=44; bytes[16]=1; bytes[17]=44;
    } else {
      const header = new Uint8Array([255,224,0,16,74,70,73,70,0,1,1,1,1,44,1,44,0,0]);
      return new Blob([bytes.slice(0,2),header,bytes.slice(2)],{type:'image/jpeg'});
    }
    return new Blob([bytes],{type:'image/jpeg'});
  }
  function applySize() {
    const isCustom = $('purpose').value === 'custom', passport = $('purpose').value === 'passport';
    $('custom-size').hidden = !isCustom; $('passport-guide').hidden = !passport; $('passport-note').hidden = !passport; $('face-guide').hidden = passport;
    const [h,w] = size();
    plan = layout(h,w);
    // 丸め後に枠へ入らない入力や小さすぎる入力も保存対象から外す。
    const valid = plan && plan.positions.length && h >= 25.4/300 && w >= 25.4/300;
    if (!valid) plan = null;
    $('size-note').textContent = !valid ? '縦と横に正の数を入れてください。余白と目盛りをあけてL判に収まるサイズにしてください。' : $('purpose').value === 'resume' ? '履歴書は一般的なサイズです。応募先の指定があればそちらに合わせてください。' : '背景や表情などの決まりは、下の出典から提出先の案内を確認してください。';
    if (plan) {
      const scale = 720/Math.max(plan.width,plan.height);
      crop.width = Math.max(1,Math.round(plan.width*scale)); crop.height = Math.max(1,Math.round(plan.height*scale));
      $('crop-wrap').style.aspectRatio = `${plan.width} / ${plan.height}`;
      $('crop-wrap').style.maxHeight = '460px'; $('crop-wrap').style.width = `min(100%, ${Math.min(320,460*plan.width/plan.height)}px)`;
    }
    x = y = 0; pointers.clear(); gesture = null;
    $('editor').hidden = !image || !plan; $('crop-empty').hidden = !!image;
    $('sheet-result').hidden = !image || !plan; $('sheet-empty').hidden = !!(image && plan);
    invalidate();
  }
  function reset() { rotation=0;zoom=brightness=1;x=y=0; $('zoom').value='1';$('brightness').value='1';invalidate(); }
  function setZoom(value,anchor) {
    const old = zoom; zoom = Math.max(1,Math.min(5,value));
    if (anchor) { x = anchor.x-(anchor.x-x)*zoom/old; y = anchor.y-(anchor.y-y)*zoom/old; }
    $('zoom').value = String(zoom); invalidate();
  }
  function local(event) { const r=crop.getBoundingClientRect();return {x:(event.clientX-r.left)/r.width*crop.width-crop.width/2,y:(event.clientY-r.top)/r.height*crop.height-crop.height/2}; }
  function startGesture() {
    const p=[...pointers.values()];
    if(!p.length){gesture=null;return;}
    const center=p.length>1?{x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2}:p[0];
    gesture={center,x,y,zoom,distance:p.length>1?Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y):0};
  }
  $('crop-wrap').addEventListener('pointerdown',e=>{if(!image || busy || exporting)return;e.preventDefault();$('crop-wrap').setPointerCapture(e.pointerId);pointers.set(e.pointerId,local(e));startGesture();});
  $('crop-wrap').addEventListener('pointermove',e=>{
    if(!pointers.has(e.pointerId)||!gesture)return;e.preventDefault();pointers.set(e.pointerId,local(e));const p=[...pointers.values()];
    const center=p.length>1?{x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2}:p[0];
    zoom=p.length>1&&gesture.distance?Math.max(1,Math.min(5,gesture.zoom*Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y)/gesture.distance)):gesture.zoom;
    const ratio=zoom/gesture.zoom;x=center.x-(gesture.center.x-gesture.x)*ratio;y=center.y-(gesture.center.y-gesture.y)*ratio;
    $('zoom').value=String(zoom);invalidate();
  });
  ['pointerup','pointercancel','lostpointercapture'].forEach(type=>$('crop-wrap').addEventListener(type,e=>{pointers.delete(e.pointerId);startGesture();}));
  $('crop-wrap').addEventListener('keydown',e=>{if(busy||exporting)return;const delta={ArrowLeft:[-8,0],ArrowRight:[8,0],ArrowUp:[0,-8],ArrowDown:[0,8]}[e.key];if(delta){e.preventDefault();x+=delta[0];y+=delta[1];invalidate();}});
  $('crop-wrap').addEventListener('wheel',e=>{if(busy||exporting)return;e.preventDefault();setZoom(zoom*(e.deltaY>0?.95:1.05),local(e));},{passive:false});
  $('zoom').addEventListener('input',()=>setZoom(Number($('zoom').value)));
  $('minus').addEventListener('click',()=>setZoom(zoom-.1)); $('plus').addEventListener('click',()=>setZoom(zoom+.1));
  $('brightness').addEventListener('input',()=>{brightness=Number($('brightness').value);invalidate();});
  $('rotate').addEventListener('click',()=>{rotation=(rotation+1)%4;x=y=0;pointers.clear();gesture=null;invalidate();});
  $('reset').addEventListener('click',reset); $('purpose').addEventListener('change',applySize);
  ['height-mm','width-mm'].forEach(id=>$(id).addEventListener('input',applySize));
  $('choose').addEventListener('click',()=>$('photo').click());
  function loadImage(blob){return new Promise((resolve,reject)=>{const url=URL.createObjectURL(blob),img=new Image();img.onload=()=>{URL.revokeObjectURL(url);resolve(img);};img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('decode'));};img.src=url;});}
  async function decode(file) {
    if(typeof createImageBitmap==='function'){try{return await createImageBitmap(file,{imageOrientation:'from-image'});}catch(_){}}
    try{return await loadImage(file);}catch(_){}
    if(!/\.(heic|heif)$/i.test(file.name)&&!/^image\/hei[cf]/i.test(file.type))throw new Error('decode');
    await libraryReady;if(typeof window.heic2any!=='function')throw new Error('library');
    const result=await window.heic2any({blob:file,toType:'image/png',multiple:false});return loadImage(Array.isArray(result)?result[0]:result);
  }
  $('photo').addEventListener('change',async()=>{
    const file=$('photo').files[0];if(!file||busy||exporting)return;busy=true;controls();$('status').textContent='写真を読み込んでいます。HEICは変換に時間がかかることがあります。';
    try{const next=await decode(file);if(image&&typeof image.close==='function')image.close();image=next;reset();applySize();$('status').textContent='写真を読み込みました。顔を枠に合わせてください。';}
    catch(error){$('status').textContent=error.message==='library'?'HEICの変換用プログラムを読み込めませんでした。通信環境を確認して開き直すか、JPGの写真を選んでください。':'写真を読み込めませんでした。別の写真やJPG形式で試してください。';}
    finally{busy=false;$('photo').value='';controls();}
  });
  function filename(singlePhoto=false){const now=new Date(),date=`${now.getFullYear()}${String(now.getMonth()+1).padStart(2,'0')}${String(now.getDate()).padStart(2,'0')}`;return `id-photo-${singlePhoto?'single':'L'}-${date}.jpg`;}
  function download(blob,name){const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);$('status').textContent='画像の保存を開始しました。ダウンロード先を確認してください。';}
  $('save-sheet').addEventListener('click',()=>{if(sheetBlob)download(sheetBlob,filename());});
  $('save-single').addEventListener('click',()=>{if(singleBlob)download(singleBlob,filename(true));});
  $('share').addEventListener('click',async()=>{
    if(!sheetBlob||exporting)return;const file=new File([sheetBlob],filename(),{type:'image/jpeg'});
    exporting=true;controls();try{await navigator.share({files:[file]});$('status').textContent='共有先で保存を確認してください。';}catch(e){if(e.name!=='AbortError')$('status').textContent='共有できませんでした。「L判の画像を保存」を使ってください。';}finally{exporting=false;controls();}
  });
  applySize();
})();
