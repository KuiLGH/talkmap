import {test} from 'node:test';
import assert from 'node:assert/strict';
import {renderCardPreview} from '../vendor/talkmap/public/renderer.mjs';

test('画布保留段落、重点和编号，空回复不占位', () => {
  assert.equal(renderCardPreview(''), '');
  const html = renderCardPreview('### 目标\r\n\r\n**先同步**\n1. 读取\n- 检查\n> 结论');
  assert.equal(html.match(/class="preview-paragraph"/g).length, 2);
  assert.match(html, /preview-heading">目标/);
  assert.match(html, /<strong>先同步<\/strong>/);
  assert.match(html, /preview-number">1\./);
  assert.match(html, /preview-bullet">•/);
  assert.match(html, /preview-quote">结论/);
  assert.match(renderCardPreview('file__one__two'), /file__one__two/);
});

test('画布只生成轻量预览，原始标签、图片和代码不会作为活动内容执行', () => {
  const html = renderCardPreview('**<img src=x>**\n![附件](file.png)\n```mermaid\ngraph TB\nA-->B\n```\n[参考](https://example.com)');
  assert.match(html, /&lt;img src=x&gt;/);
  assert.match(html, /图片 · 附件/);
  assert.match(html, /代码 \/ 图表/);
  assert.match(html, /参考/);
  assert.doesNotMatch(html, /<(?:img|iframe|script|a\b|svg)|example\.com|graph TB/);
});
