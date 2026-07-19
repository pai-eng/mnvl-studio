/* ═══════════ 混音台:每轨推子/电平表/三段EQ/混响发送/声像 + Master/Swing ═══════════ */
window.Mixer = (function(){
  const St = () => window.State, AE = () => window.AudioEngine;
  const $ = id => document.getElementById(id);
  let panel, strips, rafOn = false;
  const meters = [];          // {cv, cx, trackId|'master', getVol, peakHold, holdT}

  const db = v => v <= 0 ? '-∞' : (20 * Math.log10(v)).toFixed(1);

  /* 竖推子+电平表合体:canvas 背景画电平,把手横线控音量 */
  function fader(getVol, setVol, meterKey){
    const wrap = document.createElement('div'); wrap.className = 'mx-fader';
    const cv = document.createElement('canvas'); wrap.appendChild(cv);
    const readout = document.createElement('div'); readout.className = 'mx-db';
    readout.textContent = db(getVol());
    const m = { cv, cx: cv.getContext('2d'), key: meterKey, getVol, peak: 0, hold: 0, readout };
    meters.push(m);
    let dragging = false;
    const apply = e => {
      const r = cv.getBoundingClientRect();
      const v = Math.max(0, Math.min(1, 1 - (e.clientY - r.top - 6) / (r.height - 12)));
      setVol(Math.round(v * 100) / 100);
      readout.textContent = db(getVol());
    };
    cv.addEventListener('pointerdown', e => { dragging = true; cv.setPointerCapture(e.pointerId); apply(e); });
    cv.addEventListener('pointermove', e => { if(dragging) apply(e); });
    cv.addEventListener('pointerup', () => dragging = false);
    cv.addEventListener('dblclick', () => { setVol(.8); readout.textContent = db(getVol()); });
    return { wrap, readout };
  }

  function drawMeter(m){
    const cv = m.cv, W = cv.clientWidth, H = cv.clientHeight;
    if(!W) return;
    const dpr = window.devicePixelRatio || 1;
    if(cv.width !== W * dpr){ cv.width = W * dpr; cv.height = H * dpr; }
    const c = m.cx; c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    // 槽
    c.fillStyle = 'rgba(0,0,0,.45)';
    c.beginPath(); c.roundRect(0, 0, W, H, 5); c.fill();
    const pad = 6, ih = H - pad * 2;
    // 电平
    const lv = m.key === 'master' ? AE().masterLevel() : AE().levelOf(m.key);
    m.peak = Math.max(lv, m.peak * .93);
    const lh = Math.min(1, m.peak) * ih;
    if(lh > .5){
      const g = c.createLinearGradient(0, H - pad, 0, pad);
      g.addColorStop(0, '#30d158'); g.addColorStop(.72, '#ffd60a'); g.addColorStop(.92, '#ff453a');
      c.fillStyle = g;
      c.fillRect(W / 2 - 3, H - pad - lh, 6, lh);
    }
    // 峰值保持线
    if(m.peak > m.hold){ m.hold = m.peak; m.holdT = performance.now(); }
    else if(performance.now() - (m.holdT || 0) > 1200){ m.hold *= .96; }
    if(m.hold > .01){
      c.fillStyle = m.hold >= 1 ? '#ff453a' : 'rgba(255,255,255,.65)';
      c.fillRect(W / 2 - 4, H - pad - Math.min(1, m.hold) * ih - 1, 8, 1.5);
    }
    // 音量把手
    const v = m.getVol();
    const y = pad + (1 - v) * ih;
    c.fillStyle = 'rgba(255,255,255,.92)';
    c.beginPath(); c.roundRect(3, y - 4, W - 6, 8, 3); c.fill();
    c.fillStyle = '#0a0a0c'; c.fillRect(5, y - .5, W - 10, 1);
  }

  function loop(){
    if(panel.hidden){ rafOn = false; return; }
    for(const m of meters) drawMeter(m);
    requestAnimationFrame(loop);
  }

  function miniSlider(label, min, max, step, get, set, fmt, resetVal){
    const row = document.createElement('label'); row.className = 'mx-mini';
    const sp = document.createElement('span'); sp.textContent = label;
    const inp = document.createElement('input');
    inp.type = 'range'; inp.min = min; inp.max = max; inp.step = step; inp.value = get();
    const val = document.createElement('em'); val.textContent = fmt(get());
    inp.oninput = () => { set(+inp.value); val.textContent = fmt(+inp.value); };
    inp.ondblclick = () => { inp.value = resetVal; set(resetVal); val.textContent = fmt(resetVal); };
    row.append(sp, inp, val);
    return row;
  }

  function build(){
    strips.innerHTML = '';
    meters.length = 0;
    const p = St().project;
    p.tracks.forEach(t => {
      const s = document.createElement('div'); s.className = 'mx-strip';
      const head = document.createElement('div'); head.className = 'mx-head';
      head.style.setProperty('--tc', t.color);
      head.textContent = t.name; head.title = t.name;

      const eqBox = document.createElement('div'); eqBox.className = 'mx-eq';
      const dbf = v => (v > 0 ? '+' : '') + v;
      eqBox.append(
        miniSlider('高', -12, 12, 1, () => t.eq.hi, v => { t.eq.hi = v; touch(); }, dbf, 0),
        miniSlider('中', -12, 12, 1, () => t.eq.mid, v => { t.eq.mid = v; touch(); }, dbf, 0),
        miniSlider('低', -12, 12, 1, () => t.eq.lo, v => { t.eq.lo = v; touch(); }, dbf, 0),
        miniSlider('混响', 0, 100, 1,
          () => Math.round((t.rev === null ? catRev(t) : t.rev) * 100),
          v => { t.rev = v / 100; touch(); }, v => v + '%', Math.round(catRev(t) * 100)),
        miniSlider('声像', -100, 100, 5, () => Math.round(t.pan * 100),
          v => { t.pan = v / 100; touch(); },
          v => v === 0 ? 'C' : (v < 0 ? 'L' + (-v) : 'R' + v), 0)
      );

      const f = fader(() => t.volume, v => { t.volume = v; touch(); }, t.id);

      const ms = document.createElement('div'); ms.className = 'mx-ms';
      const mb = document.createElement('button'); mb.textContent = 'M'; mb.className = 'm' + (t.mute ? ' on' : '');
      mb.onclick = () => { t.mute = !t.mute; mb.classList.toggle('on', t.mute); touch(); };
      const sb = document.createElement('button'); sb.textContent = 'S'; sb.className = 's' + (t.solo ? ' on' : '');
      sb.onclick = () => { t.solo = !t.solo; sb.classList.toggle('on', t.solo); touch(); };
      ms.append(mb, sb);

      s.append(head, eqBox, f.wrap, f.readout, ms);
      strips.appendChild(s);
    });

    // Master 条
    const s = document.createElement('div'); s.className = 'mx-strip master';
    const head = document.createElement('div'); head.className = 'mx-head';
    head.style.setProperty('--tc', '#e8e8ec');
    head.textContent = '总输出';
    const box = document.createElement('div'); box.className = 'mx-eq';
    box.appendChild(miniSlider('Swing', 0, 100, 1, () => St().project.swing || 0,
      v => { St().project.swing = v; St().scheduleSave(); if(AE().isPlaying){ AE().setPlayhead(AE().currentBeat()); } },
      v => v + '%', 0));
    const mv = $('master-vol');
    const f = fader(() => +mv.value, v => { mv.value = v; AE().setMasterVolume(v); }, 'master');
    s.append(head, box, f.wrap, f.readout);
    strips.appendChild(s);
  }
  const catRev = t => {
    const m = window.Samples.INSTRUMENTS[t.instrument];
    const CAT = { '键盘':.18,'吉他':.16,'贝斯':.04,'弦乐':.34,'人声':.36,'管乐':.28,'合成铺底':.38,'民族':.20,'打击乐':.10 };
    return CAT[m ? m.cat : '键盘'] || .18;
  };
  function touch(){ St().emit('mixer'); St().scheduleSave(); }

  function open(){
    window.PianoRoll.close();
    panel.hidden = false;
    $('btn-mixer').classList.add('on');
    build();
    if(!rafOn){ rafOn = true; requestAnimationFrame(loop); }
  }
  function close(){
    panel.hidden = true;
    $('btn-mixer').classList.remove('on');
  }
  function toggle(){ panel.hidden ? open() : close(); }

  function init(){
    panel = $('mixer-panel');
    strips = $('mx-strips');
    $('mx-close').onclick = close;
    $('btn-mixer').onclick = toggle;
    St().on('project', () => { if(!panel.hidden) build(); });
    // 打开钢琴卷帘时自动收起混音台
    St().on('proll-open', close);
  }

  return { init, open, close, toggle, get isOpen(){ return panel && !panel.hidden; } };
})();
