/* ═══════════ 乐理工具:音名/MIDI/鼓映射 ═══════════ */
window.Theory = (function(){
  // FluidR3 采样文件用降号命名 (Db/Eb/Gb/Ab/Bb),C4 = MIDI 60
  const FLAT = ['C','Db','D','Eb','E','F','Gb','G','Ab','A','Bb','B'];
  const SHARP = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];

  function midiToName(m){ return FLAT[m % 12] + (Math.floor(m / 12) - 1); }
  function midiToDisplay(m){ return SHARP[m % 12] + (Math.floor(m / 12) - 1); }

  function nameToMidi(name){
    const m = /^([A-Ga-g])([#b]?)(-?\d+)$/.exec(String(name).trim());
    if(!m) return null;
    const base = {C:0,D:2,E:4,F:5,G:7,A:9,B:11}[m[1].toUpperCase()];
    const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
    return base + acc + (parseInt(m[3],10) + 1) * 12;
  }

  // GM 打击乐映射 (通道10 音符号 → 名称)
  const DRUMS = {
    35:'大鼓(软)', 36:'底鼓', 37:'边击', 38:'军鼓', 39:'拍手', 40:'军鼓(重)',
    41:'落地嗵', 42:'闭镲', 43:'低嗵', 44:'踩镲(脚)', 45:'中嗵', 46:'开镲',
    47:'中高嗵', 48:'高嗵', 49:'吊镲1', 50:'最高嗵', 51:'叮叮镲', 52:'中国镲',
    53:'叮叮镲帽', 54:'铃鼓', 55:'水镲', 56:'牛铃', 57:'吊镲2', 59:'叮叮镲2',
    60:'高邦戈', 61:'低邦戈', 62:'闷康加', 63:'开康加', 64:'低康加',
    69:'响葫芦', 70:'沙铃', 75:'响板', 76:'高木鱼', 77:'低木鱼', 80:'闷三角铁', 81:'开三角铁'
  };
  const DRUM_ORDER = Object.keys(DRUMS).map(Number).sort((a,b)=>b-a); // 卷帘从上到下

  const KEYS = ['C 大调','G 大调','D 大调','A 大调','E 大调','B 大调','F 大调','Bb 大调','Eb 大调','Ab 大调',
    'A 小调','E 小调','B 小调','D 小调','G 小调','C 小调','F# 小调','C# 小调'];

  // 简单和弦解析:C, Am, F#m7, Gsus4, Bb, C/E, Cmaj7, Dm7b5, Gadd9…(用于示例工程与校验)
  const CHORD_TYPES = {
    '':[0,4,7], 'm':[0,3,7], 'maj7':[0,4,7,11], 'M7':[0,4,7,11], '7':[0,4,7,10],
    'm7':[0,3,7,10], 'sus4':[0,5,7], 'sus2':[0,2,7], 'dim':[0,3,6], 'aug':[0,4,8],
    'add9':[0,4,7,14], 'madd9':[0,3,7,14], '6':[0,4,7,9], 'm6':[0,3,7,9],
    'm7b5':[0,3,6,10], '9':[0,4,7,10,14], 'maj9':[0,4,7,11,14], 'm9':[0,3,7,10,14],
    '5':[0,7,12]
  };
  function parseChord(sym){
    if(!sym) return null;
    const m = /^([A-G][#b]?)([^/]*)(?:\/([A-G][#b]?))?$/.exec(String(sym).trim());
    if(!m) return null;
    const pc = n => { const b={C:0,D:2,E:4,F:5,G:7,A:9,B:11}[n[0]];
      return (b + (n[1]==='#'?1:n[1]==='b'?-1:0) + 12) % 12; };
    const root = pc(m[1]);
    const ivs = CHORD_TYPES[m[2]] !== undefined ? CHORD_TYPES[m[2]]
      : (m[2] && m[2].startsWith('m') ? CHORD_TYPES.m : CHORD_TYPES['']);
    return { root, intervals: ivs, bass: m[3] ? pc(m[3]) : root, symbol: sym };
  }
  // 在给定音域内取和弦音 (root position, 靠近 center)
  function chordNotes(sym, center){
    const c = parseChord(sym); if(!c) return [];
    let base = c.root + 12 * Math.round((center - c.root) / 12);
    return c.intervals.map(iv => base + iv);
  }
  function chordBass(sym, low){ // 低音区根音/转位低音
    const c = parseChord(sym); if(!c) return null;
    let n = c.bass + 12 * Math.ceil((low - c.bass) / 12);
    if(n < low) n += 12;
    return n;
  }

  return { FLAT, SHARP, midiToName, midiToDisplay, nameToMidi, DRUMS, DRUM_ORDER, KEYS,
           parseChord, chordNotes, chordBass, clamp:(v,a,b)=>Math.max(a,Math.min(b,v)) };
})();
