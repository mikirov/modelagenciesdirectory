"""Draws the MAD. logo outlines from measurements of the brand sheet and writes outlines.json.

"MAD." is redrawn with straight edges and fitted curves from sub-pixel edge
measurements of brand-sheet-2026-12.png. The small lines are Bodoni Moda outlines,
set to the size, width and position they have on the sheet.
Coordinates are pixels of the 1536 x 1024 sheet.

Usage: pip install numpy fonttools brotli && python3 draw-logo.py
"""
import json
from pathlib import Path

import numpy as np
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

HERE = Path(__file__).resolve().parent
def bez(p,t): 
    p=np.array(p,float); t=t[:,None]; return (1-t)**3*p[0]+3*(1-t)**2*t*p[1]+3*(1-t)*t*t*p[2]+t**3*p[3]
def fit(a,ta,b,tb,pts):
    a,b=np.array(a,float),np.array(b,float); ta=np.array(ta,float)/np.hypot(*ta); tb=np.array(tb,float)/np.hypot(*tb)
    pts=np.array(pts,float); L=np.hypot(*(b-a)); T=np.linspace(0,1,200)
    def err(h):
        c=bez([a,a+ta*h[0],b-tb*h[1],b],T); return sum(((c-q)**2).sum(1).min() for q in pts)
    best=(1e9,None)
    for r in np.linspace(.05,1.1,22):
        for s in np.linspace(.05,1.1,22):
            e=err((r*L,s*L)); best=min(best,(e,(r*L,s*L)))
    h=np.array(best[1]);st=.05*L
    while st>1e-3:
        moved=False
        for d in ((st,0),(-st,0),(0,st),(0,-st),(st,st),(-st,-st),(st,-st),(-st,st)):
            n=h+d
            if min(n)>0 and err(n)<best[0]: best=(err(n),tuple(n));h=n;moved=True
        if not moved: st/=2
    return a+ta*h[0],b-tb*h[1],b
class P:
    def __init__(s): s.o=[]
    def M(s,x,y): s.c=(x,y); s.o.append(('M',[(x,y)])); return s
    def L(s,*xy):
        for q in zip(xy[::2],xy[1::2]): s.c=q; s.o.append(('L',[q]))
        return s
    def C(s,ta,b,tb,pts): r=fit(s.c,ta,b,tb,pts); s.o.append(('C',[tuple(q) for q in r])); s.c=b; return s
    def Z(s): s.o.append(('Z',[])); return s
    def d(s,x0,y0,k): return ''.join(c+' '.join(f'{(x-x0)*k:.1f} {(y-y0)*k:.1f}' for x,y in q) for c,q in s.o)
T,B=49.9,157.55; bs=156.5; ts=50.95
p=P()
U,D,R,Le=(0,-1),(0,1),(1,0),(-1,0)
dl=lambda y:183.71+.5042*(y-64.5)      # thick M diagonal, lower-left edge
dr=lambda y:192.35+.5070*(y-50.5)
tl=lambda y:267.19-.4447*(y-64.5)      # thin M diagonal
tr=lambda y:268.72-.4447*(y-64.5)
# M, A and D share their feet, so they are one outline
p.M(164.1,T).L(dr(T),T)
yj=(267.19+.4447*64.5-192.35+.507*50.5)/(.507+.4447); p.L(dr(yj),yj).L(tl(T),T).L(299.4,T,299.4,ts)
p.C(Le,(286.12,63),D,[(291.67,51.5),(289.46,52.5),(288.28,53.5),(287.75,54.5),(287.12,55.5),(286.75,57.5),(286.36,58.5)])
p.L(286.12,144); p.C(D,(293.1,156.35),R,[(286.34,148.5),(286.8,150.5),(287.29,152.5),(287.95,153.5),(288.82,154.5),(290.27,155.5)])
al=lambda y:339.72-.4252*(y-64.5); ar=lambda y:354.84+.4585*(y-64.5)
p.C(R,(al(134),134),(.4252,-1),[(296.05,155.5),(297.92,154.5),(299.12,153.5),(300.09,152.5),(301.8,150.5),(302.98,148.5),(305.04,144.5),(306.05,142.5),(307.95,138.5)])
p.L(al(48.05),48.05,ar(48.05),48.05,ar(143),143)
p.C((.4585,1),(400.75,155.75),R,[(392.58,146.5),(393.52,148.5),(394.72,150.5),(396.08,152.5),(397.04,153.5),(398.19,154.5),(400.09,155.5)])
p.C(R,(405.58,141),U,[(401.36,155.5),(402.94,154.5),(403.9,153.5),(404.36,152.5),(404.91,151.5),(405.2,149.5),(405.38,146.5)])
p.L(405.58,64); p.C(U,(391.9,50.4),Le,[(405.22,58.5),(404.93,56.5),(404.1,54.5),(403.41,53.5),(402.58,52.5),(401.02,51.5),(397.1,50.6)])
p.L(391.9,49.3,436,49.3)
O=[(453.35,50.5),(458.13,51.5),(461.78,52.5),(464.74,53.5),(469.75,55.5),(475.52,58.5),(483.5,64.5),(489.11,70.5),(493.26,76.5),(496.22,82.5),(498.19,88.5),(499.56,94.5)]
p.C(R,(500.2,103.4),D,O)
p.C(D,(436,B),Le,[(499.42,112.5),(497.98,118.5),(495.84,124.5),(492.81,130.5),(488.3,136.5),(482.76,142.5),(474.3,148.5),(466.28,152.5),(460.45,154.5),(456.59,155.5),(451.7,156.5)])
p.L(367.6,B,367.6,bs)
ai=lambda y:342.95+.4512*(y-70.5)
p.C(R,(378.5,151.2),U,[(370.61,156.45),(375.72,155.5),(377.05,154.5),(377.91,153.5),(378.2,152.5)])
p.C(U,(ai(142),142),(-.4512,-1),[(378.11,149.5),(377.57,147.5),(376.78,145.5),(376.16,144.5)])
at=lambda y:338.78-.429*(y-70.5)
p.L(ai(116.68),116.68,at(116.68),116.68,at(134),134)
p.C((-.429,1),(308.0,148.2),D,[(309.93,138.5),(308.96,141.5),(308.43,143.5),(308.1,145.5)])
p.C(D,(320.3,bs),R,[(308.36,151.5),(308.88,152.5),(309.37,153.5),(310.34,154.5),(312,155.5),(317.0,156.4)])
p.L(320.3,B,259.1,B,259.1,bs)
p.C(R,(272.02,144),U,[(261.69,156.4),(267.54,155.5),(269.26,154.5),(270.17,153.5),(270.92,152.5),(271.19,151.5),(271.87,149.5)])
ym=64.5-(272.02-268.72)/.4447; p.L(272.02,ym)
yv=154.3; p.L(tr(yv)+.15,yv,dl(yv)-.15,yv)
ys=64.5-(183.71-181.09)/.5042; p.L(181.09,ys,181.09,134)
p.C(D,(197.2,bs),R,[(181.31,139.5),(181.73,142.5),(182.09,145.5),(183.01,148.5),(183.89,150.5),(185.08,152.5),(186.1,153.5),(187.57,154.5),(189.57,155.5),(194.45,156.35)])
p.L(197.2,B,163.6,B,163.6,bs)
p.C(R,(179.92,134),U,[(166.22,156.4),(171.71,155.5),(173.74,154.5),(175.01,153.5),(176.01,152.5),(177.16,150.5),(178.06,148.5),(178.88,145.5),(179.42,142.5),(179.83,139.5)])
p.L(179.92,59.0); p.C((-.62,-1),(164.1,ts),Le,[(179.3,57.5),(178.1,55.5),(177.29,54.5),(176.36,53.5),(175.06,52.5),(172.85,51.5)]).Z()
yi=70.5-(342.95-338.78)/(.4512+.429)
p.M(at(yi),yi).L(at(115.1),115.1,ai(115.1),115.1).Z()
p.M(419.61,61).L(419.61,148)
p.C(D,(426,156.14),R,[(419.57,151.5),(419.8,152.5),(420.03,153.5),(420.81,154.5),(422.09,155.5)]); p.L(434,156.14)
p.C(R,(484.65,103.4),U,[(446.88,155.5),(451.46,154.5),(457.05,152.5),(463.98,148.5),(470.93,142.5),(475.49,136.5),(478.91,130.5),(481.18,124.5),(482.94,118.5),(484.03,112.5)])
p.C(U,(434,50.6),Le,[(484.02,94.5),(483.01,88.5),(481.4,82.5),(479.07,76.5),(475.87,70.5),(471.08,64.5),(464.27,58.5),(459.38,55.5),(454.98,53.5),(451.98,52.5),(447.88,51.5)])
p.L(427,50.6); p.C(Le,(419.61,61),D,[(421.41,51.5),(420.23,52.5),(419.9,53.5),(419.77,54.5)]).Z()
cx,cy,r=510.57,147.0,10.75;k=.5522847*r
p.o+=[('M',[(cx-r,cy)]),('C',[(cx-r,cy-k),(cx-k,cy-r),(cx,cy-r)]),('C',[(cx+k,cy-r),(cx+r,cy-k),(cx+r,cy)]),('C',[(cx+r,cy+k),(cx+k,cy+r),(cx,cy+r)]),('C',[(cx-k,cy+r),(cx-r,cy+k),(cx-r,cy)]),('Z',[])]


def outline(ops):
    return "".join(c + " ".join(f"{x:.2f} {y:.2f}" for x, y in q) for c, q in ops)


# The M on its own keeps its right foot, which the full word shares with the A.
m = P()
m.M(164.1, T).L(dr(T), T, dr(yj), yj, tl(T), T, 299.4, T, 299.4, ts)
m.C(Le, (286.12, 63), D, [(291.67, 51.5), (289.46, 52.5), (288.28, 53.5), (287.75, 54.5), (287.12, 55.5), (286.75, 57.5), (286.36, 58.5)])
m.L(286.12, 144)
m.C(D, (299.04, bs), R, [(558.14 - x, y) for x, y in [(271.87, 149.5), (271.19, 151.5), (270.92, 152.5), (270.17, 153.5), (269.26, 154.5), (267.54, 155.5), (261.69, 156.4)]])
m.L(299.04, B)
start = next(i for i, (c, q) in enumerate(p.o) if c == "L" and q == [(259.1, B)])
end = next(i for i, (c, _) in enumerate(p.o) if c == "Z")
m.o += p.o[start:end + 1]


def font(name, **axes):
    return instantiateVariableFont(TTFont(HERE.parent / "fonts" / name), axes)


def text(face, words, left, right, top, base):
    """Outlines with capitals from top to base, spaced to run from left to right."""
    glyphs, cmap, hmtx = face.getGlyphSet(), face.getBestCmap(), face["hmtx"]
    names = [cmap[ord(c)] for c in words]
    def bounds(name):
        pen = BoundsPen(glyphs)
        glyphs[name].draw(pen)
        return pen.bounds
    cap = bounds(cmap[ord("E" if words.isupper() else "b")])
    scale = (base - top) / cap[3]
    first, last = bounds(names[0]), bounds(names[-1])
    natural = sum(hmtx[n][0] for n in names[:-1]) - first[0] + last[2]
    gap = ((right - left) / scale - natural) / (len(names) - 1)
    x, out = left - first[0] * scale, []
    for n in names:
        pen = SVGPathPen(glyphs, ntos=lambda v: f"{v:.2f}")
        glyphs[n].draw(TransformPen(pen, (scale, 0, 0, -scale, x, base)))
        out.append(pen.getCommands())
        x += (hmtx[n][0] + gap) * scale
    return "".join(out)


small = font("bodoni-moda-latin-opsz-normal.woff2", opsz=6, wght=560)
name = font("bodoni-moda-latin-opsz-normal.woff2", opsz=11, wght=430)
italic = font("bodoni-moda-latin-opsz-italic.woff2", opsz=8, wght=470)
shapes = {
    "word": outline(p.o),
    "m": outline(m.o),
    "descriptor": text(small, "MODEL AGENCIES DIRECTORY", 97, 571, 181.6, 194.6),
    "by": text(italic, "by", 319, 345, 222.2, 244.6),
    "founder": text(name, "VÈLISHE", 184, 485, 272.4, 314.4),
    "management": text(small, "MODEL MANAGEMENT", 191, 482, 334.6, 345.4),
    "wideFirst": text(small, "MODEL AGENCIES", 327, 531, 430.6, 441),
    "wideSecond": text(small, "DIRECTORY", 327, 463, 453, 463.4),
    "wideBy": text(italic, "by", 375, 390, 479.4, 492),
    "wideFounder": text(small, "VÈLISHE", 399, 480, 482.4, 491.8),
    "twoFirst": text(small, "MODEL AGENCIES", 0, 300, 0, 15.3),
    "twoSecond": text(small, "DIRECTORY", 50, 250, 27, 42.3),
}
(HERE / "outlines.json").write_text(json.dumps(shapes, indent=1) + "\n")
