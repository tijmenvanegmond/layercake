"""Redraw the digits 2, 3 and 5 in Pixelify Sans (400 and 700) so 2, 3, 8 and 5, S stop blurring together at small sizes and
in bold: the 2 gets a stair diagonal and a flat bottom bar, the 3 square left ends and a short middle bar,
the 5 a flat square top.
Run on the original files: python3 fix-digits.py <fonts dir>"""
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.ttGlyphPen import TTGlyphPen

RECTS = {  # (x0, y0, x1, y1) in font units, per digit and weight
  "2": {"400": [(151, 540, 433, 631), (60, 440, 161, 540), (423, 359, 525, 540),
                (333, 270, 433, 359), (242, 179, 342, 270), (151, 88, 251, 179), (60, -12, 525, 88)],
        "700": [(149, 552, 453, 638), (61, 416, 188, 552), (414, 381, 542, 552),
                (326, 297, 453, 381), (238, 211, 365, 297), (150, 125, 277, 211), (61, -11, 542, 125)]},
  "3": {"400": [(60, 540, 433, 631), (423, 359, 525, 540), (242, 260, 433, 359), (423, 88, 525, 260), (60, -12, 433, 88)],
        "700": [(61, 552, 453, 638), (414, 381, 542, 552), (238, 246, 453, 381), (414, 125, 542, 246), (61, -11, 453, 125)]},
  "5": {"400": [(60, 540, 525, 631), (60, 359, 161, 540), (60, 260, 433, 359), (423, 88, 525, 260), (60, -12, 433, 88)],
        "700": [(61, 552, 542, 638), (61, 381, 188, 552), (61, 246, 453, 381), (414, 125, 542, 246), (61, -11, 453, 125)]},
}

def draw(f, ch, rects):
  pen = TTGlyphPen(None)
  for x0, y0, x1, y1 in rects:  # clockwise, as TrueType wants
    pen.moveTo((x0, y0)); pen.lineTo((x0, y1)); pen.lineTo((x1, y1)); pen.lineTo((x1, y0)); pen.closePath()
  name = f.getBestCmap()[ord(ch)]
  g = pen.glyph(); g.recalcBounds(f["glyf"])
  f["glyf"][name] = g
  f["hmtx"][name] = (f["hmtx"][name][0], g.xMin)

for w in ("400", "700"):
  path = f"{sys.argv[1]}/pixelify-sans-{w}.woff2"
  f = TTFont(path)
  for ch, by_weight in RECTS.items():
    draw(f, ch, by_weight[w])
  f.flavor = "woff2"; f.save(path)
  print("patched", path)
