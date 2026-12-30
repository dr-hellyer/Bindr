# Draws the name for the welcome screen in index.html from Titan One (OFL):
#   pip install fonttools brotli; python scripts/build-logo.py titan-one-latin-400-normal.woff2
import sys
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.pens.boundsPen import BoundsPen
from fontTools.misc.transform import Transform
import math
# letter: size, rotation (deg), lift
SHAPE=[('B',1.12,-7,0,-.0),('i',.92,-3,.03,0),('n',.94,1,.05,0),('d',.98,4,.03,0),('r',1.0,9,-.02,0)]
def art(path,word='Bindr'):
    f=TTFont(path);cm=f.getBestCmap();gs=f.getGlyphSet();u=f['head'].unitsPerEm;x=0;out=[];S=200/u;bx=[9e9,9e9,-9e9,-9e9]
    for ch,z,rot,lift,_ in SHAPE:
        g=cm[ord(ch)];b=BoundsPen(gs);gs[g].draw(b);x0,y0,x1,y1=b.bounds;w=(x1-x0)*z
        cx,cy=(x0+x1)/2,(y0+y1)/2
        t=Transform(1,0,0,1,0,0).translate((x+w/2)*S,-(cy*z+lift*u)*S).rotate(math.radians(rot)).scale(z*S,-z*S).translate(-cx,-cy)
        p=SVGPathPen(gs,ntos=lambda v:('%.1f'%v).rstrip('0').rstrip('.'));gs[g].draw(TransformPen(p,t));out.append(p.getCommands())
        q=BoundsPen(gs);gs[g].draw(TransformPen(q,t));bb=q.bounds;bx=[min(bx[0],bb[0]),min(bx[1],bb[1]),max(bx[2],bb[2]),max(bx[3],bb[3])]
        x+=w+.055*u
    return out,bx
def svg(path):
    ps,(a,b,c,d)=art(path);m=26;d_=''.join(ps)
    return f'<svg viewBox="{a-m:.0f} {b-m:.0f} {c-a+2*m:.0f} {d-b+2*m+6:.0f}" role="img" aria-label="Bindr"><defs><path id="bindr" d="{d_}"/></defs><g stroke-linejoin="round"><use href="#bindr" y="7" stroke="#14234f" stroke-width="40"/><use href="#bindr" stroke="#2352c4" stroke-width="34"/><use href="#bindr" stroke="#14234f" stroke-width="13"/><use href="#bindr" fill="#ffcb1f"/></g></svg>'
print(svg(sys.argv[1]))
