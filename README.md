# MNVL Studio · AI 编曲工作站

纯浏览器专业编曲工具:真实乐器采样库 + Logic 风格 DAW + 多智能体 AI 作曲。

> 更新版本后若界面或按钮异常,请按 **Ctrl/⌘+Shift+R 强制刷新**一次
> (浏览器可能缓存了旧版脚本;资源已加版本号,此后无需再手动强刷)。

## 打开方式

- **直接双击 `index.html`** 即可在浏览器打开(采样从 CDN 下载,需联网);
- 或用本地服务器(推荐,自带禁缓存头,更新永远即时生效):
  ```bash
  cd daw && python3 serve.py
  # 浏览器打开 http://localhost:8000
  ```

## 功能

- **双档真实采样引擎**:
  - 极速档(FluidR3 GM):22 种核心乐器 + 完整 GM 鼓组,每个半音一个真实采样,
    共 1266 个采样约 26 MB,开屏下载、Cache API 本地缓存,秒级进入;
  - 高保真档(MusyngKite):进入后自动在后台把工程用到的乐器逐一升级为
    MusyngKite 高保真采样(单文件体积约为极速档 2~4 倍),完成即无缝切换、
    释放旧档内存;顶栏「采样」徽标实时显示升级进度,可一键切换两档;
  - 在线采样库(三套 GM 音源全集 + 打击乐镜像)总规模逾 10GB,按需流式加载,
    另有 30+ 扩展乐器选用时自动下载。
- **DAW**:多轨编排视图、段落彩色时间轴、钢琴卷帘编辑器(含鼓写谱模式,
  支持框选多选/复制粘贴/方向键移调/一键量化/人性化)、
  **混音台**(每轨竖推子 + 实时电平表 + 三段 EQ + 混响发送 + 声像,Master 电平表与全局 Swing)、
  卷积混响 + 总线压缩 + 母带砖墙限制器(防削波)、
  节拍器、循环播放、撤销/重做、自动保存。
- **AI 音乐工坊**(右上角):
  1. **模型连接**:只填 Base URL + 模型名 + API Key,即连任意平台
     (OpenAI / DeepSeek / Kimi / 智谱 / 通义 / OpenRouter / Groq / Ollama 本地 / 各类中转…)。
     协议自动识别(URL 含 anthropic 走 Anthropic 协议,其余走 OpenAI 兼容),
     /v1 路径缺漏自动补全;兼容思考型模型(DeepSeek-R1 / GLM / Qwen 思考模式等,
     思考耗尽输出上限时自动扩容重试)。密钥只存本机。
  2. **歌曲结构**:像 Scratch 一样拖拽积木(前奏/主歌/预副歌/副歌/间奏/桥段/独奏/尾奏),
     也可一键套用风格预设或让 AI 推荐。
  3. **多智能体创作**:1 位总制作人 Agent 定全曲蓝图(调性/速度/编制/核心动机/逐段和弦与能量),
     每个段落一个独立作曲家 Agent 顺序创作,携带上一段"结尾实录"保证前后衔接;
     System Prompt 明确约束连贯性、专业性、优美性、常规性四大铁律。
- **导出**:WAV(无损离线渲染)、MP3(320kbps 发行分发)、分轨 Stems(每轨单独 WAV,
  供专业混音/发行交付)、标准 MIDI、工程文件(.mnvl.json,可再次打开)。

## 快捷键

空格 播放/暂停 · Home 回开头 · Ctrl/⌘+Z 撤销 · Ctrl/⌘+Shift+Z 重做
钢琴卷帘:单击添加 · 拖拽移动 · 拖右缘改时值 · 右键/Delete 删除 · Alt+拖动改力度 ·
滚轮上下 · Shift+滚轮左右 · Ctrl+滚轮缩放

## 采样来源

[gleitz/midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts)(FluidR3 GM / MusyngKite,MIT)
及 [paulrosen/midi-js-soundfonts](https://github.com/paulrosen/midi-js-soundfonts) 镜像的打击乐,
jsDelivr 作备用镜像;MP3 编码采用 lamejs(LGPL,导出时按需加载)。
