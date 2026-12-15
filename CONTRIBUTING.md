# 一起开发 TalkMap

[README](README.md) 记录产品目标和交互规则。本页是团队协作建议，分支保护、审批人数与公开许可尚未在任何远端启用。

## 第一次从协作包开始

需要 Windows x64 和 Git。请将协作包完整解压到较短、可写的本地路径，在能看到 `TalkMap.bundle` 和 `TalkMap` 目录的这一层打开 PowerShell。以下命令使用包内的 Node，无需全局安装依赖。

```powershell
git clone .\TalkMap.bundle TalkMap-src
Set-Location .\TalkMap-src
git remote rename origin snapshot
..\TalkMap\resources\app\runtime\node.exe scripts/setup.mjs ..\TalkMap
.\runtime\node.exe --test --test-concurrency=1 "test/*.test.mjs"
.\runtime\node.exe scripts/dev.mjs --offline
```

等窗口出现后，导入 `examples\first-map.json` 体验。右键托盘图标退出。若希望连接本机的 Codex，移除 `--offline` 后重启。开发版首次绑定可在自己的 Codex 桌面聊天里请它于仓库根目录执行 `.\runtime\node.exe scripts/link-codex.mjs`。便携版的绑定命令见 [README.txt](README.txt)。只有宿主提供当前会话和兼容工具接口时才能完成绑定。

`TalkMap.bundle` 是只读的历史快照，不能当作共享服务器。已有远端仓库时，直接从远端克隆并跳过 `git remote rename`。纯源码 ZIP 只用于浏览或审阅，不带 Git 历史或二进制运行库。请勿将源码 ZIP 另行初始化为第二套主分支。

## 接入一个共同的远端

先由负责人在选定平台创建一个空的**私有**仓库，避免初始化另一份 README。以下命令在已经有 `main` 的原始开发仓库运行一次。将示例地址替换为真实仓库地址，切勿把令牌写进 URL。

```powershell
git remote add origin <仓库地址>
git push -u origin main
git push origin v0.3.2-beta.1
```

已从 bundle 克隆的成员在各自仓库执行以下命令。若从远端直接克隆，Git 会自动设置 `origin`。

```powershell
git remote add origin <仓库地址>
git fetch origin --tags
git branch --set-upstream-to=origin/main main
git switch -c feat/reader-search
```

建议一个改动开一个短分支。功能使用 `feat/`，修复使用 `fix/`，文档使用 `docs/`。提交前查看 `git diff --cached`。推送自己的分支后发起合并请求，说明改动解决的场景、影响的交互、测试方式和必要的回退步骤。避免直接覆盖共享主分支。

## 运行与打包

`scripts/setup.mjs` 从同版本便携包恢复 Node 24.22.3、Python 3.14.11、文档库、Electron 45.7.0。按 `scripts/runtime-lock.json` 中的路径和 SHA-256 校验，已有文件不匹配时停止，不会复制供体的地图。升级运行库时同步审查版本、校验清单和第三方声明。仓库保留 `package.json` 和 `pnpm-lock.yaml`，单独安装前端依赖无法补齐文档运行库。

在仓库根目录运行以下命令。新建输出目录可自定义，已有目录会被拒绝以免覆盖正在使用的版本。

```powershell
.\runtime\node.exe --test --test-concurrency=1 "test/*.test.mjs"
.\runtime\node.exe scripts/dev.mjs --test-web
.\runtime\node.exe scripts/package.mjs dist\TalkMap
```

打包使用 Git 已跟踪的应用文件及其当前工作区内容。发布前确认 `git status --short` 为空。测试时用另外一份解压副本，发布时只发送未启动过的原包。

### 下一次生成团队包

确保标签与版本一致。在干净仓库根目录执行以下命令，示例使用尚不存在的 `release\team`。请在下一次发布时选择新的目录和标签。

```powershell
.\runtime\node.exe scripts/package.mjs release\team\TalkMap
git bundle create release\team\TalkMap.bundle HEAD refs/heads/main --tags
git bundle verify release\team\TalkMap.bundle
Copy-Item README.md,CONTRIBUTING.md,README.txt -Destination release\team
Copy-Item -Recurse examples -Destination release\team
tar.exe -a -cf release\TalkMap-team.zip -C release\team .
git archive --format=zip --prefix=TalkMap-src/ --output=release/TalkMap-source.zip main
Get-FileHash -Algorithm SHA256 release\TalkMap-team.zip
```

## 合并前怎么验收

| 影响区域 | 需要走通的场景 |
| --- | --- |
| 提问与连线 | 主路在原聊天继续，支路保留来源，发送只生成一张卡，断线可恢复，补充提问保留原文 |
| 融合与拆分 | 合并后能按时间读，拆分恢复原线，跨主路产生后续问答后禁止拆分 |
| 画布与框 | 两个项目来回切换，隐藏框后扩框再恢复，移动、挤压、自动整理及撤销后归属不变 |
| 阅读与资料 | 左右切换、书签定位、公式复制和标注、文档阅读、外链隔离 |
| 存储与兼容 | 旧地图仍能打开，导入副本独立，附件被引用时不能清理，迁移有备份和回退办法 |

使用虚构数据复现问题。真实登录、提问、归档和删除只在明确授权的测试环境验证。不要提交个人对话、附件、项目路径、连接记录、密钥、日志、截图原稿、数据库或构建产物。发现敏感文件误入暂存区时，先用 `git restore --staged -- 文件名` 取消暂存。
