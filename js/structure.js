/* ═══════════ Scratch 式歌曲结构积木 ═══════════ */
window.StructureUI = (function(){
  const St = () => window.State;
  let lane, palette, presets, totalEl;
  let blocks = [];            // [{id,type,label,bars}] 工作副本(生成前不写入工程)
  let dragIdx = -1, dragNewType = null;

  const PRESETS = [
    { name:'流行经典', seq:[['intro',4],['verse',8],['prechorus',4],['chorus',8],['verse',8],['prechorus',4],['chorus',8],['bridge',8],['chorus',8],['outro',4]] },
    { name:'民谣叙事', seq:[['intro',4],['verse',8],['verse',8],['chorus',8],['interlude',4],['verse',8],['chorus',8],['outro',4]] },
    { name:'摇滚热血', seq:[['intro',8],['verse',8],['chorus',8],['verse',8],['chorus',8],['solo',8],['chorus',8],['outro',4]] },
    { name:'电子舞曲', seq:[['intro',8],['verse',8],['prechorus',8],['chorus',16],['interlude',8],['prechorus',8],['chorus',16],['outro',8]] },
    { name:'简短小样', seq:[['intro',4],['verse',8],['chorus',8],['outro',4]] }
  ];

  function init(){
    lane = document.getElementById('struct-lane');
    palette = document.getElementById('struct-palette');
    presets = document.getElementById('struct-presets');
    totalEl = document.getElementById('struct-total');

    // 积木面板
    for(const type in St().SECTION_TYPES){
      const t = St().SECTION_TYPES[type];
      const el = document.createElement('div');
      el.className = 's-block'; el.textContent = t.label;
      el.style.background = `linear-gradient(180deg, ${t.color}, ${shade(t.color,-25)})`;
      el.draggable = true;
      el.addEventListener('dragstart', e => {
        dragNewType = type; dragIdx = -1;
        e.dataTransfer.effectAllowed = 'copy';
        e.dataTransfer.setData('text/plain', type);
      });
      el.addEventListener('click', () => { pushBlock(type); }); // 点按也能加(移动端友好)
      palette.appendChild(el);
    }
    // 预设
    PRESETS.forEach(pr => {
      const b = document.createElement('button');
      b.textContent = pr.name;
      b.onclick = () => {
        blocks = pr.seq.map(([ty,bars]) => St().makeSection(ty, bars));
        render();
      };
      presets.appendChild(b);
    });

    lane.addEventListener('dragover', e => {
      e.preventDefault();
      lane.classList.add('dragover');
      showInsertMarker(e);
    });
    lane.addEventListener('dragleave', () => { lane.classList.remove('dragover'); clearMarker(); });
    lane.addEventListener('drop', e => {
      e.preventDefault(); lane.classList.remove('dragover');
      const at = insertIndexAt(e); clearMarker();
      if(dragNewType){
        blocks.splice(at, 0, St().makeSection(dragNewType));
      }else if(dragIdx >= 0){
        const [mv] = blocks.splice(dragIdx, 1);
        blocks.splice(dragIdx < at ? at - 1 : at, 0, mv);
      }
      dragNewType = null; dragIdx = -1;
      render();
    });

    // 初始:从当前工程读入
    syncFromProject();
    St().on('project', syncFromProject);
  }

  function shade(hex, pct){
    const n = parseInt(hex.slice(1), 16);
    const f = c => Math.max(0, Math.min(255, c + Math.round(255 * pct / 100)));
    return '#' + [f(n>>16), f((n>>8)&255), f(n&255)].map(x => x.toString(16).padStart(2,'0')).join('');
  }
  function pushBlock(type){ blocks.push(St().makeSection(type)); render(); }

  function syncFromProject(){
    blocks = St().project.structure.map(s => ({ ...s }));
    render();
  }

  let marker = null;
  function clearMarker(){ if(marker){ marker.remove(); marker = null; } }
  function insertIndexAt(e){
    const els = [...lane.querySelectorAll('.lane-block')];
    for(let i = 0; i < els.length; i++){
      const r = els[i].getBoundingClientRect();
      if(e.clientY < r.top - 4) return i;
      if(e.clientY <= r.bottom + 4 && e.clientX < r.left + r.width/2) return i;
    }
    return els.length;
  }
  function showInsertMarker(e){
    clearMarker();
    marker = document.createElement('div'); marker.className = 'lane-ins';
    const at = insertIndexAt(e);
    const els = [...lane.querySelectorAll('.lane-block')];
    if(at >= els.length) lane.appendChild(marker);
    else lane.insertBefore(marker, els[at]);
  }

  function render(){
    lane.querySelectorAll('.lane-block, .lane-empty').forEach(el => el.remove());
    if(!blocks.length){
      const em = document.createElement('div'); em.className = 'lane-empty';
      em.textContent = '把上方积木拖到这里,排出你的歌曲结构 →';
      lane.appendChild(em);
    }
    const counts = {};
    blocks.forEach((b, i) => {
      counts[b.type] = (counts[b.type] || 0) + 1;
      const t = St().SECTION_TYPES[b.type];
      const el = document.createElement('div');
      el.className = 'lane-block';
      el.style.background = `linear-gradient(180deg, ${t.color}, ${shade(t.color,-25)})`;
      el.draggable = true;
      const nm = document.createElement('span');
      nm.textContent = t.label + (countTotal(b.type) > 1 ? ' ' + String.fromCharCode(64 + counts[b.type]) : '');
      const bars = document.createElement('span');
      bars.className = 'bars'; bars.textContent = b.bars + '小节';
      bars.title = '点击修改小节数';
      bars.onclick = ev => {
        ev.stopPropagation();
        const opts = [2,4,8,12,16];
        b.bars = opts[(opts.indexOf(b.bars) + 1) % opts.length];
        render();
      };
      const rm = document.createElement('span');
      rm.className = 'rm'; rm.textContent = '✕'; rm.title = '移除';
      rm.onclick = ev => { ev.stopPropagation(); blocks.splice(i,1); render(); };
      el.append(nm, bars, rm);
      el.addEventListener('dragstart', e => {
        dragIdx = i; dragNewType = null;
        el.classList.add('dragging');
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', 'move');
      });
      el.addEventListener('dragend', () => { el.classList.remove('dragging'); clearMarker(); });
      lane.appendChild(el);
    });
    const totalBars = blocks.reduce((a,b) => a + b.bars, 0);
    const secs = Math.round(totalBars * St().beatsPerBar() * 60 / St().project.bpm);
    totalEl.textContent = blocks.length ? `共 ${blocks.length} 段 · ${totalBars} 小节 ≈ ${Math.floor(secs/60)}分${String(secs%60).padStart(2,'0')}秒` : '';
  }
  function countTotal(type){ return blocks.filter(b => b.type === type).length; }

  /* AI 生成前把积木结构应用到工程 */
  function getBlocks(){ return blocks.map(b => ({ ...b })); }
  function setBlocks(list){ blocks = list.map(b => ({ ...b })); render(); }

  return { init, getBlocks, setBlocks, render };
})();
