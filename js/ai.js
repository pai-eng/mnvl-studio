/* ═══════════ AI 音乐工坊:多平台接入 + 多智能体分段协同作曲 ═══════════
 * 架构:总制作人 Agent(全曲蓝图:调性/速度/编制/动机/逐段和弦与能量)
 *      → 每个段落一个段落作曲家 Agent(顺序执行,携带上一段交接信息保证连贯)
 *      → 本地整合(乐器采样就绪 + 写入工程) */
window.AI = (function(){
  const St = () => window.State, Sam = () => window.Samples, T = window.Theory;
  const $ = id => document.getElementById(id);

  let cfgCache = null;
  function loadCfg(){
    try{ cfgCache = JSON.parse(localStorage.getItem('mnvl-ai') || 'null'); }catch(e){}
    cfgCache = cfgCache || {};
    cfgCache = { baseUrl: cfgCache.baseUrl || '', model: cfgCache.model || '',
      apiKey: cfgCache.apiKey || '', temp: isFinite(+cfgCache.temp) ? +cfgCache.temp : .8 };
    return cfgCache;
  }
  function saveCfg(){
    cfgCache = {
      baseUrl: $('ai-baseurl').value.trim(),
      model: $('ai-model').value.trim(), apiKey: $('ai-key').value.trim(),
      temp: +$('ai-temp').value
    };
    try{ localStorage.setItem('mnvl-ai', JSON.stringify(cfgCache)); }catch(e){}
    return cfgCache;
  }

  /* ── LLM 调用:协议按 URL 自动识别,端点自动补全,宽容解析思考型模型 ── */
  const apiKind = () => /anthropic/i.test(cfgCache.baseUrl || '') ? 'anthropic' : 'openai';

  /* 生成候选端点:容忍用户漏填/多填 /v1、误填完整 endpoint */
  function endpoints(base, kind){
    let b = String(base || '').trim().replace(/\/+$/, '')
      .replace(/\/(chat\/completions|messages)$/, '').replace(/\/+$/, '');
    const hasV1 = /\/v1$/.test(b);
    if(kind === 'anthropic')
      return hasV1 ? [b + '/messages'] : [b + '/v1/messages', b + '/messages'];
    return hasV1 ? [b + '/chat/completions']
                 : [b + '/chat/completions', b + '/v1/chat/completions'];
  }

  /* 从响应中提取文本:兼容 content 为数组、思考型模型(reasoning_content/reasoning)、
   * completion 风格(choices[0].text);思考正文里的 JSON 由 extractJSON 负责抓取 */
  function extractText(j, kind){
    if(kind === 'anthropic'){
      const t = (j.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
      return { text: t, finish: j.stop_reason || '' };
    }
    const ch = j.choices && j.choices[0];
    if(!ch) return { text:'', finish:'' };
    const m = ch.message || {};
    let c = m.content;
    if(Array.isArray(c)) c = c.map(x => typeof x === 'string' ? x : (x && (x.text || '') || '')).join('');
    let text = c || '';
    if(!text) text = m.reasoning_content || m.reasoning || ch.text || '';
    return { text, finish: ch.finish_reason || '' };
  }

  let abortCtl = null;
  async function callLLM(system, user, opts){
    const cfg = cfgCache, o = opts || {};
    const kind = apiKind();
    const maxTok = o.maxTokens || 8192;
    const temp = o.temp !== undefined ? o.temp : cfg.temp;
    let headers, body;
    if(kind === 'anthropic'){
      headers = { 'content-type':'application/json', 'x-api-key':cfg.apiKey,
        'anthropic-version':'2023-06-01', 'anthropic-dangerous-direct-browser-access':'true' };
      body = { model: cfg.model, max_tokens: maxTok, temperature: Math.min(temp, 1),
        system, messages:[{ role:'user', content:user }] };
    }else{
      headers = { 'content-type':'application/json' };
      if(cfg.apiKey) headers['authorization'] = 'Bearer ' + cfg.apiKey;
      body = { model: cfg.model, temperature: temp, max_tokens: maxTok,
        messages:[{ role:'system', content:system }, { role:'user', content:user }] };
    }
    const to = setTimeout(() => abortCtl && abortCtl.abort('timeout'), 300000);
    let r;
    try{
      const urls = endpoints(cfg.baseUrl, kind);
      for(let i = 0; i < urls.length; i++){
        r = await fetch(urls[i], { method:'POST', headers, body: JSON.stringify(body),
          signal: abortCtl ? abortCtl.signal : undefined });
        if(r.status !== 404 && r.status !== 405) break;   // 404/405 → 换下一个候选端点
      }
    }catch(e){
      clearTimeout(to);
      if(e.name === 'AbortError') throw e;
      throw new Error('网络请求失败(可能是 CORS 或网络问题)。该平台若不允许浏览器直连,请改用支持跨域的中转网关或本地 Ollama。原始错误: ' + e.message);
    }
    clearTimeout(to);
    if(!r.ok){
      let detail = '';
      try{ const j = await r.json(); detail = (j.error && (j.error.message || j.error.msg)) || JSON.stringify(j).slice(0,300); }
      catch(e){ try{ detail = (await r.text()).slice(0,300); }catch(e2){} }
      if(r.status === 400 && /max[_ ]?tokens/i.test(detail) && maxTok > 4096)
        return callLLM(system, user, { ...o, maxTokens: maxTok > 8192 ? 8192 : 4096 });
      const hint = { 401:'API Key 无效', 403:'无权限/额度不足', 404:'Base URL 或模型名错误', 429:'限流,请稍后再试' }[r.status] || '';
      throw new Error(`HTTP ${r.status} ${hint} ${detail}`);
    }
    const j = await r.json();
    const { text, finish } = extractText(j, kind);
    if(!text){
      // 思考型模型把输出上限全耗在思考上 → 自动扩容重试一次
      if((finish === 'length' || finish === 'max_tokens') && !o._grew && maxTok < 32768)
        return callLLM(system, user, { ...o, maxTokens: Math.min(maxTok * 4, 32768), _grew: true });
      const why = finish === 'length' || finish === 'max_tokens'
        ? '(输出被 max_tokens 截断,思考型模型的思考过程耗尽了输出上限,请换非思考模型或联系平台放宽上限)'
        : finish === 'content_filter' ? '(被平台内容过滤拦截)' : '';
      throw new Error('模型返回了空内容' + (finish ? ` finish=${finish} ` : '') + why
        + ';响应片段: ' + JSON.stringify(j).slice(0, 180));
    }
    return { text, finish };
  }

  /* ── JSON 抽取与修复(容忍 markdown 围栏 / 思维链 / 尾逗号 / 截断)── */
  const tryParse = t => {
    try{ return JSON.parse(t); }catch(e){}
    try{ return JSON.parse(t.replace(/,\s*([}\]])/g, '$1')); }catch(e){}   // 容忍尾逗号
    return undefined;
  };
  /* 括号平衡扫描,提取文本中所有顶层 {...} 片段(思考正文里常混着示例 JSON,最终答案通常在最后) */
  function balancedObjects(s){
    const out = [];
    let depth = 0, start = -1, inStr = false, esc = false;
    for(let i = 0; i < s.length; i++){
      const ch = s[i];
      if(esc){ esc = false; continue; }
      if(inStr){ if(ch === '\\') esc = true; else if(ch === '"') inStr = false; continue; }
      if(ch === '"'){ if(depth > 0) inStr = true; continue; }
      if(ch === '{'){ if(depth === 0) start = i; depth++; }
      else if(ch === '}'){
        depth--;
        if(depth === 0 && start >= 0){ out.push(s.slice(start, i + 1)); start = -1; }
        if(depth < 0) depth = 0;
      }
    }
    return out;
  }
  function extractJSON(text){
    let s = String(text).replace(/<think>[\s\S]*?<\/think>/g, '');
    const fence = /```(?:json)?\s*([\s\S]*?)```/.exec(s);
    if(fence) s = fence[1];
    // 倒序尝试每个完整的顶层对象(最终答案一般在思考之后)
    const objs = balancedObjects(s);
    for(let i = objs.length - 1; i >= 0; i--){
      const v = tryParse(objs[i]);
      if(v !== undefined && typeof v === 'object') return v;
    }
    const a = s.indexOf('{'), b = s.lastIndexOf('}');
    if(a < 0) throw new Error('输出中没有 JSON');
    s = b > a ? s.slice(a, b + 1) : s.slice(a);
    const direct = tryParse(s);
    if(direct !== undefined) return direct;
    // 截断修复:回退到最后一个完整值,再按括号栈补全
    for(let cut = s.length; cut > 20; ){
      const frag = s.slice(0, cut);
      const stack = [];
      let inStr = false, esc = false, ok = true;
      for(const ch of frag){
        if(esc){ esc = false; continue; }
        if(inStr){ if(ch === '\\') esc = true; else if(ch === '"') inStr = false; continue; }
        if(ch === '"') inStr = true;
        else if(ch === '{') stack.push('}');
        else if(ch === '[') stack.push(']');
        else if(ch === '}' || ch === ']'){ if(stack.pop() !== ch){ ok = false; break; } }
      }
      if(ok && !inStr){
        let fixed = frag.replace(/,\s*$/, '');
        // 去掉结尾悬空的 "key": 或残缺数字
        fixed = fixed.replace(/,?\s*"[^"]*"\s*:\s*$/, '').replace(/,\s*$/, '');
        const v = tryParse(fixed + stack.reverse().join(''));
        if(v !== undefined) return v;
      }
      const c1 = frag.lastIndexOf(','), c2 = frag.lastIndexOf(']'), c3 = frag.lastIndexOf('}');
      cut = Math.max(c1, c2, c3);
      if(cut <= 0) break;
    }
    throw new Error('JSON 解析失败');
  }

  /* ── 提示词 ── */
  function instrumentCatalog(){
    const lines = [];
    for(const id in Sam().INSTRUMENTS){
      const m = Sam().INSTRUMENTS[id];
      lines.push(`${id}(${m.name}/${m.cat})`);
    }
    return lines.join('、');
  }

  const PRODUCER_SYS = () => `你是「MNVL Studio」的总制作人 AI。你要为一首歌制定全曲蓝图;之后每个段落会交给独立的段落作曲家 AI 严格按你的蓝图写音符,所以蓝图必须专业、常规、可执行,并保证全曲高度连贯统一。

【只输出一个 JSON 对象,禁止 markdown 代码块、禁止任何解释文字】结构如下:
{
"title":"歌名(切题,有美感)",
"bpm":整数(遵循风格常规:抒情民谣66-88 / 流行88-110 / R&B 70-95 / 舞曲118-128 / 摇滚120-150),
"key":"调性,如 C 大调 或 A 小调(全曲统一,人声友好)",
"timeSignature":[4,4],
"tracks":[{"id":"t1","name":"音轨中文名","instrument":"乐器id","role":"melody|bass|drums|harmony|pad|color"},…],
"motif":{"description":"核心动机文字描述","notes":[[音高,起拍,时值],… 4~10个音,全曲最核心的旋律细胞,音高为MIDI整数(60=中央C)]},
"sections":[{"index":0,"type":"与输入相同","energy":1到10,"chords":["每小节一个和弦,数量必须等于该段小节数"],"description":"本段编曲要点+与前后段的承接(60字内)"},…]
}

【硬性规则】
1. tracks 共 5~7 条:必须且只能有 1 条 role=melody(主旋律,选有歌唱性的乐器)、1 条 role=bass、1 条 role=drums(instrument 必须是 "drums")、2~3 条 harmony/pad、可选 1 条 color(填充对位)。id 依次 t1,t2,…
2. instrument 只能从此清单选(写 id):${'${CATALOG}'}
3. 和弦符号只允许:根音字母(可带 # 或 b)+ 可选后缀 m、7、maj7、m7、sus2、sus4、add9、dim、m7b5、6、m6、9,可用斜线低音(如 C/E)。全部和弦要属于所选调性的常规功能和声。
4. 和声进行用经典套路并前后呼应:主歌与副歌进行要有区分但共享家族(如 4536 与 1645);预副歌制造属功能推进;桥段可离调制造对比但要顺利回归;结尾要有终止感。
5. 能量曲线合理:前奏低、主歌中低、预副歌爬升、副歌最高、桥段对比、尾奏回落;副歌之间能量可递增(第二遍副歌 ≥ 第一遍)。
6. sections 数量、type、顺序必须与用户给的结构完全一致,index 从 0 连续编号。
7. motif 要简洁上口(节奏鲜明、级进为主、一个亮点跳进),它将贯穿全曲发展。`;

  const COMPOSER_SYS = () => `你是「MNVL Studio」多智能体编曲系统中的段落作曲家 AI,负责为歌曲的一个段落写出全部音轨的音符。总制作人已定好全曲蓝图,你必须严格在蓝图内创作,写出制作发行级质量的编曲。

【只输出一个 JSON 对象,禁止 markdown 代码块、禁止任何解释】格式:
{"tracks":{"音轨id":[[音高,起拍,时值,力度],…],…}}
音高=MIDI整数(60=中央C;鼓轨用GM打击乐编号);起拍=相对本段开头的拍数(0 ≤ 起拍 < 本段总拍数,0.5=八分音符位);时值=拍数(>0,鼓可统一0.25);力度=1~127。蓝图中的每条音轨都要给出数组(个别音轨确实该留白可给空数组,但本段至少 4 条音轨有内容)。输出务必紧凑,不要空格换行。

【四大创作铁律】
一、连贯性
1. 严格用制作人给的本段和弦进行:每小节的和声内容必须属于该小节和弦(经过音除外)。
2. 主旋律(melody轨)必须发展全曲核心动机:可移调、模进、节奏增减值、倒影,但听感必须同源;副歌处动机呈现最完整、最高亢。
3. 与上一段无缝衔接:参考所给「上一段结尾实录」,旋律开头与上一段结尾以级进/同音/自然呼应连接,低音从上一段末和弦平滑进行过来;若本段是全曲第一段则设计有吸引力的开场。
4. 为下一段铺垫:最后1~2小节做推进或收束——下一段更强(如进副歌):鼓写过门(嗵鼓爬升+段尾吊镲)、旋律上行、加密节奏;下一段更弱:做减法、留白、和声解决。
二、专业性
5. 严格分层:bass 轨只写低音(E1~G3 即 MIDI 28~55);harmony/pad 在中音区(48~76)做和声,声部平滑连接(共同音保持、级进换音);melody 在 55~84 且与和声层错开音区;color 轨只在旋律长音/句尾空隙处加填充,绝不与主旋律抢戏。
6. 鼓写法:底鼓(36)与贝斯节奏咬合;军鼓(38)落在第2、4拍(backbeat);闭镲(42)或开镲(46)保持稳定律动(八分或十六分);段落第一拍可加吊镲(49);安静段落可只用边击(37)+沙锤(69)或完全留白;过门用嗵鼓 41/45/48 爬升。
7. 力度分层有呼吸:重拍90~115、次强70~90、弱位50~75;渐强渐弱用力度连续变化表达;energy 等级决定整体力度与密度。
8. 贝斯:以根音为骨架,可加五音、八度、经过音走向下一小节根音;换和弦的第一拍必须是根音或指定低音。
三、优美性
9. 旋律以级进为主,大跳(≥纯五度)后反向级进解决;乐句按2或4小节分句,句尾留呼吸(休止或≥1.5拍长音);全段旋律最高音只出现一次,放在情绪顶点。
10. 非和弦音只作经过音、邻音、前倚音,并在半拍~一拍内解决到和弦音;避免连续同音超过4次的呆板重复(鼓除外)。
11. 伴奏织体要透气:钢琴/吉他在旋律密时简化、旋律长音时加花;pad/弦乐写2~4拍长音连接和弦。
四、常规性
12. 使用该风格典型织体:流行=钢琴柱式+八分分解、吉他分解或扫弦感;民谣=指弹分解;摇滚=八分强力和弦推进;R&B=切分钢琴+幽灵音鼓;舞曲=四踩底鼓+反拍开镲。不要为新奇而怪异。
13. 密度常规:pad/弦乐每小节1~4个长音;钢琴每小节4~12音;贝斯每小节2~8音;鼓按律动写满;旋律每小节2~8音。
14. 拍点只落在常规网格(整拍、1/2、1/4、1/8拍及附点/常见切分),禁止 0.3、0.71 之类怪异拍点。时值与下一音起拍衔接,和声层音与音之间不留缝隙也不过度重叠。

【GM 打击乐编号速查】36底鼓 38军鼓 37边击 39拍手 42闭镲 44脚踩镲 46开镲 49吊镲 51叮叮镲 53镲帽 41低嗵 43落地嗵 45中嗵 47中高嗵 48高嗵 54铃鼓 56牛铃 69沙锤 70沙铃 75响板 81三角铁`;

  function producerUser(desc, blocks){
    const p = St().project;
    return `【用户创作意图】${desc}

【用户拖拽排好的歌曲结构(不可更改)】
${blocks.map((b, i) => `${i}. ${St().SECTION_TYPES[b.type].label}(type=${b.type}, ${b.bars}小节)`).join('\n')}

拍号按 ${p.timeSig.join('/')} 处理(如无特殊需求)。请输出全曲蓝图 JSON。`;
  }

  function composerUser(bp, blocks, i, handoff){
    const b = blocks[i], spec = bp.sections[i] || {};
    const bpb = St().beatsPerBar();
    const beats = b.bars * bpb;
    const next = blocks[i + 1];
    const nextSpec = next ? (bp.sections[i + 1] || {}) : null;
    let handoffTxt = '(本段是全曲第一段,请设计开场)';
    if(handoff){
      const lines = Object.entries(handoff.tail).map(([tid, arr]) =>
        `  ${tid}: ${arr.length ? JSON.stringify(arr) : '(留白)'}`).join('\n');
      handoffTxt = `上一段「${handoff.label}」(energy ${handoff.energy}) 末2小节和弦 ${JSON.stringify(handoff.chords)},结尾实录(相对其末2小节起点的 [音高,起拍,时值,力度]):\n${lines}`;
    }
    return `【全曲蓝图】《${bp.title}》 ${bp.key} · ${bp.bpm}BPM · ${bp.timeSignature.join('/')}
核心动机: ${JSON.stringify(bp.motif.notes)} —— ${bp.motif.description}
音轨(务必用这些 id 作为键): ${bp.tracks.map(t => `${t.id}=${t.name}(${t.instrument},${t.role})`).join(' | ')}

【你负责的段落】第 ${i + 1}/${blocks.length} 段:${St().SECTION_TYPES[b.type].label}(type=${b.type})
小节数: ${b.bars}(共 ${beats} 拍,起拍范围 0 ~ ${beats})
能量等级: ${spec.energy || 5}/10
本段逐小节和弦: ${JSON.stringify(spec.chords || [])}
制作人要点: ${spec.description || '按风格常规处理'}

【上一段结尾实录(用于衔接)】
${handoffTxt}

【下一段】${next ? `${St().SECTION_TYPES[next.type].label}(energy ${nextSpec.energy || '?'} ,和弦开头 ${JSON.stringify((nextSpec.chords || []).slice(0, 2))}),请按铁律第4条做好铺垫` : '本段是全曲最后一段,请写出有终止感的收尾(渐弱、和声解决到主和弦、鼓渐稀)'}

请输出本段完整 JSON。`;
  }

  /* ── 蓝图与音符的规范化 ── */
  function normalizeInstrument(raw, role){
    const cat = Sam().INSTRUMENTS;
    if(cat[raw]) return raw;
    const s = String(raw || '').toLowerCase().replace(/\s+/g, '_');
    if(cat[s]) return s;
    for(const id in cat){ if(id.includes(s) || s.includes(id) || cat[id].name === raw) return id; }
    if(role === 'drums' || /鼓|drum|percussion/i.test(raw)) return 'drums';
    if(role === 'bass') return 'electric_bass_finger';
    if(role === 'pad') return 'pad_2_warm';
    if(role === 'melody') return 'flute';
    return 'acoustic_grand_piano';
  }

  function normalizeBlueprint(bp, blocks){
    if(!bp || !Array.isArray(bp.tracks) || !Array.isArray(bp.sections)) throw new Error('蓝图结构不完整');
    bp.bpm = T.clamp(Math.round(+bp.bpm || 100), 50, 200);
    bp.key = bp.key || 'C 大调';
    bp.timeSignature = Array.isArray(bp.timeSignature) && bp.timeSignature.length === 2 ? bp.timeSignature : [4,4];
    bp.title = String(bp.title || 'AI 作品').slice(0, 40);
    bp.tracks = bp.tracks.slice(0, 8).map((t, i) => ({
      id: String(t.id || 't' + (i + 1)),
      name: String(t.name || '音轨' + (i + 1)).slice(0, 12),
      instrument: normalizeInstrument(t.instrument, t.role),
      role: t.role || 'harmony'
    }));
    if(!bp.tracks.some(t => t.instrument === 'drums'))
      bp.tracks.push({ id:'tdr', name:'鼓组', instrument:'drums', role:'drums' });
    if(!bp.motif || !Array.isArray(bp.motif.notes) || !bp.motif.notes.length)
      bp.motif = { description:'级进上行的四音动机', notes:[[60,0,1],[62,1,.5],[64,1.5,1.5],[67,3,1]] };
    // 段落规格对齐用户结构
    const secs = [];
    for(let i = 0; i < blocks.length; i++){
      const raw = bp.sections.find(s => +s.index === i) || bp.sections[i] || {};
      let chords = Array.isArray(raw.chords) ? raw.chords.map(String) : [];
      if(!chords.length) chords = ['C','G','Am','F'];
      while(chords.length < blocks[i].bars) chords = chords.concat(chords.slice(0, blocks[i].bars - chords.length));
      chords = chords.slice(0, blocks[i].bars);
      secs.push({ index:i, type:blocks[i].type, energy: T.clamp(+raw.energy || 5, 1, 10),
        chords, description: String(raw.description || '') });
    }
    bp.sections = secs;
    return bp;
  }

  function normalizeNotes(arr, track, beats){
    const meta = Sam().INSTRUMENTS[track.instrument];
    const isPerc = meta && meta.perc;
    const out = [];
    if(!Array.isArray(arr)) return out;
    for(const it of arr.slice(0, 900)){
      let p, s, d, v;
      if(Array.isArray(it)){ [p, s, d, v] = it.map(Number); }
      else if(it && typeof it === 'object'){ p = +it.p; s = +(it.s !== undefined ? it.s : it.start); d = +(it.d !== undefined ? it.d : it.dur); v = +it.v; }
      else continue;
      if(!isFinite(p) || !isFinite(s)) continue;
      p = Math.round(p);
      s = Math.round(s * 24) / 24;                       // 吸附到 1/24 拍网格(容纳三连音)
      d = isFinite(d) && d > 0 ? Math.round(d * 24) / 24 : .25;
      v = T.clamp(isFinite(v) ? Math.round(v) : 90, 1, 127);
      if(s < 0 || s >= beats) continue;
      d = Math.min(Math.max(d, 1/24), beats - s + .5);
      if(isPerc){
        if(!T.DRUMS[p]){
          const map = { 33:36, 34:36, 35:36, 40:38, 58:56, 65:47, 66:45 };
          p = map[p] || (p >= 60 && p <= 81 ? p : null);
          if(!p || !T.DRUMS[p]) continue;
        }
      }else{
        const r = meta ? meta.range : [21, 108];
        while(p < r[0]) p += 12;
        while(p > r[1]) p -= 12;
        if(p < 21 || p > 108) continue;
      }
      out.push({ p, s, d, v });
    }
    return out;
  }

  function buildHandoff(bp, block, spec, clip){
    const bpb = St().beatsPerBar();
    const beats = block.bars * bpb;
    const from = Math.max(0, beats - 2 * bpb);
    const tail = {};
    for(const t of bp.tracks){
      const notes = (clip[t.id] ? clip[t.id].notes : []) || [];
      tail[t.id] = notes.filter(n => n.s >= from)
        .sort((a,b) => a.s - b.s).slice(-14)
        .map(n => [n.p, Math.round((n.s - from) * 100) / 100, n.d, n.v]);
    }
    return { label: St().SECTION_TYPES[block.type].label, energy: spec.energy,
      chords: spec.chords.slice(-2), tail };
  }

  /* ── 进度 UI ── */
  let agents = [];
  function renderAgents(){
    const box = $('ai-agents');
    box.innerHTML = '';
    agents.forEach(a => {
      const el = document.createElement('div');
      el.className = 'agent-card ' + (a.state === 'working' ? 'working' : a.state === 'done' ? 'done' : a.state === 'fail' ? 'fail' : '');
      el.innerHTML = `<div class="a-icon">${a.icon}</div>
        <div><div class="a-name">${a.name}</div><div class="a-sub">${a.sub || ''}</div></div>
        <div class="a-state">${{ idle:'排队', working:'生成中…', done:'✓ 完成', fail:'✗ 失败' }[a.state]}</div>`;
      box.appendChild(el);
    });
  }
  function setAgent(i, state, sub){
    if(!agents[i]) return;
    agents[i].state = state;
    if(sub !== undefined) agents[i].sub = sub;
    renderAgents();
  }
  function log(msg, cls){
    const el = $('ai-log');
    const line = document.createElement('div');
    if(cls) line.className = cls;
    line.textContent = `[${new Date().toTimeString().slice(0,8)}] ${msg}`;
    el.appendChild(line);
    el.scrollTop = el.scrollHeight;
  }

  /* ── 带重试的 JSON 调用:截断则自动扩大输出上限,脏输出则要求重写 ── */
  async function callJSON(system, user, opts, what){
    let lastErr;
    const o = { ...(opts || {}) };
    for(let att = 1; att <= 3; att++){
      const u = att === 1 ? user
        : user + '\n\n【重要】你上一次的输出无法解析为合法 JSON(' + lastErr + ')。请重新输出:只输出一个完整、合法、闭合的 JSON 对象,不要任何解释文字,尽量紧凑(不要空格和换行)。';
      const { text, finish } = await callLLM(system, u, o);
      try{ return extractJSON(text); }
      catch(e){
        lastErr = e.message;
        const truncated = finish === 'length' || finish === 'max_tokens';
        if(truncated && (o.maxTokens || 8192) < 32768){
          o.maxTokens = Math.min((o.maxTokens || 8192) * 2, 32768);
          log(what + ':输出被截断且无法修复,扩大输出上限至 ' + o.maxTokens + ' 后重试…', 'err');
        }else{
          log(what + ':第 ' + att + ' 次输出解析失败(' + lastErr + '),' + (att < 3 ? '要求重写…' : '放弃'), 'err');
        }
      }
    }
    throw new Error(what + ' 的输出无法解析为 JSON');
  }

  /* ── 主流程 ── */
  let running = false;
  async function generateSong(){
    if(running) return;
    const cfg = saveCfg();
    const desc = $('ai-desc').value.trim();
    const blocks = window.StructureUI.getBlocks();
    if(!cfg.baseUrl) return window.UI.toast('请先填写 Base URL', 'err');
    if(!cfg.model) return window.UI.toast('请先填写模型名称', 'err');
    if(!cfg.apiKey && !/localhost|127\.0\.0\.1/.test(cfg.baseUrl))
      return window.UI.toast('请先填写 API Key', 'err');
    if(!blocks.length) return window.UI.toast('请先用积木拖出歌曲结构(②)', 'err');
    if(!desc) return window.UI.toast('请先描述你的创作意图(③)', 'err');

    running = true;
    abortCtl = new AbortController();
    $('ai-generate').hidden = true; $('ai-abort').hidden = false;
    $('ai-log').innerHTML = '';
    agents = [{ icon:'🎩', name:'总制作人', sub:'全曲蓝图:调性/速度/编制/动机/和声', state:'working' }]
      .concat(blocks.map((b, i) => ({ icon:'🎼', name:`段落作曲家 ${i + 1} · ${St().SECTION_TYPES[b.type].label}`, sub:b.bars + ' 小节', state:'idle' })))
      .concat([{ icon:'🎚️', name:'整合工程', sub:'采样就绪检查 · 写入编排', state:'idle' }]);
    renderAgents();
    log('启动多智能体创作流水线:1 位制作人 + ' + blocks.length + ' 位段落作曲家', 'hl');

    try{
      // ① 总制作人
      const sys = PRODUCER_SYS().replace('${CATALOG}', instrumentCatalog());
      const bp = normalizeBlueprint(await callJSON(sys, producerUser(desc, blocks), { maxTokens: 8192 }, '制作人'), blocks);
      setAgent(0, 'done', `《${bp.title}》 ${bp.key} · ${bp.bpm}BPM · ${bp.tracks.length} 轨`);
      log(`蓝图完成:《${bp.title}》 ${bp.key} ${bp.bpm}BPM;编制:${bp.tracks.map(t => t.name).join('/')}`, 'ok');
      log('逐段和弦:' + bp.sections.map(s => St().SECTION_TYPES[s.type].label + '[' + s.chords.join(' ') + ']').join(' → '));

      // 后台预下载缺失乐器采样
      const need = [...new Set(bp.tracks.map(t => t.instrument))].filter(id => !Sam().isLoaded(id));
      if(need.length) log('后台下载乐器采样:' + need.map(Sam().displayName).join('、'));
      const loads = need.map(id => Sam().ensureInstrument(id).catch(e => log('乐器加载失败:' + id, 'err')));

      // ② 段落作曲家(顺序执行,链式交接)
      const clips = {};
      let handoff = null;
      const composerSys = COMPOSER_SYS();
      for(let i = 0; i < blocks.length; i++){
        if(abortCtl.signal.aborted) throw new Error('aborted');
        setAgent(i + 1, 'working');
        log(`段落作曲家 ${i + 1} 开始:${St().SECTION_TYPES[blocks[i].type].label}(${blocks[i].bars} 小节)…`);
        const out = await callJSON(composerSys, composerUser(bp, blocks, i, handoff), { maxTokens: 16384 }, '段落 ' + (i + 1));
        const beats = blocks[i].bars * St().beatsPerBar();
        const clip = {};
        let count = 0;
        for(const t of bp.tracks){
          const notes = normalizeNotes(out.tracks ? out.tracks[t.id] : null, t, beats);
          clip[t.id] = { notes };
          count += notes.length;
        }
        if(count < 8) log('警告:本段音符过少(' + count + ')', 'err');
        clips[blocks[i].id] = clip;
        handoff = buildHandoff(bp, blocks[i], bp.sections[i], clip);
        setAgent(i + 1, 'done', count + ' 个音符');
        log(`段落 ${i + 1} 完成,共 ${count} 个音符`, 'ok');
      }

      // ③ 整合
      setAgent(agents.length - 1, 'working');
      await Promise.all(loads);
      applyToProject(bp, blocks, clips);
      setAgent(agents.length - 1, 'done', '已写入编排视图');
      log('全部完成!按空格键试听,可在钢琴卷帘里继续手工润色。', 'hl');
      window.UI.toast(`《${bp.title}》创作完成!按空格试听`, 'ok');
    }catch(e){
      const cur = agents.findIndex(a => a.state === 'working');
      if(cur >= 0) setAgent(cur, 'fail', e.message.slice(0, 60));
      if(e.name === 'AbortError' || e.message === 'aborted'){ log('已中止', 'err'); window.UI.toast('创作已中止'); }
      else { console.error(e); log('出错:' + e.message, 'err'); window.UI.toast('创作失败:' + e.message.slice(0, 80), 'err'); }
    }finally{
      running = false;
      $('ai-generate').hidden = false; $('ai-abort').hidden = true;
    }
  }

  function applyToProject(bp, blocks, clipsByBlock){
    St().pushUndo();
    const p = St().project;
    p.title = bp.title; p.bpm = bp.bpm; p.key = bp.key; p.timeSig = bp.timeSignature;
    const trackIdMap = {};
    p.tracks = bp.tracks.map((t, i) => {
      const nt = St().makeTrack(t.name, t.instrument, i);
      if(t.role === 'melody') nt.volume = .9;
      if(t.role === 'pad') nt.volume = .6;
      if(t.role === 'color'){ nt.volume = .65; nt.pan = i % 2 ? .3 : -.3; }
      trackIdMap[t.id] = nt.id;
      return nt;
    });
    p.structure = blocks.map(b => ({ ...b }));
    p.clips = {};
    for(const b of blocks){
      const src = clipsByBlock[b.id] || {};
      p.clips[b.id] = {};
      for(const aid in src) p.clips[b.id][trackIdMap[aid]] = src[aid];
    }
    St().setProject(p);
    window.StructureUI.setBlocks(p.structure);
    window.AudioEngine.setPlayhead(0);
  }

  /* ── AI 推荐结构 ── */
  async function suggestStructure(){
    const cfg = saveCfg();
    if(!cfg.baseUrl) return window.UI.toast('请先填写 Base URL', 'err');
    if(!cfg.model) return window.UI.toast('请先填写模型名称', 'err');
    const desc = $('ai-desc').value.trim() || '一首常规流行歌';
    const btn = $('ai-suggest-struct');
    btn.disabled = true; btn.textContent = '思考中…';
    try{
      const sys = '你是资深音乐制作人。根据用户描述给出一首歌的段落结构。只输出 JSON 数组,如 [{"type":"intro","bars":4},…]。type 只能是 intro/verse/prechorus/chorus/interlude/bridge/solo/outro;bars 只能是 2/4/8/12/16;总时长控制在 2~4 分钟的常规范围;结构要符合该风格的商业惯例。';
      abortCtl = new AbortController();
      const raw = (await callLLM(sys, '歌曲描述:' + desc, { maxTokens: 2048 })).text;
      let arr = raw.trim();
      const f = /```(?:json)?\s*([\s\S]*?)```/.exec(arr); if(f) arr = f[1];
      const a1 = arr.indexOf('['), a2 = arr.lastIndexOf(']');
      const list = JSON.parse(arr.slice(a1, a2 + 1))
        .filter(x => St().SECTION_TYPES[x.type])
        .map(x => St().makeSection(x.type, T.clamp(Math.round(+x.bars || 8), 2, 16)));
      if(!list.length) throw new Error('未得到有效结构');
      window.StructureUI.setBlocks(list);
      window.UI.toast('AI 已排好结构,可继续拖拽微调', 'ok');
    }catch(e){
      window.UI.toast('推荐失败:' + e.message.slice(0, 80), 'err');
    }finally{
      btn.disabled = false; btn.textContent = '✨ 让 AI 推荐结构';
    }
  }

  /* ── 测试连接 ── */
  async function testConn(){
    saveCfg();
    const el = $('ai-test-result');
    el.className = ''; el.textContent = '测试中…';
    try{
      abortCtl = new AbortController();
      const t0 = performance.now();
      // 上限给足 2048:思考型模型的思考过程也计入输出 token
      await callLLM('你是连通性测试,只回复两个字:正常', '测试', { maxTokens: 2048, temp: 0 });
      el.className = 'ok';
      el.textContent = `✓ 连接正常(${Math.round(performance.now() - t0)}ms)`;
    }catch(e){
      el.className = 'err';
      el.textContent = '✗ ' + e.message.slice(0, 90);
    }
  }

  /* ── 抽屉 UI ── */
  function init(){
    const cfg = loadCfg();
    $('ai-baseurl').value = cfg.baseUrl;
    $('ai-model').value = cfg.model;
    $('ai-key').value = cfg.apiKey;
    $('ai-temp').value = cfg.temp;
    $('ai-temp-val').textContent = cfg.temp;
    ['ai-baseurl','ai-model','ai-key'].forEach(id => $(id).addEventListener('change', saveCfg));
    $('ai-temp').oninput = () => { $('ai-temp-val').textContent = $('ai-temp').value; saveCfg(); };
    $('ai-key-eye').onclick = () => {
      const k = $('ai-key');
      k.type = k.type === 'password' ? 'text' : 'password';
    };
    $('ai-test').onclick = testConn;
    $('ai-generate').onclick = generateSong;
    $('ai-abort').onclick = () => { if(abortCtl) abortCtl.abort(); };
    $('ai-suggest-struct').onclick = suggestStructure;
    $('ai-close').onclick = toggle;
  }
  function toggle(){
    const d = $('ai-drawer');
    if(d.hidden){ d.hidden = false; requestAnimationFrame(() => d.classList.add('open')); }
    else { d.classList.remove('open'); setTimeout(() => d.hidden = true, 300); }
  }

  return { init, toggle };
})();
