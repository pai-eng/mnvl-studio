/* ═══════════ 启动引导:下载采样库 → 进入工作室 ═══════════ */
(function(){
  const $ = id => document.getElementById(id);
  const Sam = () => window.Samples, St = () => window.State;

  const chips = {};
  function buildChips(){
    const grid = $('inst-grid');
    for(const id in Sam().INSTRUMENTS){
      if(!Sam().INSTRUMENTS[id].core) continue;
      const el = document.createElement('div');
      el.className = 'inst-chip';
      el.innerHTML = `<span class="dot"></span>${Sam().INSTRUMENTS[id].name}`;
      grid.appendChild(el);
      chips[id] = el;
    }
  }

  const fmtMB = b => (b / 1048576).toFixed(1) + ' MB';

  function onProgress(ev){
    if(ev.type === 'inst' && chips[ev.id]){
      chips[ev.id].className = 'inst-chip ' + ev.state;
    }else if(ev.type === 'tick'){
      const pct = ev.total ? (ev.files / ev.total * 100) : 0;
      $('load-bar').style.width = pct.toFixed(1) + '%';
      $('load-meta').textContent = `${ev.files} / ${ev.total} 个采样 · ${fmtMB(ev.bytes)}`;
      $('load-status').textContent = pct >= 100 ? '采样库就绪!' : '正在下载真实乐器采样库…';
    }
  }

  async function boot(){
    window.AudioEngine.init();
    buildChips();
    const nCore = Object.keys(Sam().INSTRUMENTS).filter(id => Sam().INSTRUMENTS[id].core).length;
    $('load-status').textContent = `正在下载真实乐器采样库…(共 ${nCore - 1} 种核心乐器 + 完整鼓组)`;
    let stats;
    try{
      stats = await Sam().loadCore(onProgress);
    }catch(e){
      console.error(e);
      $('load-status').textContent = '加载出错:' + e.message;
      $('btn-retry').hidden = false;
      return;
    }
    finishLoad(stats);
  }

  function finishLoad(stats){
    const fails = stats.failed.length;
    $('load-bar').style.width = '100%';
    if(fails > 0){
      $('load-status').textContent = `完成,但有 ${fails} 个采样下载失败(可重试,也可直接进入)`;
      $('btn-retry').hidden = false;
    }else{
      $('load-status').textContent = `✓ 采样库就绪:${stats.files} 个真实乐器采样,共 ${fmtMB(stats.bytes)}`;
    }
    const btn = $('btn-enter');
    btn.disabled = false;
    btn.textContent = '进入工作室 →';
    btn.onclick = enter;
  }

  $('btn-retry').onclick = async () => {
    $('btn-retry').disabled = true;
    $('load-status').textContent = '正在重试失败的采样…';
    const left = await Sam().retryFailed(onProgress);
    $('btn-retry').disabled = false;
    $('btn-retry').hidden = left === 0;
    finishLoad(Sam().stats);
  };

  /* 高保真升级:把当前工程用到的乐器排进后台队列 */
  function queueProjectHiFi(){
    const p = St().project;
    if(p) Sam().queueHiFi([...new Set(p.tracks.map(t => t.instrument))], true);
  }

  function initQualityBadge(){
    const btn = $('btn-quality');
    const render = s => {
      const upgrading = s.quality === 'hifi' && (s.current || s.queued > 0);
      btn.className = 'btn ghost quality ' + (s.quality === 'fast' ? '' : upgrading ? 'upgrading' : 'hifi');
      btn.innerHTML = '<span class="qdot"></span>' + (
        s.quality === 'fast' ? '极速采样'
        : upgrading ? `高保真升级 ${s.done}/${s.total}` : '高保真采样');
      btn.title = s.quality === 'fast'
        ? '当前:极速档(经典听感,默认)。点击开启高保真档:后台下载 MusyngKite 采样,自动做响度校准,混音平衡不变'
        : upgrading
          ? `正在后台下载 MusyngKite 高保真采样${s.current ? ':' + Sam().displayName(s.current) : ''},每种乐器完成后自动响度校准并无缝切换。点击可切回极速档`
          : '全部乐器已是 MusyngKite 高保真采样(已响度校准)。点击切换回极速档';
    };
    Sam().onHiFi(render);
    btn.onclick = () => {
      const to = Sam().quality === 'hifi' ? 'fast' : 'hifi';
      Sam().setQuality(to);
      if(to === 'hifi') queueProjectHiFi();
      window.UI.toast(to === 'hifi' ? '已切换到高保真档,正在后台升级采样…' : '已切换到极速档(高保真下载已暂停)', 'ok');
    };
    render({ quality: Sam().quality, done: Sam().hifiState.done,
             total: Sam().hifiState.total, current: null, queued: 0 });
  }

  function enter(){
    window.AudioEngine.resume();   // 用户手势解锁音频
    const saved = St().loadSaved();
    St().setProject(St().demoProject());

    $('loading-overlay').style.display = 'none';
    $('app').hidden = false;

    // 各模块独立初始化:单个失败不阻断整体(常见于浏览器缓存了新旧混杂的脚本)
    const initErrors = [];
    [['界面', () => window.UI.init()],
     ['钢琴卷帘', () => window.PianoRoll.init()],
     ['混音台', () => window.Mixer.init()],
     ['结构积木', () => window.StructureUI.init()],
     ['AI 工坊', () => window.AI.init()],
     ['采样音质', () => initQualityBadge()]
    ].forEach(([name, fn]) => {
      try{ fn(); }catch(e){ console.error(name + ' 初始化失败:', e); initErrors.push(name); }
    });
    St().on('project', queueProjectHiFi);
    queueProjectHiFi();
    St().emit('project');
    if(initErrors.length && window.UI && window.UI.toast){
      window.UI.toast('部分模块初始化失败(' + initErrors.join('、') +
        '),多为浏览器缓存了旧版脚本所致,请按 Ctrl/⌘+Shift+R 强制刷新', 'err', null, true);
    }

    if(saved){
      window.UI.toast(`检测到上次的工程《${saved.title || '未命名'}》`, '', [
        { label:'恢复', fn(){
            St().setProject(saved);
            saved.tracks.forEach(t => { if(!Sam().isLoaded(t.instrument)) Sam().ensureInstrument(t.instrument); });
        } },
        { label:'用示例工程', fn(){} }
      ]);
    }else{
      window.UI.toast('已载入示例工程,按空格键试听 · 点右上「AI 音乐工坊」开始创作', 'ok');
    }
  }

  window.addEventListener('DOMContentLoaded', boot);
})();
