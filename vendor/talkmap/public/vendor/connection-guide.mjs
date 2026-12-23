export function guideState(s){
  if(s.offline)return 'offline';
  if(s.connected)return 'connected';
  return s.codexMissing?'missing':'bind';
}

export function bindingPrompt({root,packaged,customData}){
  const quote=value=>"'"+value.replaceAll("'","''")+"'";
  const commands=['Set-Location -LiteralPath '+quote(root)];
  if(customData)commands.push('$env:TALKMAP_DESKTOP_DATA = '+quote(customData));
  commands.push('.\\runtime\\node.exe .\\scripts\\link-codex.mjs'+(packaged?' --portable':''));
  return [
    '请帮我将本机 TalkMap 绑定到当前 Codex 桌面会话。请在同一个 PowerShell 进程中执行以下命令，任一步失败就停止。',
    "$ErrorActionPreference = 'Stop'",...commands,
    '只验证连接，不发送问题，不迁移数据，不输出令牌或会话标识。',
    '成功后提醒我回 TalkMap 点击「连接 / 刷新」。失败时请说明缺少的条件，不要自行填写会话信息。'
  ].join('\n');
}
