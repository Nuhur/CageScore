"""Draws the CageScore logo: a C shaped like the end of a cage, fencing inside
it, and a ball flying out of its mouth. Writes the SVGs and the Windows icon.

    python tools/make_logo.py        (needs playwright and pillow)
"""
import asyncio
import io
import math
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GREEN, WHITE, DARK = "#1fd36e", "#ffffff", "#0b0f13"


def ball(cx, cy, r, detail=True):
    """A classic football: one patch in the middle, five on the edge."""
    P = lambda a, d: (cx + r * d * math.cos(a), cy + r * d * math.sin(a))
    pts = lambda ps: " ".join(f"{x:.1f},{y:.1f}" for x, y in ps)
    turn = [-math.pi / 2 + .25 + i * 2 * math.pi / 5 for i in range(5)]
    inner = .4 if detail else .46
    out = f'<circle cx="{cx}" cy="{cy}" r="{r}" fill="{WHITE}"/><clipPath id="b"><circle cx="{cx}" cy="{cy}" r="{r}"/></clipPath><g clip-path="url(#b)" fill="{DARK}" stroke="{DARK}" stroke-linejoin="round" stroke-width="{r * .05:.1f}">'
    out += f'<polygon points="{pts(P(a, inner) for a in turn)}"/>'
    for a in turn:
        x1, y1 = P(a, inner)
        x2, y2 = P(a, .74)
        out += f'<path d="M{x1:.1f} {y1:.1f}L{x2:.1f} {y2:.1f}" stroke-width="{r * (.075 if detail else .11):.1f}"/>'
        out += f'<polygon points="{pts([P(a, .72), P(a + .34, .88), P(a + .3, 1.15), P(a - .3, 1.15), P(a - .34, .88)])}"/>'
        if detail:
            (x3, y3), (x4, y4) = P(a + .34, .88), P(a + 2 * math.pi / 5 - .34, .88)
            out += f'<path d="M{x3:.1f} {y3:.1f}L{x4:.1f} {y4:.1f}" stroke-width="{r * .06:.1f}"/>'
    ring = r * (.05 if detail else .1)      # keeps the edge crisp where a dark patch meets the dark tile
    return out + f'</g><circle cx="{cx}" cy="{cy}" r="{r - ring / 2:.1f}" fill="none" stroke="{WHITE}" stroke-width="{ring:.1f}"/>'


def mark(detail=True, tile=True):
    c = "M392 141H226L150 217V295L226 371H330"
    w = 66 if detail else 80
    mesh = ""
    if detail:
        lines = "".join(f"M{x} 160l200 200M{x} 360l200 -200" for x in range(20, 420, 40))
        mesh = f'<clipPath id="m"><path d="M240 174H400V338H240L183 281V231Z"/></clipPath><path clip-path="url(#m)" d="{lines}" fill="none" stroke="url(#f)" stroke-width="6.5"/>'
    bx, by, br = (366, 330, 84) if detail else (362, 326, 100)
    back = f'<rect width="512" height="512" rx="116" fill="{DARK}"/><rect width="512" height="512" rx="116" fill="url(#g)"/>' if tile else ""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>
<radialGradient id="g" cx=".08" cy=".04" r=".85"><stop stop-color="#0f7a43" stop-opacity=".85"/><stop offset="1" stop-color="#0f7a43" stop-opacity="0"/></radialGradient>
<linearGradient id="f" gradientUnits="userSpaceOnUse" x1="190" x2="425"><stop stop-color="{GREEN}"/><stop offset=".5" stop-color="{GREEN}"/><stop offset="1" stop-color="{GREEN}" stop-opacity="0"/></linearGradient>
<mask id="k"><rect width="600" height="512" fill="#fff"/><circle cx="{bx + 0}" cy="{by}" r="{br + (17 if detail else 26)}" fill="#000"/></mask></defs>
{back}<g mask="url(#k)"><g transform="translate(66 0) skewX(-14)">{mesh}<path d="{c}" fill="none" stroke="{WHITE}" stroke-width="{w}" stroke-linejoin="round"/></g></g>
{ball(bx, by, br, detail)}</svg>'''


async def main():
    from PIL import Image
    from playwright.async_api import async_playwright
    big, small = mark(True), mark(False)
    (ROOT / "app/static/icon.svg").write_text(big)
    (ROOT / "app/static/icon-small.svg").write_text(small)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        g = await b.new_page()

        async def draw(svg, s):
            await g.set_viewport_size({"width": s, "height": s})
            await g.set_content(f"<style>body{{margin:0;background:transparent}}svg{{width:{s}px;height:{s}px;display:block}}</style>{svg}")
            return Image.open(io.BytesIO(await g.screenshot(omit_background=True))).convert("RGBA")

        out = ROOT / "desktop/build"
        out.mkdir(parents=True, exist_ok=True)
        (await draw(big, 512)).save(out / "icon.png")
        sizes = {s: await draw(small if s <= 48 else big, s) for s in (16, 20, 24, 32, 40, 48, 64, 128, 256)}
        sizes[256].save(out / "icon.ico", sizes=[(s, s) for s in sizes], append_images=[i for s, i in sizes.items() if s != 256])
        await b.close()


if __name__ == "__main__":
    asyncio.run(main())
