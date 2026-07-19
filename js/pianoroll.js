/* ═══════════ 钢琴卷帘编辑器(含鼓写谱模式 / 多选 / 量化 / 人性化)═══════════
 * 交互:单击空白添加 · 点音符选中 · Ctrl/⌘+点加选 · Shift+拖框选 · 拖拽移动(多选整组)
 * 拖右缘改时值 · Alt+拖改力度 · 右键/Delete 删除 · 方向键移调/移动(Shift=八度)
 * Ctrl/⌘+A 全选 · Ctrl/⌘+C/V 复制粘贴 */
window.PianoRoll = (function(){
  const T = window.Theory, St = () => window.State, AE = () => window.AudioEngine;
  const KEYS_W = 64;
  let panel, canvas, cx, titleEl, snapSel;
  let secId = null, trkId = null;
  let pxPerBeat = 48, rowH = 14;
  let scrollX = 0, scrollY = 0;      // 像素
  let snap = .25, lastLen = 1;
  let selSet = new Set();            // 选中音符集合
  let drag = null;                   // {mode:'move'|'resize'|'marquee', ...}
  let copyBuf = null;                // 复制缓冲:[{p,s,d,v}] s 相对选区起点
  let rafOn = false, dirty = true;

  const isDrum = () => { const t = track(); return t && window.Samples.INSTRUMENTS[t.instrument] && window.Samples.INSTRUMENTS[t.instrument].perc; };
  const section = () => St().project.structure.find(s => s.id === secId);
  const track = () => St().project.tracks.find(t => t.id === trkId);
  const notes = () => St().notesFor(secId, trkId, true);
  const secBeats = () => section() ? St().sectionBeats(section()) : 16;

  // 行 ↔ 音高
  const PITCH_TOP = 108, PITCH_BOT = 21;
  function rowCount(){ return isDrum() ? T.DRUM_ORDER.length : (PITCH_TOP - PITCH_BOT + 1); }
  function pitchToRow(p){ return isDrum() ? T.DRUM_ORDER.indexOf(p) : (PITCH_TOP - p); }
  function rowToPitch(r){ return isDrum() ? T.DRUM_ORDER[r] : (PITCH_TOP - r); }

  const editable = () => document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA';

  function init(){
    panel = document.getElementById('pianoroll-panel');
    canvas = document.getElementById('pr-canvas');
    cx = canvas.getContext('2d');
    titleEl = document.getElementById('pr-title');
    snapSel = document.getElementById('pr-snap');
    snapSel.onchange = () => { snap = parseFloat(snapSel.value); };
    document.getElementById('pr-close').onclick = close;
    document.getElementById('pr-zoom-in').onclick = () => zoom(1.25);
    document.getElementById('pr-zoom-out').onclick = () => zoom(.8);
    document.getElementById('pr-selall').onclick = selectAll;
    document.getElementById('pr-quant').onclick = quantize;
    document.getElementById('pr-human').onclick = humanize;
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('contextmenu', onCtx);
    canvas.addEventListener('wheel', onWheel, { passive:false });
    window.addEventListener('resize', () => { fit(); dirty = true; });
    window.addEventListener('keydown', onKey);
    St().on('notes', () => dirty = true);
    St().on('project', () => { if(!panel.hidden && (!section() || !track())) close(); dirty = true; });
    St().on('playstate', () => dirty = true);
  }

  function zoom(f){ pxPerBeat = Math.max(14, Math.min(160, pxPerBeat * f)); dirty = true; }

  function open(sectionId, trackId){
    secId = sectionId; trkId = trackId;
    panel.hidden = false;
    rowH = isDrum() ? 20 : 14;
    fit();
    const t = track(), s = section();
    titleEl.textContent = `${t.name} · ${s.label}${s.bars ? ' (' + s.bars + '小节)' : ''}${isDrum() ? ' · 鼓写谱' : ''}`;
    const ns = notes();
    if(!isDrum()){
      const avg = ns.length ? ns.reduce((a,n) => a + n.p, 0) / ns.length : 65;
      scrollY = Math.max(0, pitchToRow(Math.round(avg)) * rowH - canvas.clientHeight / 2);
    }else scrollY = 0;
    scrollX = 0; selSet.clear(); dirty = true;
    St().emit('proll-open');
    if(!rafOn){ rafOn = true; requestAnimationFrame(loop); }
  }
  function close(){
    if(!panel || panel.hidden) return;
    panel.hidden = true; secId = trkId = null; selSet.clear();
    St().emit('proll-closed');
  }

  function fit(){
    if(panel.hidden) return;
    const r = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * dpr); canvas.height = Math.round(r.height * dpr);
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function loop(){
    if(panel.hidden){ rafOn = false; return; }
    if(dirty || AE().isPlaying){ draw(); dirty = false; }
    requestAnimationFrame(loop);
  }

  /* ── 绘制 ── */
  function draw(){
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if(!W || !section()) return;
    cx.clearRect(0,0,W,H);
    const bpb = St().beatsPerBar(), total = secBeats();
    const maxScrollY = Math.max(0, rowCount() * rowH - H);
    scrollY = Math.max(0, Math.min(maxScrollY, scrollY));

    // 行背景
    for(let r = Math.floor(scrollY / rowH); r <= Math.floor((scrollY + H) / rowH) && r < rowCount(); r++){
      const y = r * rowH - scrollY;
      const p = rowToPitch(r);
      let dark;
      if(isDrum()) dark = r % 2 === 1;
      else dark = [1,3,6,8,10].includes(p % 12);   // 黑键行
      cx.fillStyle = dark ? '#17171b' : '#1d1d22';
      cx.fillRect(KEYS_W, y, W - KEYS_W, rowH);
      if(!isDrum() && p % 12 === 0){ cx.fillStyle = '#2b2b31'; cx.fillRect(KEYS_W, y + rowH - 1, W - KEYS_W, 1); }
    }
    // 网格
    const startB = Math.floor(scrollX / pxPerBeat / snap) * snap;
    for(let b = startB; b <= total; b += snap){
      const x = KEYS_W + b * pxPerBeat - scrollX;
      if(x < KEYS_W) continue; if(x > W) break;
      const isBar = Math.abs(b % bpb) < 1e-9, isBeat = Math.abs(b % 1) < 1e-9;
      cx.fillStyle = isBar ? '#42424b' : isBeat ? '#303038' : '#25252b';
      cx.fillRect(x, 0, 1, H);
      if(isBar){
        cx.fillStyle = '#7b7b85'; cx.font = '9px ui-monospace,monospace';
        cx.fillText(String(Math.round(b / bpb) + 1), x + 3, 10);
      }
    }
    // 段落末尾之外区域
    const endX = KEYS_W + total * pxPerBeat - scrollX;
    if(endX < W){ cx.fillStyle = 'rgba(0,0,0,.4)'; cx.fillRect(endX, 0, W - endX, H); }

    // 音符
    const t = track();
    const col = t ? t.color : '#3d9fd6';
    for(const n of notes()){
      const r = pitchToRow(n.p); if(r < 0) continue;
      const x = KEYS_W + n.s * pxPerBeat - scrollX;
      const y = r * rowH - scrollY;
      const w = Math.max(4, n.d * pxPerBeat - 1);
      if(x + w < KEYS_W || x > W || y + rowH < 0 || y > H) continue;
      const isSel = selSet.has(n);
      cx.globalAlpha = .45 + .55 * (n.v / 127);
      cx.fillStyle = isSel ? '#ffffff' : col;
      if(isDrum()){
        const s = rowH * .68;
        cx.save(); cx.translate(x + s/2, y + rowH/2); cx.rotate(Math.PI/4);
        cx.fillRect(-s/2, -s/2, s, s);
        if(isSel){ cx.globalAlpha = 1; cx.strokeStyle = '#fff'; cx.lineWidth = 1.5; cx.strokeRect(-s/2, -s/2, s, s); }
        cx.restore();
      }else{
        roundRect(x, y + 1, w, rowH - 2, 3);
        cx.fill();
        cx.globalAlpha = 1; cx.fillStyle = 'rgba(0,0,0,.35)';
        cx.fillRect(x + w - 2, y + 2, 2, rowH - 4);   // 右缘手柄提示
        if(isSel){ cx.strokeStyle = '#fff'; cx.lineWidth = 1; roundRect(x, y + 1, w, rowH - 2, 3); cx.stroke(); }
      }
      cx.globalAlpha = 1;
    }

    // 框选矩形
    if(drag && drag.mode === 'marquee'){
      const x = Math.min(drag.x0, drag.x1), y = Math.min(drag.y0, drag.y1);
      const w = Math.abs(drag.x1 - drag.x0), h = Math.abs(drag.y1 - drag.y0);
      cx.fillStyle = 'rgba(10,132,255,.12)'; cx.fillRect(x, y, w, h);
      cx.strokeStyle = 'rgba(10,132,255,.7)'; cx.lineWidth = 1; cx.strokeRect(x + .5, y + .5, w, h);
    }

    // 播放头
    if(AE().isPlaying){
      const secStart = St().sectionStartBeat(St().project.structure.indexOf(section()));
      const rel = AE().currentBeat() - secStart;
      if(rel >= 0 && rel <= total){
        const x = KEYS_W + rel * pxPerBeat - scrollX;
        cx.fillStyle = '#ffd60a'; cx.fillRect(x, 0, 1.5, H);
      }
    }

    // 键盘列(最后画,盖住滚出的音符)
    cx.fillStyle = '#131316'; cx.fillRect(0, 0, KEYS_W, H);
    for(let r = Math.floor(scrollY / rowH); r <= Math.floor((scrollY + H) / rowH) && r < rowCount(); r++){
      const y = r * rowH - scrollY;
      const p = rowToPitch(r);
      if(isDrum()){
        cx.fillStyle = r % 2 ? '#1a1a1e' : '#1f1f24'; cx.fillRect(0, y, KEYS_W, rowH);
        cx.fillStyle = '#aaa'; cx.font = '9.5px ' + getComputedStyle(document.body).fontFamily;
        cx.fillText(T.DRUMS[p] || p, 4, y + rowH * .68, KEYS_W - 8);
      }else{
        const black = [1,3,6,8,10].includes(p % 12);
        cx.fillStyle = black ? '#232327' : '#e4e4e8';
        cx.fillRect(0, y, KEYS_W - 8, rowH);
        cx.fillStyle = '#0a0a0c'; cx.fillRect(0, y + rowH - 1, KEYS_W - 8, 1);
        if(p % 12 === 0){
          cx.fillStyle = black ? '#999' : '#555';
          cx.font = '9px ui-monospace,monospace';
          cx.fillText('C' + (Math.floor(p/12) - 1), KEYS_W - 26, y + rowH - 4);
        }
      }
    }
    cx.fillStyle = '#000'; cx.fillRect(KEYS_W - 1, 0, 1, H);
  }
  function roundRect(x, y, w, h, r){
    cx.beginPath();
    cx.moveTo(x+r, y); cx.arcTo(x+w, y, x+w, y+h, r); cx.arcTo(x+w, y+h, x, y+h, r);
    cx.arcTo(x, y+h, x, y, r); cx.arcTo(x, y, x+w, y, r); cx.closePath();
  }

  /* ── 交互 ── */
  function evPos(e){
    const r = canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function hitNote(pos){
    const arr = notes();
    for(let i = arr.length - 1; i >= 0; i--){
      const n = arr[i], row = pitchToRow(n.p); if(row < 0) continue;
      const x = KEYS_W + n.s * pxPerBeat - scrollX, y = row * rowH - scrollY;
      const w = isDrum() ? rowH * .8 : Math.max(6, n.d * pxPerBeat);
      if(pos.x >= x - 2 && pos.x <= x + w + 2 && pos.y >= y && pos.y <= y + rowH)
        return { n, edge: !isDrum() && pos.x > x + w - 6 };
    }
    return null;
  }
  const snapB = b => Math.round(b / snap) * snap;
  function posToBeat(pos){ return (pos.x - KEYS_W + scrollX) / pxPerBeat; }
  function posToPitch(pos){ return rowToPitch(Math.floor((pos.y + scrollY) / rowH)); }

  function groupOf(){ return [...selSet].map(n => ({ n, s0: n.s, p0: n.p })); }

  function onDown(e){
    if(e.button !== 0) return;
    const pos = evPos(e);
    if(pos.x < KEYS_W){ // 点键盘试听
      const p = posToPitch(pos);
      if(p != null) AE().previewNote(track().instrument, p, 96, .5);
      return;
    }
    const hit = hitNote(pos);
    if(hit){
      St().pushUndo();
      if(e.ctrlKey || e.metaKey){       // 加选/减选
        if(selSet.has(hit.n)) selSet.delete(hit.n); else selSet.add(hit.n);
        dirty = true; return;
      }
      if(!selSet.has(hit.n)){ selSet.clear(); selSet.add(hit.n); }
      drag = { mode: hit.edge ? 'resize' : 'move', note: hit.n,
        offBeat: posToBeat(pos) - hit.n.s, startP: hit.n.p, startS: hit.n.s,
        startD: hit.n.d, startV: hit.n.v, y0: pos.y, alt: e.altKey,
        group: groupOf(), moved: false };
    }else if(e.shiftKey){               // 框选
      drag = { mode:'marquee', x0: pos.x, y0: pos.y, x1: pos.x, y1: pos.y, add: e.ctrlKey || e.metaKey };
    }else{                              // 添加音符
      const b = snapB(posToBeat(pos)), p = posToPitch(pos);
      if(p == null || b < 0 || b >= secBeats()) { selSet.clear(); dirty = true; return; }
      St().pushUndo();
      const n = { p, s: b, d: isDrum() ? .25 : lastLen, v: 96 };
      notes().push(n);
      selSet.clear(); selSet.add(n);
      AE().previewNote(track().instrument, p, 96, .3);
      drag = { mode:'move', note:n, offBeat:0, startP:p, startS:b, startD:n.d, startV:96,
        y0:pos.y, alt:false, group: groupOf(), moved:true };
      St().markDirty('notes');
    }
    dirty = true;
  }
  function onMove(e){
    if(!drag) return;
    const pos = evPos(e);
    if(drag.mode === 'marquee'){
      drag.x1 = pos.x; drag.y1 = pos.y; dirty = true; return;
    }
    const n = drag.note;
    if(drag.mode === 'resize'){
      const end = snapB(posToBeat(pos));
      n.d = Math.max(snap, end - n.s);
      lastLen = n.d;
    }else if(drag.alt){
      const dv = Math.round(drag.startV - (pos.y - drag.y0));
      n.v = T.clamp(dv, 1, 127);
      titleEl.textContent = `力度: ${n.v}`;
    }else{
      const nb = snapB(posToBeat(pos) - drag.offBeat);
      const np = posToPitch(pos);
      const ds = T.clamp(nb, 0, Math.max(0, secBeats() - snap)) - drag.startS;
      const dp = (np != null && !isDrum()) ? np - drag.startP : 0;
      const dpDrum = (np != null && isDrum() && np !== n.p);
      for(const g of drag.group){       // 多选整组移动
        g.n.s = T.clamp(g.s0 + ds, 0, Math.max(0, secBeats() - snap));
        if(!isDrum()) g.n.p = T.clamp(g.p0 + dp, PITCH_BOT, PITCH_TOP);
      }
      if(dpDrum && drag.group.length === 1){ n.p = np; }
      if(ds !== 0 || dp !== 0 || dpDrum){
        if(dp !== 0 || dpDrum) AE().previewNote(track().instrument, n.p, n.v, .2);
        drag.moved = true;
      }
    }
    drag.moved = true;
    St().scheduleSave();
    dirty = true;
  }
  function onUp(){
    if(!drag) return;
    if(drag.mode === 'marquee'){
      const bx0 = posToBeat({ x: Math.min(drag.x0, drag.x1), y:0 });
      const bx1 = posToBeat({ x: Math.max(drag.x0, drag.x1), y:0 });
      const ry0 = Math.min(drag.y0, drag.y1), ry1 = Math.max(drag.y0, drag.y1);
      if(!drag.add) selSet.clear();
      for(const n of notes()){
        const r = pitchToRow(n.p); if(r < 0) continue;
        const y = r * rowH - scrollY;
        if(n.s + n.d >= bx0 && n.s <= bx1 && y + rowH >= ry0 && y <= ry1) selSet.add(n);
      }
      titleEl.textContent = selSet.size ? `已选 ${selSet.size} 个音符` : titleText();
    }else if(drag.moved) St().markDirty('notes');
    drag = null;
    dirty = true;
  }
  function titleText(){
    const t = track(), s = section();
    return t && s ? `${t.name} · ${s.label}` : '钢琴卷帘';
  }
  function onCtx(e){
    e.preventDefault();
    const hit = hitNote(evPos(e));
    if(hit){
      St().pushUndo();
      const arr = notes();
      const del = selSet.has(hit.n) ? selSet : new Set([hit.n]);
      for(const n of del){ const i = arr.indexOf(n); if(i >= 0) arr.splice(i, 1); }
      selSet.clear();
      St().markDirty('notes'); dirty = true;
    }
  }
  function onWheel(e){
    e.preventDefault();
    if(e.ctrlKey || e.metaKey){ zoom(e.deltaY < 0 ? 1.15 : .87); }
    else if(e.shiftKey){ scrollX = Math.max(0, scrollX + (e.deltaY || e.deltaX)); }
    else { scrollY += e.deltaY; scrollX = Math.max(0, scrollX + e.deltaX); }
    dirty = true;
  }

  /* ── 键盘:删除 / 全选 / 复制粘贴 / 方向键微调 ── */
  function onKey(e){
    if(panel.hidden || !editable()) return;
    const mod = e.metaKey || e.ctrlKey;
    if(e.key === 'Delete' || e.key === 'Backspace'){
      if(!selSet.size) return;
      St().pushUndo();
      const arr = notes();
      for(const n of selSet){ const i = arr.indexOf(n); if(i >= 0) arr.splice(i, 1); }
      selSet.clear(); St().markDirty('notes'); dirty = true;
    }else if(mod && e.code === 'KeyA'){
      e.preventDefault(); selectAll();
    }else if(mod && e.code === 'KeyC'){
      if(!selSet.size) return;
      e.preventDefault();
      const s0 = Math.min(...[...selSet].map(n => n.s));
      copyBuf = [...selSet].map(n => ({ p:n.p, s:n.s - s0, d:n.d, v:n.v }));
    }else if(mod && e.code === 'KeyV'){
      if(!copyBuf || !copyBuf.length) return;
      e.preventDefault();
      St().pushUndo();
      const span = Math.max(...copyBuf.map(n => n.s + n.d));
      const base = selSet.size ? Math.min(...[...selSet].map(n => n.s)) + Math.ceil(span / snap) * snap : 0;
      const arr = notes();
      selSet.clear();
      for(const c of copyBuf){
        if(base + c.s >= secBeats()) continue;
        const n = { p:c.p, s:base + c.s, d:c.d, v:c.v };
        arr.push(n); selSet.add(n);
      }
      St().markDirty('notes'); dirty = true;
    }else if(e.key.startsWith('Arrow') && selSet.size){
      e.preventDefault();
      St().pushUndo();
      const step = e.key === 'ArrowUp' ? (e.shiftKey ? 12 : 1) : e.key === 'ArrowDown' ? -(e.shiftKey ? 12 : 1) : 0;
      const move = e.key === 'ArrowRight' ? snap : e.key === 'ArrowLeft' ? -snap : 0;
      for(const n of selSet){
        if(step && !isDrum()) n.p = T.clamp(n.p + step, PITCH_BOT, PITCH_TOP);
        if(move) n.s = T.clamp(n.s + move, 0, Math.max(0, secBeats() - snap));
      }
      St().markDirty('notes'); dirty = true;
    }
  }

  function selectAll(){
    selSet = new Set(notes());
    titleEl.textContent = `已选 ${selSet.size} 个音符`;
    dirty = true;
  }
  /* 量化:选中(或全部)音符的起拍吸附到当前网格 */
  function quantize(){
    const targets = selSet.size ? [...selSet] : notes();
    if(!targets.length) return;
    St().pushUndo();
    for(const n of targets) n.s = T.clamp(snapB(n.s), 0, Math.max(0, secBeats() - snap));
    St().markDirty('notes'); dirty = true;
    window.UI.toast('已量化 ' + targets.length + ' 个音符到 ' + snap + ' 拍网格', 'ok');
  }
  /* 人性化:随机微移起拍与力度,更接近真人演奏 */
  function humanize(){
    const targets = selSet.size ? [...selSet] : notes();
    if(!targets.length) return;
    St().pushUndo();
    for(const n of targets){
      n.s = Math.max(0, n.s + (Math.random() - .5) * .045);
      n.v = T.clamp(Math.round(n.v + (Math.random() - .5) * 16), 1, 127);
    }
    St().markDirty('notes'); dirty = true;
    window.UI.toast('已人性化 ' + targets.length + ' 个音符(微移时值与力度)', 'ok');
  }

  return { init, open, close, get isOpen(){ return panel && !panel.hidden; },
           get current(){ return { secId, trkId }; } };
})();
