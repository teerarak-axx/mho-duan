from common import *
from parts import *
from symbols import SYMBOLS, SQ, SQ2
import os
BOX = {'c': SQ, 'c2': SQ2}

VB_W, VB_H = 640, 600
OUT = os.path.join(DESIGN, 'illustrations')

def th(text, x, y, size, fill, font_name='IBMPlexSansThai-SemiBold', anchor='start'):
    d, w = tp(font_name, text, size)
    if anchor == 'middle': x -= w / 2
    return f'<path transform="translate({x:.1f} {y})" d="{d}" fill="{fill}"/>'

def camera_icon(cx, cy, s=1, color='#FFFFFF'):
    return (f'<g transform="translate({cx} {cy}) scale({s})"><rect x="-13" y="-9" width="18" height="18" rx="5" fill="{color}"/>'
            f'<path d="M8,-3 L15,-8 Q17,-9 17,-6 V6 Q17,9 15,8 L8,3 Z" fill="{color}"/></g>')
def phone_icon(cx, cy, s=1, color='#FFFFFF'):
    return (f'<g transform="translate({cx} {cy}) scale({s})"><path d="M-9,-11 C-4,-13 -3,-12 -1,-7 C0,-4 -2,-3 -3,-2 C-1,3 2,6 6,8 C7,7 8,5 11,6 C16,8 15,9 13,12 C9,16 -2,12 -8,5 C-14,-2 -13,-8 -9,-11 Z" fill="{color}"/></g>')
def chat_icon(cx, cy, s=1, color='#FFFFFF'):
    return (f'<g transform="translate({cx} {cy}) scale({s})"><path d="M-12,-10 H12 Q16,-10 16,-6 V6 Q16,10 12,10 H2 L-6,16 V10 H-12 Q-16,10 -16,6 V-6 Q-16,-10 -12,-10 Z" fill="{color}"/></g>')

# ======================================================================
# Hero 1 — โทรศัพท์แชต + สัญลักษณ์ฟองแชต ห + ฟองลอย
# ======================================================================
def hero1(sym='c'):
    P = 'h1'
    SYM = SYMBOLS[sym]
    defs = ''
    out = []
    defs += linb('h1-bgg', [(0, TEAL), (1, MINT)], 0, 0, 1, 1)
    defs += linb('h1-hd', [(0, TEAL_DD), (1, TEAL_D)])
    defs += linb('h1-me', [(0, TEAL_D), (1, TEAL)])
    defs += '<clipPath id="h1-screen"><rect x="225" y="72" width="210" height="456" rx="34"/></clipPath>'
    # พื้นหลัง
    out.append(f'<g id="h1-bg-blob" data-parallax="slow"><circle cx="330" cy="300" r="240" fill="url(#h1-bgg)"/>'
               f'<circle cx="330" cy="300" r="240" fill="#FFFFFF" fill-opacity=".0"/></g>')
    out.append(f'<g id="h1-rings" data-parallax="slow"><circle cx="330" cy="300" r="283" stroke="{MINT}" stroke-opacity=".55" stroke-width="3" stroke-dasharray="2 14" stroke-linecap="round"/>'
               f'<circle cx="330" cy="300" r="300" stroke="{TEAL}" stroke-opacity=".25" stroke-width="2"/></g>')
    # ใบไม้ท้ายภาพ
    for i, (L, rot, k, x) in enumerate([(92, -24, 'teal', 548), (118, 6, 'mint', 556), (80, 38, 'teal', 562)], 1):
        d, b = leaf(f'h1-leaf-{i}', x, 548, L, rot, k)
        defs += d; out.append(b)
    # โทรศัพท์
    ph = []
    ph.append(f'<rect x="221" y="76" width="230" height="476" rx="42" fill="{TEAL_DD}" fill-opacity=".16"/>')   # เงา
    ph.append(f'<rect x="215" y="62" width="230" height="476" rx="42" fill="{INK}"/>')
    ph.append(f'<rect x="225" y="72" width="210" height="456" rx="34" fill="{BG}"/>')
    scr = []
    scr.append('<rect x="225" y="72" width="210" height="90" fill="url(#h1-hd)"/>')
    scr.append('<circle cx="257" cy="124" r="21" fill="#FFFFFF"/>')
    d, b = embed(SYM, 'h1av', 'light', 257 - 60 * .27, 124 - 60 * .27, .27, small=True)
    defs += d; scr.append(b)
    scr.append('<rect x="288" y="111" width="78" height="10" rx="5" fill="#FFFFFF"/><rect x="288" y="128" width="50" height="8" rx="4" fill="#FFFFFF" fill-opacity=".6"/>')
    scr.append(f'<circle cx="408" cy="124" r="5.5" fill="{AMBER}"/>')
    # ข้อความ
    scr.append(f'<g id="h1-msg-1"><rect x="240" y="180" width="130" height="44" rx="18" fill="#FFFFFF"/>{th("สวัสดีค่ะ", 258, 209, 18, INK, "IBMPlexSansThai-Medium")}</g>')
    scr.append(f'<g id="h1-msg-2"><rect x="266" y="238" width="156" height="62" rx="20" fill="url(#h1-me)"/>'
               '<rect x="282" y="254" width="124" height="9" rx="4.5" fill="#FFFFFF" fill-opacity=".92"/><rect x="282" y="272" width="84" height="9" rx="4.5" fill="#FFFFFF" fill-opacity=".92"/></g>')
    scr.append(f'<g id="h1-msg-3"><rect x="240" y="316" width="176" height="84" rx="20" fill="#FFFFFF"/>'
               f'<rect x="254" y="332" width="52" height="52" rx="16" fill="url(#h1-me)"/>{camera_icon(280, 358, 1.05)}'
               f'<rect x="318" y="338" width="82" height="9" rx="4.5" fill="{INK}" fill-opacity=".22"/><rect x="318" y="356" width="56" height="9" rx="4.5" fill="{INK}" fill-opacity=".14"/>'
               f'<rect x="318" y="372" width="40" height="7" rx="3.5" fill="{AMBER}"/></g>')
    scr.append('<g id="h1-typing"><rect x="240" y="414" width="76" height="38" rx="19" fill="#FFFFFF"/>'
               f'<circle id="h1-typing-dot-1" cx="262" cy="433" r="5" fill="{TEAL}"/><circle id="h1-typing-dot-2" cx="278" cy="433" r="5" fill="{TEAL}" fill-opacity=".7"/><circle id="h1-typing-dot-3" cx="294" cy="433" r="5" fill="{TEAL}" fill-opacity=".45"/></g>')
    scr.append(f'<rect x="237" y="470" width="186" height="44" rx="22" fill="#FFFFFF" stroke="{MINT_SOFT}" stroke-width="2"/>'
               f'<rect x="254" y="488" width="76" height="8" rx="4" fill="{INK}" fill-opacity=".14"/>'
               f'<circle cx="401" cy="492" r="17" fill="{AMBER}"/><path d="M394,485 L410,492 L394,499 L397,492 Z" fill="{INK}"/>')
    ph.append('<g clip-path="url(#h1-screen)">' + ''.join(scr) + '</g>')
    ph.append(f'<rect x="304" y="78" width="52" height="11" rx="5.5" fill="{INK}"/>')
    out.append('<g id="h1-phone">' + ''.join(ph) + '</g>')
    # การ์ดนัดหมาย
    cal = ['<g transform="translate(66 168) rotate(-5)"><g id="h1-card-calendar">' + card(0, 0, 124, 122, 24),
           '<path d="M0,24 Q0,0 24,0 H100 Q124,0 124,24 V38 H0 Z" fill="url(#h1-hd)"/>',
           f'<rect x="30" y="-9" width="9" height="22" rx="4.5" fill="{INK}"/><rect x="85" y="-9" width="9" height="22" rx="4.5" fill="{INK}"/>']
    for cx in (30, 62):
        for cy in (62, 94):
            cal.append(f'<circle cx="{cx}" cy="{cy}" r="8" fill="{MINT_SOFT}"/>')
    cal.append(f'<circle cx="62" cy="62" r="8" fill="{MINT_SOFT}"/><circle cx="94" cy="62" r="8" fill="{MINT_SOFT}"/>')
    cal.append(f'<circle cx="94" cy="94" r="13" fill="{AMBER}"/><path d="M87.5,94.5 L92.5,99.5 L101,89.5" stroke="{INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/>')
    cal.append('</g></g>')
    out.append(''.join(cal))
    # การ์ดช่องทาง
    vid = ['<g transform="translate(468 318) rotate(4)"><g id="h1-card-channel">' + card(0, 0, 138, 84, 26),
           '<circle cx="44" cy="42" r="26" fill="url(#h1-me)"/>' + camera_icon(44, 42, 1.15),
           f'<rect x="82" y="28" width="42" height="9" rx="4.5" fill="{INK}" fill-opacity=".22"/><rect x="82" y="46" width="28" height="9" rx="4.5" fill="{INK}" fill-opacity=".14"/>',
           '</g></g>']
    out.append(''.join(vid))
    # สัญลักษณ์ฟองแชต "ห" ขนาดใหญ่ (แทนมาสคอตก้อนเมฆเดิม — id h1-mascot คงไว้ให้แอนิเมชันเดิมใช้ได้)
    d, b = embed(SYM, 'h1m', 'light', 30, 366, 1.5)
    shadow = f'<g transform="translate(36 376) scale(1.5)"><path d="{BOX[sym]}" fill="{TEAL_DD}" fill-opacity=".16"/></g>'
    defs += d; out.append(f'<g id="h1-mascot" data-parallax="fast">{shadow}<g id="h1-mascot-inner">{b}</g></g>')
    # ป้ายลอย: ฟองแชตมีหัวใจเล็ก (id h1-heart คงไว้)
    bub = 'M-20,-18 H20 Q28,-18 28,-10 V8 Q28,16 20,16 H14 L12,27 L2,16 H-20 Q-28,16 -28,8 V-10 Q-28,-18 -20,-18 Z'
    out.append(f'<g id="h1-heart" data-parallax="fast"><circle cx="472" cy="124" r="42" fill="{TEAL_DD}" fill-opacity=".14"/><circle cx="470" cy="116" r="40" fill="#FFFFFF"/>'
               f'<g transform="translate(470 114)"><path d="{bub}" fill="url(#h1-me)"/><path transform="translate(0 -1) scale(.72)" d="{heart_path(1)}" fill="#FFFFFF"/></g></g>')
    # ฟอง
    for pid, x, y, r, k in [('h1-bubble-1', 150, 118, 30, 'white'), ('h1-bubble-2', 548, 232, 19, 'amber'), ('h1-bubble-3', 596, 92, 24, 'ring'),
                            ('h1-bubble-4', 112, 344, 13, 'white'), ('h1-bubble-5', 412, 34, 17, 'teal'), ('h1-bubble-6', 78, 268, 11, 'teal'),
                            ('h1-bubble-7', 520, 70, 9, 'white')]:
        d, b = bubble(pid, x, y, r, k)
        if k == 'ring': b = b.replace(MINT, TEAL)
        defs += d; out.append(b)
    out.append(sparkle('h1-sparkle-1', 318, 30, 12) + sparkle('h1-sparkle-2', 598, 168, 11) + sparkle('h1-sparkle-3', 54, 566, 10)
               + sparkle('h1-sparkle-4', 470, 220, 9, '#FFFFFF'))
    return svg_doc(VB_W, VB_H, ''.join(out), defs, 'ภาพประกอบหน้าแรก แบบ 1: แชตปรึกษาบนมือถือกับสัญลักษณ์ฟองแชต ห',
                   'data-hero="1"')


SKIN = '#F7D3AE'; SKIN2 = '#F2C195'

# ======================================================================
# Hero 2 — วิดีโอคอลที่บ้าน (คนนามธรรม ไม่มีใบหน้า) + ต้นไม้ + การ์ดลอย
# ======================================================================
def hero2(sym='c'):
    SYM = SYMBOLS[sym]
    defs = ''
    out = []
    defs += linb('h2-bgg', [(0, '#DDF7EE'), (1, '#BFEFDF')], 0, 0, 1, 1)
    defs += linb('h2-vid', [(0, TEAL), (1, MINT)], 0, 0, 1, 1)
    defs += linb('h2-hd', [(0, TEAL_DD), (1, TEAL_D)])
    defs += linb('h2-me', [(0, TEAL_D), (1, TEAL)])
    defs += linb('h2-top', [(0, TEAL_D), (1, TEAL_DD)], 0, 0, 0, 1)
    defs += '<clipPath id="h2-vidclip"><rect x="110" y="158" width="392" height="268" rx="20"/></clipPath>'
    defs += '<clipPath id="h2-pipclip"><rect x="378" y="246" width="112" height="164" rx="18"/></clipPath>'
    out.append('<g id="h2-bg-blob" data-parallax="slow"><path d="M330,38 C484,28 596,132 596,292 C596,452 474,566 322,566 C168,566 46,452 46,300 C46,148 178,48 330,38 Z" fill="url(#h2-bgg)"/></g>')
    out.append(f'<g id="h2-rings" data-parallax="slow"><circle cx="322" cy="300" r="296" stroke="{MINT}" stroke-opacity=".6" stroke-width="3" stroke-dasharray="2 14" stroke-linecap="round"/></g>')
    # หน้าต่างวิดีโอคอล
    w = []
    w.append(f'<rect x="102" y="124" width="420" height="330" rx="30" fill="{TEAL_DD}" fill-opacity=".15"/>')
    w.append('<rect x="96" y="110" width="420" height="330" rx="30" fill="#FFFFFF"/>')
    w.append(f'<circle cx="124" cy="132" r="6.5" fill="{TEAL}"/><circle cx="145" cy="132" r="6.5" fill="{MINT}"/><circle cx="166" cy="132" r="6.5" fill="{AMBER}"/>')
    w.append(f'<rect x="388" y="126" width="94" height="12" rx="6" fill="{MINT_SOFT}"/>')
    w.append('<rect x="110" y="158" width="392" height="268" rx="20" fill="url(#h2-vid)"/>')
    v = []
    # ผู้ให้คำปรึกษา (ใหญ่) — เสื้อสีเขียวเข้ม ชุดหูฟังเหลืองอำพัน ไม่มีเสื้อกาวน์
    v.append(f'<path d="M168,430 C168,362 212,332 270,328 C328,332 372,362 372,430 Z" fill="url(#h2-top)"/>')
    v.append(f'<rect x="256" y="294" width="28" height="40" rx="12" fill="{SKIN2}"/>')
    v.append(f'<path d="M248,330 Q270,356 292,330 Z" fill="{SKIN2}"/>')
    v.append(f'<circle cx="270" cy="262" r="42" fill="{SKIN}"/>')
    v.append(f'<path d="M227,266 C222,222 248,204 272,204 C298,204 320,224 313,266 C306,246 292,238 270,238 C250,238 234,248 227,266 Z" fill="{INK}"/>')
    v.append(f'<circle cx="282" cy="196" r="15" fill="{INK}"/>')
    v.append(f'<path d="M229,268 C224,214 254,196 272,196 C292,196 318,214 311,268" stroke="{AMBER}" stroke-width="6" stroke-linecap="round"/>')
    v.append(f'<rect x="219" y="256" width="15" height="30" rx="7.5" fill="{AMBER}"/><rect x="306" y="256" width="15" height="30" rx="7.5" fill="{AMBER}"/>')
    v.append(f'<path d="M226,284 C228,304 238,310 252,308" stroke="{AMBER}" stroke-width="4.5" stroke-linecap="round"/><circle cx="255" cy="308" r="6" fill="{AMBER}"/>')
    # ป้าย live
    v.append(f'<rect x="128" y="176" width="70" height="26" rx="13" fill="#FFFFFF"/><circle cx="145" cy="189" r="5" fill="{AMBER}"/><rect x="157" y="184" width="30" height="9" rx="4.5" fill="{INK}" fill-opacity=".25"/>')
    w.append('<g clip-path="url(#h2-vidclip)">' + ''.join(v) + '</g>')
    # PiP ผู้ใช้ที่บ้าน
    p = []
    p.append(f'<rect x="378" y="246" width="112" height="164" fill="{MINT_SOFT}"/>')
    p.append(f'<circle cx="468" cy="276" r="26" fill="#FFFFFF" fill-opacity=".7"/>')
    p.append(f'<path d="M386,414 C386,364 408,346 434,344 C460,346 482,364 482,414 Z" fill="{AMBER}"/>')
    p.append(f'<rect x="424" y="322" width="20" height="28" rx="9" fill="{SKIN2}"/>')
    p.append(f'<circle cx="434" cy="306" r="23" fill="{SKIN}"/>')
    p.append(f'<path d="M410,308 C406,284 424,278 436,278 C450,278 462,286 458,306 C452,296 444,292 434,292 C424,292 416,298 410,308 Z" fill="#6B4A2E"/>')
    w.append('<g clip-path="url(#h2-pipclip)">' + ''.join(p) + '</g>')
    w.append(f'<rect x="378" y="246" width="112" height="164" rx="18" stroke="#FFFFFF" stroke-width="5"/>')
    out.append('<g id="h2-window" data-parallax="mid">' + ''.join(w) + '</g>')
    # แถบปุ่ม วิดีโอ/โทร/แชต
    c = ['<g id="h2-controls">' + card(196, 410, 250, 64, 32)]
    c.append(f'<circle cx="240" cy="442" r="24" fill="url(#h2-me)"/><circle cx="240" cy="442" r="29" stroke="{AMBER}" stroke-width="3.5"/>' + camera_icon(240, 442, 1.1))
    c.append(f'<circle cx="321" cy="442" r="24" fill="{MINT_SOFT}"/>' + phone_icon(321, 442, 1.0, TEAL_DD))
    c.append(f'<circle cx="402" cy="442" r="24" fill="{MINT_SOFT}"/>' + chat_icon(402, 442, 1.0, TEAL_DD))
    c.append('</g>')
    out.append(''.join(c))
    # ต้นไม้ในกระถาง
    pot = (f'<g transform="translate(548 520)"><g id="h2-pot"><path d="M-34,-6 H34 L27,46 Q26,52 20,52 H-20 Q-26,52 -27,46 Z" fill="{AMBER}"/>'
           f'<rect x="-40" y="-16" width="80" height="16" rx="8" fill="{AMBER}"/><rect x="-40" y="-16" width="80" height="16" rx="8" fill="#FFFFFF" fill-opacity=".28"/></g></g>')
    leaves = ''
    for i, (L, rot, k) in enumerate([(78, -56, 'teal'), (104, -26, 'mint'), (118, 2, 'teal'), (96, 30, 'mint'), (70, 58, 'teal')], 1):
        d, b = leaf(f'h2-leaf-{i}', 548, 508, L, rot, k, .34)
        defs += d; leaves += b
    out.append(leaves + pot)
    # การ์ดนัดหมาย
    cal = ['<g transform="translate(26 70) rotate(-6)"><g id="h2-card-calendar">' + card(0, 0, 124, 122, 24),
           '<path d="M0,24 Q0,0 24,0 H100 Q124,0 124,24 V38 H0 Z" fill="url(#h2-hd)"/>',
           f'<rect x="30" y="-9" width="9" height="22" rx="4.5" fill="{INK}"/><rect x="85" y="-9" width="9" height="22" rx="4.5" fill="{INK}"/>']
    for cx, cy in ((30, 62), (62, 62), (94, 62), (30, 94), (62, 94)):
        cal.append(f'<circle cx="{cx}" cy="{cy}" r="8" fill="{MINT_SOFT}"/>')
    cal.append(f'<circle cx="94" cy="94" r="13" fill="{AMBER}"/><path d="M87.5,94.5 L92.5,99.5 L101,89.5" stroke="{INK}" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></g></g>')
    out.append(''.join(cal))
    # การ์ดข้อมูลสุขภาพ (เส้นชีพจร)
    rec = ['<g transform="translate(34 440) rotate(4)"><g id="h2-card-record">' + card(0, 0, 138, 104, 26),
           f'<path d="M18,40 H42 L54,18 L68,62 L80,32 L88,40 H120" stroke="{TEAL}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>',
           f'<rect x="18" y="72" width="70" height="9" rx="4.5" fill="{INK}" fill-opacity=".2"/><rect x="18" y="88" width="44" height="7" rx="3.5" fill="{INK}" fill-opacity=".12"/>'
           f'<circle cx="112" cy="82" r="10" fill="{AMBER}"/></g></g>']
    out.append(''.join(rec))
    # ฟองข้อความ
    cb = ['<g transform="translate(452 34)"><g id="h2-chat-bubble">'
          f'<rect x="4" y="9" width="132" height="64" rx="28" fill="{TEAL_DD}" fill-opacity=".14"/>'
          '<path d="M0,28 Q0,0 28,0 H108 Q136,0 136,28 V36 Q136,64 108,64 H44 L22,82 L26,63 Q0,60 0,36 Z" fill="#FFFFFF"/>'
          f'<circle cx="44" cy="32" r="7" fill="{TEAL}"/><circle cx="68" cy="32" r="7" fill="{TEAL}" fill-opacity=".7"/><circle cx="92" cy="32" r="7" fill="{TEAL}" fill-opacity=".4"/></g></g>']
    out.append(''.join(cb))
    d, b = embed(SYM, 'h2h', 'light', 574 - 60 * .46, 254 - 60 * .46, .46, small=True)
    defs += d
    out.append(f'<g id="h2-heart" data-parallax="fast"><circle cx="576" cy="262" r="40" fill="{TEAL_DD}" fill-opacity=".14"/><circle cx="574" cy="254" r="38" fill="#FFFFFF"/>{b}</g>')
    for pid, x, y, r, k in [('h2-bubble-1', 62, 298, 16, 'amber'), ('h2-bubble-2', 338, 64, 15, 'teal'), ('h2-bubble-3', 604, 380, 22, 'ring'),
                            ('h2-bubble-4', 204, 72, 11, 'white'), ('h2-bubble-5', 184, 528, 10, 'teal'), ('h2-bubble-6', 508, 30, 8, 'amber')]:
        d, b = bubble(pid, x, y, r, k)
        if k == 'ring': b = b.replace(MINT, TEAL)
        defs += d; out.append(b)
    out.append(sparkle('h2-sparkle-1', 252, 34, 11) + sparkle('h2-sparkle-2', 600, 326, 10) + sparkle('h2-sparkle-3', 292, 536, 10)
               + sparkle('h2-sparkle-4', 28, 376, 9, TEAL))
    return svg_doc(VB_W, VB_H, ''.join(out), defs, 'ภาพประกอบหน้าแรก แบบ 2: วิดีโอคอลปรึกษาที่บ้าน', 'data-hero="2"')

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    write(f'{OUT}/hero-1.svg', hero1('c'))
    write(f'{OUT}/hero-2.svg', hero2('c'))
    write(f'{OUT}/hero-1-c2.svg', hero1('c2'))   # ถ้าผู้ใช้เลือก C2
    write(f'{OUT}/hero-2-c2.svg', hero2('c2'))
