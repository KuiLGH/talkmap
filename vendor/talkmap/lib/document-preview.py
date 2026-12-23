"""Read uploaded documents locally. Never execute embedded objects or macros."""
import re, sys, json, base64, io, html, zipfile, os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

path, mode, page_arg = sys.argv[1:4]
page = int(page_arg)
ext = Path(path).suffix.lower()
esc = lambda s: html.escape(str('' if s is None else s))
def image(data, mime='image/png'):
    return '<img data-zoom-image loading="lazy" alt="文档图片" src="data:'+mime+';base64,'+base64.b64encode(data).decode()+'">'
def table(rows):
    return '<table><tbody>'+''.join('<tr>'+''.join('<td>'+esc(v)+'</td>' for v in r)+'</tr>' for r in rows)+'</tbody></table>'
def checkzip():
    with zipfile.ZipFile(path) as z:
        if len(z.infolist())>30000 or sum(i.file_size for i in z.infolist())>150*1024*1024:
            raise ValueError('文档解压后过大，请拆分后阅读')
def thumbnail(im):
    im.thumbnail((320,210));buf=io.BytesIO();im.convert('RGB').save(buf,format='JPEG',quality=72)
    return base64.b64encode(buf.getvalue()).decode()
def font(size):
    for p in ['C:/Windows/Fonts/msyh.ttc','C:/Windows/Fonts/segoeui.ttf']:
        if Path(p).exists():return ImageFont.truetype(p,size)
    return ImageFont.load_default()
def text_cover(title,text,rows=None):
    im=Image.new('RGB',(320,210),'#f8f9fb');d=ImageDraw.Draw(im);d.rounded_rectangle((25,12,295,220),radius=5,fill='white',outline='#e2e5eb')
    d.text((40,28),title[:19],font=font(14),fill='#273344')
    if rows:
        for i,row in enumerate(rows[:6]):
            y=60+i*23;d.line((40,y,280,y),fill='#e6e9ef');d.text((44,y+3),'  |  '.join(str(v or '')[:12] for v in row[:3]),font=font(10),fill='#657285')
    else:
        import textwrap
        lines=[]
        for line in text.splitlines():lines.extend(textwrap.wrap(line,30) or [''])
        for i,line in enumerate(lines[:7]):d.text((40,61+i*18),line,font=font(10),fill='#718094')
    return thumbnail(im)
if ext in ['.docx','.pptx','.xlsx']: checkzip()

result = {}
if ext == '.pdf':
    import pypdfium2 as pdfium
    pdf = pdfium.PdfDocument(path)
    count = len(pdf)
    if count>3000: raise ValueError('PDF 超过 3000 页，请拆分后阅读')
    if mode == 'info':
        import pdfplumber
        with pdfplumber.open(path) as pp: summary=(pp.pages[0].extract_text() or '')[:500] if count else ''
        cover=thumbnail(pdf[0].render(scale=320/max(pdf[0].get_size())).to_pil()) if count else ''
        outline=[]
        try:
            for item in pdf.get_toc():
                dest=item.get_dest()
                index=dest.get_index() if dest else None
                title=item.get_title().strip()
                if index is not None and 0<=index<count and title:
                    outline.append({'page':index,'depth':min(item.level,5),'text':title[:140]})
                if len(outline)>=2000:break
            outline.sort(key=lambda h:h['page'])
        except Exception:
            outline=[]
        result={'outline':outline,'count':count,'labels':['第 '+str(i+1)+' 页' for i in range(count)],'format':'pdf','summary':summary,'thumbnail':cover}
    else:
        if page < 0 or page >= count: raise ValueError('页码无效')
        p = pdf[page]; w,h = p.get_size()
        bitmap = p.render(scale=min(1.6,1800/max(w,h))); img=bitmap.to_pil(); buf=io.BytesIO(); img.save(buf,format='PNG')
        import pdfplumber
        with pdfplumber.open(path) as pp:
            words=pp.pages[page].extract_words()[:20000]
        overlay=''.join('<span style="left:%.4f%%;top:%.4f%%;width:%.4f%%;height:%.4f%%;font-size:%.4fcqw">%s </span>' % (a['x0']/w*100,a['top']/h*100,(a['x1']-a['x0'])/w*100,(a['bottom']-a['top'])/h*100,(a['bottom']-a['top'])/w*100,esc(a['text'])) for a in words)
        result={'html':'<div class="pdf-page" style="aspect-ratio:'+str(w)+'/'+str(h)+'">'+image(buf.getvalue())+'<div class="pdf-text">'+overlay+'</div></div>','notice':'' if words else '本页没有可选择的文字；扫描页暂不支持文字标注。'}
elif ext == '.docx':
    from docx import Document
    from docx.text.paragraph import Paragraph
    from docx.table import Table
    def heading(p):
        match=re.match(r'^(?:Heading|标题)\s*([1-9])',p.style.name if p.style else '',re.I)
        return min(6,int(match[1])) if match else 0
    doc=Document(path); blocks=list(doc.element.body); chunks=[blocks[i:i+35] for i in range(0,len(blocks),35)] or [[]]
    if mode=='info':
        summary='\n'.join(p.text for p in doc.paragraphs[:12])[:500]
        outline=[]
        for i,b in enumerate(blocks):
            if not b.tag.endswith('}p'):continue
            p=Paragraph(b,doc)
            depth=heading(p)
            if depth and p.text.strip():
                outline.append({'page':i//35,'depth':depth-1,'block':i%35,'text':p.text[:140]})
                if len(outline)>=2000:break
        result={'outline':outline,'count':len(chunks),'labels':['正文 '+str(i+1) for i in range(len(chunks))],'format':'word','summary':summary,'thumbnail':text_cover(Path(path).stem.removeprefix('file-'),summary)}
    else:
        out=[]
        for block,b in enumerate(chunks[page]):
            if b.tag.endswith('}p'):
                p=Paragraph(b,doc); text=''
                for r in p.runs:
                    t=esc(r.text).replace('\n','<br>')
                    if r.bold:t='<strong>'+t+'</strong>'
                    if r.italic:t='<em>'+t+'</em>'
                    if r.underline:t='<u>'+t+'</u>'
                    text+=t
                    for blip in r._element.xpath('.//a:blip'):
                        rel=blip.get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed')
                        part=doc.part.related_parts.get(rel)
                        if part and part.content_type in ['image/png','image/jpeg','image/gif','image/webp']:text+=image(part.blob,part.content_type)
                depth=heading(p)
                tag='h'+str(depth) if depth else 'p'
                out.append('<'+tag+' data-outline-block="'+str(block)+'">'+text+'</'+tag+'>')
            elif b.tag.endswith('}tbl'):
                out.append(table([[c.text for c in r.cells] for r in Table(b,doc).rows]))
        result={'html':''.join(out),'notice':''}
elif ext == '.pptx':
    from pptx import Presentation
    prs=Presentation(path)
    if len(prs.slides)>3000: raise ValueError('幻灯片过多，请拆分后阅读')
    if mode=='info':
        summary='\n'.join(s.text for s in prs.slides[0].shapes if s.has_text_frame)[:500] if len(prs.slides) else ''
        cover=Image.new('RGB',(320,max(1,int(320*prs.slide_height/prs.slide_width))),'white');d=ImageDraw.Draw(cover)
        if len(prs.slides):
            for s in prs.slides[0].shapes:
                x,y=int(s.left/prs.slide_width*320),int(s.top/prs.slide_width*320);w,h=max(1,int(s.width/prs.slide_width*320)),max(1,int(s.height/prs.slide_width*320))
                if s.shape_type==13:
                    try:
                        im=Image.open(io.BytesIO(s.image.blob));im.thumbnail((w,h));cover.paste(im,(x,y))
                    except Exception:pass
                elif s.has_text_frame:d.text((x,y),s.text[:100],font=font(11),fill='#273344')
        outline=[]
        for i,slide in enumerate(prs.slides):
            title=slide.shapes.title
            text=title.text.strip() if title is not None else ''
            if not text:text=next((s.text.strip() for s in slide.shapes if s.has_text_frame and s.text.strip()),'')
            outline.append({'page':i,'depth':0,'text':str(i+1)+' · '+(text[:110] or '幻灯片')})
        result={'outline':outline,'count':len(prs.slides),'labels':['幻灯片 '+str(i+1) for i in range(len(prs.slides))],'format':'slides','summary':summary,'thumbnail':thumbnail(cover)}
    else:
        out=[]; slide=prs.slides[page];complex_content=False
        for s in slide.shapes:
            style='left:%.3f%%;top:%.3f%%;width:%.3f%%;height:%.3f%%' % (s.left/prs.slide_width*100,s.top/prs.slide_height*100,s.width/prs.slide_width*100,s.height/prs.slide_height*100)
            try:
                if s.fill.type==1 and s.fill.fore_color.rgb:style+=';background:#'+str(s.fill.fore_color.rgb)
            except (AttributeError,TypeError):pass
            content=''
            if s.shape_type==13:
                if s.image.content_type in ['image/png','image/jpeg','image/gif','image/webp']:content=image(s.image.blob,s.image.content_type)
            elif s.has_table:content=table([[c.text for c in r.cells] for r in s.table.rows])
            elif s.has_text_frame:
                for p in s.text_frame.paragraphs:
                    runs=[]
                    for r in p.runs:
                        runstyle=''
                        if r.font.size:runstyle+='font-size:%.4fcqw;' % (r.font.size/prs.slide_width*100)
                        if r.font.bold:runstyle+='font-weight:700;'
                        if r.font.italic:runstyle+='font-style:italic;'
                        try:
                            if r.font.color.rgb:runstyle+='color:#'+str(r.font.color.rgb)+';'
                        except (AttributeError,TypeError):pass
                        runs.append('<span style="'+runstyle+'">'+esc(r.text)+'</span>')
                    content+='<p style="margin:0 0 .3em;padding-left:'+str(p.level)+'em">'+''.join(runs)+'</p>'
            else:complex_content=True
            if content:out.append('<div class="slide-shape" style="'+style+'">'+content+'</div>')
        result={'html':'<div class="slide-page" style="aspect-ratio:'+str(prs.slide_width)+'/'+str(prs.slide_height)+'">'+''.join(out)+'</div>','notice':'本页包含暂未预览的图形，可从菜单打开原文件。' if complex_content else ''}
elif ext == '.xlsx':
    from openpyxl import load_workbook
    wb=load_workbook(path,read_only=True,data_only=True)
    sections=[]
    for s in wb:
        if not s.max_row or not s.max_column:s.calculate_dimension(force=True)
        if s.max_row>200000 or s.max_column>2000:raise ValueError('工作表过大，请缩小范围后导入')
        sections.extend((s.title,start) for start in range(1,max(2,s.max_row+1),100))
    if len(sections)>10000:raise ValueError('工作簿内容过多，请拆分后阅读')
    if mode=='info':
        first=list(wb[sections[0][0]].iter_rows(max_row=6,max_col=4,values_only=True)) if sections else []
        outline=[{'page':i,'text':name if start==1 else str(start)+'–'+str(min(start+99,wb[name].max_row))+' 行','depth':0 if start==1 else 1} for i,(name,start) in enumerate(sections)]
        result={'outline':outline,'count':len(sections),'labels':[name+' · '+str(start)+'–'+str(min(start+99,wb[name].max_row))+' 行' for name,start in sections],'format':'sheet','sheets':[{'name':s.title,'page':next(i for i,v in enumerate(sections) if v[0]==s.title)} for s in wb],'summary':'\n'.join(' · '.join(str(v or '') for v in r) for r in first),'thumbnail':text_cover(wb.sheetnames[0], '',first)}
    else:
        name,start=sections[page];s=wb[name]
        rows=list(s.iter_rows(min_row=start,max_row=min(start+99,s.max_row),max_col=min(60,s.max_column),values_only=True))
        from openpyxl.utils import get_column_letter
        result={'html':'<table class="sheet-table"><thead><tr><th></th>'+''.join('<th>'+get_column_letter(i+1)+'</th>' for i in range(min(60,s.max_column)))+'</tr></thead><tbody>'+''.join('<tr><th>'+str(start+i)+'</th>'+''.join('<td>'+esc(v)+'</td>' for v in row)+'</tr>' for i,row in enumerate(rows))+'</tbody></table>','notice':('仅显示前 60 列。' if s.max_column>60 else '')+'只读预览，公式显示最后保存的计算结果。'}
    wb.close()
elif ext in ['.png','.jpg','.jpeg','.gif','.webp','.bmp']:
    if mode=='info':result={'count':1,'labels':['图片'],'format':'image','thumbnail':thumbnail(Image.open(path)),'summary':''}
    else:
        from PIL import Image
        im=Image.open(path);im.thumbnail((2400,2400));buf=io.BytesIO();im.convert('RGB').save(buf,format='JPEG',quality=88)
        result={'html':image(buf.getvalue(),'image/jpeg')}
elif ext in ['.html','.htm']:
    from html.parser import HTMLParser
    # Keep a separate script-free fallback for static mode.
    class StaticPage(HTMLParser):
        tags=set(('html head body style main header footer section nav aside article div span p h1 h2 h3 h4 h5 h6 '
                  'b strong i em small u s sup sub code pre kbd blockquote hr br table caption thead tbody tfoot tr th td '
                  'col colgroup ul ol li dl dt dd mark a img figure figcaption details summary time address '
                  'svg g path rect circle line polyline polygon ellipse text tspan').split())
        attrs=set('class id style lang dir alt title open colspan rowspan width height align viewbox fill stroke stroke-width d points x y x1 y1 x2 y2 cx cy r rx ry transform'.split())
        def __init__(self):
            super().__init__()
            self.out=[];self.summary=[];self.skip=None
        def handle_starttag(self,t,attrs):
            if self.skip:return
            if t in ('script','title','iframe','object','template'):
                self.skip=t;return
            if t not in self.tags:return
            safe=[]
            for k,v in attrs:
                if k in self.attrs or (t=='img' and k=='src' and (v or '').lower().startswith(('data:image/png;','data:image/jpeg;','data:image/webp;','data:image/gif;'))):
                    safe.append(' '+k+'="'+esc(v)+'"')
            self.out.append('<'+t+''.join(safe)+'>')
        def handle_endtag(self,t):
            if self.skip:
                if self.skip==t:self.skip=None
            elif t in self.tags:self.out.append('</'+t+'>')
        def handle_data(self,s):
            if self.skip:return
            if self.cdata_elem=='style':
                self.out.append(s.replace('<',r'\3c '))
            else:
                self.out.append(esc(s))
                if s.strip() and len(self.summary)<80:self.summary.append(s.strip()[:500])
    parser=StaticPage()
    raw=Path(path).read_bytes()
    if len(raw)>12*1024*1024:raise ValueError('HTML 文件超过 12 MB，请拆分后阅读')
    try:source=raw.decode('utf-8-sig')
    except UnicodeDecodeError:source=raw.decode('gb18030',errors='replace')
    parser.feed(source);parser.close()
    summary=' '.join(parser.summary)[:500]
    result={'count':1,'labels':['网页'],'format':'html','summary':summary,'thumbnail':text_cover(Path(path).stem.removeprefix('file-'),summary)} if mode=='info' else {'staticPage':''.join(parser.out),'interactivePage':source}
elif ext in ['.txt','.md','.csv','.json','.log','.js','.mjs','.ts','.tsx','.jsx','.py','.css','.xml','.yaml','.yml','.toml','.ini','.sql','.tex','.c','.cpp','.h','.rs','.go','.sh','.ps1']:
    text=Path(path).read_bytes()[:3000000].decode('utf-8',errors='replace');chunks=[text[i:i+30000] for i in range(0,len(text),30000)] or ['']
    outline=[]
    if ext in ['.md','.txt']:
        fenced=False
        for hit in re.finditer(r'(?m)^(?:\x60{3,}|~{3,}|(#{1,6})[ \t]+(.+)|([第][一二三四五六七八九十百千0-9]+[章节篇].{0,90}))',text):
            if not hit[1] and not hit[3]:fenced=not fenced
            elif not fenced:
                outline.append({'page':hit.start()//30000,'block':hit.start()%30000,'depth':len(hit[1] or '#')-1,'text':(hit[2] or hit[3])[:140]})
            if len(outline)>=2000:break
    if mode=='info':
        result={'outline':outline,'count':len(chunks),'labels':['正文 '+str(i+1) for i in range(len(chunks))],'format':'text','summary':text[:500],'thumbnail':text_cover(Path(path).stem.removeprefix('file-'),text[:500])}
    else:
        chunk=chunks[page]; parts=[]; at=0
        for entry in outline:
            if entry['page']!=page:continue
            start=entry['block'];end=chunk.find('\n',start)
            if end<0:end=len(chunk)
            parts.extend([esc(chunk[at:start]),'<span data-outline-block="'+str(start)+'">'+esc(chunk[start:end])+'</span>'])
            at=end
        result={'html':'<pre class="document-text">'+''.join(parts)+esc(chunk[at:])+'</pre>'}
else:raise ValueError('支持 PDF、DOCX、PPTX、XLSX、图片和文本。旧版 DOC/PPT/XLS 请先另存为新版格式。')
print(json.dumps(result,ensure_ascii=True))
