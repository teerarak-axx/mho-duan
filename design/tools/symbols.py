"""สัญลักษณ์โลโก้ 3 แบบ (viewBox 0 0 120 120) — ส่งคืน (defs, body)
mode: 'light' = วางบนพื้นสว่าง, 'dark' = วางบนพื้นไล่สีเข้ม"""
from common import *

# ---------- A: หัวใจใบไม้ (ซีกซ้ายกลม ซีกขวาเป็นใบไม้ปลายแหลม + ฟองแชตเหลืองอำพัน) ----------
HEART_L = 'M58,108 C34,92 8,72 8,46 C8,28 21,15 37,15 C49,15 56,23 58,34 Z'
HEART_R = 'M62,108 C86,92 112,72 112,48 C112,34 107,20 99,9 C80,11 64,19 62,35 Z'
def symbol_a(p='a', mode='light', small=False):
    if mode == 'light':
        d = lin(p+'l', 10, 108, 60, 14, [(0, TEAL_D), (1, TEAL)]) + lin(p+'r', 62, 108, 108, 10, [(0, TEAL), (1, MINT)])
        fl, fr, vein, vop = f'url(#{p}l)', f'url(#{p}r)', '#FFFFFF', .9
    else:
        d = ''
        fl, fr, vein, vop = '#FFFFFF', MINT, TEAL_DEEP, .5
    v = '' if small else f'<path d="M64,98 C74,72 86,48 98,20" stroke="{vein}" stroke-opacity="{vop}" stroke-width="3.6" stroke-linecap="round"/>'
    body = (f'<path id="{p}-heart-l" d="{HEART_L}" fill="{fl}"/>'
            f'<g id="{p}-leaf-r"><path d="{HEART_R}" fill="{fr}"/>{v}</g>'
            f'<g id="{p}-dot"><circle cx="23" cy="97" r="13" fill="{AMBER}"/><path d="M12,106 L5,118 L22,109 Z" fill="{AMBER}"/></g>')
    return d, body

# ---------- B: มาสคอตก้อนเมฆยิ้ม สวมสายหูฟังแพทย์ ----------
CLOUD = ('M32,94 C15,94 6,82 8,69 C10,57 20,51 31,53 C33,37 47,26 63,28 C77,29 88,37 92,49 '
         'C106,47 116,58 114,72 C112,86 102,94 90,94 Z')
def symbol_b(p='b', mode='light', small=False):
    if mode == 'light':
        d = lin(p+'c', 20, 100, 100, 20, [(0, TEAL), (1, MINT)])
        fill, face, cheek, tube, piece_in = f'url(#{p}c)', INK, AMBER, AMBER, '#FFFFFF'
    else:
        d = ''
        fill, face, cheek, tube, piece_in = '#FFFFFF', TEAL_DEEP, AMBER, AMBER, TEAL_DEEP
    steth = '' if small else f'<path d="M38,86 C38,116 82,116 82,86" stroke="{tube}" stroke-width="5" stroke-linecap="round"/>'
    piece = (f'<circle cx="60" cy="109" r="{9 if not small else 0}" fill="{tube}"/>'
             f'<circle cx="60" cy="109" r="3.6" fill="{piece_in}"/>') if not small else ''
    body = (f'<g id="{p}-steth">{steth}{piece}</g>'
            f'<path id="{p}-cloud" d="{CLOUD}" fill="{fill}"/>'
            f'<g id="{p}-face"><circle cx="45" cy="68" r="5.2" fill="{face}"/><circle cx="77" cy="68" r="5.2" fill="{face}"/>'
            f'<path d="M52,77 Q61,88 70,77" stroke="{face}" stroke-width="4.4" stroke-linecap="round"/>'
            f'<ellipse cx="35" cy="78" rx="6" ry="4.2" fill="{cheek}" fill-opacity="{.85 if mode=="light" else .9}"/>'
            f'<ellipse cx="87" cy="78" rx="6" ry="4.2" fill="{cheek}" fill-opacity="{.85 if mode=="light" else .9}"/></g>')
    return d, body

# ---------- C: ตัวอักษร "ห" ในสี่เหลี่ยมมุมโค้งทรงฟองแชต ----------
def _ha(size, fontname='Sarabun-Bold'):
    x0, y0, x1, y1 = text_bbox(font(fontname), 'ห', size)
    d, _ = tp(fontname, 'ห', size)
    return d, (x0, y0, x1, y1)

SQ = 'M34,6 H86 C108,6 114,12 114,34 V70 C114,92 108,98 86,98 H44 L22,116 L26,98 C10,96 6,90 6,70 V34 C6,12 12,6 34,6 Z'
def symbol_c(p='c', mode='light', small=False):
    d_h, (x0, y0, x1, y1) = _ha(98)
    gw, gh = x1 - x0, y1 - y0
    # วางตัวอักษรกึ่งกลางกล่อง (60, 50)
    tx = 56 - (x0 + gw / 2)
    ty = 51 - (y0 + gh / 2)
    if mode == 'light':
        d = lin(p+'g', 10, 110, 110, 10, [(0, TEAL_DD), (1, TEAL_D)])
        box, glyph, dot = f'url(#{p}g)', '#FFFFFF', AMBER
    else:
        d = ''
        box, glyph, dot = '#FFFFFF', TEAL_DD, AMBER
    body = (f'<path id="{p}-box" d="{SQ}" fill="{box}"/>'
            f'<path id="{p}-glyph" transform="translate({tx:.2f} {ty:.2f})" d="{d_h}" fill="{glyph}"/>'
            f'<circle id="{p}-dot" cx="106" cy="12" r="{11 if small else 10.5}" fill="{dot}" stroke="{"none"}"/>')
    return d, body

# ---------- C2: "ห" ในฟองกลม หางมุมขวาล่าง (ต่างจาก LINE: ไม่ใช่สี่เหลี่ยมมน/หางซ้ายล่าง) ----------
# ฟองวงกลมศูนย์กลาง (58,54) r 49 + หางโค้งลู่ไปทางขวาล่าง + จุดอำพันเป็น "ฟองเล็ก" ลอยที่มุมซ้ายบน
def _bubble_c2():
    import math
    cx, cy, r = 58, 54, 49
    a1, a2 = math.radians(24), math.radians(96)
    ax, ay = cx + r * math.cos(a1), cy + r * math.sin(a1)
    bx, by = cx + r * math.cos(a2), cy + r * math.sin(a2)
    tx_, ty_ = 110, 111                              # ปลายหาง (ขวาล่าง)
    dx, dy = math.sin(a1), -math.cos(a1)             # ทิศแทนเจนต์ตอนเข้าจุด A
    return (f'M{ax:.2f},{ay:.2f} A{r},{r} 0 1 0 {bx:.2f},{by:.2f} '
            f'C{bx+22:.1f},{by+1:.1f} {tx_-16},{ty_-5} {tx_},{ty_} '
            f'C{tx_-10},{ty_-10} {ax-dx*18+4:.1f},{ay-dy*18:.1f} {ax:.2f},{ay:.2f} Z')
SQ2 = _bubble_c2()
def symbol_c2(p='c2', mode='light', small=False):
    d_h, (x0, y0, x1, y1) = _ha(92)
    gw, gh = x1 - x0, y1 - y0
    tx = 58 - (x0 + gw / 2)
    ty = 54 - (y0 + gh / 2)
    if mode == 'light':
        d = lin(p+'g', 14, 104, 104, 6, [(0, TEAL_DEEP), (1, TEAL_DD)])
        box, glyph, dot = f'url(#{p}g)', '#FFFFFF', AMBER
    else:
        d = ''
        box, glyph, dot = '#FFFFFF', TEAL_DD, AMBER
    body = (f'<path id="{p}-box" d="{SQ2}" fill="{box}"/>'
            f'<path id="{p}-glyph" transform="translate({tx:.2f} {ty:.2f})" d="{d_h}" fill="{glyph}"/>'
            f'<circle id="{p}-dot" cx="{14 if small else 13}" cy="{14 if small else 13}" r="{11 if small else 10}" fill="{dot}"/>')
    return d, body

SYMBOLS = {'a': symbol_a, 'b': symbol_b, 'c': symbol_c, 'c2': symbol_c2}
