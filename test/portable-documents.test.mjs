import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {spawnSync} from 'node:child_process';
const root=resolve(import.meta.dirname,'..');
test('随程序携带的运行环境可以读取 Word、PowerPoint、Excel 和 PDF',{skip:process.platform!=='win32'},async()=>{
  const dir=await mkdtemp(join(tmpdir(),'talkmap-docs-')),python=join(root,'runtime/python/python.exe');
  const create=spawnSync(python,['-c',`from docx import Document
from pptx import Presentation
from openpyxl import Workbook
from pathlib import Path
import sys
p=Path(sys.argv[1]);(p/'fixture.md').write_text('# Introduction\\n\\n~~~\\n## ignored\\n~~~\\n## Details\\nportable-text-fixture')
d=Document();d.add_heading('Word chapter',level=1);d.add_paragraph('portable-word-fixture');d.save(p/'fixture.docx')
r=Presentation();s=r.slides.add_slide(r.slide_layouts[1]);s.shapes.title.text='portable-slides-fixture';r.save(p/'fixture.pptx')
w=Workbook();w.active.title='Sheet one';w.active['A1']='portable-sheet-fixture';w.save(p/'fixture.xlsx')
parts=[b'<< /Type /Catalog /Pages 2 0 R /Outlines 6 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];text=b'BT /F1 16 Tf 40 320 Td (portable-pdf-fixture) Tj ET';parts.append(b'<< /Length '+str(len(text)).encode()+b' >>\\nstream\\n'+text+b'\\nendstream');out=bytearray(b'%PDF-1.4\\n');offsets=[0]
parts.extend([b'<< /Type /Outlines /First 7 0 R /Last 7 0 R /Count 1 >>',b'<< /Title (PDF chapter) /Parent 6 0 R /Dest [3 0 R /Fit] >>'])
for i,item in enumerate(parts,1): offsets.append(len(out));out+=str(i).encode()+b' 0 obj\\n'+item+b'\\nendobj\\n'
xref=len(out);out+=b'xref\\n0 8\\n0000000000 65535 f \\n'
for pos in offsets[1:]:out+=f'{pos:010} 00000 n \\n'.encode()
out+=b'trailer << /Size 8 /Root 1 0 R >>\\nstartxref\\n'+str(xref).encode()+b'\\n%%EOF';(p/'fixture.pdf').write_bytes(out)
`,dir],{encoding:'utf8',windowsHide:true});assert.equal(create.status,0,create.stderr);
  const expected={docx:'Word chapter',pptx:'portable-slides-fixture',xlsx:'Sheet one',pdf:'PDF chapter',md:'Introduction'};
  for(const [extension,title] of Object.entries(expected)){
    const info=spawnSync(python,[join(root,'vendor/talkmap/lib/document-preview.py'),join(dir,'fixture.'+extension),'info','0'],{encoding:'utf8',windowsHide:true});
    assert.equal(info.status,0,extension+': '+info.stderr);
    const {outline}=JSON.parse(info.stdout);
    assert.ok(outline[0]?.text.includes(title),extension+' '+JSON.stringify(outline));
    assert.equal(outline[0].page,0);
    if(extension==='md')assert.deepEqual(outline.map(h=>h.depth),[0,1]);
    const p=spawnSync(python,[join(root,'vendor/talkmap/lib/document-preview.py'),join(dir,'fixture.'+extension),'page','0'],{encoding:'utf8',windowsHide:true,maxBuffer:8*1024*1024});assert.equal(p.status,0,extension+': '+p.stderr);const data=JSON.parse(p.stdout);assert.match(JSON.stringify(data),/portable-/);
    for(const h of outline)if(h.block!=null)assert.ok(data.html.includes('data-outline-block="'+h.block+'"'));
  }
});
