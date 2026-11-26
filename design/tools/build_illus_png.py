from common import *
from fontcss import FONT_CSS
import os
I = os.path.join(DESIGN, 'illustrations')
def img_png(svg, out, w, h):
    tmp = os.path.join(os.path.dirname(svg), '_tmp.html')
    write(tmp, f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}img{{display:block;width:{w}px;height:{h}px}}</style><img src="{os.path.basename(svg)}">')
    render(tmp, out, w, h, transparent=True); os.remove(tmp)

for n in ('hero-1', 'hero-2', 'hero-1-c2', 'hero-2-c2'):
    img_png(f'{I}/{n}.svg', f'{I}/{n}.png', 1280, 1200)
for f in sorted(os.listdir(f'{I}/icons')):
    if f.endswith('.svg'):
        img_png(f'{I}/icons/{f}', f'{I}/icons/{f[:-4]}.png', 320, 320)

names = ['นัดหมายวัน-เวลา', 'แชตกับเจ้าหน้าที่', 'ค้นหาด้วยคำ', 'เลือกวิดีโอคอล / โทร / แชต', 'เก็บข้อมูลสุขภาพ', 'สิทธิ / เคลมแบบทั่วไป']
icons = sorted(f for f in os.listdir(f'{I}/icons') if f.endswith('.svg'))
cells = ''.join(f'<div class="ic"><img src="illustrations/icons/{f}" width="200" height="200"><span>{names[i]}</span></div>' for i, f in enumerate(icons))
html = f'''<!doctype html><meta charset="utf-8"><style>{FONT_CSS}
body{{margin:0;width:1800px;background:{BG};font-family:'IBM Plex Sans Thai';color:{INK}}}
h1{{margin:0;padding:34px 48px 4px;font-size:32px}} p{{margin:0;padding:0 48px 18px;font-size:17px;color:#4A6B68}}
.heroes{{display:grid;grid-template-columns:1fr 1fr;gap:24px;padding:0 48px}}
.h{{background:#fff;border-radius:36px;padding:18px;text-align:center}} .h img{{width:100%;display:block}} .h b{{display:block;font-size:20px;margin-top:6px}}
.mob{{display:flex;gap:18px;align-items:flex-end;justify-content:center;margin-top:8px}}
.icons{{display:grid;grid-template-columns:repeat(6,1fr);gap:20px;padding:30px 48px 40px}} .ic{{text-align:center;font-size:17px;font-weight:500}} .ic img{{display:block;margin:0 auto 8px}}
.h .sm img{{width:180px}} .sm{{display:flex;gap:16px;justify-content:center;align-items:center;margin-top:10px}}
</style>
<h1>หมอด่วน · ภาพประกอบหน้าแรก 2 แนวคิด (ใช้โลโก้ C) + ไอคอนฟีเจอร์ 6 ชิ้น</h1>
<p>viewBox ภาพ hero = 0 0 640 600 ใช้ได้ทั้งคอมและมือถือ (มือถือแสดงกว้างเต็มคอลัมน์ ~340–420 px)</p>
<div class="heroes">
<div class="h"><img src="illustrations/hero-1.svg"><b>แบบ 1 · แชตบนมือถือ + สัญลักษณ์ฟองแชต &quot;ห&quot; (โลโก้ C)</b>
 <div class="sm"><img src="illustrations/hero-1.svg" width="180"><span style="font-size:15px;color:#4A6B68">ขนาดมือถือ ~180 px</span></div></div>
<div class="h"><img src="illustrations/hero-2.svg"><b>แบบ 2 · วิดีโอคอลที่บ้าน (คนนามธรรมไม่มีใบหน้า)</b>
 <div class="sm"><img src="illustrations/hero-2.svg" width="180"><span style="font-size:15px;color:#4A6B68">ขนาดมือถือ ~180 px</span></div></div>
</div>
<div class="icons">{cells}</div>'''
write(DESIGN + '/_preview-illus.html', html)
render(DESIGN + '/_preview-illus.html', DESIGN + '/preview-illustrations.png', 1800, 1450, transparent=False)
