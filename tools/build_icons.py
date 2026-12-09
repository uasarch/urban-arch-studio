"""Build the website icons (browser tab, phone home screen) from the studio's own logo.

The letters U, A and S are cut from the logo image (URBAN, ARCH, STUDIO), so the icon uses the
same lettering as the logo, between the same two lines.

    python tools/build_icons.py            # writes the icons (assets/ and the site root)
    python tools/build_icons.py --preview DIR   # writes a preview sheet of the variants into DIR
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
LOGO = ROOT / 'assets/uploads/2023/05/Untitled-design-2026-03-09T163347.533.png'
# x ranges of the letters in the logo image (2560 x 253)
GLYPHS = {'U': (213, 335), 'A': (1000, 1125), 'S': (1658, 1780)}
DARK, LIGHT = (1, 12, 17), (255, 255, 255)  # the site's ink colour and white


def glyph_mask(ch):
    """The letter as an alpha mask (white = ink), trimmed to its ink."""
    im = Image.open(LOGO).convert('LA')
    x0, x1 = GLYPHS[ch]
    crop = im.crop((x0 - 4, 30, x1 + 5, 225))
    l, a = crop.split()
    ink = Image.eval(l, lambda v: 255 - v)  # dark pixels become ink
    mask = Image.composite(ink, Image.new('L', crop.size, 0), a)
    return mask.crop(mask.getbbox())


def draw_icon(size, variant, scale=8):
    """variant: 'dark' (white lettering on the ink colour) or 'light' (ink lettering on white).
    Drawn at scale x the size and shrunk, for smooth edges."""
    S = size * scale
    bg, fg = (DARK, LIGHT) if variant == 'dark' else (LIGHT, DARK)
    small = size <= 48  # browser-tab sizes: rounded corners, bolder and bigger lettering, so it reads at 16-32 px
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(img).rounded_rectangle((0, 0, S - 1, S - 1), radius=S * (0.14 if small else 0), fill=bg + (255,))
    letters = [glyph_mask(c) for c in 'UAS']
    pad = S * (0.07 if small else 0.14)
    gap = S * (0.03 if small else 0.035)
    line_w = max(1, round(S * (0.07 if small else 0.045)))
    text_h = S * (0.44 if small else 0.34)
    widths = [m.width * text_h / m.height for m in letters]
    total = sum(widths) + gap * 2
    if total > S - 2 * pad:  # fit the width
        k = (S - 2 * pad) / total
        text_h *= k; widths = [w * k for w in widths]; gap *= k; total = S - 2 * pad
    x = (S - total) / 2
    y = (S - text_h) / 2
    for m, w in zip(letters, widths):
        g = m.resize((max(1, round(w)), max(1, round(text_h))), Image.LANCZOS)
        if small:  # thicken the strokes a little
            g = g.filter(ImageFilter.MaxFilter(2 * round(S / size * 0.35) + 1))
        img.paste(Image.new('RGBA', g.size, fg + (255,)), (round(x), round(y)), g)
        x += w + gap
    d = ImageDraw.Draw(img)
    space = S * (0.08 if small else 0.12)  # between the lettering and each line
    lx0, lx1 = (S - total) / 2, (S + total) / 2
    for ly in (y - space - line_w / 2, y + text_h + space - line_w / 2):
        d.rounded_rectangle((lx0, ly, lx1, ly + line_w), radius=line_w / 2, fill=fg + (255,))
    return img.resize((size, size), Image.LANCZOS)


def preview(out):
    out = Path(out)
    sheet = Image.new('RGB', (900, 420), (236, 236, 236))
    d = ImageDraw.Draw(sheet)
    for row, v in enumerate(('dark', 'light')):
        x = 30
        d.text((30, 20 + row * 200), f'Option {row + 1}: {v}', fill=(0, 0, 0))
        for s in (16, 32, 64, 180):
            ic = draw_icon(s, v)
            big = ic.resize((s * 2, s * 2), Image.NEAREST) if s <= 32 else ic  # tiny ones enlarged to see pixels
            sheet.paste(ic, (x, 50 + row * 200)); x += s + 20
            if s <= 32:
                sheet.paste(big, (x, 50 + row * 200)); x += s * 2 + 30
    sheet.save(out / 'icon-preview.png')
    print('preview:', out / 'icon-preview.png')


def png_b64(img):
    import base64, io
    b = io.BytesIO(); img.save(b, 'PNG', optimize=True)
    return base64.b64encode(b.getvalue()).decode()


def build():
    """Both icons: 'light' (black lettering on white) for the light theme, 'dark' (white on near-black) for dark.
    assets/favicon.svg holds both and follows the device setting; script.js swaps in favicon-light.svg or
    favicon-dark.svg to match the site's own light/dark switch."""
    a = ROOT / 'assets'
    tab = {v: png_b64(draw_icon(48, v)) for v in ('light', 'dark')}  # the tab-size drawing (bolder lettering)
    img = lambda v, extra='': f'<image{extra} width="48" height="48" href="data:image/png;base64,{tab[v]}"/>'
    head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">'
    for v in ('light', 'dark'):
        (a / f'favicon-{v}.svg').write_text(head + img(v) + '</svg>', encoding='utf-8')
    (a / 'favicon.svg').write_text(
        head + '<style>.d{display:none}@media (prefers-color-scheme:dark){.l{display:none}.d{display:inline}}</style>'
        + img('light', ' class="l"') + img('dark', ' class="d"') + '</svg>', encoding='utf-8')
    # browsers that don't take SVG icons look for these at the site root; phones use the dark one
    ico = [draw_icon(s, 'dark') for s in (16, 32, 48)]
    ico[2].save(ROOT / 'favicon.ico', sizes=[(16, 16), (32, 32), (48, 48)], append_images=ico[:2])
    draw_icon(180, 'dark').convert('RGB').save(ROOT / 'apple-touch-icon.png')
    draw_icon(512, 'dark').convert('RGB').save(a / 'icon-512.png')  # the studio logo for Google (structured data)
    print('written: assets/favicon.svg, favicon-light.svg, favicon-dark.svg, icon-512.png; favicon.ico, apple-touch-icon.png')


if __name__ == '__main__':
    if len(sys.argv) > 2 and sys.argv[1] == '--preview':
        preview(sys.argv[2])
    else:
        build()
