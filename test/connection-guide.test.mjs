import test from 'node:test';
import assert from 'node:assert/strict';
import {guideState,bindingPrompt} from '../vendor/talkmap/public/vendor/connection-guide.mjs';
import {ClientRuntime} from '../src/client-runtime.mjs';

test('guide separates missing Codex, failed binding, success and offline',async()=>{
  const runtime=new ClientRuntime({rpcFactory(){throw Object.assign(Error('missing'),{code:'CODEX_NOT_FOUND'});}});
  assert.equal(guideState(await runtime.connect()),'missing');
  runtime.rpcFactory=()=>{throw Error('unavailable');};
  assert.equal(guideState(await runtime.connect()),'bind');
  assert.equal(guideState({connected:true}),'connected');
  assert.equal(guideState({offline:true}),'offline');
});

test('prompt quotes Windows paths and selects the installed binding script',()=>{
  const root="D:\\资料\\Kai's TalkMap";
  const prompt=bindingPrompt({root,packaged:true,customData:'D:\\$data'});
  assert.ok(prompt.includes("Set-Location -LiteralPath 'D:\\资料\\Kai''s TalkMap'"));
  assert.ok(prompt.includes("$env:TALKMAP_DESKTOP_DATA = 'D:\\$data'"));
  assert.ok(prompt.includes('.\\runtime\\node.exe .\\scripts\\link-codex.mjs --portable'));
  assert.doesNotMatch(bindingPrompt({root}),/--portable|TALKMAP_DESKTOP_DATA/);
});
