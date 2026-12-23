<p align="center">
  <img src="assets/talkmap.png" width="68" alt="TalkMap 图标">
</p>

<h1 align="center">TalkMap</h1>

<p align="center">
  <strong><a href="https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.1-win/TalkMap-v0.3.2-beta.1-win-x64.zip">下载 Windows x64 便携版（约 228 MB）</a></strong> · <a href="https://github.com/KuiLGH/talkmap/releases/tag/v0.3.2-beta.1-win">发布说明与校验文件</a><br>
  完整解压后打开 TalkMapBeta.exe。请勿下载 Code → Download ZIP，那里只有源码。
</p>

<p align="center">
  <strong>把 Codex 对话变成一张学习地图。从任意一轮分支追问，沿着笔记回到原文。</strong><br>
  A visual workspace for branching Codex conversations, reading and notes.
</p>

<p align="center">
  Windows x64 · 桌面测试版 · <a href="LICENSE">GPL-3.0-only</a> · <a href="#让-ai-带你上手">AI 帮我配置</a> · <a href="#快速开始">快速开始</a> · <a href="#我的组会">组会实战</a> · <a href="docs/design.md">设计与架构</a> · <a href="CONTRIBUTING.md">参与开发</a>
</p>

读到一半突然冒出另一个问题，该接着问，还是另开一场对话？

在 TalkMap 里，每轮问答都是一张卡片。你可以沿着原来的推导往下读，也可以从某一步分出去做实验。过几天再打开，**你还能看见自己当时为什么会问下一句**。

![TalkMap 离线示例。左侧画布从影长问题分出数学推导和铅笔实验，右侧抽屉显示原始问答。](docs/images/map.png)

## 我的组会

**一次组会前，我用 TalkMap，三天就做完了平时要花两周的工作。** 导师还夸我，这次看得多，也看得细。

那次我在读「通感密一体」相关的论文。一边要弄清楚通信和测距怎样共用一束光，一边又想追下去看，不同论文到底在什么条件下验证了各自的结论。以前到了写汇报的时候，我还得把散在好几个聊天里的内容重新翻一遍。

这次，我把不同问题分成支路，读到关键条件就标出原文，随手记下自己的疑问。准备组会时，我把这部分地图导出成 JSON，交给 Codex 整理成了下面这份 **HTML 讲义**。上面是汇报路线，右边是讲到这一页时想提醒自己的话。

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

## 让 AI 带你上手

展开下面任意一项，点代码块右上角的复制按钮，把整段话发给 AI。想让它直接动手，推荐用能操作本机文件和终端的 Codex 桌面客户端。只想学用法，普通聊天窗口就够了。

<details>
<summary><strong>帮我配置 TalkMap，打开第一张地图</strong></summary>

```text
请帮我在这台电脑上配置 TalkMap。先读项目的 README.md 和 README.txt。
项目地址 https://github.com/KuiLGH/talkmap

确认系统是 Windows x64。优先使用我提供的便携包，否则从这里下载完整运行包
https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.1-win/TalkMap-v0.3.2-beta.1-win-x64.zip
用同一发布页的 SHA256SUMS.txt 校验压缩包。不要把源码 ZIP 当作运行包。
解压到一个新的可写目录，保留原有安装和 TalkMapData。
用 .\TalkMapBeta.exe --offline 启动，帮我导入 examples/first-map.json。
如果你不能操作界面，请告诉我下一步点哪里。

看到「追着影子提问」的三张卡片后，告诉我程序和数据存在哪里。
再问我是否要连接本机 Codex。得到确认后按 README.txt 完成绑定，
不要替我发送测试问题。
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

1. [下载 Windows x64 便携包](https://github.com/KuiLGH/talkmap/releases/download/v0.3.2-beta.1-win/TalkMap-v0.3.2-beta.1-win-x64.zip)。已下载源码的开发者也需要这份运行库，详见[开发指南](CONTRIBUTING.md)。
2. 将完整便携包解压到可写目录，在 `TalkMapBeta.exe` 所在目录打开 PowerShell，运行 `.\TalkMapBeta.exe --offline`。测试版尚未签名。如果程序正在后台运行，先右键托盘图标选择「退出」。
3. 打开「客户端 → 导入离线地图备份」，选择包内的 [examples/first-map.json](examples/first-map.json)。
4. 从「傍晚的影子为什么更长？」出发，依次打开「用角度算出影长」和「一支铅笔就能做的实验」。再从左侧收藏点进实验笔记，看看它对应的是哪一句话。

<p align="center">
  <img src="docs/images/reading.png" width="720" alt="铅笔实验的详情页。目录旁的笔记用虚线指向正文中高亮的「标出笔底的位置」。">
</p>

**准备好自己提问了？** 退出离线模式，登录本机的 Codex 桌面客户端，再双击 `TalkMapBeta.exe` 正常启动。已有插件连接记录时，在「客户端 → Codex 连接与迁移结果」中连接或刷新。首次连接请看[绑定步骤](README.txt)。新项目先在 Codex 中添加，再同步到地图。

离线示例是独立的阅读副本。真实提问需要兼容的本机 Codex 客户端，模型、推理强度、登录和额度都跟随客户端，当前没有模型直连入口。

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

关闭窗口会收至系统托盘。升级前请从托盘退出并备份数据。首次启动和每次更新后会看到完整欢迎页，平时只播放短动画，可在设置中关闭短动画或重看版本介绍。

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
