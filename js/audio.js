/* ═══════════ 音频引擎:采样回放 / 调度 / 混音总线 / 离线渲染 ═══════════ */
window.AudioEngine = (function(){
  const S = () => window.State, Sam = () => window.Samples;

  let ctx = null;
  let masterGain, masterBus, comp, limiter, reverb, reverbGain;
  const trackNodes = {};            // trackId → {gain, pan, send}

  // 按乐器类别决定包络与混音默认
  const CAT_MIX = {
    '键盘':   { trim:.85, rev:.18, sustain:false },
    '吉他':   { trim:.80, rev:.16, sustain:false },
    '贝斯':   { trim:.95, rev:.04, sustain:false },
    '弦乐':   { trim:.60, rev:.34, sustain:true },
    '人声':   { trim:.60, rev:.36, sustain:true },
    '管乐':   { trim:.72, rev:.28, sustain:true },
    '合成铺底':{ trim:.50, rev:.38, sustain:true },
    '民族':   { trim:.78, rev:.20, sustain:false },
    '打击乐': { trim:1.0, rev:.10, sustain:false }
  };
  function catOf(instId){
    const m = Sam().INSTRUMENTS[instId];
    return CAT_MIX[m ? m.cat : '键盘'] || CAT_MIX['键盘'];
  }

  function makeIR(c, seconds, decay){
    const rate = c.sampleRate, len = Math.floor(rate * seconds);
    const buf = c.createBuffer(2, len, rate);
    for(let ch = 0; ch < 2; ch++){
      const d = buf.getChannelData(ch);
      let lp = 0;
      for(let i = 0; i < len; i++){
        const w = (Math.random()*2-1) * Math.pow(1 - i/len, decay);
        lp += .28 * (w - lp);                    // 轻微高频衰减,更自然
        d[i] = lp;
      }
    }
    return buf;
  }

  /* 母带砖墙限制器:防止多轨叠加削波 */
  function makeLimiter(c){
    const l = c.createDynamicsCompressor();
    l.threshold.value = -1.5; l.knee.value = 0; l.ratio.value = 20;
    l.attack.value = .002; l.release.value = .12;
    return l;
  }

  function init(){
    if(ctx) return ctx;
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint:'interactive' });
    masterGain = ctx.createGain(); masterGain.gain.value = .85;
    comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.knee.value = 8; comp.ratio.value = 3;
    comp.attack.value = .015; comp.release.value = .22;
    limiter = makeLimiter(ctx);
    masterBus = ctx.createGain();
    reverb = ctx.createConvolver(); reverb.buffer = makeIR(ctx, 2.4, 3.2);
    reverbGain = ctx.createGain(); reverbGain.gain.value = 1;
    masterBus.connect(comp); comp.connect(limiter); limiter.connect(masterGain);
    masterGain.connect(ctx.destination);
    masterAna = ctx.createAnalyser(); masterAna.fftSize = 512; masterAna.smoothingTimeConstant = .55;
    masterGain.connect(masterAna);
    reverb.connect(reverbGain); reverbGain.connect(masterBus);
    return ctx;
  }
  function resume(){ if(ctx && ctx.state === 'suspended') ctx.resume(); }

  /* 每轨三段 EQ:低架 200Hz / 峰值 1kHz / 高架 4.2kHz */
  function makeEQ(c){
    const lo = c.createBiquadFilter(); lo.type = 'lowshelf'; lo.frequency.value = 200;
    const mid = c.createBiquadFilter(); mid.type = 'peaking'; mid.frequency.value = 1000; mid.Q.value = .9;
    const hi = c.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 4200;
    lo.connect(mid); mid.connect(hi);
    return { lo, mid, hi, input: lo, output: hi };
  }
  function applyEQ(eq, t){
    const e = t.eq || { lo:0, mid:0, hi:0 };
    eq.lo.gain.value = e.lo || 0; eq.mid.gain.value = e.mid || 0; eq.hi.gain.value = e.hi || 0;
  }
  function revOf(track){
    return (track.rev === null || track.rev === undefined) ? catOf(track.instrument).rev : track.rev;
  }

  function chainFor(track){
    let n = trackNodes[track.id];
    if(!n){
      n = { gain: ctx.createGain(), eq: makeEQ(ctx), pan: ctx.createStereoPanner(),
            send: ctx.createGain(), ana: ctx.createAnalyser() };
      n.ana.fftSize = 512; n.ana.smoothingTimeConstant = .55;
      n.gain.connect(n.eq.input); n.eq.output.connect(n.pan); n.pan.connect(masterBus);
      n.pan.connect(n.send); n.send.connect(reverb);
      n.pan.connect(n.ana);
      trackNodes[track.id] = n;
    }
    applyMixer(track, n);
    return n;
  }
  function applyMixer(track, n){
    n = n || trackNodes[track.id]; if(!n) return;
    const anySolo = S().project.tracks.some(t => t.solo);
    const audible = !track.mute && (!anySolo || track.solo);
    n.gain.gain.value = audible ? track.volume : 0;
    n.pan.pan.value = track.pan;
    n.send.gain.value = revOf(track);
    applyEQ(n.eq, track);
  }

  /* ── 电平表(混音台用):返回 0~1 峰值 ── */
  let anaBuf = null, masterAna = null;
  function readPeak(ana){
    if(!ana) return 0;
    if(!anaBuf || anaBuf.length !== ana.fftSize) anaBuf = new Float32Array(ana.fftSize);
    ana.getFloatTimeDomainData(anaBuf);
    let pk = 0;
    for(let i = 0; i < anaBuf.length; i++){ const a = Math.abs(anaBuf[i]); if(a > pk) pk = a; }
    return pk;
  }
  function levelOf(trackId){ const n = trackNodes[trackId]; return n ? readPeak(n.ana) : 0; }
  function masterLevel(){ return readPeak(masterAna); }
  function refreshMixer(){ S().project.tracks.forEach(t => applyMixer(t)); }
  function setMasterVolume(v){ if(masterGain) masterGain.gain.value = v; }

  /* 单个音符发声(live 与 offline 共用) */
  function playVoice(c, dest, instId, midi, vel, when, durSec){
    const v = Sam().getVoice(instId, midi);
    if(!v) return null;
    const cat = catOf(instId);
    const src = c.createBufferSource();
    src.buffer = v.buffer; src.playbackRate.value = v.rate;
    const g = c.createGain();
    const peak = Math.pow(vel/127, 1.5) * cat.trim * (v.trim || 1);
    const isPerc = Sam().INSTRUMENTS[instId] && Sam().INSTRUMENTS[instId].perc;
    const atk = cat.sustain ? .012 : .002;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + atk);
    let stopAt;
    if(isPerc){
      stopAt = when + v.buffer.duration / v.rate + .05;   // 鼓采样播完整
    }else{
      const rel = cat.sustain ? .14 : .30;
      const end = when + Math.max(durSec, .04);
      g.gain.setValueAtTime(peak, Math.max(when + atk, end - .005));
      g.gain.setTargetAtTime(0, end, rel / 4);
      stopAt = end + rel * 2 + .1;
    }
    src.connect(g); g.connect(dest);
    src.start(when); src.stop(stopAt);
    return src;
  }

  /* 把工程摊平成绝对拍事件表 */
  function flattenEvents(project){
    const ev = [];
    const instOf = {}; project.tracks.forEach(t => instOf[t.id] = t.instrument);
    let secStart = 0;
    for(const sec of project.structure){
      const secLen = S().sectionBeats(sec);
      const clips = project.clips[sec.id] || {};
      for(const trackId in clips){
        if(!instOf[trackId]) continue;
        for(const n of (clips[trackId].notes || [])){
          if(n.s >= secLen || n.s < 0) continue;
          ev.push({ beat: secStart + n.s, dur: Math.min(n.d, secLen - n.s + 1),
                    vel: n.v, trackId, inst: instOf[trackId], midi: n.p });
        }
      }
      secStart += secLen;
    }
    // Swing:八分反拍向三连音位偏移(0=平直,100=完全三连音摇摆);节拍器不受影响
    const sw = (project.swing || 0) / 100 * (1 / 6);
    if(sw) for(const e of ev){ if(Math.abs(e.beat % 1 - .5) < 1e-6) e.beat += sw; }
    ev.sort((a,b) => a.beat - b.beat);
    return ev;
  }

  /* ── 实时播放:前瞻调度器 ── */
  let playing = false, timer = null, activeSrc = new Set();
  let t0 = 0, startBeat = 0, playheadBeat = 0, loop = false, metro = false;
  let events = [], evIdx = 0, loopPass = 0, spb = .5;

  function currentBeat(){
    if(!playing) return playheadBeat;
    const b = startBeat + (ctx.currentTime - t0) / spb;
    const total = S().songBeats();
    return loop && total > 0 ? b % total : b;
  }

  function play(fromBeat){
    if(playing) return;
    resume();
    const p = S().project;
    spb = 60 / p.bpm;
    events = flattenEvents(p);
    p.tracks.forEach(t => chainFor(t));
    startBeat = fromBeat !== undefined ? fromBeat : playheadBeat;
    const total = S().songBeats();
    if(startBeat >= total) startBeat = 0;
    evIdx = events.findIndex(e => e.beat >= startBeat - 1e-6);
    if(evIdx < 0) evIdx = events.length;
    loopPass = 0;
    t0 = ctx.currentTime + .08;
    playing = true;
    let nextMetroBeat = Math.ceil(startBeat - 1e-6);
    const LOOKAHEAD = .18;
    timer = setInterval(() => {
      const horizon = ctx.currentTime + LOOKAHEAD;
      const total2 = S().songBeats();
      // 音符
      while(true){
        if(evIdx >= events.length){
          if(loop && total2 > 0){ loopPass++; evIdx = 0; }
          else break;
        }
        const e = events[evIdx];
        const abs = e.beat + loopPass * total2;
        const when = t0 + (abs - startBeat) * spb;
        if(when > horizon) break;
        evIdx++;
        if(when < ctx.currentTime - .02) continue;
        const n = trackNodes[e.trackId]; if(!n) continue;
        const src = playVoice(ctx, n.gain, e.inst, e.midi, e.vel, when, e.dur * spb);
        if(src){ activeSrc.add(src); src.onended = () => activeSrc.delete(src); }
      }
      // 节拍器
      if(metro){
        while(true){
          const when = t0 + (nextMetroBeat - startBeat) * spb;
          if(when > horizon) break;
          const bpb = S().beatsPerBar();
          const inBar = ((nextMetroBeat % bpb) + bpb) % bpb;
          playVoice(ctx, masterBus, 'drums', inBar === 0 ? 76 : 77, inBar === 0 ? 88 : 60, when, .1);
          nextMetroBeat++;
        }
      }
      // 播完自动停
      if(!loop && evIdx >= events.length && ctx.currentTime > t0 + (S().songBeats() - startBeat) * spb + 1){
        stop(true);
      }
    }, 30);
    S().emit('playstate');
  }

  function pause(){
    if(!playing) return;
    playheadBeat = currentBeat();
    haltSources();
    S().emit('playstate');
  }
  function stop(natural){
    if(playing){ haltSources(); }
    playheadBeat = natural ? 0 : (playheadBeat || 0);
    if(!natural) playheadBeat = 0;
    S().emit('playstate');
  }
  function haltSources(){
    playing = false;
    clearInterval(timer); timer = null;
    activeSrc.forEach(s => { try{ s.stop(); }catch(e){} });
    activeSrc.clear();
  }
  function setPlayhead(beat){
    playheadBeat = Math.max(0, beat);
    if(playing){ haltSources(); play(playheadBeat); }
    S().emit('playstate');
  }

  function previewNote(instId, midi, vel, durSec){
    if(!ctx) return; resume();
    playVoice(ctx, masterBus, instId, midi, vel || 96, ctx.currentTime + .01, durSec || .4);
  }

  /* ── 离线渲染(导出 WAV)── */
  async function renderOffline(project, onStatus){
    const bpb = project.timeSig[0] * 4 / project.timeSig[1];
    const totalBeats = project.structure.reduce((a,s) => a + s.bars * bpb, 0);
    const spb2 = 60 / project.bpm;
    const dur = totalBeats * spb2 + 3;
    const rate = 44100;
    const oc = new OfflineAudioContext(2, Math.ceil(dur * rate), rate);
    const oMaster = oc.createGain(); oMaster.gain.value = .85;
    const oComp = oc.createDynamicsCompressor();
    oComp.threshold.value = -14; oComp.knee.value = 8; oComp.ratio.value = 3;
    oComp.attack.value = .015; oComp.release.value = .22;
    const oLim = makeLimiter(oc);
    const oBus = oc.createGain();
    const oRev = oc.createConvolver(); oRev.buffer = makeIR(oc, 2.4, 3.2);
    oBus.connect(oComp); oComp.connect(oLim); oLim.connect(oMaster); oMaster.connect(oc.destination);
    oRev.connect(oBus);
    const chains = {};
    for(const t of project.tracks){
      const g = oc.createGain(), eq = makeEQ(oc), pan = oc.createStereoPanner(), send = oc.createGain();
      const anySolo = project.tracks.some(x => x.solo);
      g.gain.value = (!t.mute && (!anySolo || t.solo)) ? t.volume : 0;
      pan.pan.value = t.pan; send.gain.value = revOf(t);
      applyEQ(eq, t);
      g.connect(eq.input); eq.output.connect(pan); pan.connect(oBus); pan.connect(send); send.connect(oRev);
      chains[t.id] = g;
    }
    const evs = flattenEvents(project);
    for(const e of evs){
      if(chains[e.trackId]) playVoice(oc, chains[e.trackId], e.inst, e.midi, e.vel, .1 + e.beat * spb2, e.dur * spb2);
    }
    onStatus && onStatus('渲染中… (' + evs.length + ' 个音符)');
    return await oc.startRendering();
  }

  return {
    get ctx(){ return ctx; }, init, resume,
    play, pause, stop, setPlayhead, previewNote,
    get isPlaying(){ return playing; }, currentBeat,
    get loop(){ return loop; }, set loop(v){ loop = v; },
    get metro(){ return metro; }, set metro(v){ metro = v; },
    chainFor, applyMixer, refreshMixer, setMasterVolume, renderOffline, flattenEvents,
    levelOf, masterLevel
  };
})();
