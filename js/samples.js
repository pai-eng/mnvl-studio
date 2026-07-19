/* ═══════════ 真实乐器采样库 · 双档音源引擎 ═══════════
 * 极速档  FluidR3_GM  : 开屏加载,秒级可用
 * 高保真档 MusyngKite : 进入后按工程所需在后台静默升级,单乐器就绪即无缝切换
 * 采样源: gleitz / paulrosen midi-js-soundfonts(每个半音一个真实采样 mp3),
 * jsDelivr 作备用镜像;Cache API 本地缓存;邻近采样变速兜底 */
window.Samples = (function(){
  const T = window.Theory;

  const FAST = 'FluidR3_GM', HIFI = 'MusyngKite';
  const FONTS = {
    [FAST]: {
      label:'极速',
      melodic:[
        'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM/',
        'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/FluidR3_GM/'
      ],
      perc:[
        'https://paulrosen.github.io/midi-js-soundfonts/FluidR3_GM/percussion-mp3/',
        'https://cdn.jsdelivr.net/gh/paulrosen/midi-js-soundfonts@gh-pages/FluidR3_GM/percussion-mp3/'
      ]
    },
    [HIFI]: {
      label:'高保真',
      melodic:[
        'https://gleitz.github.io/midi-js-soundfonts/MusyngKite/',
        'https://cdn.jsdelivr.net/gh/gleitz/midi-js-soundfonts@gh-pages/MusyngKite/'
      ],
      perc:[
        'https://paulrosen.github.io/midi-js-soundfonts/MusyngKite/percussion-mp3/',
        'https://cdn.jsdelivr.net/gh/paulrosen/midi-js-soundfonts@gh-pages/MusyngKite/percussion-mp3/'
      ]
    }
  };

  /* 乐器清单: core=开屏必载。range 为实际加载的 MIDI 音域(每个半音都下载) */
  const INSTRUMENTS = {
    acoustic_grand_piano:{ name:'三角钢琴',   gm:0,  range:[21,108], cat:'键盘', core:true },
    electric_piano_1:   { name:'电钢琴',     gm:4,  range:[28,103], cat:'键盘', core:true },
    celesta:            { name:'钢片琴',     gm:8,  range:[60,108], cat:'键盘', core:true },
    acoustic_guitar_nylon:{name:'尼龙吉他',  gm:24, range:[40,86],  cat:'吉他', core:true },
    acoustic_guitar_steel:{name:'钢弦木吉他',gm:25, range:[40,86],  cat:'吉他', core:true },
    electric_guitar_clean:{name:'清音电吉他',gm:27, range:[40,86],  cat:'吉他', core:true },
    electric_bass_finger:{name:'指弹贝斯',   gm:33, range:[24,67],  cat:'贝斯', core:true },
    violin:             { name:'小提琴',     gm:40, range:[55,100], cat:'弦乐', core:true },
    cello:              { name:'大提琴',     gm:42, range:[36,81],  cat:'弦乐', core:true },
    string_ensemble_1:  { name:'弦乐合奏',   gm:48, range:[28,96],  cat:'弦乐', core:true },
    choir_aahs:         { name:'人声合唱',   gm:52, range:[36,84],  cat:'人声', core:true },
    trumpet:            { name:'小号',       gm:56, range:[52,94],  cat:'管乐', core:true },
    flute:              { name:'长笛',       gm:73, range:[60,98],  cat:'管乐', core:true },
    pad_2_warm:         { name:'温暖铺底',   gm:89, range:[24,96],  cat:'合成铺底', core:true },
    drums:              { name:'原声鼓组',   gm:-1, range:null,     cat:'打击乐', core:true, perc:true },
    /* ── 扩展乐器(选用时后台加载)── */
    bright_acoustic_piano:{name:'明亮钢琴',  gm:1,  range:[21,108], cat:'键盘' },
    harpsichord:        { name:'羽管键琴',   gm:6,  range:[29,89],  cat:'键盘' },
    music_box:          { name:'八音盒',     gm:10, range:[60,100], cat:'键盘' },
    vibraphone:         { name:'颤音琴',     gm:11, range:[53,89],  cat:'键盘', core:true  },
    marimba:            { name:'马林巴',     gm:12, range:[45,96],  cat:'键盘' },
    tubular_bells:      { name:'管钟',       gm:14, range:[60,77],  cat:'键盘' },
    drawbar_organ:      { name:'音栓风琴',   gm:16, range:[36,96],  cat:'键盘', core:true  },
    rock_organ:         { name:'摇滚风琴',   gm:18, range:[36,96],  cat:'键盘' },
    accordion:          { name:'手风琴',     gm:21, range:[41,89],  cat:'键盘' },
    electric_guitar_muted:{name:'闷音电吉他',gm:28, range:[40,86],  cat:'吉他' },
    overdriven_guitar:  { name:'过载吉他',   gm:29, range:[40,86],  cat:'吉他' },
    distortion_guitar:  { name:'失真吉他',   gm:30, range:[40,86],  cat:'吉他' },
    electric_bass_pick: { name:'拨片贝斯',   gm:34, range:[24,67],  cat:'贝斯' },
    slap_bass_1:        { name:'击勾贝斯',   gm:36, range:[24,67],  cat:'贝斯' },
    synth_bass_1:       { name:'合成贝斯',   gm:38, range:[24,67],  cat:'贝斯' },
    viola:              { name:'中提琴',     gm:41, range:[48,91],  cat:'弦乐' },
    contrabass:         { name:'低音提琴',   gm:43, range:[28,67],  cat:'弦乐' },
    pizzicato_strings:  { name:'拨奏弦乐',   gm:45, range:[28,96],  cat:'弦乐', core:true  },
    orchestral_harp:    { name:'竖琴',       gm:46, range:[24,103], cat:'弦乐', core:true  },
    synth_strings_1:    { name:'合成弦乐',   gm:50, range:[28,96],  cat:'弦乐', core:true  },
    voice_oohs:         { name:'人声 Ooh',   gm:53, range:[36,84],  cat:'人声', core:true  },
    trombone:           { name:'长号',       gm:57, range:[40,77],  cat:'管乐' },
    french_horn:        { name:'圆号',       gm:60, range:[41,77],  cat:'管乐' },
    brass_section:      { name:'铜管组',     gm:61, range:[36,96],  cat:'管乐', core:true  },
    alto_sax:           { name:'中音萨克斯', gm:65, range:[49,89],  cat:'管乐', core:true  },
    tenor_sax:          { name:'次中音萨克斯',gm:66,range:[44,87],  cat:'管乐' },
    oboe:               { name:'双簧管',     gm:68, range:[58,91],  cat:'管乐' },
    clarinet:           { name:'单簧管',     gm:71, range:[50,94],  cat:'管乐' },
    piccolo:            { name:'短笛',       gm:72, range:[74,108], cat:'管乐' },
    pan_flute:          { name:'排箫',       gm:75, range:[60,96],  cat:'管乐' },
    ocarina:            { name:'陶笛',       gm:79, range:[60,96],  cat:'管乐' },
    lead_2_sawtooth:    { name:'锯齿波主音', gm:81, range:[36,96],  cat:'合成铺底' },
    pad_1_new_age:      { name:'新世纪铺底', gm:88, range:[24,96],  cat:'合成铺底' },
    pad_3_polysynth:    { name:'复音合成铺底',gm:90, range:[24,96], cat:'合成铺底' },
    sitar:              { name:'西塔琴',     gm:104,range:[48,86],  cat:'民族' },
    banjo:              { name:'班卓琴',     gm:105,range:[48,86],  cat:'民族' },
    koto:               { name:'筝',         gm:107,range:[48,91],  cat:'民族' }
  };

  // 需要下载的打击乐音符(GM 通道10)
  const PERC_NOTES = [35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,59,
                      60,61,62,63,64,69,70,75,76,77,80,81];

  const buffers    = { [FAST]:{}, [HIFI]:{} };  // buffers[font][instId][midi] = AudioBuffer
  const loadedInst = { [FAST]:{}, [HIFI]:{} };  // 整乐器就绪(部分加载不参与发声,避免混档)
  const loadingInst = {};                        // font+'/'+instId → Promise
  const stats = { files:0, totalFiles:0, bytes:0, failed:[] };
  let cachePromise = null;

  /* 音质偏好: fast=极速档(默认,经典听感) / hifi=用户主动开启的高保真档(自动响度校准)
   * 存储键 v2:v1 曾把 hifi 设为默认并破坏混音平衡,故弃用旧键让所有人回到 fast */
  const QKEY = 'mnvl-quality-v2';
  let quality = 'fast';
  try{ quality = localStorage.getItem(QKEY) === 'hifi' ? 'hifi' : 'fast'; }catch(e){}

  function getCache(){
    if(cachePromise === null){
      cachePromise = (typeof caches !== 'undefined')
        ? caches.open('mnvl-samples-v1').catch(()=>null) : Promise.resolve(null);
    }
    return cachePromise;
  }

  async function fetchSample(urls){
    const cache = await getCache();
    for(const url of urls){
      try{
        if(cache){
          const hit = await cache.match(url);
          if(hit) return { buf: await hit.arrayBuffer(), cached:true };
        }
      }catch(e){}
      for(let attempt = 0; attempt < 2; attempt++){
        try{
          const r = await fetch(url);
          if(!r.ok) break; // 404 → 换镜像
          const clone = r.clone();
          const buf = await r.arrayBuffer();
          if(cache){ try{ await cache.put(url, clone); }catch(e){} }
          return { buf, cached:false };
        }catch(e){ /* 网络错误 → 重试/换镜像 */ }
      }
    }
    throw new Error('下载失败: ' + urls[0]);
  }

  // 并发池执行器
  async function pool(tasks, width, onEach){
    let i = 0;
    async function worker(){
      while(i < tasks.length){
        const t = tasks[i++];
        try{ await t(); }catch(e){}
        if(onEach) onEach();
      }
    }
    await Promise.all(Array.from({length:Math.min(width,tasks.length)}, worker));
  }

  function sampleItems(instId, font){
    const meta = INSTRUMENTS[instId], F = FONTS[font];
    if(meta.perc)
      return PERC_NOTES.map(n => ({ midi:n, urls: F.perc.map(b => b + T.midiToName(n) + '.mp3') }));
    const a = [];
    for(let m = meta.range[0]; m <= meta.range[1]; m++)
      a.push({ midi:m, urls: F.melodic.map(b => b + instId + '-mp3/' + T.midiToName(m) + '.mp3') });
    return a;
  }

  /* st: 进度统计对象(开屏用全局 stats,后台升级用各自的) */
  function fileTasks(instId, font, st){
    const ctx = window.AudioEngine.ctx;
    const bank = buffers[font][instId] = buffers[font][instId] || {};
    return sampleItems(instId, font).map(it => async () => {
      try{
        const { buf } = await fetchSample(it.urls);
        st.bytes += buf.byteLength;
        bank[it.midi] = await ctx.decodeAudioData(buf.slice(0));
      }catch(e){
        st.failed.push({ inst:instId, midi:it.midi, urls:it.urls, font });
      }finally{
        st.files++;
      }
    });
  }

  /* 开屏加载全部核心乐器(极速档)。onProgress(info) 驱动载入界面 */
  async function loadCore(onProgress){
    const coreIds = Object.keys(INSTRUMENTS).filter(id => INSTRUMENTS[id].core);
    let all = [];
    const perInst = {};
    for(const id of coreIds){
      const t = fileTasks(id, FAST, stats);
      perInst[id] = { total: t.length, done: 0 };
      all = all.concat(t.map(fn => async () => {
        onProgress && onProgress({ type:'inst', id, state:'loading' });
        await fn();
        perInst[id].done++;
        if(perInst[id].done >= perInst[id].total){
          loadedInst[FAST][id] = true;
          const failN = stats.failed.filter(f => f.inst === id).length;
          onProgress && onProgress({ type:'inst', id, state: failN > perInst[id].total/2 ? 'fail' : 'done' });
        }
      }));
    }
    stats.totalFiles = all.length;
    onProgress && onProgress({ type:'begin', total: all.length });
    await pool(all, 14, () => onProgress && onProgress({
      type:'tick', files: stats.files, total: stats.totalFiles, bytes: stats.bytes
    }));
    for(const id of coreIds) loadedInst[FAST][id] = true;
    return stats;
  }

  /* 重试上次失败的文件 */
  async function retryFailed(onProgress){
    const fails = stats.failed.splice(0);
    const ctx = window.AudioEngine.ctx;
    const tasks = fails.map(f => async () => {
      try{
        const { buf } = await fetchSample(f.urls);
        stats.bytes += buf.byteLength;
        const font = f.font || FAST;
        buffers[font][f.inst] = buffers[font][f.inst] || {};
        buffers[font][f.inst][f.midi] = await ctx.decodeAudioData(buf.slice(0));
      }catch(e){ stats.failed.push(f); }
    });
    await pool(tasks, 14, () => onProgress && onProgress({ type:'tick',
      files: stats.files, total: stats.totalFiles, bytes: stats.bytes }));
    return stats.failed.length;
  }

  /* 单乐器单档加载(去重) */
  function loadFont(instId, font, width, onProgress){
    if(loadedInst[font][instId]) return Promise.resolve();
    const key = font + '/' + instId;
    if(loadingInst[key]) return loadingInst[key];
    const st = { files:0, bytes:0, failed:[] };
    const tasks = fileTasks(instId, font, st);
    let done = 0;
    loadingInst[key] = pool(tasks, width || 12, () => {
      done++;
      onProgress && onProgress(done, tasks.length);
    }).then(() => {
      delete loadingInst[key];
      // 超半数失败视为该档不可用(不标记就绪,发声自动回退另一档)
      if(st.failed.length <= tasks.length / 2) loadedInst[font][instId] = true;
      else throw new Error(instId + ' 采样下载失败过多');
    });
    return loadingInst[key];
  }

  /* 懒加载乐器(音轨换音色 / AI 选用时):先极速档立即可用,再排队高保真 */
  function ensureInstrument(instId, onProgress){
    if(!INSTRUMENTS[instId]) return Promise.reject(new Error('未知乐器: ' + instId));
    const p = (loadedInst[FAST][instId] || loadedInst[HIFI][instId])
      ? Promise.resolve() : loadFont(instId, FAST, 14, onProgress);
    p.then(() => queueHiFi([instId], true)).catch(()=>{});
    return p;
  }

  /* ── 高保真响度校准:两套音源逐采样响度差极大(实测鼓相差可达 16dB),
   * 升级完成时以极速档为响度基准算补偿系数,保证切换前后混音平衡不变 ── */
  const instTrim = {};   // instId → 系数(旋律乐器整体) 或 {midi:系数}(鼓每件单独)
  function sampleRms(buf){
    const d = buf.getChannelData(0);
    let s = 0, n = 0;
    for(let i = 0; i < d.length; i += 8){ s += d[i]*d[i]; n++; }
    return Math.sqrt(s / Math.max(1, n));
  }
  function computeTrim(instId){
    const fastBank = buffers[FAST][instId], hifiBank = buffers[HIFI][instId];
    if(!fastBank || !hifiBank) return;
    const meta = INSTRUMENTS[instId];
    const common = Object.keys(hifiBank).filter(m => fastBank[m]);
    if(!common.length) return;
    if(meta.perc){
      const map = {};
      for(const m of common)
        map[m] = T.clamp(sampleRms(fastBank[m]) / Math.max(1e-6, sampleRms(hifiBank[m])), .2, 5);
      instTrim[instId] = map;
    }else{
      const step = Math.max(1, Math.floor(common.length / 10));
      const ratios = [];
      for(let i = 0; i < common.length; i += step)
        ratios.push(sampleRms(fastBank[common[i]]) / Math.max(1e-6, sampleRms(hifiBank[common[i]])));
      ratios.sort((a,b) => a - b);
      instTrim[instId] = T.clamp(ratios[Math.floor(ratios.length / 2)], .2, 5);   // 取中位数,抗离群
    }
  }
  function trimFor(instId, midi){
    const t = instTrim[instId];
    if(t == null) return 1;
    return typeof t === 'number' ? t : (t[midi] || 1);
  }

  /* ── 高保真后台升级器:逐乐器顺序加载,就绪即无缝切换 ── */
  let hifiQueue = [], hifiPumping = false;
  const hifiState = { done:0, total:0, current:null, bytes:0 };
  const hifiListeners = [];
  function onHiFi(cb){ hifiListeners.push(cb); }
  function emitHiFi(){
    const s = { ...hifiState, quality, queued: hifiQueue.length };
    hifiListeners.forEach(cb => { try{ cb(s); }catch(e){} });
  }

  function queueHiFi(ids, front){
    if(quality !== 'hifi') return;
    const add = (ids || []).filter(id => INSTRUMENTS[id]
      && !loadedInst[HIFI][id]
      && !hifiQueue.includes(id)
      && !loadingInst[HIFI + '/' + id]
      && id !== hifiState.current);
    if(!add.length){ pumpHiFi(); return; }
    if(front) hifiQueue.unshift(...add); else hifiQueue.push(...add);
    hifiState.total += add.length;
    pumpHiFi();
  }

  async function pumpHiFi(){
    if(hifiPumping) return;
    hifiPumping = true;
    while(hifiQueue.length && quality === 'hifi'){
      const id = hifiQueue.shift();
      hifiState.current = id;
      emitHiFi();
      const st0 = hifiState.bytes;
      try{
        const st = { files:0, bytes:0, failed:[] };
        const tasks = fileTasks(id, HIFI, st);
        // 低并发,不与交互抢带宽
        await pool(tasks, 6, () => { hifiState.bytes = st0 + st.bytes; emitHiFi(); });
        if(st.failed.length <= tasks.length / 2){
          computeTrim(id);           // 以极速档为基准校准响度,再释放它
          loadedInst[HIFI][id] = true;
          // 释放该乐器极速档的解码缓存(压缩原文件仍在 Cache API,切回可快速复原)
          delete buffers[FAST][id];
          loadedInst[FAST][id] = false;
        }
      }catch(e){}
      hifiState.done++;
      hifiState.current = null;
      emitHiFi();
    }
    hifiPumping = false;
    emitHiFi();
  }

  function setQuality(q){
    quality = q === 'hifi' ? 'hifi' : 'fast';
    try{ localStorage.setItem(QKEY, quality); }catch(e){}
    if(quality === 'fast'){ hifiQueue.length = 0; hifiState.total = hifiState.done; }
    emitHiFi();
  }

  /* 取发声体:优先当前音质档的整装乐器,缺则回退另一档;±6 半音内邻近采样变速兜底;
   * 高保真采样附带响度补偿系数 trim,保证与极速档混音平衡一致 */
  function bankFor(instId){
    const pref = quality === 'hifi' ? [HIFI, FAST] : [FAST, HIFI];
    for(const f of pref) if(loadedInst[f][instId] && buffers[f][instId]) return { bank: buffers[f][instId], font: f };
    for(const f of pref){
      const b = buffers[f][instId];
      if(b && Object.keys(b).length) return { bank: b, font: f };  // 兜底:部分加载也比无声好
    }
    return null;
  }
  function getVoice(instId, midi){
    const sel = bankFor(instId);
    if(!sel) return null;
    const { bank, font } = sel;
    const tr = m => font === HIFI ? trimFor(instId, m) : 1;
    if(bank[midi]) return { buffer: bank[midi], rate: 1, trim: tr(midi) };
    if(INSTRUMENTS[instId] && INSTRUMENTS[instId].perc) return null; // 鼓不变速
    for(let d = 1; d <= 6; d++){
      if(bank[midi - d]) return { buffer: bank[midi - d], rate: Math.pow(2, d/12), trim: tr(midi - d) };
      if(bank[midi + d]) return { buffer: bank[midi + d], rate: Math.pow(2, -d/12), trim: tr(midi + d) };
    }
    return null;
  }

  function isLoaded(id){ return !!(loadedInst[FAST][id] || loadedInst[HIFI][id]); }
  function isHiFi(id){ return !!loadedInst[HIFI][id]; }
  function displayName(id){ return INSTRUMENTS[id] ? INSTRUMENTS[id].name : id; }

  return { INSTRUMENTS, PERC_NOTES, buffers, stats, loadCore, retryFailed,
           ensureInstrument, getVoice, isLoaded, isHiFi, displayName,
           queueHiFi, onHiFi, setQuality, hifiState,
           get quality(){ return quality; } };
})();
