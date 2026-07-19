/* ═══════════ 编排视图:音轨面板 / 段落网格 / 走带 ═══════════ */
window.UI = (function(){
  const St = () => window.State, AE = () => window.AudioEngine, Sam = () => window.Samples;
  const BEAT_W = 14;                 // 每拍像素
  let sel = { secId: null, trkId: null };
  let els = {};

  function $(id){ return document.getElementById(id); }

  function toast(msg, type, actions, sticky){
    const el = document.createElement('div');
    el.className = 'toast' + (type ? ' ' + type : '');
    el.textContent = msg;
    if(actions){
      const box = document.createElement('span'); box.className = 't-actions';
      for(const a of actions){
        const b = document.createElement('button'); b.textContent = a.label;
        b.onclick = () => { el.remove(); a.fn && a.fn(); };
        box.appendChild(b);
      }
      el.appendChild(box);
    }
    $('toast-wrap').appendChild(el);
    if(!sticky) setTimeout(() => el.remove(), actions ? 9000 : 3200);
    return el;
  }

  /* ── 音轨面板 ── */
  function instSelect(track){
    const sel2 = document.createElement('select');
    sel2.title = '切换乐器(未加载的会自动下载采样)';
    const byCat = {};
    for(const id in Sam().INSTRUMENTS){
      const m = Sam().INSTRUMENTS[id];
      (byCat[m.cat] = byCat[m.cat] || []).push({ id, m });
    }
    for(const cat in byCat){
      const og = document.createElement('optgroup'); og.label = cat;
      for(const { id, m } of byCat[cat]){
        const o = document.createElement('option');
        o.value = id;
        o.textContent = m.name + (Sam().isLoaded(id) ? '' : ' ⬇');
        og.appendChild(o);
      }
      sel2.appendChild(og);
    }
    sel2.value = track.instrument;
    sel2.onchange = () => {
      const id = sel2.value;
      St().pushUndo();
      track.instrument = id;
      if(!Sam().isLoaded(id)){
        const tl = toast('正在下载「' + Sam().displayName(id) + '」采样…', '', null, true);
        Sam().ensureInstrument(id, (d, t) => { tl.textContent = '下载「' + Sam().displayName(id) + '」采样 ' + d + '/' + t; })
          .then(() => { tl.remove(); toast(Sam().displayName(id) + ' 已就绪', 'ok'); renderTracks(); })
          .catch(() => { tl.remove(); toast('乐器下载失败', 'err'); });
      }
      St().markDirty('mixer'); St().emit('notes');
    };
    return sel2;
  }

  function renderTracks(){
    const list = $('track-list');
    list.innerHTML = '';
    St().project.tracks.forEach(track => {
      const el = document.createElement('div');
      el.className = 'track-head' + (sel.trkId === track.id ? ' selected' : '');
      const cbar = document.createElement('div'); cbar.className = 'cbar'; cbar.style.background = track.color;

      const body = document.createElement('div'); body.className = 'tbody';
      const r1 = document.createElement('div'); r1.className = 'trow';
      const nm = document.createElement('span'); nm.className = 'tname'; nm.textContent = track.name;
      nm.title = '双击重命名';
      nm.ondblclick = () => {
        const v = prompt('音轨名称', track.name);
        if(v){ St().pushUndo(); track.name = v; St().markDirty('project'); }
      };
      const ms = document.createElement('div'); ms.className = 'ms';
      const mb = document.createElement('button'); mb.className = 'm' + (track.mute ? ' on' : ''); mb.textContent = 'M'; mb.title = '静音';
      mb.onclick = () => { track.mute = !track.mute; St().markDirty('mixer'); renderTracks(); };
      const sb = document.createElement('button'); sb.className = 's' + (track.solo ? ' on' : ''); sb.textContent = 'S'; sb.title = '独奏';
      sb.onclick = () => { track.solo = !track.solo; St().markDirty('mixer'); renderTracks(); };
      ms.append(mb, sb);
      const del = document.createElement('button'); del.className = 'tdel'; del.textContent = '✕'; del.title = '删除音轨';
      del.onclick = () => { if(confirm('删除音轨「' + track.name + '」及其全部音符?')) St().removeTrack(track.id); };
      r1.append(nm, ms, del);

      const r2 = document.createElement('div'); r2.className = 'trow';
      r2.appendChild(instSelect(track));

      const r3 = document.createElement('div'); r3.className = 'trow';
      const vl = document.createElement('span'); vl.className = 'tlabel'; vl.textContent = '音量';
      const vol = document.createElement('input'); vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = .01; vol.value = track.volume;
      vol.oninput = () => { track.volume = +vol.value; St().emit('mixer'); St().scheduleSave(); };
      const pl = document.createElement('span'); pl.className = 'tlabel'; pl.textContent = '声像';
      const pan = document.createElement('input'); pan.type = 'range'; pan.min = -1; pan.max = 1; pan.step = .05; pan.value = track.pan;
      pan.oninput = () => { track.pan = +pan.value; St().emit('mixer'); St().scheduleSave(); };
      pan.ondblclick = () => { track.pan = 0; pan.value = 0; St().emit('mixer'); };
      r3.append(vl, vol, pl, pan);

      body.append(r1, r2, r3);
      el.append(cbar, body);
      el.onclick = e => { if(e.target === el || e.target === body){ sel.trkId = track.id; renderTracks(); } };
      list.appendChild(el);
    });
  }

  /* ── 编排网格 ── */
  function totalWidth(){ return St().songBeats() * BEAT_W; }

  function renderArrange(){
    const p = St().project, bpb = St().beatsPerBar();
    const secRuler = $('section-ruler'), barRuler = $('bar-ruler'), grid = $('clip-grid');
    secRuler.innerHTML = ''; barRuler.innerHTML = ''; grid.innerHTML = '';
    const W = Math.max(totalWidth() + 40, $('arrange-wrap').clientWidth);
    [$('arrange'), secRuler, barRuler].forEach(e => e.style.width = W + 'px');

    let beat = 0, barNo = 1;
    p.structure.forEach((s2, i) => {
      const t = St().SECTION_TYPES[s2.type] || St().SECTION_TYPES.verse;
      const blk = document.createElement('div');
      blk.className = 'sec-block';
      blk.style.left = beat * BEAT_W + 'px';
      blk.style.width = St().sectionBeats(s2) * BEAT_W - 4 + 'px';
      blk.style.background = `linear-gradient(180deg, ${t.color}cc, ${t.color}88)`;
      blk.innerHTML = `${labelFor(p.structure, i)}<small>${s2.bars}小节</small>`;
      blk.title = '点击从此段播放';
      blk.onclick = () => AE().setPlayhead(St().sectionStartBeat(i));
      secRuler.appendChild(blk);
      for(let b = 0; b < s2.bars; b++){
        const tick = document.createElement('div');
        tick.className = 'bar-tick';
        tick.style.left = (beat + b * bpb) * BEAT_W + 'px';
        tick.textContent = barNo++;
        barRuler.appendChild(tick);
      }
      beat += St().sectionBeats(s2);
    });
    barRuler.onclick = e => {
      const r = barRuler.getBoundingClientRect();
      const bt = Math.max(0, Math.round((e.clientX - r.left) / BEAT_W));
      AE().setPlayhead(Math.min(bt, St().songBeats()));
    };

    p.tracks.forEach(track => {
      const row = document.createElement('div');
      row.className = 'clip-row';
      row.style.width = W + 'px';
      row.style.backgroundImage = 'repeating-linear-gradient(90deg, #232328 0, #232328 1px, transparent 1px, transparent ' + bpb * BEAT_W + 'px)';
      let b2 = 0;
      p.structure.forEach(s2 => {
        const clip = document.createElement('div');
        clip.className = 'clip' + (sel.secId === s2.id && sel.trkId === track.id ? ' selected' : '');
        clip.style.left = b2 * BEAT_W + 2 + 'px';
        clip.style.width = St().sectionBeats(s2) * BEAT_W - 5 + 'px';
        const cv = document.createElement('canvas');
        clip.appendChild(cv);
        const notes = St().notesFor(s2.id, track.id);
        if(notes && notes.length){
          const cname = document.createElement('span');
          cname.className = 'cname'; cname.textContent = notes.length + ' 音符';
          clip.appendChild(cname);
        }
        clip.onclick = () => selectClip(s2.id, track.id);
        row.appendChild(clip);
        requestAnimationFrame(() => drawMini(cv, notes, track));
        b2 += St().sectionBeats(s2);
      });
      grid.appendChild(row);
    });
    updatePlayheadNow();
  }
  function labelFor(structure, i){
    const s2 = structure[i];
    const same = structure.filter(x => x.type === s2.type);
    if(same.length <= 1) return s2.label;
    return s2.label + ' ' + String.fromCharCode(65 + same.indexOf(s2));
  }

  function drawMini(cv, notes, track){
    const w = cv.clientWidth, h = cv.clientHeight;
    if(!w) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    const c = cv.getContext('2d'); c.setTransform(dpr,0,0,dpr,0,0);
    if(!notes || !notes.length) return;
    const secBeats = notes.reduce((a,n) => Math.max(a, n.s + n.d), 1);
    const isPerc = Sam().INSTRUMENTS[track.instrument] && Sam().INSTRUMENTS[track.instrument].perc;
    let lo = 127, hi = 0;
    notes.forEach(n => { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); });
    const span = Math.max(hi - lo, 12);
    c.fillStyle = track.color;
    for(const n of notes){
      const x = n.s / secBeats * w;
      const nw = Math.max(1.5, n.d / secBeats * w - .5);
      const y = isPerc ? h - (n.p - lo) / span * (h - 8) - 6
                       : h - ((n.p - lo) / span) * (h - 10) - 7;
      c.globalAlpha = .4 + .6 * (n.v / 127);
      c.fillRect(x, y, isPerc ? 2 : nw, 3);
    }
    c.globalAlpha = 1;
  }

  function selectClip(secId, trkId){
    sel = { secId, trkId };
    renderArrange(); renderTracks();
    window.PianoRoll.open(secId, trkId);
  }

  /* ── 播放头与 LCD ── */
  let phEl, lcdPos;
  function updatePlayheadNow(){
    const b = AE().currentBeat();
    phEl.style.display = 'block';
    phEl.style.left = b * BEAT_W + 'px';
    const bpb = St().beatsPerBar();
    const bar = Math.floor(b / bpb) + 1, bt = Math.floor(b % bpb) + 1, sub = Math.floor((b % 1) * 4) + 1;
    lcdPos.textContent = `${bar}.${bt}.${sub}`;
    if(AE().isPlaying){
      const wrap = $('arrange-wrap');
      const x = b * BEAT_W - wrap.scrollLeft;
      if(x > wrap.clientWidth - 120) wrap.scrollLeft = b * BEAT_W - 120;
      else if(x < 0) wrap.scrollLeft = Math.max(0, b * BEAT_W - 60);
    }
  }
  function phLoop(){ updatePlayheadNow(); requestAnimationFrame(phLoop); }

  function syncLCD(){
    const p = St().project;
    $('bpm-input').value = p.bpm;
    $('lcd-key').textContent = p.key;
    $('lcd-sig').textContent = p.timeSig.join('/');
    $('lcd-title').textContent = p.title;
    document.title = p.title + ' · MNVL Studio';
  }

  function updatePlayBtn(){
    const b = $('btn-play');
    b.textContent = AE().isPlaying ? '⏸' : '▶';
    b.classList.toggle('playing', AE().isPlaying);
  }

  /* ── 初始化 ── */
  function init(){
    phEl = $('playhead'); lcdPos = $('lcd-pos');

    $('btn-play').onclick = () => { AE().isPlaying ? AE().pause() : AE().play(); };
    $('btn-stop').onclick = () => AE().stop();
    $('btn-goto-start').onclick = () => AE().setPlayhead(0);
    $('btn-loop').onclick = e => { AE().loop = !AE().loop; e.currentTarget.classList.toggle('on', AE().loop); };
    $('btn-metro').onclick = e => { AE().metro = !AE().metro; e.currentTarget.classList.toggle('on', AE().metro); };
    $('bpm-input').onchange = e => {
      const v = Math.max(40, Math.min(240, +e.target.value || 120));
      St().pushUndo(); St().project.bpm = v; e.target.value = v;
      St().markDirty('project');
    };
    $('master-vol').oninput = e => AE().setMasterVolume(+e.target.value);
    $('lcd-title').ondblclick = () => {
      const v = prompt('作品名称', St().project.title);
      if(v){ St().project.title = v; St().markDirty('project'); }
    };
    $('btn-add-track').onclick = () => { St().addTrack('新音轨', 'acoustic_grand_piano'); };

    // 导出下拉菜单
    const menu = $('export-menu');
    $('btn-export').onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };
    document.addEventListener('click', e => { if(!menu.hidden && !menu.contains(e.target)) menu.hidden = true; });
    const exportJob = (label, fn) => async () => {
      menu.hidden = true;
      const tl = toast('正在离线渲染整首作品…', '', null, true);
      try{ await fn(s => tl.textContent = s); tl.remove(); toast(label + ' 已导出', 'ok'); }
      catch(e){ console.error(e); tl.remove(); toast('导出失败: ' + e.message, 'err'); }
    };
    $('btn-export-wav').onclick = exportJob('WAV', s => window.Exporter.exportWav(s));
    $('btn-export-mp3').onclick = exportJob('MP3 (320kbps)', s => window.Exporter.exportMp3(s));
    $('btn-export-stems').onclick = exportJob('全部分轨', s => window.Exporter.exportStems(s));
    $('btn-export-midi').onclick = () => { menu.hidden = true; try{ window.Exporter.exportMidi(); toast('MIDI 已导出', 'ok'); }catch(e){ toast('导出失败: '+e.message,'err'); } };
    $('btn-save').onclick = () => { window.Exporter.exportProject(); toast('工程已下载', 'ok'); };
    $('btn-open').onclick = () => $('file-open').click();
    $('file-open').onchange = e => {
      const f = e.target.files[0]; if(!f) return;
      window.Exporter.importProject(f, (err, p) => {
        if(err) return toast('打开失败: ' + err.message, 'err');
        St().pushUndo(); St().setProject(p); toast('工程已载入', 'ok');
        // 确保所需乐器采样就绪
        p.tracks.forEach(t => { if(!Sam().isLoaded(t.instrument)) Sam().ensureInstrument(t.instrument); });
      });
      e.target.value = '';
    };
    $('btn-ai').onclick = () => window.AI.toggle();

    window.addEventListener('keydown', e => {
      const tag = document.activeElement.tagName;
      if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if(e.code === 'Space'){ e.preventDefault(); AE().isPlaying ? AE().pause() : AE().play(); }
      else if(e.code === 'Home'){ AE().setPlayhead(0); }
      else if((e.metaKey || e.ctrlKey) && e.code === 'KeyZ'){
        e.preventDefault();
        e.shiftKey ? St().redo() : St().undo();
      }
    });

    St().on('project', () => { syncLCD(); renderTracks(); renderArrange(); AE().refreshMixer(); });
    St().on('notes', () => renderArrange());
    St().on('mixer', () => { AE().refreshMixer(); });
    St().on('playstate', updatePlayBtn);

    syncLCD(); renderTracks(); renderArrange();
    requestAnimationFrame(phLoop);
  }

  return { init, toast, selectClip, renderTracks, renderArrange };
})();
