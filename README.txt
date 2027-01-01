TalkMap 桌面测试版 | Windows x64

请把整个目录解压到自己有写入权限的本地文件夹，双击 TalkMapBeta.exe。
应用内更新包使用内置公钥验签。Windows 程序签名请另行核对。关闭按钮仅隐藏窗口，右键系统托盘图标选择“退出”才会结束程序。
想先体验，可以在「客户端 → 导入离线地图备份」中选择 examples\first-map.json。
本机地图和缓存默认位于 TalkMapBeta.exe 旁的 TalkMapData。升级前退出并备份该目录。
请只转发原始压缩包。运行过的目录可能包含私人对话、附件和连接记录。

需要在自己的电脑上安装并登录兼容的 Codex 桌面客户端才能发送提问。
已使用过 TalkMap 插件的用户可打开客户端菜单，选择“连接 / 刷新”。
首次连接且没有插件记录时，在自己的 Codex 桌面聊天里，将工作目录设为本程序目录，
请 Codex 执行下面的命令来验证当前会话。不要在普通终端里手填会话 ID 或复制别人的连接记录。

.\resources\app\runtime\node.exe .\resources\app\scripts\link-codex.mjs --portable

首次验证会读取当前会话以确认连接，不发送提问。若宿主不提供所需接口，可继续离线导入地图。
在本目录打开 PowerShell，运行 .\TalkMapBeta.exe --offline 可离线启动。请先通过托盘退出原进程。
模型和思考强度默认跟随 Codex，可在发送前选择。卡片标识读取本地 Codex 会话元数据。分支默认完整继承，精选和跨支路分享需主动开启。网站仅在主动点击后用系统浏览器打开。
TalkMap 自有代码采用 GPL-3.0-only，许可全文见同目录的 LICENSE。
项目源码见 https://github.com/KuiLGH/talkmap 。详细规则、开发说明与第三方组件信息见 README.md。
