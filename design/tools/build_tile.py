from common import *
from fontcss import FONT_CSS
from palette import contrast

def fmt(r): return f'{r:.2f}'
def cls(r): return 'ok' if r >= 4.5 else ('mid' if r >= 3 else 'no')
def mark(r): return 'ผ่าน AA' if r >= 4.5 else ('ตัวใหญ่/ไอคอนเท่านั้น' if r >= 3 else 'ไม่ผ่าน')

SW = [  # name, hex, role
 ('ทีลสว่าง', TEAL, 'พื้นหลัง/ฟอง/ไล่สี (ไม่ใช้กับตัวอักษรขาว)'),
 ('มิ้นต์', MINT, 'ปลายไล่สี/ฟอง/ไฮไลต์'),
 ('ทีลกลาง', TEAL_D, 'ไอคอน/เส้น/ตัวหนาใหญ่ (3.96:1 บนขาว)'),
 ('ทีลเข้ม', TEAL_DD, 'ปุ่มหลักตัวอักษรขาว · ลิงก์ · ตัวอักษรเล็ก'),
 ('ทีลลึก', TEAL_DEEP, 'พื้นเข้ม/ท้ายเว็บ/โลโก้โหมดมืด'),
 ('หมึกเขียว', INK, 'ตัวอักษรหลัก/พาดหัว'),
 ('เหลืองอำพัน', AMBER, 'สีเฉพาะของเรา: ป้าย ปุ่มรอง ไฮไลต์'),
 ('ขาวอมเขียว', BG, 'พื้นหลังหน้าเว็บ'),
 ('มิ้นต์อ่อน', MINT_SOFT, 'พื้นการ์ด/ไอคอน/ชิป'),
 ('ขาว', '#FFFFFF', 'การ์ด/พื้นฟอร์ม'),
]
def swatch(n, h, role):
    tc = INK if contrast(INK, h) >= contrast('#FFFFFF', h) else '#FFFFFF'
    cw, ci = contrast('#FFFFFF', h), contrast(INK, h)
    border = 'border:2px solid #CFE9E3;' if h in ('#FFFFFF', BG, MINT_SOFT) else ''
    return f'''<div class="sw"><div class="chip" style="background:{h};color:{tc};{border}">Aa หมอด่วน</div>
<b>{n}</b><code>{h}</code><span class="role">{role}</span>
<span class="cr {cls(cw)}">ขาว {fmt(cw)}</span><span class="cr {cls(ci)}">หมึก {fmt(ci)}</span></div>'''

TX = [('ขาว', '#FFFFFF'), ('หมึก #0B3B38', INK), ('ทีลเข้ม #0B7C75', TEAL_DD), ('เทาเขียว #4A6B68', '#4A6B68'), ('ทีลกลาง #0E8F87', TEAL_D)]
BGS = [('ขาว', '#FFFFFF'), ('#F3FBF9', BG), ('#E3F7F2', MINT_SOFT), ('ทีลสว่าง #23C0B6', TEAL), ('มิ้นต์ #6BE2A8', MINT), ('ทีลกลาง #0E8F87', TEAL_D), ('ทีลเข้ม #0B7C75', TEAL_DD), ('ทีลลึก #0A5C58', TEAL_DEEP), ('อำพัน #FFC24B', AMBER)]
def matrix():
    h = '<table class="mx"><tr><th>ตัวอักษร ↓ / พื้น →</th>' + ''.join(f'<th><i style="background:{c}"></i>{n}</th>' for n, c in BGS) + '</tr>'
    for tn, tc in TX:
        h += f'<tr><th><i style="background:{tc}"></i>{tn}</th>'
        for bn, bc in BGS:
            r = contrast(tc, bc)
            rc = INK if contrast(INK, bc) >= contrast('#FFFFFF', bc) else '#FFFFFF'
            h += f'<td class="{cls(r)}" style="background:{bc}"><span style="color:{tc};font-weight:700">Aa</span> <b style="color:{rc}">{fmt(r)}</b></td>' if tc != bc else '<td>–</td>'
        h += '</tr>'
    return h + '</table>'

html = f'''<!doctype html><html lang="th"><meta charset="utf-8"><style>{FONT_CSS}
*{{box-sizing:border-box}}
body{{margin:0;width:1920px;background:#fff;font-family:'IBM Plex Sans Thai',sans-serif;color:{INK};font-size:18px;line-height:1.7}}
code{{font-family:ui-monospace,Menlo,monospace;font-size:15px;color:{TEAL_DD};font-weight:600}}
.top{{display:flex;align-items:center;gap:20px;padding:26px 56px;border-bottom:2px solid {MINT_SOFT}}}
.top .grow{{flex:1}} .pill{{display:inline-block;padding:4px 16px;border-radius:32px;font-weight:600;font-size:15px}}
.amb{{background:{AMBER};color:{INK}}} .soft{{background:{MINT_SOFT};color:{TEAL_DD}}}
section{{padding:34px 56px 8px}} h2{{margin:0 0 4px;font-size:30px;line-height:1.3}} .lead{{color:#4A6B68;font-size:16px;margin:0 0 18px}}
.hero{{display:grid;grid-template-columns:1.05fr .95fr;align-items:center;background:linear-gradient(180deg,{BG},#fff);padding:30px 56px 10px}}
.hero h1{{font-size:62px;line-height:1.22;margin:18px 0 14px;font-weight:700;letter-spacing:-.5px}}
mark{{background:linear-gradient(transparent 62%,{AMBER} 62%,{AMBER} 92%,transparent 92%);color:inherit;padding:0 4px}}
.hero p{{font-size:21px;color:#3F615E;max-width:600px;margin:0 0 26px}} .hero img{{width:100%;display:block}}
.btns{{display:flex;gap:16px;flex-wrap:wrap;align-items:center}}
.btn{{font:600 19px 'IBM Plex Sans Thai';border:0;border-radius:32px;padding:15px 36px;cursor:pointer;line-height:1.3}}
.b1{{color:#fff;background:linear-gradient(315deg,{TEAL_DD},#0C847C)}} .b2{{background:#fff;color:{TEAL_DD};border:2.5px solid {TEAL_DD};padding:12.5px 34px}}
.b3{{background:{AMBER};color:{INK}}} .b4{{background:linear-gradient(315deg,{TEAL},#26C1B5 50%,{MINT});color:{INK}}} .b5{{background:linear-gradient(315deg,{TEAL_DD},{TEAL_DEEP});color:#fff}}
.row{{display:grid;gap:22px}} .sws{{grid-template-columns:repeat(5,1fr)}}
.sw{{display:flex;flex-direction:column;gap:2px}} .sw .chip{{height:92px;border-radius:26px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:21px;margin-bottom:6px}}
.sw b{{font-size:18px;line-height:1.3}} .role{{font-size:13.5px;color:#4A6B68;line-height:1.4;min-height:38px}}
.cr{{display:inline-block;font-size:13.5px;font-weight:600;padding:0 10px;border-radius:12px;margin-right:6px;width:fit-content}}
.cr.ok{{background:#D5F5E6;color:#0A5B3A}} .cr.mid{{background:#FFF0CC;color:#6B4A00}} .cr.no{{background:#FFE0DC;color:#8A2A1E}}
.two{{display:grid;grid-template-columns:1.15fr .85fr;gap:36px}}
.gr{{height:70px;border-radius:26px;display:flex;align-items:center;padding:0 24px;font-weight:600;margin-bottom:10px;font-size:16px}}
table.mx{{border-collapse:separate;border-spacing:4px;width:100%;font-size:13.5px;text-align:center}} .mx th{{font-weight:600;font-size:12.5px;line-height:1.25;padding:2px;vertical-align:bottom}}
.mx th i{{display:block;height:9px;border-radius:5px;margin:0 6px 4px;border:1px solid #CFE9E3}} .mx th:first-child{{text-align:left}} .mx td{{border-radius:12px;padding:9px 0;border:1px solid #D6ECE6;font-size:16px}}
.mx td.no b{{text-decoration:line-through}} .mx td.mid b{{border-bottom:3px dotted currentColor}} .legend{{font-size:14px;color:#4A6B68;margin-top:8px}}
.cards{{grid-template-columns:repeat(4,1fr)}}
.card{{background:#fff;border-radius:32px;padding:26px;box-shadow:0 14px 34px rgba(11,124,117,.13);border:2px solid {MINT_SOFT}}} .card h3{{margin:10px 0 4px;font-size:22px;line-height:1.35}} .card p{{margin:0;font-size:16px;color:#3F615E;line-height:1.65}}
.card.deep{{background:linear-gradient(135deg,{TEAL_DD},{TEAL_DEEP});color:#fff;border-color:transparent}} .card.deep p{{color:#E6FAF2}}
.card.soft2{{background:{BG}}} .link{{display:inline-block;margin-top:12px;font-weight:600;color:{TEAL_DD};font-size:16px}} .card.deep .link{{color:{AMBER}}}
.bubs{{position:relative;height:210px;background:linear-gradient(135deg,{TEAL},{MINT});border-radius:32px;overflow:hidden}}
.bub{{position:absolute;border-radius:50%;background:radial-gradient(circle at 30% 28%,#fff 0 12%,rgba(255,255,255,.35) 13% 38%,rgba(255,255,255,.18) 40%);border:2px solid rgba(255,255,255,.65)}}
.bub.a{{background:radial-gradient(circle at 30% 28%,#fff 0 9%,{AMBER} 11%);border:0}}
.type{{display:grid;grid-template-columns:1fr 1fr;gap:36px}} .tp{{border-radius:32px;background:{BG};padding:26px 30px}}
.tp .h1{{font-size:46px;font-weight:700;line-height:1.25}} .tp .h2{{font-size:30px;font-weight:600;line-height:1.35;margin-top:6px}} .tp .p{{font-size:18px;line-height:1.8;color:#3F615E;margin-top:8px}}
.spec{{font-size:15px;color:#4A6B68;margin-top:12px;line-height:1.6}}
.foot{{margin:34px 56px 0;border-radius:32px 32px 0 0;background:linear-gradient(135deg,{TEAL_DD},{TEAL_DEEP});color:#fff;padding:22px 36px;display:flex;align-items:center;gap:26px}}
.emg{{background:{AMBER};color:{INK};font-weight:700;padding:6px 20px;border-radius:32px;font-size:17px}}
</style>
<div class="top"><img src="logo/c/logo-c.svg" height="70"><span class="grow"></span><span class="pill soft">Style Tile v2 · โลโก้ C</span><span class="pill amb">เว็บตัวอย่าง</span></div>

<div class="hero"><div>
  <span class="pill amb">เว็บตัวอย่าง · ไม่ใช่บริการทางการแพทย์จริง</span>
  <h1>ปรึกษาแพทย์ออนไลน์<br><mark>สะดวก เข้าใจง่าย</mark></h1>
  <p>นัดวันและเวลา เลือกช่องทางที่สะดวก และเก็บข้อมูลสุขภาพไว้ในที่เดียว ด้วยขั้นตอนที่อ่านง่ายและชัดเจน</p>
  <div class="btns"><button class="btn b1">เริ่มปรึกษา</button><button class="btn b2">ดูบริการทั้งหมด</button></div>
</div><div><img src="illustrations/hero-1.svg"></div></div>

<section><h2>โลโก้ที่เลือก — แบบ C "ห" ในฟองแชต (และ C2 เป็นตัวเลือก)</h2><p class="lead">สัญลักษณ์ + ชื่อไทย (Sarabun Bold) + Mho Duan (แปลงเป็นเส้นทั้งหมด) · พื้นสว่าง / พื้นไล่สีเข้ม / favicon · แถวล่าง = C2 ฟองกลมหางขวาล่าง (ปรับให้ต่างจากไอคอนแอปแชตมากขึ้น)</p>
<div class="row" style="grid-template-columns:1.2fr 1.2fr .6fr .6fr .6fr;align-items:stretch">
 <div class="gr" style="background:#fff;border:2px solid {MINT_SOFT};height:150px;justify-content:center"><img src="logo/c/logo-c.svg" height="96"></div>
 <div class="gr" style="background:linear-gradient(135deg,{TEAL_DD},{TEAL_DEEP});height:150px;justify-content:center"><img src="logo/c/logo-c-dark.svg" height="96"></div>
 <div class="gr" style="background:{BG};height:150px;justify-content:center"><img src="logo/c/symbol-c.svg" height="90"></div>
 <div class="gr" style="background:{BG};height:150px;justify-content:center;gap:14px;padding:0"><img src="logo/c/favicon-c-16.png" width="16"><img src="logo/c/favicon-c-32.png" width="32"><img src="logo/c/apple-touch-c-180.png" width="64" style="border-radius:14px"></div>
 <div class="gr" style="background:{BG};height:150px;justify-content:center;font-size:14px;color:#4A6B68;line-height:1.5;padding:0 14px">พื้นที่ปลอดภัยรอบโลโก้ ≥ ความสูงตัว "ห"</div>
</div>
<div class="row" style="grid-template-columns:1.2fr 1.2fr .6fr .6fr .6fr;align-items:stretch;margin-top:16px">
 <div class="gr" style="background:#fff;border:2px solid {MINT_SOFT};height:130px;justify-content:center"><img src="logo/c2/logo-c2.svg" height="84"></div>
 <div class="gr" style="background:linear-gradient(135deg,{TEAL_DD},{TEAL_DEEP});height:130px;justify-content:center"><img src="logo/c2/logo-c2-dark.svg" height="84"></div>
 <div class="gr" style="background:{BG};height:130px;justify-content:center"><img src="logo/c2/symbol-c2.svg" height="80"></div>
 <div class="gr" style="background:{BG};height:130px;justify-content:center;gap:14px;padding:0"><img src="logo/c2/favicon-c2-16.png" width="16"><img src="logo/c2/favicon-c2-32.png" width="32"><img src="logo/c2/apple-touch-c2-180.png" width="64" style="border-radius:14px"></div>
 <div class="gr" style="background:{BG};height:130px;justify-content:center;font-size:14px;color:#4A6B68;line-height:1.5;padding:0 14px">C2 = ตัวเลือก · ให้เลือก C หรือ C2</div>
</div></section>

<section><h2>พาเลตต์ + ค่าคอนทราสต์ (WCAG)</h2><p class="lead">ตัวเลขใต้สี = อัตราคอนทราสต์ของตัวอักษรขาว / ตัวอักษรหมึก บนสีนั้น · เขียว ≥ 4.5 ผ่าน AA (ตัวอักษรปกติ) · เหลือง 3–4.49 ใช้ได้เฉพาะตัวใหญ่ (≥24 px หรือ ≥18.66 px หนา)/ไอคอน · แดง ไม่ผ่าน</p>
<div class="row sws">{''.join(swatch(*s) for s in SW)}</div></section>

<section><div class="two"><div><h2>ตารางคอนทราสต์ ตัวอักษร × พื้น</h2><p class="lead">เซลล์ทั้งหมดแสดงเป็นสีจริง · ขีดฆ่า = ห้ามใช้ · เส้นประ = ใช้ได้เฉพาะตัวใหญ่</p>{matrix()}
<div class="legend">สรุป: <b>ขาวบนทีลสว่าง #23C0B6 = 2.26 ไม่ผ่าน</b> จึงใช้ <b>ขาวบน #0B7C75 (5.06)</b> หรือ <b>หมึกบน #23C0B6 (5.47) / บนมิ้นต์ (7.70)</b> · อำพันเป็นพื้นเท่านั้น ห้ามใช้เป็นตัวอักษรบนพื้นสว่าง (1.61)</div></div>
<div><h2>ไล่สี</h2><p class="lead">ไล่สีสว่างใช้เป็นพื้น/ฟอง ตัวอักษรบนนั้นใช้สีหมึก</p>
<div class="gr" style="background:linear-gradient(315deg,{TEAL},#26C1B5 50%,{MINT});color:{INK}">ไล่สีสว่าง 315° · #23C0B6 → #26C1B5 → #6BE2A8 · ตัวหมึก 5.5–7.7</div>
<div class="gr" style="background:linear-gradient(315deg,{TEAL_DD},#0C847C);color:#fff">ไล่สีปุ่ม 315° · #0B7C75 → #0C847C · ตัวขาว ≥ 4.56</div>
<div class="gr" style="background:linear-gradient(135deg,{TEAL_DD},{TEAL_DEEP});color:#fff">ไล่สีพื้นเข้ม 135° · #0B7C75 → #0A5C58 · ตัวขาว ≥ 5.06</div>
<div class="gr" style="background:linear-gradient(180deg,{BG},#fff);color:{INK};border:2px solid {MINT_SOFT}">พื้นหน้าเว็บ · #F3FBF9 → #FFFFFF</div>
<div class="legend" style="margin-top:4px">ไล่สีปุ่มที่ <i>PLAN.md</i> เสนอเดิม (#0F8F86 → #3DBE95) ปลายอ่อนมีคอนทราสต์ตัวขาวแค่ 2.33 จึงไม่ผ่าน ขอเปลี่ยนเป็นชุดข้างบน</div></div></div></section>

<section><h2>ปุ่ม · ป้าย · ฟอง</h2><p class="lead">ปุ่มทุกแบบมุมโค้ง 32 px · padding แนวตั้ง 15 px แนวนอน 36 px · ตัวอักษร Plex Sans Thai 600 ขนาด 19 px</p>
<div class="btns" style="margin-bottom:20px"><button class="btn b1">ปุ่มหลัก · ตัวขาว</button><button class="btn b2">ปุ่มรอง · ขอบทีล</button><button class="btn b3">ปุ่มเหลืองอำพัน · ตัวหมึก</button><button class="btn b4">ปุ่มไล่สีสว่าง · ตัวหมึก</button><button class="btn b5">ปุ่มบนพื้นเข้ม</button></div>
<div class="btns" style="margin-bottom:22px"><span class="pill amb">เว็บตัวอย่าง</span><span class="pill amb">รีวิวตัวอย่าง (สมมติ)</span><span class="pill soft">บทความสุขภาพ</span><span class="pill soft">นัดหมาย</span><span class="pill" style="background:{TEAL_DD};color:#fff">ใหม่</span><span class="pill" style="border:2px solid {TEAL_DD};color:{TEAL_DD}">วิดีโอคอล</span><span class="emg" style="margin-left:18px">ฉุกเฉินโทร 1669</span></div>
<div class="bubs"><div class="bub" style="left:60px;top:40px;width:96px;height:96px"></div><div class="bub a" style="left:230px;top:110px;width:46px;height:46px"></div><div class="bub" style="left:340px;top:30px;width:60px;height:60px"></div><div class="bub" style="left:520px;top:100px;width:110px;height:110px"></div><div class="bub a" style="left:760px;top:34px;width:30px;height:30px"></div><div class="bub" style="left:880px;top:90px;width:70px;height:70px"></div><div class="bub" style="left:1100px;top:20px;width:130px;height:130px"></div><div class="bub a" style="left:1320px;top:100px;width:62px;height:62px"></div><div class="bub" style="left:1500px;top:40px;width:80px;height:80px"></div><div class="bub" style="left:1700px;top:110px;width:50px;height:50px"></div>
<div style="position:absolute;right:30px;bottom:14px;font-size:14px;font-weight:600;color:{INK}">ฟองลอย: ไล่สีสว่าง + ขอบขาวโปร่ง + แสงสะท้อนมุมซ้ายบน · ลอยขึ้น-ลง ~20 px, 4 / 4.5 / 5 วินาที</div></div></section>

<section><h2>การ์ด</h2><p class="lead">มุมโค้ง 32 px · เงาเขียวนุ่ม (rgba(11,124,117,.13)) · ขอบมิ้นต์อ่อน 2 px</p>
<div class="row cards">
 <div class="card"><img src="illustrations/icons/icon-1-schedule.svg" width="84"><h3>นัดหมายวัน-เวลา</h3><p>เลือกวันและเวลาที่สะดวก แล้วรับการยืนยันในแอป</p><a class="link">ดูรายละเอียด →</a></div>
 <div class="card soft2"><img src="illustrations/icons/icon-2-chat.svg" width="84"><h3>แชตกับเจ้าหน้าที่</h3><p>สอบถามขั้นตอนการใช้บริการผ่านแชตได้ตลอดเวลาทำการ</p><a class="link">ดูรายละเอียด →</a></div>
 <div class="card deep"><img src="illustrations/icons/icon-4-channel.svg" width="84" style="border-radius:26px"><h3>เลือกช่องทางปรึกษา</h3><p>วิดีโอคอล โทร หรือแชต เลือกแบบที่สะดวกกับคุณ</p><a class="link">ดูรายละเอียด →</a></div>
 <div class="card"><span class="pill amb" style="margin-bottom:10px">รีวิวตัวอย่าง (สมมติ)</span><p style="font-size:17px;color:{INK}">“ข้อความรีวิวตัวอย่าง ใช้แสดงหน้าตาการ์ดเท่านั้น”</p><p style="margin-top:10px;font-size:14px">— ผู้ใช้สมมติ · ไม่ใช่รีวิวจริง</p></div>
</div></section>

<section><h2>ตัวอักษร</h2><div class="type"><div class="tp"><div class="h1">ปรึกษาแพทย์ออนไลน์</div><div class="h2">ขั้นตอนใช้งานที่เข้าใจง่าย</div>
<div class="p">หมอด่วนเป็นเว็บตัวอย่างสำหรับแสดงหน้าตาเว็บไซต์บริการปรึกษาแพทย์ออนไลน์ ข้อความทั้งหมดเป็นเนื้อหาสมมติ ใช้เพื่อดูสี ฟอนต์ และการจัดวางเท่านั้น ไม่ใช่คำแนะนำทางการแพทย์</div></div>
<div class="tp"><div class="spec"><b>ฟอนต์หลัก: IBM Plex Sans Thai</b> (Google Fonts, SIL OFL 1.1) — น้ำหนัก 400 / 500 / 600 / 700<br>
พาดหัว H1: 700 · 46–62 px · line-height 1.22–1.25<br>หัวข้อรอง H2: 600 · 30–36 px · 1.35<br>เนื้อหา: 400 · 17–18 px · 1.8 (ไทยต้องการระยะบรรทัดสูง สระบน/วรรณยุกต์ไม่ชน)<br>ป้าย/ปุ่ม: 600 · 15–19 px<br>
<b>ฟอนต์ในโลโก้ (แปลงเป็นเส้นแล้ว):</b> Sarabun Bold (ชื่อไทย + ตัว &quot;ห&quot; แบบ C/C2) · IBM Plex Sans Thai SemiBold (Mho Duan) — ทั้งหมด SIL OFL 1.1</div>
<div class="btns" style="margin-top:18px"><span class="pill soft" style="font-size:17px">ตัวอย่างลิงก์: <u style="color:{TEAL_DD}">อ่านบทความ</u> (ทีลเข้ม 5.06 บนขาว)</span></div></div></div></section>

<div class="foot"><img src="logo/c/logo-c-dark.svg" height="58"><span style="flex:1;font-size:15px;color:#E6FAF2">เว็บตัวอย่าง (สมมติ) — ข้อมูลและรีวิวในเว็บนี้ไม่ใช่ของจริง</span><span class="emg">ฉุกเฉินโทร 1669</span></div>
'''
write(DESIGN + '/_style-tile.html', html)
render(DESIGN + '/_style-tile.html', DESIGN + '/style-tile.png', 1920, 4200, transparent=False)
from PIL import Image, ImageChops
im = Image.open(DESIGN + '/style-tile.png').convert('RGB')
bb = ImageChops.difference(im, Image.new('RGB', im.size, (255,255,255))).getbbox()
im.crop((0, 0, 1920, bb[3] + 40)).save(DESIGN + '/style-tile.png')
