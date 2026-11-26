"""og:image 1200x630 — โลโก้ C (หรือ C2 ถ้า SYM=c2) + แท็กไลน์ + ป้ายเว็บตัวอย่าง"""
import sys
from common import *
from fontcss import FONT_CSS
from symbols import SYMBOLS
from build_logos import lockup

def og(sym='c', out='og-image.png'):
    # โลโก้เต็มแบบมืด (ตัวขาว) บนพื้นไล่สีเข้ม + hero ฝั่งขวา
    svg_logo, W, H = lockup(sym, 'light')
    write(DESIGN + f'/_og-logo-{sym}.svg', svg_logo)
    hero = f'illustrations/hero-1{"-c2" if sym == "c2" else ""}.svg'
    html = f"""<!doctype html><html lang="th"><meta charset="utf-8"><style>{FONT_CSS}
*{{box-sizing:border-box}} html,body{{margin:0}}
body{{width:1200px;height:630px;overflow:hidden;position:relative;font-family:'IBM Plex Sans Thai',sans-serif;
 background:linear-gradient(180deg,#F3FBF9,#FFFFFF);color:{INK}}}
.edge{{position:absolute;left:0;right:0;bottom:0;height:14px;background:linear-gradient(135deg,#0B7C75,#0A5C58)}}
.ring{{position:absolute;right:-170px;top:-130px;width:760px;height:760px;border-radius:50%;background:#E3F7F2}}
.ring2{{position:absolute;right:-60px;top:-20px;width:540px;height:540px;border-radius:50%;background:#D2F1E9}}
.logo{{position:absolute;left:72px;top:64px;height:112px}}
.tag{{position:absolute;left:72px;top:238px;width:620px;font-size:60px;font-weight:700;line-height:1.3}}
.tag span{{display:block}}
.tag mark{{background:linear-gradient(transparent 62%,{AMBER} 62%,{AMBER} 92%,transparent 92%);color:inherit;padding:0 6px;margin-left:-6px}}
.sub{{position:absolute;left:72px;top:446px;font-size:27px;font-weight:500;color:#3F615E;line-height:1.6}}
.badge{{position:absolute;left:72px;bottom:62px;background:{AMBER};color:{INK};font-weight:700;font-size:27px;line-height:1;padding:15px 30px 17px;border-radius:40px}}
.hero{{position:absolute;right:30px;top:20px;width:560px;height:590px}}
</style>
<div class="ring"></div><div class="ring2"></div><div class="edge"></div>
<img class="hero" src="{hero}">
<img class="logo" src="_og-logo-{sym}.svg">
<div class="tag"><span>ปรึกษาแพทย์ออนไลน์</span><span><mark>สะดวก เข้าใจง่าย</mark></span></div>
<div class="sub">นัดวันและเวลา เลือกช่องทางที่สะดวก</div>
<div class="badge">เว็บตัวอย่าง · ไม่ใช่บริการทางการแพทย์จริง</div>
</html>"""
    write(DESIGN + f'/_og-{sym}.html', html)
    render(DESIGN + f'/_og-{sym}.html', DESIGN + '/' + out, 1200, 630, transparent=False)
    os.remove(DESIGN + f'/_og-logo-{sym}.svg')

if __name__ == '__main__':
    og('c', 'og-image.png')
    og('c2', 'og-image-c2.png')
