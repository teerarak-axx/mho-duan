import sys, os, shutil
from common import *
from symbols import SYMBOLS
from PIL import Image

OUT = os.path.join(DESIGN, 'logo')
ARCHIVE_OUT = os.path.join(DESIGN, 'archive', 'logo')   # แบบ A/B (ไม่ใช้แล้ว) — สร้างใหม่ได้ด้วย BUILD_ARCHIVE=1
DARK_BG = lin('bgd', 0, 0, 1, 1, [(0, TEAL_DD), (1, TEAL_DEEP)])

CFG = {
 'a': dict(name='A หัวใจใบไม้', thai='Prompt-SemiBold', tsize=76, tls=0),
 'b': dict(name='B ก้อนเมฆยิ้ม', thai='Mitr-Medium', tsize=74, tls=0),
 'c': dict(name='C ตัวห ฟองแชต', thai='Sarabun-Bold', tsize=84, tls=0),
 'c2': dict(name='C2 ตัวห ฟองกลมหางขวาล่าง', thai='Sarabun-Bold', tsize=84, tls=0),
}
EN_FONT = 'IBMPlexSansThai-SemiBold'

def lockup(k, mode):
    cfg = CFG[k]; sym = SYMBOLS[k]
    defs, sbody = sym(k, mode)
    SH = 100  # ความสูงสัญลักษณ์ (หน่วย svg)
    sc = SH / 120
    d_th, w_th = tp(cfg['thai'], 'หมอด่วน', cfg['tsize'])
    bx = text_bbox(font(cfg['thai']), 'หมอด่วน', cfg['tsize'])
    d_en, w_en = tp(EN_FONT, 'MHO DUAN', 25, letter_spacing=7.5)
    th_top, th_bot = bx[1], 0  # baseline ที่ 0
    gap = 16
    block_h = (-th_top) + gap + 18  # อังกฤษสูงประมาณ cap 18
    pad = 14
    sym_x = pad; sym_y = pad
    tx = pad + SH + 24
    # ศูนย์กลางบล็อกข้อความ = ศูนย์กลางสัญลักษณ์
    cy = pad + SH / 2 + 2
    top = cy - block_h / 2
    th_base = top + (-th_top)
    en_base = th_base + gap + 18
    c_top = min(pad, top - 1); c_bot = max(pad + SH, en_base + 3)
    dy = pad - c_top           # เลื่อนทุกอย่างให้เนื้อหาชิดขอบบน = pad
    sym_y += dy; th_base += dy; en_base += dy
    W = int(round(tx + max(w_th, w_en) + pad)); H = int(round(c_bot + dy + pad))
    if mode == 'light':
        c1, c2 = INK, TEAL_DD
        bg = ''
    else:
        c1, c2 = '#FFFFFF', '#BDF2DE'
        bg = ''
    body = (f'<g id="symbol" transform="translate({sym_x} {sym_y}) scale({sc:.4f})">{sbody}</g>'
            f'<path id="wordmark-th" transform="translate({tx:.1f} {th_base:.1f})" d="{d_th}" fill="{c1}"/>'
            f'<path id="wordmark-en" transform="translate({tx+2:.1f} {en_base:.1f})" d="{d_en}" fill="{c2}"/>')
    title = 'หมอด่วน Mho Duan'
    return svg_doc(W, H, body, defs, title), W, H

def symbol_svg(k, mode, small=False, vb=None):
    defs, body = SYMBOLS[k](k, mode, small)
    vb = vb or '0 0 120 120'
    x, y, w, h = vb.split()
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{64 if small else w}" height="{64 if small else h}" viewBox="{vb}" fill="none" role="img">'
            f'<title>หมอด่วน</title><defs>{defs}</defs>{body}</svg>\n')

FAV_VB = {'a': '0 0 120 120', 'b': '4 6 112 112', 'c': '0 0 120 120', 'c2': '0 0 120 120'}

def dark_png(src_svg, out, w, h, pad=0, radius=0):
    """ห่อโลโก้เวอร์ชันพื้นเข้มด้วยพื้นไล่สีเข้ม แล้วเรนเดอร์ PNG"""
    inner = open(src_svg, encoding='utf-8').read()
    html = f'''<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}
    .b{{width:{w}px;height:{h}px;background:linear-gradient(135deg,#0B7C75,#0A5C58);display:flex;align-items:center;justify-content:center;border-radius:{radius}px}}
    img{{width:{w-2*pad}px;height:auto}}</style><div class="b"><img src="{os.path.basename(src_svg)}"></div>'''
    tmp = os.path.join(os.path.dirname(src_svg), '_tmp.html'); write(tmp, html)
    render(tmp, out, w, h, transparent=False); os.remove(tmp)

def build():
    keys = ['c', 'c2'] + (['a', 'b'] if os.environ.get('BUILD_ARCHIVE') else [])
    for k in keys:
        d = os.path.join(ARCHIVE_OUT if k in 'ab' else OUT, k)
        os.makedirs(d, exist_ok=True)
        L, W, H = lockup(k, 'light'); write(f'{d}/logo-{k}.svg', L)
        D, _, _ = lockup(k, 'dark'); write(f'{d}/logo-{k}-dark.svg', D)
        write(f'{d}/symbol-{k}.svg', symbol_svg(k, 'light'))
        write(f'{d}/symbol-{k}-dark.svg', symbol_svg(k, 'dark'))
        write(f'{d}/favicon-{k}.svg', symbol_svg(k, 'light', small=True, vb=FAV_VB[k]))
        # PNG
        render(f'{d}/logo-{k}.svg', f'{d}/logo-{k}.png', W, H, transparent=True, scale=2)
        dark_png(f'{d}/logo-{k}-dark.svg', f'{d}/logo-{k}-dark-on-gradient.png', W * 2, H * 2, pad=24, radius=0)
        render(f'{d}/symbol-{k}.svg', f'{d}/symbol-{k}.png', 120, 120, transparent=True, scale=4)
        # favicon 32 + apple-touch 180
        tmp = f'{d}/_tmp.html'
        write(tmp, f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}img{{display:block;width:32px;height:32px}}</style><img src="favicon-{k}.svg">')
        render(tmp, f'{d}/favicon-{k}-32.png', 32, 32, transparent=True); os.remove(tmp)
        write(tmp, f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}img{{display:block;width:16px;height:16px}}</style><img src="favicon-{k}.svg">')
        render(tmp, f'{d}/favicon-{k}-16.png', 16, 16, transparent=True); os.remove(tmp)
        fs = open(f'{d}/favicon-{k}.svg', encoding='utf-8').read()
        html = f'''<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}
        .t{{width:180px;height:180px;background:{BG};display:flex;align-items:center;justify-content:center}}
        img{{width:132px;height:132px}}</style><div class="t"><img src="favicon-{k}.svg"></div>'''
        tmp = f'{d}/_tmp.html'; write(tmp, html)
        render(tmp, f'{d}/apple-touch-{k}-180.png', 180, 180, transparent=False); os.remove(tmp)
        test_sizes(k, d, W, H)

def test_sizes(k, d, W, H):
    sizes = [16, 24, 32, 48]
    cells = ''
    for bgc, ls in ((WHITE, 'light'), ('#0B7C75', 'dark')):
        row = f'<div class="row" style="background:{bgc}">'
        for s in sizes:
            fav = f'favicon-{k}.svg' if ls == 'light' else f'favicon-{k}-dark.svg'
            row += f'<img src="{fav}" width="{s}" height="{s}">'
        row += '<span style="width:24px"></span>'
        lg = f'logo-{k}.svg' if ls == 'light' else f'logo-{k}-dark.svg'
        for s in sizes:
            row += f'<img src="{lg}" height="{s}" style="margin-right:20px">'
        row += '</div>'
        cells += row
    html = f'''<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}
    .row{{display:flex;align-items:center;gap:16px;padding:14px 18px;height:48px}}</style>{cells}'''
    # favicon แบบพื้นเข้ม = สัญลักษณ์เวอร์ชัน dark (ใช้ในแถบนำทางสีเข้ม)
    write(f'{d}/favicon-{k}-dark.svg', symbol_svg(k, 'dark', small=True, vb=FAV_VB[k]))
    for sz in (16, 32):   # favicon โหมดมืด (แท็บเบราว์เซอร์สีเข้ม): ฟองขาว ห สีทีล
        t2 = f'{d}/_tmp2.html'
        write(t2, f'<!doctype html><meta charset="utf-8"><style>html,body{{margin:0}}img{{display:block;width:{sz}px;height:{sz}px}}</style><img src="favicon-{k}-dark.svg">')
        render(t2, f'{d}/favicon-{k}-dark-{sz}.png', sz, sz, transparent=True); os.remove(t2)
    tmp = f'{d}/_tmp.html'; write(tmp, html)
    pw = 18 + 3*0 + 640
    render(tmp, f'{d}/_t1.png', 840, 152, transparent=False); os.remove(tmp)
    im = Image.open(f'{d}/_t1.png').convert('RGB')
    z = im.resize((im.width * 3, im.height * 3), Image.NEAREST)
    canvas = Image.new('RGB', (z.width, im.height + z.height + 30), (243, 251, 249))
    canvas.paste(im, (0, 0)); canvas.paste(z, (0, im.height + 30))
    canvas.save(f'{d}/test-sizes-{k}.png'); os.remove(f'{d}/_t1.png')
    os.remove(f'{d}/favicon-{k}-dark.svg') if False else None

if __name__ == '__main__':
    build()
