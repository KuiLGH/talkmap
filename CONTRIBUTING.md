# 一起开发 TalkMap

先读[产品规则与程序结构](docs/design.md)。以下命令适用于 Windows x64 PowerShell，需要 Git 和同版本的完整便携包。

## 从 GitHub 克隆并离线运行

把便携包解压到 `TalkMap` 目录，确认其中有 `TalkMapBeta.exe`。在它的上一级目录执行以下命令。便携包仅用来恢复运行库，开发版单独保存地图。

```powershell
git clone https://github.com/KuiLGH/talkmap.git TalkMap-src
Set-Location .\TalkMap-src
..\TalkMap\resources\app\runtime\node.exe scripts/setup.mjs ..\TalkMap
.\runtime\node.exe --test --test-concurrency=1 "test/*.test.mjs"
.\runtime\node.exe scripts/dev.mjs --offline
```

等窗口出现后，导入 `examples\first-map.json` 体验。右键托盘图标退出。若希望连接本机的 Codex，移除 `--offline` 后重启。开发版首次绑定可在自己的 Codex 桌面聊天里请它于仓库根目录执行 `.\runtime\node.exe scripts/link-codex.mjs`。便携版的绑定命令见 [README.txt](README.txt)。只有宿主提供当前会话和兼容工具接口时才能完成绑定。

如果拿到的是团队协作包，可以把第一行替换为 `git clone .\TalkMap.bundle TalkMap-src`。bundle 是只读快照，进入仓库后用 `git remote set-url origin https://github.com/KuiLGH/talkmap.git` 指向共享仓库，再执行 `git fetch origin --tags`。从 GitHub 克隆可跳过这一步。

## 提交改动

在自己的仓库中执行 `git switch -c feat/reader-search` 创建工作分支。没有上游写权限时，请先在自己的 Fork 上开发。

建议一个改动开一个短分支。功能使用 `feat/`，修复使用 `fix/`，文档使用 `docs/`。提交前查看 `git diff --cached`。推送自己的分支后发起合并请求，说明改动解决的场景、影响的交互、测试方式和必要的回退步骤。避免直接覆盖共享主分支。

## 运行与打包

`scripts/setup.mjs` 从同版本便携包恢复 Node 24.22.3、Python 3.14.11、文档库、Electron 45.7.0。按 `scripts/runtime-lock.json` 中的路径和 SHA-256 校验，已有文件不匹配时停止，不会复制供体的地图。升级运行库时同步审查版本、校验清单和第三方声明。仓库保留 `package.json` 和 `pnpm-lock.yaml`，单独安装前端依赖无法补齐文档运行库。

在仓库根目录运行以下命令。新建输出目录可自定义，已有目录会被拒绝以免覆盖正在使用的版本。

```powershell
.\runtime\node.exe --test --test-concurrency=1 "test/*.test.mjs"
.\runtime\node.exe scripts/dev.mjs --test-web
.\runtime\node.exe scripts/package.mjs dist\TalkMap --setup
```

加上 `--setup` 会在便携目录旁生成 Windows x64 安装程序。安装程序按当前用户安装，自动创建桌面与开始菜单的绿色 TM 快捷方式。卸载保留 TalkMapData。请勿将安装目录指向正在使用的便携版。升级前从托盘退出旧版。

首次构建使用 Windows 自带的 curl.exe 和 tar.exe 获取并校验 rcedit 和 NSIS，缓存在 artifacts/windows-tools 中。修改图标或 Windows 版本资源后，需从原版 Electron 重新构建，核验并同步更新 scripts/runtime-lock.json 的 talkMapExe 值。发布时将 Setup、便携 ZIP、对应源码和校验文件一并上传至 GitHub Releases。

打包使用 Git 已跟踪的应用文件及其当前工作区内容。发布前确认 `git status --short` 为空。测试时用另外一份解压副本，发布时只发送未启动过的原包。

### 下一次生成团队包

每次打包都会生成新的构建标识。一次发布只打包一次，向用户分发同一份原包。确保标签与版本一致。在干净仓库根目录执行以下命令，示例使用尚不存在的 `release\team`。请在下一次发布时选择新的目录和标签。

```powershell
.\runtime\node.exe scripts/package.mjs release\team\TalkMap
git bundle create release\team\TalkMap.bundle HEAD refs/heads/main --tags
git bundle verify release\team\TalkMap.bundle
Copy-Item LICENSE,README.md,CONTRIBUTING.md,README.txt -Destination release\team
Copy-Item -Recurse examples,docs,assets -Destination release\team
tar.exe -a -cf release\TalkMap-team.zip -C release\team .
git archive --format=zip --prefix=TalkMap-src/ --output=release/TalkMap-source.zip HEAD
Get-FileHash -Algorithm SHA256 release\TalkMap-team.zip
```

公开发布时，请将便携包与同一提交生成的对应源码放在同一个 Release 中，保留 [GPLv3 许可全文](LICENSE)、第三方许可和构建说明。团队协作包包含 Git 历史，发布前应另行检查。

## 合并前怎么验收

| 影响区域 | 需要走通的场景 |
| --- | --- |
| 提问与连线 | 主路在原聊天继续，支路保留来源，发送只生成一张卡，断线可恢复，补充提问保留原文 |
| 融合与拆分 | 合并后能按时间读，拆分恢复原线，跨主路产生后续问答后禁止拆分 |
| 画布与框 | 两个项目来回切换，隐藏框后扩框再恢复，移动、挤压、自动整理及撤销后归属不变 |
| 阅读与资料 | 左右切换、书签定位、公式复制和标注、文档阅读、外链隔离 |
| 存储与兼容 | 旧地图仍能打开，导入副本独立，附件被引用时不能清理，迁移有备份和回退办法 |

使用虚构数据复现问题。真实登录、提问、归档和删除只在明确授权的测试环境验证。不要提交个人对话、附件、项目路径、连接记录、密钥、日志、截图原稿、数据库或构建产物。发现敏感文件误入暂存区时，先用 `git restore --staged -- 文件名` 取消暂存。

## 发布应用内更新

正式发布时递增 package.json 版本，使用 v<版本号>-win 标签并标为最新正式 Release。仅在授权发布时为现有打包命令加上 --update，并将生成的 .tmupdate 文件与 Setup、便携包、源码及校验文件一起发布，保持原文件名。安装版和便携版都应来自该次同一构建。

更新包包含应用目录下的 src、vendor、assets、third_party、scripts 和 package.json。运行库由 scripts/runtime-lock.json 的指纹匹配。运行环境、安装布局或数据格式有不兼容变更时，请跳过 --update，发布完整安装包并说明迁移方式。应用内回滚只恢复程序文件，不撤销数据变更。

构建机从 TALKMAP_SIGNING_KEY 指向的文件或本地 .local/update-signing.pem 读取 Ed25519 私钥，校验公钥在 src/update-public.pub。私钥须独立安全备份，不可提交或分发。更换信任公钥需要用户手动升级。常规开发及运行测试不需要发布私钥。
