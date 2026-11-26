#!/bin/bash
# สร้างทุกอย่างใหม่: SVG + PNG ทั้งหมดของ design/
# ต้องมี: python3 + pip install uharfbuzz fonttools pillow (แนะนำ venv) และ google-chrome
set -e
cd "$(dirname "$0")"
PY=${PY:-python3}
$PY build_logos.py          # โลโก้ C + C2 (A/B อยู่ archive/ — สร้างใหม่ด้วย BUILD_ARCHIVE=1) + favicon 16/32 + ภาพทดสอบย่อ
$PY build_hero.py           # hero-1/2.svg (โลโก้ C) + hero-1/2-c2.svg
$PY build_icons.py          # ไอคอน 6 ชิ้น
$PY build_illus_png.py      # PNG ของภาพประกอบ + preview-illustrations.png
$PY build_preview_logos.py  # preview-c-vs-c2.png + preview-favicons.png
$PY build_og.py             # og-image.png (C) + og-image-c2.png
$PY build_tile.py           # style-tile.png
rm -f ../_*.html
