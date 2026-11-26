"""ชิ้นส่วนภาพประกอบที่ใช้ร่วมกัน (ฟอง ประกาย ใบไม้ หัวใจ ฯลฯ) สไตล์เดียวกับโลโก้"""
from common import *

def linb(id_, stops, x1=0, y1=0, x2=1, y2=1):
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{id_}" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'

G_BRIGHT = lambda i: linb(i, [(0, TEAL), (1, MINT)])
G_DEEP = lambda i: linb(i, [(0, TEAL_DD), (1, TEAL_D)])
G_BRIGHT_REV = lambda i: linb(i, [(0, MINT), (1, TEAL)], 0, 1, 1, 0)

def bubble(pid, x, y, r, kind='teal'):
    """ฟองลอย: กลุ่ม id=pid อยู่ที่ (0,0) ของ wrapper ที่ translate(x y) — ใส่แอนิเมชันที่ id ได้เลย"""
    defs = ''
    if kind == 'teal':
        defs = G_BRIGHT(pid + '-g'); fill = f'url(#{pid}-g)'; op = 1
    elif kind == 'amber':
        fill = AMBER; op = 1
    elif kind == 'ring':
        fill = 'none'; op = 1
    elif kind == 'soft':
        fill = MINT_SOFT; op = 1
    elif kind == 'white':
        fill = '#FFFFFF'; op = .95
    if kind == 'ring':
        shape = f'<circle r="{r}" stroke="{MINT}" stroke-width="{max(3, r*.14):.1f}"/><circle r="{r*.55:.1f}" cx="{-r*.15:.1f}" cy="{-r*.2:.1f}" stroke="{TEAL}" stroke-opacity=".0"/>'
        hl = ''
    else:
        shape = f'<circle r="{r}" fill="{fill}" fill-opacity="{op}"' + (f' stroke="{MINT}" stroke-width="2"' if kind=='white' else '') + '/>'
        hl = f'<ellipse cx="{-r*.35:.1f}" cy="{-r*.4:.1f}" rx="{r*.28:.1f}" ry="{r*.17:.1f}" transform="rotate(-35 {-r*.35:.1f} {-r*.4:.1f})" fill="#FFFFFF" fill-opacity="{.55 if kind!="white" else 0}"/>'
    return defs, f'<g transform="translate({x} {y})"><g id="{pid}">{shape}{hl}</g></g>'

def sparkle(pid, x, y, s=10, color=AMBER):
    d = f'M0,{-s} C{s*.18},{-s*.18} {s*.18},{-s*.18} {s},0 C{s*.18},{s*.18} {s*.18},{s*.18} 0,{s} C{-s*.18},{s*.18} {-s*.18},{s*.18} {-s},0 C{-s*.18},{-s*.18} {-s*.18},{-s*.18} 0,{-s} Z'
    return f'<g transform="translate({x} {y})"><path id="{pid}" d="{d}" fill="{color}"/></g>'

def leaf(pid, x, y, length, rot, kind='teal', width=.36):
    """ใบไม้ ฐานอยู่ที่ (x,y) ชี้ขึ้นแล้วหมุน rot องศา — id อยู่ในกลุ่มด้านใน (ตั้ง transform-origin ที่ฐานได้: 50% 100%)"""
    w = length * width
    d = f'M0,0 C{-w},{-length*.25} {-w},{-length*.7} 0,{-length} C{w},{-length*.7} {w},{-length*.25} 0,0 Z'
    g = linb(pid + '-g', [(0, TEAL_D), (1, MINT)], 0, 1, 0, 0) if kind == 'teal' else linb(pid + '-g', [(0, TEAL), (1, MINT)], 0, 1, 0, 0)
    vein = f'<path d="M0,{-length*.12:.1f} L0,{-length*.72:.1f}" stroke="#FFFFFF" stroke-opacity=".8" stroke-width="{max(2,length*.035):.1f}" stroke-linecap="round"/>'
    return g, f'<g transform="translate({x} {y}) rotate({rot})"><g id="{pid}"><path d="{d}" fill="url(#{pid}-g)"/>{vein}</g></g>'

def heart_path(s=1):
    """หัวใจเรียบ กึ่งกลางที่ (0,0) กว้าง ~34 หน่วย (ใช้ transform scale ปรับขนาด)"""
    return 'M0,11 C-6,6 -17,-1 -17,-9 C-17,-15 -12,-19 -7,-19 C-3,-19 -1,-16 0,-14 C1,-16 3,-19 7,-19 C12,-19 17,-15 17,-9 C17,-1 6,6 0,11 Z'

def card(x, y, w, h, r=22, fill='#FFFFFF', shadow=True):
    sh = f'<rect x="{x+4}" y="{y+9}" width="{w}" height="{h}" rx="{r}" fill="{TEAL_DD}" fill-opacity=".14"/>' if shadow else ''
    return sh + f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>'

def embed(sym, pid, mode, x, y, scale, small=False):
    d, b = sym(pid, mode, small)
    return d, f'<g transform="translate({x} {y}) scale({scale})">{b}</g>'
