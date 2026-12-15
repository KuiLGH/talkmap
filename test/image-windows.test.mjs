import test from 'node:test';
import assert from 'node:assert/strict';
import {imageView} from '../vendor/talkmap/public/image-windows.mjs';

test('fit reserves space around portrait and landscape images, including rotated views',()=>{
  const portrait=imageView(1000,2000,1024,524);
  assert.equal(portrait.fit,.25);
  assert.equal(portrait.constrain(portrait.fit,0,0).canPan,false);
  assert.equal(imageView(1000,2000,1024,524,1).fit,.5);
  assert.equal(imageView(1000,2000,1024,524,3).fit,.5);
  assert.equal(imageView(2000,1000,1024,524).fit,.5);
});

test('manual zoom preserves the point under the cursor, including a panned origin',()=>{
  const g=imageView(2000,1000,1024,524);
  const v=g.constrain(g.fit,0,0);
  const actual=g.zoom(v,1,100,-40);
  assert.deepEqual(actual,{scale:1,x:-100,y:40,canPan:true});
  assert.deepEqual(g.zoom(actual,2,100,-40),{scale:2,x:-300,y:120,canPan:true});
  assert.deepEqual(g.zoom(actual,g.fit,100,-40),v);
});

test('panning stops at image edges and recentres only axes that fit',()=>{
  const g=imageView(2000,1000,1024,524);
  assert.deepEqual(g.constrain(1,-950,400),{scale:1,x:-488,y:238,canPan:true});
  assert.deepEqual(imageView(2000,1000,1024,1024).constrain(1,120,40),{scale:1,x:120,y:0,canPan:true});
  const poster=imageView(30000,20000,300,180);
  assert.equal(poster.zoom({scale:1,x:0,y:0},0).scale,poster.fit);
  assert.equal(g.zoom({scale:1,x:0,y:0},100).scale,g.maximum);
});
