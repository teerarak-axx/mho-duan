"""แปลงข้อความ (ไทย/ละติน) เป็นเส้น SVG path ด้วย HarfBuzz (จัดสระ/วรรณยุกต์ถูกต้อง) + fontTools
ใช้: from textpath import text_path ; d, width = text_path(font_path, "หมอด่วน", size)
ได้ path 'd' ที่เส้นฐาน y=0 เริ่ม x=0 (y ลงล่างเป็นบวก)
"""
import uharfbuzz as hb
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

_cache = {}

def _load(path):
    if path not in _cache:
        blob = hb.Blob.from_file_path(path)
        face = hb.Face(blob)
        font = hb.Font(face)
        tt = TTFont(path)
        _cache[path] = (font, tt, tt.getGlyphSet(), face.upem)
    return _cache[path]

def text_path(font_path, text, size, letter_spacing=0.0, features=None):
    font, tt, gs, upem = _load(font_path)
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(font, buf, features or {"kern": True, "liga": True, "ccmp": True, "mark": True, "mkmk": True})
    order = tt.getGlyphOrder()
    s = size / upem
    x = 0.0
    parts = []
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = order[info.codepoint]
        pen = SVGPathPen(gs, ntos=lambda v: ("%.2f" % v).rstrip("0").rstrip("."))
        tp = TransformPen(pen, (s, 0, 0, -s, x + pos.x_offset * s, -pos.y_offset * s))
        gs[name].draw(tp)
        parts.append(pen.getCommands())
        x += pos.x_advance * s + letter_spacing
    return " ".join(p for p in parts if p), x - letter_spacing

def text_bbox(font_path, text, size):
    """ขอบเขตจริงของเส้น (x0,y0,x1,y1) ใช้จัดกึ่งกลาง"""
    from fontTools.pens.boundsPen import BoundsPen
    font, tt, gs, upem = _load(font_path)
    buf = hb.Buffer(); buf.add_str(text); buf.guess_segment_properties()
    hb.shape(font, buf, {"kern": True, "ccmp": True, "mark": True, "mkmk": True})
    order = tt.getGlyphOrder(); s = size / upem; x = 0.0
    xs0=ys0=1e9; xs1=ys1=-1e9
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        bp = BoundsPen(gs); gs[order[info.codepoint]].draw(bp)
        if bp.bounds:
            a,b,c,d = bp.bounds
            ox = x + pos.x_offset*s; oy = pos.y_offset*s
            xs0=min(xs0, ox+a*s); xs1=max(xs1, ox+c*s)
            ys0=min(ys0, -(oy+d*s)); ys1=max(ys1, -(oy+b*s))
        x += pos.x_advance*s
    return xs0, ys0, xs1, ys1
