import os, subprocess, textwrap
from textpath import text_path, text_bbox

HERE = os.path.dirname(os.path.abspath(__file__))
DESIGN = os.path.dirname(HERE)
FONTS = os.path.join(DESIGN, 'fonts')
def font(name): return os.path.join(FONTS, name + '.ttf')

TEAL='#23C0B6'; MINT='#6BE2A8'; TEAL_D='#0E8F87'; TEAL_DD='#0B7C75'; TEAL_DEEP='#0A5C58'
INK='#0B3B38'; AMBER='#FFC24B'; BG='#F3FBF9'; MINT_SOFT='#E3F7F2'; WHITE='#FFFFFF'

def svg_doc(w, h, body, defs='', title=None, extra_attrs=''):
    t = f'<title>{title}</title>' if title else ''
    d = f'<defs>{defs}</defs>' if defs else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}" '
            f'fill="none" role="img" {extra_attrs}>{t}{d}{body}</svg>\n')

def lin(id_, x1, y1, x2, y2, stops):
    s = ''.join(f'<stop offset="{o}" stop-color="{c}"/>' for o, c in stops)
    return f'<linearGradient id="{id_}" gradientUnits="userSpaceOnUse" x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}">{s}</linearGradient>'

def write(path, s):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8') as f: f.write(s)

def render(src, out, w, h, transparent=True, scale=1):
    """Chrome headless: SVG/HTML -> PNG"""
    args = ['google-chrome', '--headless=new', '--no-sandbox', '--hide-scrollbars',
            '--virtual-time-budget=5000', f'--window-size={w},{h}', f'--force-device-scale-factor={scale}',
            f'--screenshot={out}']
    if transparent: args.append('--default-background-color=00000000')
    args.append('file://' + os.path.abspath(src))
    os.makedirs(os.path.dirname(out), exist_ok=True)
    r = subprocess.run(args, capture_output=True, text=True, timeout=120)
    if not os.path.exists(out): print(r.stderr[-500:])

def tp(fontname, text, size, **kw):
    return text_path(font(fontname), text, size, **kw)
