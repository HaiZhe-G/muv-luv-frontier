# -*- coding: utf-8 -*-
"""构建网页用美术资源：裁剪/去白底/生成头像与战场场景。"""
import os, glob, json
from PIL import Image, ImageDraw, ImageOps

ROOT = 'assets'
os.makedirs(ROOT + '/sprites/mecha', exist_ok=True)
os.makedirs(ROOT + '/sprites/beta', exist_ok=True)
os.makedirs(ROOT + '/portraits', exist_ok=True)
os.makedirs(ROOT + '/scenes', exist_ok=True)
os.makedirs(ROOT + '/icons', exist_ok=True)

def remove_white(im):
    im = im.convert('RGBA')
    w, h = im.size
    for xy in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
        p = im.getpixel(xy)
        if p[0] > 225 and p[1] > 225 and p[2] > 225:
            ImageDraw.floodfill(im, xy, (0, 0, 0, 0), thresh=45)
    px = im.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 240 and g > 240 and b > 240:
                px[x, y] = (0, 0, 0, 0)
    return im

def trim(im):
    im = im.convert('RGBA')
    bbox = im.getbbox()
    return im.crop(bbox) if bbox else im

def save_sprite(src, dst, height):
    im = Image.open(src).convert('RGBA')
    if im.getextrema()[3][0] > 250:  # 全不透明，尝试去白底
        im = remove_white(im)
    im = trim(im)
    if im.height > height:
        im = im.resize((max(1, round(im.width * height / im.height)), height), Image.LANCZOS)
    im.save(dst, optimize=True)
    return im.size

mecha = {}
for f in sorted(glob.glob(ROOT + '/mecha/*')):
    key = os.path.splitext(os.path.basename(f))[0]
    dst = f'{ROOT}/sprites/mecha/{key}.png'
    mecha[key] = save_sprite(f, dst, 260)
beta = {}
for f in sorted(glob.glob(ROOT + '/beta/*')):
    key = os.path.splitext(os.path.basename(f))[0]
    dst = f'{ROOT}/sprites/beta/{key}.png'
    beta[key] = save_sprite(f, dst, 230)

# 头像：取上半身/头部方形
ports = {}
for f in sorted(glob.glob(ROOT + '/pilots/*')):
    key = os.path.splitext(os.path.basename(f))[0]
    im = Image.open(f).convert('RGBA')
    bbox = im.getbbox() or (0, 0, im.width, im.height)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    side = max(80, int(h * 0.34))
    cx = (bbox[0] + bbox[2]) // 2
    top = bbox[1] + int(h * 0.02)
    box = (cx - side // 2, top, cx + side // 2, top + side)
    crop = im.crop(box)
    crop = ImageOps.pad(crop, (256, 256), color=(0, 0, 0, 0), method=Image.LANCZOS)
    dst = f'{ROOT}/portraits/{key}.png'
    crop.save(dst, optimize=True)
    ports[key] = dst

# 场景 16:9
scene_map = {
    'battle_field': ROOT + '/bg/scene3.jpg',
    'battle_field2': ROOT + '/bg/scene2.png',
    'hive': ROOT + '/bg/scene2.png',
    'space': ROOT + '/bg/lucifer.jpg',
    'base_map': ROOT + '/bg/yokohama.png',
    'hangar': ROOT + '/bg/scene5.jpg',
    'tactical': ROOT + '/org/beta.png',
    'warrior': ROOT + '/bg/scene1.png',
}
scenes = {}
for name, src in scene_map.items():
    if not os.path.exists(src):
        continue
    im = Image.open(src).convert('RGB')
    im = ImageOps.fit(im, (1280, 720), method=Image.LANCZOS)
    dst = f'{ROOT}/scenes/{name}.jpg'
    im.save(dst, quality=84, optimize=True)
    scenes[name] = dst

# 组织图标
icons = {}
for name in ['un', 'alt4', 'beta', 'yokohama']:
    src = f'{ROOT}/org/{name}.png'
    if os.path.exists(src):
        im = Image.open(src).convert('RGB')
        im = ImageOps.fit(im, (256, 256), method=Image.LANCZOS)
        dst = f'{ROOT}/icons/{name}.jpg'
        im.save(dst, quality=86)
        icons[name] = dst

out = {'sprites': {'mecha': mecha, 'beta': beta}, 'portraits': ports, 'scenes': scenes, 'icons': icons}
json.dump(out, open(ROOT + '/built.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
print('mecha', len(mecha), 'beta', len(beta), 'portraits', len(ports), 'scenes', len(scenes), 'icons', len(icons))

# 头像验收拼图
items = list(ports.items())
cols = 5
cw = 190
rows = (len(items) + cols - 1) // cols
sheet = Image.new('RGB', (cw * cols, cw * rows), (28, 28, 28))
d = ImageDraw.Draw(sheet)
for i, (k, p) in enumerate(items):
    im = Image.open(p).convert('RGBA').resize((160, 160), Image.LANCZOS)
    x = (i % cols) * cw + 15
    y = (i // cols) * cw + 24
    bg = Image.new('RGBA', im.size, (240, 240, 240, 255))
    bg.alpha_composite(im)
    sheet.paste(bg.convert('RGB'), (x, y))
    d.text(((i % cols) * cw + 10, (i // cols) * cw + 5), k, fill=(255, 255, 255))
sheet.save('_contact_portraits.jpg', quality=85)
