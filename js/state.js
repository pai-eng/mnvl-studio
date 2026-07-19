/* ═══════════ 工程状态:数据模型 / 事件总线 / 撤销 / 自动保存 ═══════════ */
window.State = (function(){
  const T = window.Theory;

  const SECTION_TYPES = {
    intro:     { label:'前奏',   color:'#3d9fd6', bars:4 },
    verse:     { label:'主歌',   color:'#3fae6e', bars:8 },
    prechorus: { label:'预副歌', color:'#c8a021', bars:4 },
    chorus:    { label:'副歌',   color:'#d64560', bars:8 },
    interlude: { label:'间奏',   color:'#3fb3ae', bars:4 },
    bridge:    { label:'桥段',   color:'#9a5fd6', bars:8 },
    solo:      { label:'独奏',   color:'#d67e35', bars:8 },
    outro:     { label:'尾奏',   color:'#8e8e93', bars:4 }
  };
  const TRACK_COLORS = ['#3d9fd6','#3fae6e','#d64560','#c8a021','#9a5fd6','#3fb3ae','#d67e35','#d65fa0','#7a9fd6','#a0c837'];

  let uidN = 0;
  const uid = p => p + '_' + (++uidN) + '_' + Math.random().toString(36).slice(2,6);

  /* ── 工程结构 ──
   * project = { title,bpm,key,timeSig,structure:[{id,type,label,bars}],
   *   tracks:[{id,name,instrument,volume,pan,mute,solo,color}],
   *   clips: { [sectionId]: { [trackId]: { notes:[{p,s,d,v}] } } } }   s/d 单位=拍 */
  let project = null;

  const listeners = {};
  function on(ev, cb){ (listeners[ev] = listeners[ev] || []).push(cb); }
  function emit(ev, data){ (listeners[ev] || []).forEach(cb => { try{ cb(data); }catch(e){ console.error(e); } }); }

  function beatsPerBar(){ return project.timeSig[0] * 4 / project.timeSig[1]; }
  function sectionBeats(sec){ return sec.bars * beatsPerBar(); }
  function songBeats(){ return project.structure.reduce((a,s) => a + sectionBeats(s), 0); }
  function sectionStartBeat(idx){
    let b = 0;
    for(let i = 0; i < idx; i++) b += sectionBeats(project.structure[i]);
    return b;
  }
  function notesFor(sectionId, trackId, create){
    const c = project.clips;
    if(!c[sectionId]){ if(!create) return null; c[sectionId] = {}; }
    if(!c[sectionId][trackId]){ if(!create) return null; c[sectionId][trackId] = { notes:[] }; }
    return c[sectionId][trackId].notes;
  }

  function makeSection(type, bars){
    const t = SECTION_TYPES[type] || SECTION_TYPES.verse;
    return { id: uid('sec'), type, label: t.label, bars: bars || t.bars };
  }
  function makeTrack(name, instrument, i){
    return { id: uid('trk'), name, instrument,
      volume: .8, pan: 0, mute: false, solo: false,
      eq: { lo: 0, mid: 0, hi: 0 },      // 每轨三段 EQ,±12dB
      rev: null,                          // 混响发送量 0~1;null=按乐器类别默认
      color: TRACK_COLORS[i % TRACK_COLORS.length] };
  }

  /* 兼容旧版工程文件:补齐缺失字段 */
  function normalizeProject(p){
    if(typeof p.swing !== 'number') p.swing = 0;
    (p.tracks || []).forEach(t => {
      if(!t.eq) t.eq = { lo: 0, mid: 0, hi: 0 };
      if(t.rev === undefined) t.rev = null;
    });
    return p;
  }

  /* ── 示例工程:用真实采样立刻能听 ── */
  function demoProject(){
    uidN = 0;
    const structure = [ makeSection('intro',4), makeSection('verse',8), makeSection('chorus',8), makeSection('outro',4) ];
    const tracks = [
      makeTrack('钢琴','acoustic_grand_piano',0),
      makeTrack('木吉他','acoustic_guitar_steel',1),
      makeTrack('贝斯','electric_bass_finger',2),
      makeTrack('鼓组','drums',3),
      makeTrack('弦乐','string_ensemble_1',4),
      makeTrack('长笛旋律','flute',5)
    ];
    const p = { title:'示例 · 晨光小品', bpm:92, key:'C 大调', timeSig:[4,4], swing:0, structure, tracks, clips:{} };
    const [piano,gtr,bass,drums,strings,lead] = tracks.map(t => t.id);
    const CH = { intro:['Cmaj7','G','Am7','Fmaj7'], verse:['C','G','Am','F','C','G','F','G'],
                 chorus:['F','G','C','Am','F','G','C','C'], outro:['F','G','Cmaj7','Cmaj7'] };
    const put = (sec, trk, notes) => { p.clips[sec.id] = p.clips[sec.id] || {};
      p.clips[sec.id][trk] = { notes }; };

    structure.forEach(sec => {
      const chords = CH[sec.type];
      const nPiano=[], nGtr=[], nBass=[], nDrum=[], nStr=[], nLead=[];
      const isChorus = sec.type === 'chorus', isIntro = sec.type === 'intro', isOutro = sec.type === 'outro';
      for(let bar = 0; bar < sec.bars; bar++){
        const sym = chords[bar % chords.length], b0 = bar * 4;
        const cn = T.chordNotes(sym, 60), bassN = T.chordBass(sym, 36);
        // 钢琴:前奏/尾奏分解,其他段柱式+分解混合
        if(isIntro || isOutro){
          [0,.5,1,1.5,2,2.5,3,3.5].forEach((s,i) => nPiano.push({ p: cn[i % cn.length] + (i>=4?12:0), s: b0+s, d:.5, v:62+((i%2)?0:8) }));
        }else{
          cn.forEach(n => nPiano.push({ p:n, s:b0, d:2, v: isChorus?84:70 }));
          [2,2.5,3,3.5].forEach((s,i) => nPiano.push({ p: cn[(i+1)%cn.length]+12, s:b0+s, d:.5, v:66 }));
        }
        // 吉他:主/副歌分解扫弦感
        if(!isIntro) [0,1,1.5,2,3,3.5].forEach((s,i) => nGtr.push({ p: cn[i%cn.length]-(i===0?12:0), s:b0+s, d:.7, v: isChorus?72:58 }));
        // 贝斯:根音-五音
        if(!isIntro){
          nBass.push({ p:bassN, s:b0, d:1.5, v:92 }, { p:bassN, s:b0+2, d:1, v:84 }, { p:bassN+7, s:b0+3, d:1, v:78 });
        }
        // 鼓:底鼓/军鼓/踩镲,副歌加开镲,段尾过门
        if(!isIntro && !isOutro){
          nDrum.push({ p:36, s:b0, d:.5, v:105 }, { p:36, s:b0+2.5, d:.5, v:92 },
                     { p:38, s:b0+1, d:.5, v:98 }, { p:38, s:b0+3, d:.5, v:100 });
          for(let e = 0; e < 8; e++) nDrum.push({ p: isChorus && e%4===0 ? 46 : 42, s:b0+e*.5, d:.4, v: e%2?58:76 });
          if(bar === sec.bars-1){ nDrum.push({ p:38, s:b0+3.25, d:.2, v:80 },{ p:38, s:b0+3.5, d:.2, v:90 },
            { p:45, s:b0+3.75, d:.2, v:96 },{ p:49, s:b0+4-.02, d:1, v:100 }); }
        }
        // 弦乐:副歌长音铺底
        if(isChorus || isOutro) cn.slice(0,3).forEach(n => nStr.push({ p:n+12, s:b0, d:4, v:52 }));
      }
      // 旋律:副歌简单动机
      if(isChorus){
        const mel = [ [72,0,1],[74,1,.5],[76,1.5,1.5],[74,3,1],[72,4,1],[69,5,.5],[67,5.5,2.5],
                      [65,8,1],[67,9,.5],[69,9.5,1.5],[72,11,1],[74,12,1.5],[72,13.5,.5],[72,14,2] ];
        mel.forEach(([pp,ss,dd]) => nLead.push({ p:pp, s:ss, d:dd, v:90 }));
        mel.forEach(([pp,ss,dd]) => nLead.push({ p:pp, s:ss+16, d:dd, v:94 }));
      }
      put(sec, piano, nPiano); put(sec, gtr, nGtr); put(sec, bass, nBass);
      put(sec, drums, nDrum); put(sec, strings, nStr); put(sec, lead, nLead);
    });
    return p;
  }

  /* ── 撤销 / 重做 ── */
  const undoStack = [], redoStack = [];
  function pushUndo(){
    undoStack.push(JSON.stringify(project));
    if(undoStack.length > 60) undoStack.shift();
    redoStack.length = 0;
  }
  function undo(){
    if(!undoStack.length) return false;
    redoStack.push(JSON.stringify(project));
    project = JSON.parse(undoStack.pop());
    emit('project'); scheduleSave(); return true;
  }
  function redo(){
    if(!redoStack.length) return false;
    undoStack.push(JSON.stringify(project));
    project = JSON.parse(redoStack.pop());
    emit('project'); scheduleSave(); return true;
  }

  /* ── 自动保存 ── */
  let saveTimer = null;
  function scheduleSave(){
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try{ localStorage.setItem('mnvl-project', JSON.stringify(project)); }catch(e){}
    }, 800);
  }
  function markDirty(ev){ emit(ev || 'notes'); scheduleSave(); }

  function loadSaved(){
    try{
      const raw = localStorage.getItem('mnvl-project');
      if(!raw) return null;
      const p = JSON.parse(raw);
      if(p && p.structure && p.tracks && p.clips) return normalizeProject(p);
    }catch(e){}
    return null;
  }
  function setProject(p){ project = normalizeProject(p); emit('project'); scheduleSave(); }

  function addTrack(name, instrument){
    pushUndo();
    const t = makeTrack(name || '新音轨', instrument || 'acoustic_grand_piano', project.tracks.length);
    project.tracks.push(t);
    markDirty('project');
    return t;
  }
  function removeTrack(trackId){
    pushUndo();
    project.tracks = project.tracks.filter(t => t.id !== trackId);
    for(const sid in project.clips) delete project.clips[sid][trackId];
    markDirty('project');
  }
  /* 用新的结构数组同步工程(保留同 id 段落的既有音符) */
  function applyStructure(list){
    pushUndo();
    project.structure = list;
    const keep = {};
    list.forEach(s => { if(project.clips[s.id]) keep[s.id] = project.clips[s.id]; });
    project.clips = keep;
    markDirty('project');
  }

  return { SECTION_TYPES, TRACK_COLORS, uid, makeSection, makeTrack, demoProject,
    get project(){ return project; }, setProject, loadSaved,
    beatsPerBar, sectionBeats, songBeats, sectionStartBeat, notesFor,
    on, emit, pushUndo, undo, redo, markDirty, scheduleSave,
    addTrack, removeTrack, applyStructure };
})();
