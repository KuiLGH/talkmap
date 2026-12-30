<p align="center">
  <img src="assets/talkmap.png" width="68" alt="TalkMap 图标">
</p>

<h1 align="center">TalkMap</h1>

<p align="center">
  <strong><a href="https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.5-win/TalkMap-v0.3.2-beta.5-Setup.exe">下载 Windows x64 安装版（推荐）</a></strong> · <a href="https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.5-win/TalkMap-v0.3.2-beta.5-win-x64.zip">便携版 ZIP</a> · <a href="https://github.com/KuiLGH/talkmap/releases/tag/v0.3.2-beta.5-win">发布说明与校验文件</a><br>
  安装版会创建绿色 TM 桌面快捷方式。便携版需完整解压后运行 TalkMapBeta.exe。Code → Download ZIP 仅含源码。
</p>

<p align="center">
  <strong>把 Codex 对话变成一张学习地图。从任意一轮分支追问，沿着笔记回到原文。</strong><br>
  A visual workspace for branching Codex conversations, reading and notes.
</p>

<p align="center">
  Windows x64 · 桌面测试版 · <a href="LICENSE">GPL-3.0-only</a> · <a href="#让-ai-带你上手">AI 帮我配置</a> · <a href="#快速开始">快速开始</a> · <a href="#我的组会">组会实战</a> · <a href="#我的日常用法">实拍截图</a> · <a href="docs/design.md">设计与架构</a> · <a href="CONTRIBUTING.md">参与开发</a>
</p>

> **第一次使用？** 离线看示例无需登录。要向 AI 提问，请先打开并登录本机 Codex 桌面客户端。TalkMap 会尝试自动连接，首次使用可能需要[复制提示词完成绑定](#首次连接-codex)。使用其他客户端请看[其他 Agent 怎么用](#其他-agent-怎么用)。

Hi，我是葵了个花 🌻 过去两个月，我一边用 TalkMap 读论文、准备组会，一边把它改成了现在的样子。

我想系统地了解一个陌生领域时，常常从一个问题问出十个。跟着 AI 聊到第十个，最初的思路已经断了。偏偏这时候才想起，前面有个回答特别好，却怎么也翻不到了。

所以我把每轮问答做成了一张卡片。遇到新问题，就从那一步开一条**支路**，原来的推导留在**主路**上。等两边都有了答案，还能**合路**追问。比如，一边推导影长，一边设计铅笔实验，最后就能一起追问「**为什么量出来的影子比算出来的长？**」

![TalkMap 离线示例。左侧画布从影长问题分出数学推导和铅笔实验，右侧抽屉显示原始问答。](docs/images/map.png)

读到 AI 讲得特别清楚的地方，随手高亮、记笔记或加个书签。下次从收藏点进去，就能回到原句，连同上下文一起读。准备复习或汇报时，还可以把整张地图导出，交给 AI 生成**学习总结、汇报 PPT 或交互式 HTML 讲义**。

## 我的组会

**通信和测距，能不能共用一束光？** 这是我读「通感密一体」相关论文时最想弄明白的问题。

为了在组会上讲清楚这个问题，我在 TalkMap 里把思路分成了两条支路。一条追着原理往下问，另一条对照不同论文的实验条件。读到关键段落，我就标出原文，记下自己的疑问。整理汇报时，点回笔记就能看到上下文，核对每个结论在什么条件下成立。

最后，我把这部分对话地图导出为 JSON，交给 Codex 整理成下面这份 **HTML 讲义**。顶部目录串起了整场汇报的思路，右侧旁注留给我讲解时想特别提醒自己的细节。

从梳理文献到备好讲义，按我以往的节奏大概要花两周。**这次用 TalkMap，三天就完成了。**

[![我的组会讲义「通感密一体」。顶部按主题导航，正文和讲解旁注并排展示。](docs/images/group-meeting.png)](docs/images/group-meeting.png)

<details>
<summary><strong>试试我的做法 · 从一张地图生成 PPT 或 HTML 讲义</strong></summary>

1. 在框名旁点「… → 导出框内卡片地图 JSON」。需要整个项目时，选顶部菜单的「导出地图」。
2. 检查导出文件，只保留适合分享的内容。把 JSON 和必要的原始资料一起交给 Codex。
3. 试着用下面这段提示词，把最后一行换成你需要的格式。

> 请读这份对话地图，帮我准备一场 10 分钟的组会汇报。按「最初的问题 → 不同分支找到了什么 → 证据有哪些限制 → 下一步怎么验证」组织内容。
>
> 把文献结论、我的理解和还没验证的猜想分开。重要结论标注来源卡片或文献，找不到出处就写「待核对」。
>
> 请生成一份带目录和讲解旁注的独立 HTML 讲义，方便我在浏览器里直接演示。

如果想做幻灯片，最后一句可以换成「请生成一份 8 页左右、可编辑的 PPTX，每页讲清一个观点，把讲解提示放进演讲者备注」。演示前记得对照原文核对数据与引用。

</details>

## 我的日常用法

### 81 张卡片，怎么找到上周读的论文？

这是我实际在用的一张地图。放到全景看，激光器调 Q、校准流程和周报各占一块。要接着读上周的论文，我就点顶栏的「周报8」，再从里面的彩色子框找到对应的论文和追问。沿着连线往回看，还能想起当时为什么会读到这篇文章。

[![81 张卡片的画布全景。下方紫色的「周报8」框里，多个子框分别收纳不同论文的问答。](docs/images/study-map.png)](docs/images/study-map.png)

### 面试前，怎么找回自己没弄懂的那一句？

准备 HUD 面试时，我给「为什么测 VID 要扫焦、计算 MTF？」这节里的一句话加了书签。复习时，从左侧收藏点进去，就能对照公式和表格重新看一遍。往下读到「空间位置标定」，我当时写的笔记也会出现在右侧，虚线指回原句。

[![光学面试复习实拍。左侧是按主题分组的收藏，中间是画布和问答详情，右侧目录显示书签、划线和与原句相连的笔记。](docs/images/interview-notes.png)](docs/images/interview-notes.png)

## 让 AI 带你上手

展开下面任意一项，点代码块右上角的复制按钮，把整段话发给 AI。想让它直接动手，推荐用能操作本机文件和终端的 Codex 桌面客户端。只想学用法，普通聊天窗口就够了。

<details>
<summary><strong>帮我配置 TalkMap，打开第一张地图</strong></summary>

```text
请帮我在这台电脑上配置 TalkMap。先读项目的 README.md 和 README.txt。
项目地址 https://github.com/KuiLGH/talkmap

确认系统是 Windows x64。优先使用我提供的便携包，否则从这里下载完整运行包
https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.5-win/TalkMap-v0.3.2-beta.5-win-x64.zip
用同一发布页的 SHA256SUMS.txt 校验压缩包。不要把源码 ZIP 当作运行包。
解压到一个新的可写目录，保留原有安装和 TalkMapData。
用 .\TalkMapBeta.exe --offline 启动，帮我导入 examples/first-map.json。
如果你不能操作界面，请告诉我下一步点哪里。

看到「追着影子提问」的三张卡片后，告诉我程序和数据存在哪里。
如果我想继续提问，请指导我从托盘退出离线版，再正常启动。
如果你不在 Codex 桌面聊天中，请引导我看 README 的「首次连接 Codex」，
不要代填会话信息，也不要发送测试问题。
```

</details>

<details>
<summary><strong>教我用 TalkMap，陪我走完一次从提问到复习的过程</strong></summary>

```text
请读 https://github.com/KuiLGH/talkmap 的 README，做我的 TalkMap 向导。
如果你打不开链接，先请我把 README 发给你。

从「追着影子提问」离线示例开始，带我沿主路看影长推导，
再回到起点打开铅笔实验支路。教我给一句话做笔记，
然后关掉详情页，从收藏里找回刚才那句话。

每次只教一步，说明点哪里、会看到什么，等我说「好了」再继续。
最后问我最近在学什么，用我的课题举例，帮我设计一个主路问题、
两条支路，以及一个值得把两条支路合起来问的问题。
```

</details>

## 快速开始

**先离线试一张地图**，无需连接 Codex 或消耗模型额度。

1. [下载 Windows x64 便携包](https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.5-win/TalkMap-v0.3.2-beta.5-win-x64.zip)。已下载源码的开发者也需要这份运行库，详见[开发指南](CONTRIBUTING.md)。
2. 将完整便携包解压到可写目录，在 `TalkMapBeta.exe` 所在目录打开 PowerShell，运行 `.\TalkMapBeta.exe --offline`。测试版尚未签名。如果程序正在后台运行，先右键托盘图标选择「退出」。
3. 打开「客户端 → 导入离线地图备份」，选择包内的 [examples/first-map.json](examples/first-map.json)。
4. 从「傍晚的影子为什么更长？」出发，依次打开「用角度算出影长」和「一支铅笔就能做的实验」。再从左侧收藏点进实验笔记，看看它对应的是哪一句话。

<p align="center">
  <img src="docs/images/reading.png" width="720" alt="铅笔实验的详情页。目录旁的笔记用虚线指向正文中高亮的「标出笔底的位置」。">
</p>

## 首次连接 Codex

**每次正常启动时，TalkMap 都会尝试连接 Codex。** 如果连接成功，直接进入画布。若连接失败，关闭欢迎页后会看到连接向导。未检测到 Codex 时，请先安装并登录桌面客户端。

在向导里点「复制配置提示词」，粘贴到本机 Codex 桌面端的新聊天中发送。验证成功后回到 TalkMap，点「连接 / 刷新」。提示词包含本机路径，可先展开预览。点「暂不连接」只关闭本次提示。下次打开 TalkMap，若仍未连接、未登录或检测到可用额度已耗尽，向导会再次出现。离线模式会提示如何恢复提问。

**旧版本或需要手动连接时** 安装程序负责安装 TalkMap 和创建快捷方式。普通启动时，TalkMap 会尝试复用本机有效的连接记录，包括旧插件留下的记录。

1. 打开并登录本机 Codex 桌面客户端。如果刚才用了 `--offline`，请右键托盘里的 TalkMap 选择「退出」，再从桌面或程序目录正常启动。
2. 在 TalkMap 右上角打开「客户端 → Codex 连接与迁移结果」，点「连接 / 刷新」。看到 **已连接 Codex 客户端** 后，点击左侧「新建项目」，在 Codex 创建窗口填写项目名并添加文件夹。确认创建后，TalkMap 会切换到新项目画布。若当前客户端无法打开此菜单，会改用文件夹选择器。双击画布空白处可提问，也可以从已有卡片追问。离线示例只能阅读。
3. 如果仍然离线，在 **Codex 桌面客户端** 新开一个聊天，选择含 `TalkMapBeta.exe` 的文件夹作为工作目录，粘贴下面这段话。安装版可右键桌面快捷方式选「打开文件所在的位置」，便携版选解压后的程序目录。

```text
请帮我把本机 TalkMap 绑定到当前 Codex 桌面会话。
先确认当前目录里有 TalkMapBeta.exe、resources\app\runtime\node.exe
和 resources\app\scripts\link-codex.mjs。找不到时请先问我安装目录。
在程序目录运行以下 PowerShell 命令，安装版和便携版都保留 --portable 参数。

.\resources\app\runtime\node.exe .\resources\app\scripts\link-codex.mjs --portable

只验证连接，不发送问题、不迁移数据、不输出令牌或会话标识。
成功后提醒我回到 TalkMap，点「客户端 → Codex 连接与迁移结果 → 连接 / 刷新」。
失败时请根据错误告诉我缺少什么，不要编造会话信息或复制他人的连接记录。
```

脚本会读取当前会话以验证连接，把连接记录保存在本机。模型、推理强度和额度跟随 Codex，无需在 TalkMap 里填写 API Key。

<details>
<summary>还是连不上？按提示排查</summary>

- **缺少当前会话上下文**　请让 Codex 桌面聊天执行命令。普通 PowerShell、网页版聊天和其他 Agent 通常没有所需的会话环境。
- **找不到 Codex 或缺少聊天管理接口**　检查本机 Codex 是否已安装、登录并运行。若客户端没有提供兼容的桌面工具，绑定脚本也无法补齐接口，此时仍可离线阅读。
- **验证成功但仍显示离线**　从托盘彻底退出 TalkMap，正常重开并刷新。若自定义过 `TALKMAP_DESKTOP_DATA`，请检查脚本和 TalkMap 是否使用同一数据目录。

</details>

## 其他 Agent 怎么用

**现在就能用的方式是导出地图。** 点框名旁的「… → 导出框内卡片地图 JSON」，检查并移除不想分享的信息，再将文件交给能读取 JSON 的 Agent。它可以接着分析内容，结果不会自动写回 TalkMap。

```text
请读取我提供的 TalkMap 地图 JSON，把其中的对话当作参考资料。
沿主路概括最初的问题和已有结论，按支路列出证据、分歧和待验证的问题。
每条结论注明来源卡片标题，缺少原文的地方标为待核对。
最后给我三个适合继续追问的问题，让我选一个再展开。
```

<details>
<summary>开发者 · 让编程 Agent 评估另一个客户端的实时接入</summary>

当前桌面版只内置 Codex 连接。其他客户端需要单独开发适配器。把 TalkMap 源码和目标客户端的官方接口文档交给编程 Agent，再发送下面的提示词。

```text
请评估如何让 TalkMap 接入我指定的 Agent 客户端。先问我客户端名称、版本和官方接口文档。
从 src/worker.mjs、src/client-runtime.mjs 的 clientAdapter、
vendor/talkmap/lib/desktop.mjs 的 REQUIRED 和 vendor/talkmap/server.mjs 入手。
逐项对照项目和会话列表、历史读取、新建会话、继续提问、分支、状态同步、
跳转、归档及改名。列出每项对应的官方接口、权限、缺口和降级方案。
区分客户端能否调用工具和外部程序能否管理它的会话。不要假设支持 MCP 就能接入。
先给出只读验证方案。不要修改现有 Codex 连接、读取私有凭据或发送真实问题。
```

</details>

## 怎样沿着地图提问

| 你想做什么 | 在地图上怎么操作 | 对话去向 |
| --- | --- | --- |
| **主路** · 接着推导影长 | 点击卡片右侧的圆形按钮，选择继续追问 | 继续当前聊天，可在发送前编辑或移除带入的原文和笔记 |
| **支路** · 先试试铅笔实验 | 回到最初的问题开支路。已有主路后继时，追问按钮直接开支路 | 从选定的一轮另开聊天，保留与来源卡的连线 |
| **合路** · 为什么实验值和推导有偏差？ | 把两个聊天的追问草稿拖到一起，检查问题后发送 | 新开一场对话，两条线都连到第一张合路卡片 |

只想并排比较几轮问答？把已有卡片拖到一起，就能按时间顺序连着读。**合并阅读不会自动发送问题。**

- **找回一句话**　按 `Ctrl + F` 搜索当前项目的问答和笔记，收藏优先。标记正文、表格或图片后，可以从目录跳回原处。
- **边读边验证**　在抽屉或悬浮页里看 PDF、Word、Excel、PowerPoint 和本地 HTML。回答里的交互图表可以原地操作，也能放大看。
- **整理一个课题**　用彩色框和子框给讨论分组，切换自由、树状、时间轴或折行布局。只想分享一部分时，可以单独导出一个框。

## 地图存在哪里

便携版默认把地图、笔记和缓存保存在程序旁的 `TalkMapData`，开发版使用 `.local/TalkMapData`。需要自定义路径时，启动前设置 `TALKMAP_DESKTOP_DATA` 为独立、可写的绝对路径。请将开发版与日常数据分开。

## 如何更新 TalkMap

> 从 beta.1 便携版迁移到安装版时，请先按下方步骤备份数据。安装完成后，在首次启动前将备份的 `TalkMapData` 复制到新程序旁边。如果目标已有数据，请先分别备份，避免覆盖。旧的 Electron 快捷方式仍指向旧程序，请改用安装程序创建的绿色 TM 快捷方式，并重新固定任务栏图标。

**beta.3 用户** 可直接点击「客户端 → 检查更新」升级到 beta.4。**beta.2 及更早版本的用户** 请手动安装最新版本，无需先安装 beta.3。发布页的 `.tmupdate` 是客户端自动下载的更新文件，首次安装请选择 Setup 或便携版。

支持应用内更新的版本会在正常启动时和每隔一天检查 GitHub Releases。也可点「客户端 → 检查更新」。发现新版后，点右上角提示查看更新内容。选择「稍后提醒」可在本次运行中延后四小时。离线启动不检查更新。

运行环境兼容时，点「立即更新」仅下载签名的应用文件。通过校验后，保存编辑内容并确认重启。程序退出后会备份地图、笔记数据库和上传附件到数据目录的 backups 文件夹。若新版启动失败，会尝试恢复旧程序，数据备份保留供手动恢复。运行环境变化或无匹配更新文件时，请按以下步骤手动升级。

1. 打开 [GitHub Releases](https://github.com/KuiLGH/talkmap/releases)，对照欢迎页版本号下载新版。
2. 从「客户端 → 打开 Talk Map 数据目录」找到数据位置。右键系统托盘图标退出 TalkMap，再备份整个 `TalkMapData` 文件夹。只点窗口右上角的 × 会继续在后台运行。
3. **安装版**运行新版 Setup，选择原安装目录覆盖安装，无需卸载。**便携版**解压到新文件夹，将备份的 `TalkMapData` 复制到新版 `TalkMapBeta.exe` 旁边再启动。若自定义了数据目录，请继续使用原配置。
4. 确认地图和笔记完整后再清理旧版。首次启动和每次更新后会看到完整欢迎页，平时只播放短动画，可在设置中关闭短动画或重看版本介绍。

**分享软件请用未启动过的原包。** 运行过的目录可能含私人对话、附件和连接记录。分享地图前也请检查笔记、文件路径和附件。

## 一起做 TalkMap

我是[葵了个花](https://github.com/KuiLGH)。我正在研究怎样让用户自己挑选不同分支的上下文，决定每次提问要带上哪些内容。这还是研究方向，欢迎一起讨论。

如果 TalkMap 帮你找回了一条差点忘掉的思路，欢迎给项目一颗 **Star**。更想听听你用它学了什么，又在哪一步觉得不顺手。

[反馈问题或想法](https://github.com/KuiLGH/talkmap/issues) · [产品规则](docs/design.md#产品规则) · [程序结构](docs/design.md#程序结构) · [开发与协作](CONTRIBUTING.md)

## 开源许可

TalkMap 自有代码采用 [GNU 通用公共许可证第 3 版（GPL-3.0-only）](LICENSE)，仅适用第 3 版。

你可以使用、研究、修改和分享 TalkMap。分发修改版时，请保留版权和许可声明，标明改动及日期，并按 GPLv3 授权。分发可执行程序时，请按许可证第 6 条提供对应的完整源代码。

## 项目来源与第三方组件

交互曾参考 [dsh-talk-map](https://github.com/Tasihi89/dsh-talk-map)。本仓库从 TalkMap 桌面版起步，原插件单独保留。界面使用 KaTeX、Marked、Mermaid、Lato 等资源，随附对应的许可说明。便携版包含 Electron、Chromium、Node.js、Python 和文档解析依赖，许可文件保留在各组件目录。

第三方组件、字体和素材各自适用原有许可。

## 技术栈与开发历程

Electron、Node.js、JavaScript、SQLite 与 Codex CLI

项目从 Windows 桌面协作基线和离线示例起步。v0.3.2-beta.1-win 建立首批 Windows 测试包，后续版本逐步完善书签、从会话创建项目和升级提醒。v0.3.2-beta.4-win 同时提供安装版与便携版。各版文件与变更见 [发行记录](https://github.com/KuiLGH/talkmap/releases)。


### v0.3.2-beta.5-win（2026-12-31）

同步截至 2026-12-30 的实际桌面版：卡片归档/语义缩放动画、草稿与引用交互、客户端状态和提问定位、带空格的本地 PDF 路径修复。仅含已使用的桌面代码；尚未合入的笔记性能、问答、收藏层级及文本置顶候选补丁不在本次发布范围。
