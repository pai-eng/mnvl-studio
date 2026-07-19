/* ═══════════ 导出:WAV / MP3 / 标准 MIDI / 工程 JSON ═══════════ */
window.Exporter = (function(){
  const S = () => window.State;

  function download(blob, filename){
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
  }
  const safeName = () => (S().project.title || '未命名作品').replace(/[\\/:*?"<>|]/g,'_');

  /* ── WAV(16bit PCM)── */
  function audioBufferToWav(ab){
    const ch = ab.numberOfChannels, rate = ab.sampleRate, len = ab.length;
    const bytes = 44 + len * ch * 2;
    const buf = new ArrayBuffer(bytes), dv = new DataView(buf);
    const wstr = (o,s) => { for(let i=0;i<s.length;i++) dv.setUint8(o+i, s.charCodeAt(i)); };
    wstr(0,'RIFF'); dv.setUint32(4, bytes-8, true); wstr(8,'WAVE'); wstr(12,'fmt ');
    dv.setUint32(16,16,true); dv.setUint16(20,1,true); dv.setUint16(22,ch,true);
    dv.setUint32(24,rate,true); dv.setUint32(28,rate*ch*2,true);
    dv.setUint16(32,ch*2,true); dv.setUint16(34,16,true);
    wstr(36,'data'); dv.setUint32(40,len*ch*2,true);
    const chans = []; for(let c=0;c<ch;c++) chans.push(ab.getChannelData(c));
    let o = 44;
    for(let i=0;i<len;i++) for(let c=0;c<ch;c++){
      let s = Math.max(-1, Math.min(1, chans[c][i]));
      dv.setInt16(o, s < 0 ? s*0x8000 : s*0x7fff, true); o += 2;
    }
    return new Blob([buf], { type:'audio/wav' });
  }

  async function exportWav(onStatus){
    const ab = await window.AudioEngine.renderOffline(S().project, onStatus);
    download(audioBufferToWav(ab), safeName() + '.wav');
  }

  /* ── 分轨 Stems:每条非静音音轨单独渲染一个 WAV(混音后期/发行交付用) ── */
  async function exportStems(onStatus){
    const p = S().project;
    const list = p.tracks.filter(t => !t.mute);
    if(!list.length) throw new Error('没有可导出的音轨(全部处于静音)');
    for(let i = 0; i < list.length; i++){
      const t = list[i];
      onStatus && onStatus(`分轨渲染 ${i + 1}/${list.length}:${t.name}…`);
      const solo = JSON.parse(JSON.stringify(p));
      solo.tracks.forEach(x => { x.mute = x.id !== t.id; x.solo = false; });
      const ab = await window.AudioEngine.renderOffline(solo, () => {});
      download(audioBufferToWav(ab),
        safeName() + ' - ' + String(i + 1).padStart(2, '0') + ' ' + t.name.replace(/[\\/:*?"<>|]/g, '_') + '.wav');
    }
  }

  /* ── MP3 (320kbps, lamejs 按需加载) ── */
  let lamePromise = null;
  function loadLame(){
    if(window.lamejs) return Promise.resolve();
    if(lamePromise) return lamePromise;
    const srcs = ['https://unpkg.com/lamejs@1.2.1/lame.min.js',
                  'https://cdn.jsdelivr.net/npm/lamejs@1.2.1/lame.min.js'];
    lamePromise = new Promise((res, rej) => {
      const tryNext = i => {
        if(i >= srcs.length){ lamePromise = null; return rej(new Error('MP3 编码器加载失败(需联网)')); }
        const s = document.createElement('script');
        s.src = srcs[i];
        s.onload = () => window.lamejs ? res() : tryNext(i + 1);
        s.onerror = () => { s.remove(); tryNext(i + 1); };
        document.head.appendChild(s);
      };
      tryNext(0);
    });
    return lamePromise;
  }
  async function exportMp3(onStatus){
    onStatus && onStatus('加载 MP3 编码器…');
    await loadLame();
    const ab = await window.AudioEngine.renderOffline(S().project, onStatus);
    const enc = new lamejs.Mp3Encoder(2, ab.sampleRate, 320);
    const L = ab.getChannelData(0), R = ab.numberOfChannels > 1 ? ab.getChannelData(1) : L;
    const toI16 = f => { const s = Math.max(-1, Math.min(1, f)); return s < 0 ? s * 0x8000 : s * 0x7fff; };
    const block = 1152, parts = [];
    const l16 = new Int16Array(block), r16 = new Int16Array(block);
    for(let i = 0; i < ab.length; i += block){
      const n = Math.min(block, ab.length - i);
      for(let j = 0; j < n; j++){ l16[j] = toI16(L[i + j]); r16[j] = toI16(R[i + j]); }
      const out = enc.encodeBuffer(l16.subarray(0, n), r16.subarray(0, n));
      if(out.length) parts.push(new Uint8Array(out));
      if((i / block) % 400 === 0){
        onStatus && onStatus('MP3 编码中… ' + Math.round(i / ab.length * 100) + '%');
        // 用 MessageChannel 让出主线程(setTimeout 在后台标签页会被浏览器节流)
        await new Promise(r => { const ch = new MessageChannel();
          ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
      }
    }
    const tail = enc.flush();
    if(tail.length) parts.push(new Uint8Array(tail));
    download(new Blob(parts, { type:'audio/mpeg' }), safeName() + '.mp3');
  }

  /* ── 标准 MIDI 文件 (SMF type 1, 480 tpqn) ── */
  function exportMidi(){
    const p = S().project, TPQ = 480;
    const vlq = n => { // 变长数量
      const out = []; let v = Math.max(0, Math.round(n));
      out.unshift(v & 0x7f); v >>= 7;
      while(v > 0){ out.unshift((v & 0x7f) | 0x80); v >>= 7; }
      return out;
    };
    const str = s => Array.from(new TextEncoder().encode(s));
    function trackChunk(evts){ // evts: [{tick, bytes[]}]
      evts.sort((a,b) => a.tick - b.tick || a.ord - b.ord);
      const data = [];
      let last = 0;
      for(const e of evts){ data.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; }
      data.push(...vlq(0), 0xff, 0x2f, 0x00);
      const head = [0x4d,0x54,0x72,0x6b,
        (data.length>>>24)&255,(data.length>>>16)&255,(data.length>>>8)&255,data.length&255];
      return head.concat(data);
    }
    const tempoTrk = [];
    const uspq = Math.round(60000000 / p.bpm);
    const title = str(p.title || 'MNVL');
    tempoTrk.push({ tick:0, ord:0, bytes:[0xff,0x03, title.length, ...title] });
    tempoTrk.push({ tick:0, ord:1, bytes:[0xff,0x51,0x03,(uspq>>16)&255,(uspq>>8)&255,uspq&255] });
    tempoTrk.push({ tick:0, ord:2, bytes:[0xff,0x58,0x04, p.timeSig[0], Math.log2(p.timeSig[1]), 24, 8] });

    const chunks = [ trackChunk(tempoTrk) ];
    let chan = 0;
    for(const t of p.tracks){
      const meta = window.Samples.INSTRUMENTS[t.instrument];
      const isDrum = meta && meta.perc;
      let ch;
      if(isDrum) ch = 9;
      else { if(chan === 9) chan++; ch = Math.min(chan++, 15); }
      const evts = [];
      const nameB = str(t.name);
      evts.push({ tick:0, ord:0, bytes:[0xff,0x03, nameB.length, ...nameB] });
      if(!isDrum) evts.push({ tick:0, ord:1, bytes:[0xc0|ch, Math.max(0, meta ? meta.gm : 0)] });
      evts.push({ tick:0, ord:1, bytes:[0xb0|ch, 7, Math.round(t.volume*127)] });
      evts.push({ tick:0, ord:1, bytes:[0xb0|ch, 10, Math.round((t.pan+1)*63.5)] });
      let secStart = 0;
      for(const sec of p.structure){
        const secLen = S().sectionBeats(sec);
        const clip = (p.clips[sec.id] || {})[t.id];
        if(clip) for(const n of clip.notes){
          if(n.s < 0 || n.s >= secLen) continue;
          const on = Math.round((secStart + n.s) * TPQ);
          const off = Math.round((secStart + n.s + Math.max(.05, n.d)) * TPQ);
          const pitch = Math.max(0, Math.min(127, Math.round(n.p)));
          evts.push({ tick:on,  ord:2, bytes:[0x90|ch, pitch, Math.max(1,Math.min(127,Math.round(n.v)))] });
          evts.push({ tick:off, ord:1, bytes:[0x80|ch, pitch, 64] });
        }
        secStart += secLen;
      }
      chunks.push(trackChunk(evts));
    }
    const header = [0x4d,0x54,0x68,0x64, 0,0,0,6, 0,1,
      (chunks.length>>>8)&255, chunks.length&255, (TPQ>>>8)&255, TPQ&255];
    const total = header.concat(...chunks);
    download(new Blob([new Uint8Array(total)], { type:'audio/midi' }), safeName() + '.mid');
  }

  /* ── 工程 JSON ── */
  function exportProject(){
    const blob = new Blob([JSON.stringify(S().project, null, 1)], { type:'application/json' });
    download(blob, safeName() + '.mnvl.json');
  }
  function importProject(file, cb){
    const r = new FileReader();
    r.onload = () => {
      try{
        const p = JSON.parse(r.result);
        if(!p.structure || !p.tracks || !p.clips) throw new Error('不是有效的 MNVL 工程文件');
        cb(null, p);
      }catch(e){ cb(e); }
    };
    r.readAsText(file);
  }

  return { exportWav, exportStems, exportMp3, exportMidi, exportProject, importProject, download };
})();
