"""ภาพเทียบ C เดิม vs C2 + ตรวจ favicon 16/32 บนพื้นสว่าง/มืด"""
from common import *
from fontcss import FONT_CSS

NAMES = {'c': 'C เดิม · สี่เหลี่ยมมนหางซ้ายล่าง', 'c2': 'C2 · ฟองกลมหางขวาล่าง'}
DESC = {'c': 'กล่องมุมโค้ง ไล่ทีล #0B7C75→#0E8F87 · จุดอำพันที่มุมขวาบน',
        'c2': 'ฟองวงกลม + หางโค้งขวาล่าง ไล่ทีลลึก #0A5C58→#0B7C75 · จุดอำพันเป็นฟองเล็กลอยซ้ายบน'}

def col(k):
    sym = f'logo/{k}/symbol-{k}.svg'; symd = f'logo/{k}/symbol-{k}-dark.svg'
    fav = f'logo/{k}/favicon-{k}.svg'
    def sizes(bg, src):
        return f'<div class="sizes" style="background:{bg}">' + ''.join(
            f'<div class="sz"><img src="{src}" width="{s}" height="{s}"><i>{s}px</i></div>' for s in (24, 32, 48, 180)) + '</div>'
    return f'''
<div class="col">
  <div class="tag"><b>{NAMES[k]}</b><span>{DESC[k]}</span></div>
  <div class="big">
    <div class="cell" style="background:#fff;border:2px solid {MINT_SOFT}"><img src="logo/{k}/logo-{k}.svg" style="height:104px"></div>
    <div class="cell" style="background:{BG}"><img src="logo/{k}/logo-{k}.svg" style="height:104px"></div>
    <div class="cell" style="background:linear-gradient(135deg,#0B7C75,#0A5C58)"><img src="logo/{k}/logo-{k}-dark.svg" style="height:104px"></div>
  </div>
  <div class="lab">สัญลักษณ์ 24 / 32 / 48 / 180 px · พื้นขาว</div>{sizes('#fff', sym)}
  <div class="lab">พื้นขาวอมเขียว</div>{sizes(BG, sym)}
  <div class="lab">พื้นไล่สีเข้ม (ใช้ symbol-dark)</div>{sizes('linear-gradient(135deg,#0B7C75,#0A5C58)', symd)}
  <div class="lab">พื้นไล่สีสว่าง #23C0B6→#6BE2A8 (ใช้ symbol ปกติ)</div>{sizes('linear-gradient(315deg,#23C0B6,#26C1B5 50%,#6BE2A8)', sym)}
  <div class="nav"><img src="logo/{k}/logo-{k}.svg" style="height:46px"><nav><a>หน้าแรก</a><a>บริการ</a><a>บทความ</a></nav><button>ปรึกษาแพทย์</button></div>
  <div class="nav deep"><img src="logo/{k}/logo-{k}-dark.svg" style="height:46px"><nav><a>หน้าแรก</a><a>บริการ</a><a>บทความ</a></nav><button class="am">ปรึกษาแพทย์</button></div>
</div>'''

CSS = f'''{FONT_CSS}
*{{box-sizing:border-box}} body{{margin:0;background:#fff;font-family:'IBM Plex Sans Thai',sans-serif;color:{INK}}}
h1{{margin:0;padding:34px 48px 4px;font-size:34px}} .sub{{padding:0 48px 22px;color:#4A6B68;font-size:18px}}
.wrap{{display:grid;grid-template-columns:1fr 1fr;gap:36px;padding:0 48px 40px}}
.col{{border-top:2px solid {MINT_SOFT};padding-top:18px}}
.tag b{{display:block;font-size:26px}} .tag span{{display:block;font-size:16px;color:#4A6B68;margin:2px 0 14px}}
.big{{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}} .cell{{height:150px;border-radius:26px;display:flex;align-items:center;justify-content:center}}
.cell img{{max-width:92%}}
.lab{{font-size:14px;color:#4A6B68;margin:14px 0 4px}}
.sizes{{display:flex;align-items:flex-end;justify-content:center;gap:44px;padding:16px 26px;border-radius:24px;border:2px solid {MINT_SOFT}}}
.sz{{display:flex;flex-direction:column;align-items:center;gap:6px}} .sz i{{font-style:normal;font-size:12px;color:#7F9C98;mix-blend-mode:normal}}
.sizes[style*="0B7C75"] .sz i,.sizes[style*="23C0B6"] .sz i{{color:#E6FAF2}}
.sizes[style*="23C0B6"] .sz i{{color:{INK}}}
.nav{{display:flex;align-items:center;gap:22px;padding:10px 22px;border-radius:22px;border:2px solid {MINT_SOFT};margin-top:14px}}
.nav.deep{{background:linear-gradient(135deg,#0B7C75,#0A5C58);border:0;margin-top:10px}} .deep a{{color:#fff}}
nav{{display:flex;gap:22px;margin-left:auto}} nav a{{font-size:15px;font-weight:500}}
button{{font:600 15px 'IBM Plex Sans Thai';border:0;color:#fff;padding:10px 22px;border-radius:32px;background:linear-gradient(315deg,#0B7C75,#0C847C)}} button.am{{background:{AMBER};color:{INK}}}
.note{{margin:0 48px 40px;padding:20px 26px;border-radius:26px;background:{BG};font-size:17px;line-height:1.8}}
.note b{{color:{TEAL_DD}}}
'''

def main_preview():
    html = f'''<!doctype html><meta charset="utf-8"><style>{CSS}</style>
<h1>หมอด่วน · เลือกระหว่างโลโก้ C กับ C2</h1>
<div class="sub">ทั้งสองแบบเป็นตัว "ห" ในฟองแชต · C2 ปรับรูปฟองและสีให้ต่างจากไอคอนแอปแชตที่คุ้นตามากขึ้น · ชื่อไทย Sarabun Bold เหมือนกัน</div>
<div class="wrap">{col('c')}{col('c2')}</div>
<div class="note"><b>C2 ต่างจาก C ตรงไหน</b><br>
1) รูปฟอง: สี่เหลี่ยมมนมีหางสามเหลี่ยมมุมซ้ายล่าง → วงกลมมีหางโค้งเรียวที่ขวาล่าง (ไม่มีมุมเหลี่ยมเลย) &nbsp;
2) สี: ไล่ทีล #0B7C75→#0E8F87 → ทีลลึก #0A5C58→#0B7C75 (เข้มกว่า ห่างจากเขียวสดของไอคอนแอปแชตมากขึ้น) &nbsp;
3) จุดอำพัน: ติดมุมขวาบนของกล่อง → เป็น "ฟองเล็กลอย" ที่ซ้ายบน (ตำแหน่งตรงข้ามกับหาง) · ตัว "ห" ยังเป็น Sarabun Bold ขนาดใกล้เคียงเดิม อ่านเป็น "ห" ทุกขนาดที่ทดสอบ</div>'''
    write(DESIGN + '/_preview-logos.html', html)
    render(DESIGN + '/_preview-logos.html', DESIGN + '/preview-c-vs-c2.png', 1800, 2300, transparent=False)
    crop('/preview-c-vs-c2.png')

def crop(rel):
    from PIL import Image, ImageChops
    im = Image.open(DESIGN + rel).convert('RGB')
    bb = ImageChops.difference(im, Image.new('RGB', im.size, (255, 255, 255))).getbbox()
    im.crop((0, 0, im.width, min(im.height, bb[3] + 30))).save(DESIGN + rel)

def tab(src, w, bg, frame, fg, title):
    return (f'<div class="tab" style="background:{frame}"><div class="t" style="background:{bg};color:{fg}">'
            f'<img src="{src}" width="{w}" height="{w}" style="image-rendering:auto"><span>{title}</span></div></div>')

def favicon_preview():
    rows = ''
    # แต่ละแถว = โหมดของแท็บ; แต่ละเซลล์ = favicon (ปกติ / dark) ของ C และ C2 ที่ 16 และ 32 px จริง + ขยาย 4 เท่า
    modes = [('แท็บโหมดสว่าง (Chrome พื้นขาว)', '#FFFFFF', '#DEE1E6', INK, False),
             ('แท็บโหมดมืด (Chrome พื้น #35363A)', '#35363A', '#202124', '#E8EAED', True)]
    for mname, bg, frame, fg, dark in modes:
        cells = ''
        for k in ('c', 'c2'):
            variants = [('favicon-%s' % k, 'ไฟล์ปกติ (ฟองสีทีลเข้ม)')] + ([('favicon-%s-dark' % k, 'ไฟล์ dark (ฟองขาว)')] if dark else [])
            for stem, vl in variants:
                row = f'<div class="fc"><b>{k.upper()} · {vl}</b>'
                for sz in (16, 32):
                    png = f'logo/{k}/{stem}-{sz}.png'
                    row += (f'<div class="pair">{tab(png, sz, bg, frame, fg, "หมอด่วน — ปรึกษาแพทย์")}'
                            f'<div class="zoom" style="background:{bg}"><img src="{png}" style="width:{sz*4}px;height:{sz*4}px;image-rendering:pixelated"><i style="color:{fg}">{sz}px ขยาย 4x</i></div></div>')
                cells += row + '</div>'
        rows += f'<section><h2>{mname}</h2><div class="cs">{cells}</div></section>'
    html = f'''<!doctype html><meta charset="utf-8"><style>{FONT_CSS}
*{{box-sizing:border-box}} body{{margin:0;background:#fff;font-family:'IBM Plex Sans Thai',sans-serif;color:{INK};width:1800px}}
h1{{margin:0;padding:30px 48px 6px;font-size:32px}} .sub{{padding:0 48px 10px;color:#4A6B68;font-size:17px}}
section{{padding:14px 48px 20px;border-top:2px solid {MINT_SOFT}}} h2{{margin:0 0 12px;font-size:22px}}
.cs{{display:flex;flex-wrap:nowrap;gap:16px}} .fc{{display:flex;flex-direction:column;gap:12px;background:{BG};border-radius:22px;padding:14px 14px}}
.fc b{{font-size:15px}} .pair{{display:flex;gap:16px;align-items:center}}
.tab{{padding:8px 8px 0;border-radius:8px;width:176px}} .t{{display:flex;align-items:center;gap:8px;padding:8px 12px;border-radius:10px 10px 0 0;font-size:11.5px;font-weight:500;white-space:nowrap;overflow:hidden}}
.zoom{{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 10px;border-radius:12px;width:130px}} .zoom i{{font-style:normal;font-size:12px}}
</style>
<h1>ตรวจ favicon 16 / 32 px — C vs C2</h1>
<div class="sub">แท็บจำลองใช้ PNG จริงขนาด 16 และ 32 px · ขวามือขยาย 4 เท่าแบบพิกเซลเพื่อดูรายละเอียดตัว "ห"</div>{rows}'''
    write(DESIGN + '/_preview-fav.html', html)
    render(DESIGN + '/_preview-fav.html', DESIGN + '/preview-favicons.png', 1800, 1150, transparent=False)
    crop('/preview-favicons.png')

main_preview(); favicon_preview()
