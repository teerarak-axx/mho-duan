from common import *
from parts import *
from symbols import symbol_c, _ha
from build_hero import camera_icon, phone_icon, chat_icon
import os
OUT = os.path.join(DESIGN, 'illustrations', 'icons')

def wrap(pid, title, body, defs=''):
    g = linb(pid + '-g', [(0, TEAL_D), (1, TEAL)]) + linb(pid + '-m', [(0, TEAL), (1, MINT)]) + linb(pid + '-v', [(0, TEAL_DD), (1, TEAL_D)])
    tile = f'<rect id="{pid}-tile" width="160" height="160" rx="46" fill="{MINT_SOFT}"/>'
    return svg_doc(160, 160, tile + body, g + defs, title)

def icon_schedule():
    p = 'ic-schedule'
    b = [f'<rect x="38" y="52" width="88" height="86" rx="18" fill="{TEAL_DD}" fill-opacity=".14"/>',
         '<rect x="34" y="44" width="88" height="86" rx="18" fill="#FFFFFF"/>',
         f'<path d="M34,62 Q34,44 52,44 H104 Q122,44 122,62 V72 H34 Z" fill="url(#{p}-v)"/>',
         f'<rect x="54" y="34" width="9" height="20" rx="4.5" fill="{INK}"/><rect x="93" y="34" width="9" height="20" rx="4.5" fill="{INK}"/>']
    for cx, cy in ((54, 90), (78, 90), (102, 90), (54, 112), (78, 112)):
        b.append(f'<circle cx="{cx}" cy="{cy}" r="7" fill="{MINT_SOFT}"/>')
    b.append(f'<g id="{p}-clock"><circle cx="112" cy="116" r="26" fill="#FFFFFF"/><circle cx="112" cy="116" r="21" fill="{AMBER}"/>'
             f'<path d="M112,104 V117 L121,123" stroke="{INK}" stroke-width="4.5" stroke-linecap="round" stroke-linejoin="round"/></g>')
    return wrap(p, 'นัดหมายวันและเวลา', ''.join(b))

def icon_chat():
    p = 'ic-chat'
    b = [f'<path d="M26,56 Q26,32 50,32 H88 Q112,32 112,56 V68 Q112,92 88,92 H64 L42,110 L46,91 Q26,88 26,68 Z" fill="url(#{p}-g)"/>',
         '<rect x="44" y="52" width="50" height="9" rx="4.5" fill="#FFFFFF"/><rect x="44" y="68" width="32" height="9" rx="4.5" fill="#FFFFFF" fill-opacity=".85"/>',
         f'<g id="{p}-reply"><path d="M82,92 Q82,74 100,74 H120 Q138,74 138,92 V102 Q138,120 120,120 H118 L128,136 L106,120 H100 Q82,120 82,102 Z" fill="{AMBER}" transform="translate(0 4)"/>'
         f'<circle cx="98" cy="104" r="5" fill="{INK}"/><circle cx="110" cy="104" r="5" fill="{INK}"/><circle cx="122" cy="104" r="5" fill="{INK}"/></g>']
    return wrap(p, 'แชตกับเจ้าหน้าที่', ''.join(b))

def icon_search():
    p = 'ic-search'
    gd, (gx0, gy0, gx1, gy1) = _ha(60)          # ตัวอักษร ห (Sarabun Bold) อยู่กลางแว่นขยาย = "ค้นหาด้วยคำ"
    gx = 68 - (gx0 + gx1) / 2; gy = 70 - (gy0 + gy1) / 2
    d = ''
    sym = f'<path id="{p}-glyph" transform="translate({gx:.2f} {gy:.2f})" d="{gd}" fill="{TEAL_DD}"/>'
    b = [f'<rect x="92" y="22" width="40" height="16" rx="8" fill="#FFFFFF"/><rect x="100" y="28" width="16" height="4" rx="2" fill="{TEAL}"/>',
         f'<circle cx="68" cy="70" r="36" fill="#FFFFFF"/>',
         f'<circle cx="68" cy="70" r="36" stroke="url(#{p}-g)" stroke-width="12"/>',
         f'<path id="{p}-handle" d="M96,98 L126,128" stroke="{AMBER}" stroke-width="16" stroke-linecap="round"/>',
         sym,
         sparkle(p + '-sp', 124, 56, 9, TEAL)]
    return wrap(p, 'ค้นหาด้วยคำ', ''.join(b), d)

def icon_channel():
    p = 'ic-channel'
    b = [f'<circle cx="80" cy="68" r="38" fill="{TEAL_DD}" fill-opacity=".14" transform="translate(3 6)"/>',
         f'<circle cx="80" cy="68" r="38" fill="url(#{p}-g)"/>',
         f'<circle cx="80" cy="68" r="45" stroke="{AMBER}" stroke-width="4.5"/>',
         camera_icon(80, 68, 1.75),
         f'<g id="{p}-check"><circle cx="122" cy="32" r="14" fill="{AMBER}"/><path d="M115.5,32.5 L120.5,37.5 L129,27.5" stroke="{INK}" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"/></g>',
         f'<circle cx="46" cy="130" r="22" fill="#FFFFFF"/>', phone_icon(46, 130, 1.0, TEAL_DD),
         f'<circle cx="114" cy="130" r="22" fill="#FFFFFF"/>', chat_icon(114, 130, 1.0, TEAL_DD)]
    return wrap(p, 'เลือกช่องทางปรึกษา วิดีโอ โทร แชต', ''.join(b))

def icon_records():
    p = 'ic-records'
    b = [f'<rect x="46" y="38" width="76" height="106" rx="18" fill="{TEAL_DD}" fill-opacity=".14"/>',
         '<rect x="40" y="30" width="76" height="106" rx="18" fill="#FFFFFF"/>',
         f'<rect x="58" y="20" width="40" height="22" rx="11" fill="url(#{p}-v)"/><circle cx="78" cy="31" r="4" fill="#FFFFFF"/>',
         f'<path d="M54,76 H66 L72,62 L82,92 L90,70 L94,76 H104" stroke="{TEAL}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>',
         f'<rect x="54" y="102" width="46" height="8" rx="4" fill="{INK}" fill-opacity=".2"/><rect x="54" y="117" width="30" height="7" rx="3.5" fill="{INK}" fill-opacity=".12"/>',
         f'<g id="{p}-heart"><circle cx="116" cy="118" r="25" fill="#FFFFFF"/><circle cx="116" cy="118" r="20" fill="{AMBER}"/><path transform="translate(116 121) scale(.9)" d="{heart_path(1)}" fill="{INK}"/></g>']
    return wrap(p, 'เก็บข้อมูลสุขภาพ', ''.join(b))

def icon_coverage():
    p = 'ic-coverage'
    b = [f'<g transform="rotate(9 118 76)"><rect x="92" y="38" width="48" height="66" rx="12" fill="#FFFFFF"/><rect x="102" y="52" width="26" height="7" rx="3.5" fill="{TEAL}" fill-opacity=".45"/><rect x="102" y="66" width="20" height="7" rx="3.5" fill="{TEAL}" fill-opacity=".3"/></g>',
         f'<path d="M62,24 L100,38 V74 C100,100 84,114 62,126 C40,114 24,100 24,74 V38 Z" fill="{TEAL_DD}" fill-opacity=".14" transform="translate(4 6)"/>',
         f'<path id="{p}-shield" d="M62,24 L100,38 V74 C100,100 84,114 62,126 C40,114 24,100 24,74 V38 Z" fill="url(#{p}-g)"/>',
         '<path d="M44,76 L57,89 L82,60" stroke="#FFFFFF" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>',
         f'<g id="{p}-coin"><circle cx="112" cy="116" r="26" fill="#FFFFFF"/><circle cx="112" cy="116" r="21" fill="{AMBER}"/><circle cx="112" cy="116" r="14" stroke="{INK}" stroke-opacity=".35" stroke-width="3"/>'
         f'<path d="M105,116 H119 M112,108 V124" stroke="{INK}" stroke-width="0"/></g>']
    return wrap(p, 'สิทธิและการเคลมแบบทั่วไป', ''.join(b))

ICONS = {
  'icon-1-schedule': icon_schedule, 'icon-2-chat': icon_chat, 'icon-3-search': icon_search,
  'icon-4-channel': icon_channel, 'icon-5-records': icon_records, 'icon-6-coverage': icon_coverage,
}
if __name__ == '__main__':
    for name, fn in ICONS.items():
        write(f'{OUT}/{name}.svg', fn())
