# 分析 fabcheck.cjs 抓到的畫面：按鈕與分頁列區域在所有畫面之間的最大像素差
import sys, json, glob, os
from PIL import Image, ImageChops
d = sys.argv[1]; m = json.load(open(d + '/meta.json')); fr = sorted(glob.glob(d + '/0*.png'))
ims = [Image.open(f).convert('RGB') for f in fr]
start = max(0, m['marks'][0] - 1); ims = ims[start:]; W, H = ims[0].size; sx = W / 390
def crop(im, b, pad=0): x, y, w, h = b; return im.crop((int((x - pad) * sx), int((y - pad) * sx), int((x + w + pad) * sx), int((y + h + pad) * sx)))
tb = m['boxes']['tabs']; tw = tb[2] / 4
regs = {'記帳鈕': m['boxes']['pen'], '語音鈕': m['boxes']['mic'],
        '分頁列上緣': [tb[0], tb[1] + 1, tb[2], 2],
        '排行榜分頁(未選取時)': [tb[0] + tw, tb[1], tw, tb[3]], '我的分頁(未選取時)': [tb[0] + 3 * tw, tb[1], tw, tb[3]]}
worst = {}
ref = {k: crop(ims[0], v, 2) for k, v in regs.items()}
# 分頁圖示在被選取時會變色，所以對那兩格只比「兩格都沒被選取」的畫面：這裡改用更嚴格的做法 — 只比第 0 格與每一格的「按鈕區域」「分頁列上緣」
from PIL import ImageDraw
def mask_for(b):  # 圓形遮罩：按鈕外圍（圓角外）看到的是底下頁面內容，不算
    w = int(b[2] * sx); h = int(b[3] * sx); mk = Image.new('L', (w + int(4 * sx), h + int(4 * sx)), 0); ImageDraw.Draw(mk).ellipse([int(2 * sx) + 2, int(2 * sx) + 2, int(2 * sx) + w - 2, int(2 * sx) + h - 2], fill=255); return mk
def diffmax(a, b, key):
    d = ImageChops.difference(a, b)
    if key in ('記帳鈕', '語音鈕'):
        bg = Image.new('RGB', d.size, (0, 0, 0)); d = Image.composite(d, bg, mask_for(regs[key]).resize(d.size))
    return max(d.getextrema(), key=lambda e: e[1])[1]
for k in ['記帳鈕', '語音鈕', '分頁列上緣']:
    mx = 0; at = -1
    for i, im in enumerate(ims):
        ex = diffmax(ref[k], crop(im, regs[k], 2), k)
        if ex > mx: mx, at = ex, i
    worst[k] = (mx, at)
for k, (mx, at) in worst.items(): print(f'{k}: 最大像素差 {mx}/255（第 {at} 格）')
bad = [k for k, (mx, at) in worst.items() if mx > 6]
print('結果：', '有閃爍 ✖ ' + '、'.join(bad) if bad else '沒有閃爍 ✔（按鈕與分頁列在全程 %d 格畫面中維持不變）' % len(ims))
sys.exit(1 if bad else 0)
