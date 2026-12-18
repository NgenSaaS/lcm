"""NgenSaaS logo v2: all original elements (globe, plane, ship, truck, red/blue N ribbon), redrawn as clean vector."""
from fontTools.ttLib import TTFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
import os, sys

FD = '/usr/share/fonts/truetype/google-fonts/'
_fonts = {}
def font(name):
    if name not in _fonts:
        f = TTFont(FD + name)
        _fonts[name] = (f, f.getGlyphSet(), f.getBestCmap(), f['hmtx'], f['head'].unitsPerEm)
    return _fonts[name]

def text_path(text, fname, size, x, y, spacing=0.0):
    f, gs, cmap, hmtx, upm = font(fname)
    s = size / upm
    pen = SVGPathPen(gs)
    cx = 0.0
    for ch in text:
        g = cmap.get(ord(ch))
        if g is None: continue
        tp = TransformPen(pen, (s, 0, 0, -s, x + cx, y))
        gs[g].draw(tp)
        cx += hmtx[g][0] * s + spacing
    return pen.getCommands(), cx - spacing

# ---------- palette ----------
P = dict(navy='#0B2B5B', blue='#1667D9', blue2='#3D8BFF', blue_dark='#0B3D91', red='#E1232B', red_dark='#B5121B', red_light='#FF5A60', white='#FFFFFF', mist='#EAF2FF')

def defs(uid, flat=False, mono=None):
    if flat or mono: return ''
    return f'''<defs>
<radialGradient id="{uid}ocean" cx="0.36" cy="0.30" r="0.80"><stop offset="0" stop-color="#7DB9FF"/><stop offset="0.45" stop-color="#2F7BEA"/><stop offset="1" stop-color="#0B3D91"/></radialGradient>
<linearGradient id="{uid}red" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF4A50"/><stop offset="1" stop-color="#B5121B"/></linearGradient>
<linearGradient id="{uid}road" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#0B3D91"/><stop offset="0.6" stop-color="#1667D9"/><stop offset="1" stop-color="#3D8BFF"/></linearGradient>
<linearGradient id="{uid}plane" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5AA0FF"/><stop offset="1" stop-color="#1253B8"/></linearGradient>
<linearGradient id="{uid}box" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#D7E2F2"/></linearGradient>
<clipPath id="{uid}globe"><circle cx="270" cy="178" r="146"/></clipPath>
</defs>'''

def emblem(uid, flat=False, mono=None, dark=False):
    """Emblem in a 0..560 x 0..470 box."""
    def c(grad, flatcol):
        if mono: return mono
        return flatcol if flat else f'url(#{uid}{grad})'
    navy = mono or (P['white'] if dark else P['navy'])
    land = mono and ('#FFFFFF' if mono != '#FFFFFF' else P['navy']) or ('#CFE3FF' if not flat else '#8DBBFF')
    grid_col = (mono and ('#FFFFFF' if mono != '#FFFFFF' else P['navy'])) or '#FFFFFF'
    ocean = c('ocean', P['blue'])
    out = []
    # globe
    out.append(f'<circle cx="270" cy="178" r="146" fill="{ocean}"/>')
    g = []
    # land masses (stylised Africa/Europe, Asia, Americas edge)
    g.append(f'<path d="M232 70 C250 60 276 62 290 74 C298 82 292 92 300 100 C312 110 330 104 338 116 C342 126 330 134 322 140 C312 150 316 166 306 178 C296 192 300 212 292 232 C286 248 270 262 258 258 C248 254 252 236 246 222 C240 206 226 200 222 184 C218 168 232 160 228 146 C224 132 206 132 204 118 C202 102 216 80 232 70 Z" fill="{land}" opacity="{1 if mono else 0.92}"/>')
    g.append(f'<path d="M318 70 C340 56 372 60 396 74 C410 84 414 100 406 112 C398 124 380 122 370 132 C362 140 366 154 354 158 C344 160 338 148 340 136 C342 124 330 118 322 108 C314 96 306 80 318 70 Z" fill="{land}" opacity="{1 if mono else 0.85}"/>')
    g.append(f'<path d="M126 132 C138 120 156 118 168 128 C178 138 172 154 178 168 C184 182 198 190 194 206 C190 222 172 228 162 244 C154 256 156 274 146 280 C136 268 132 248 128 232 C124 212 116 196 118 176 C120 160 116 144 126 132 Z" fill="{land}" opacity="{1 if mono else 0.8}"/>')
    # grid
    for rx in (146, 104, 56):
        g.append(f'<ellipse cx="270" cy="178" rx="{rx}" ry="146" fill="none" stroke="{grid_col}" stroke-opacity="{0.55 if mono else 0.28}" stroke-width="2"/>')
    for dy, rx in ((-90, 115), (-45, 139), (0, 146), (45, 139), (90, 115)):
        g.append(f'<line x1="{270-rx}" y1="{178+dy}" x2="{270+rx}" y2="{178+dy}" stroke="{grid_col}" stroke-opacity="{0.55 if mono else 0.28}" stroke-width="2"/>')
    if not (flat or mono):
        g.append('<ellipse cx="222" cy="112" rx="70" ry="42" fill="#FFFFFF" opacity="0.18" transform="rotate(-30 222 112)"/>')
    out.append(f'<g clip-path="url(#{uid}globe)">' + ''.join(g) + '</g>')
    if mono:
        out.append(f'<circle cx="270" cy="178" r="146" fill="none" stroke="{mono}" stroke-width="4"/>')
    # contrail: red streak + white streak from plane across the globe
    if not mono:
        out.append(f'<path d="M462 84 C380 110 300 104 196 148 C168 160 146 176 128 196 C152 182 178 170 206 160 C300 128 382 128 462 96 Z" fill="{P["red"] if flat else "url(#"+uid+"red)"}"/>')
        out.append('<path d="M466 100 C392 132 318 140 232 170 C300 152 386 146 468 110 Z" fill="#FFFFFF" opacity="0.95"/>')
    # red ribbon N (left stem + diagonal)
    red = c('red', P['red'])
    out.append(f'<path d="M66 448 L66 232 C66 190 108 178 134 204 L356 448 L286 448 L138 288 L138 448 Z" fill="{red}"/>')
    if not (flat or mono):
        out.append('<path d="M66 232 C66 190 108 178 134 204 L150 221 C124 200 96 208 96 246 L96 448 L66 448 Z" fill="#FFFFFF" opacity="0.25"/><path d="M138 288 L286 448 L318 448 L150 266 Z" fill="#7A0A10" opacity="0.25"/>')
    # blue road ribbon (right stem), rising to the plane
    road = c('road', P['blue'])
    out.append(f'<path d="M300 452 C352 360 382 236 424 118" fill="none" stroke="{road}" stroke-width="50" stroke-linecap="butt"/>')
    out.append(f'<path d="M300 452 C352 360 382 236 424 118" fill="none" stroke="{"#FFFFFF" if mono != "#FFFFFF" else P["navy"]}" stroke-width="3.5" stroke-dasharray="16 12"/>')
    # plane (top view), flying up-right
    pfill = c('plane', P['blue']) if not mono else mono
    win = '#FFFFFF' if mono != '#FFFFFF' else P['navy']
    out.append(f'''<g transform="translate(468 66) rotate(-27) scale(0.9)">
<path d="M-28 -6 L-62 -66 L-44 -66 L18 -6 Z" fill="{pfill}"/>
<path d="M-28 6 L-62 66 L-44 66 L18 6 Z" fill="{pfill}"/>
<path d="M-82 -5 L-98 -30 L-88 -30 L-66 -5 Z" fill="{pfill}"/>
<path d="M-82 5 L-98 30 L-88 30 L-66 5 Z" fill="{pfill}"/>
<path d="M-96 0 C-96 -8 -88 -12 -74 -12 L66 -12 C84 -12 98 -7 106 0 C98 7 84 12 66 12 L-74 12 C-88 12 -96 8 -96 0 Z" fill="{pfill}"/>
<path d="M78 -6 C88 -5 96 -3 100 0 C96 3 88 5 78 6 Z" fill="{win}" opacity="0.9"/>
{"" if (flat or mono) else '<path d="M-70 -8 L62 -8 C76 -8 86 -5 92 -2 L-70 -2 Z" fill="#FFFFFF" opacity="0.35"/>'}
</g>''')
    # ship (side view, bow right)
    hull = mono or P['navy']
    hull_on = navy if dark and not mono else hull
    out.append(f'<path d="M8 392 L206 392 L186 432 L34 432 Z" fill="{hull_on if not dark else P["blue_dark"]}"/>')
    out.append(f'<path d="M14 404 L200 404 L196 412 L18 412 Z" fill="{mono and (P["white"] if mono!=P["white"] else P["navy"]) or P["red"]}"/>')
    out.append(f'<rect x="26" y="346" width="26" height="46" fill="{mono and mono or P["white"]}" stroke="{mono and (P["white"] if mono!=P["white"] else P["navy"]) or P["navy"]}" stroke-width="3"/>')
    out.append(f'<rect x="31" y="354" width="16" height="6" fill="{mono and (P["white"] if mono!=P["white"] else P["navy"]) or P["blue"]}"/>')
    cols = [P['red'], P['blue'], P['white'], P['blue_dark'], P['red'], P['blue']]
    for row in range(3):
        for i in range(6):
            col = mono or cols[(i + row) % 6]
            stroke = (P['white'] if mono != P['white'] else P['navy']) if mono else P['navy']
            out.append(f'<rect x="{60 + i*22}" y="{356 + row*12}" width="21" height="11.5" fill="{col}" stroke="{stroke}" stroke-width="1"/>')
    # truck (side view, cab right)
    tbox = mono or (P['white'] if flat else f'url(#{uid}box)')
    tline = (P['white'] if mono != P['white'] else P['navy']) if mono else P['navy']
    out.append(f'<rect x="372" y="334" width="118" height="70" fill="{tbox}" stroke="{tline}" stroke-width="3"/>')
    out.append(f'<rect x="372" y="380" width="118" height="8" fill="{mono and tline or P["blue"]}"/>')
    out.append(f'<path d="M494 350 L528 350 L548 376 L548 404 L494 404 Z" fill="{mono or P["blue"]}" stroke="{tline}" stroke-width="3"/>')
    out.append(f'<path d="M504 358 L524 358 L538 376 L504 376 Z" fill="{mono and tline or "#CFE3FF"}"/>')
    out.append(f'<rect x="366" y="404" width="186" height="8" fill="{mono or P["navy"] if not dark else (mono or "#0B3D91")}"/>')
    for wx in (400, 460, 524):
        out.append(f'<circle cx="{wx}" cy="414" r="14" fill="{mono or "#1A1A1A"}" stroke="{tline if mono else "#FFFFFF"}" stroke-width="3"/><circle cx="{wx}" cy="414" r="5" fill="{tline if mono else "#9AA8BE"}"/>')
    return defs(uid, flat, mono) + ''.join(out)

def wordmark(x, y, size, ngen, saas, tag_col, dot_col, rule_col, with_tag=True):
    d1, w1 = text_path('Ngen', 'Poppins-Bold.ttf', size, x, y, -0.01*size)
    d2, w2 = text_path('SaaS', 'Poppins-Bold.ttf', size, x + w1, y, -0.01*size)
    total = w1 + w2
    out = [f'<path d="{d1}" fill="{ngen}"/>', f'<path d="{d2}" fill="{saas}"/>']
    if with_tag:
        ts = size * 0.205
        parts = ['LOGISTICS', 'CRM', 'MULTITENANT']
        sp = ts * 0.16
        widths = [text_path(p, 'Poppins-Medium.ttf', ts, 0, 0, sp)[1] for p in parts]
        gap = ts * 1.4
        inner = sum(widths) + gap * 2 * (len(parts) - 1)
        ty = y + size * 0.5
        start = x + (total - inner) / 2
        cx = start
        for i, p in enumerate(parts):
            d, w = text_path(p, 'Poppins-Medium.ttf', ts, cx, ty, sp)
            out.append(f'<path d="{d}" fill="{tag_col}"/>')
            cx += w
            if i < len(parts) - 1:
                out.append(f'<circle cx="{cx + gap}" cy="{ty - ts*0.36}" r="{ts*0.2}" fill="{dot_col}"/>')
                cx += gap * 2
        lw = (total - inner) / 2 - ts * 0.8
        if lw > 10:
            out.append(f'<rect x="{x}" y="{ty - ts*0.4}" width="{lw}" height="{ts*0.1}" fill="{rule_col}"/>')
            out.append(f'<rect x="{x + total - lw}" y="{ty - ts*0.4}" width="{lw}" height="{ts*0.1}" fill="{rule_col}"/>')
    return ''.join(out), total

def svg(w, h, body, bg=None, label='NgenSaaS'):
    b = f'<rect width="{w}" height="{h}" fill="{bg}"/>' if bg else ''
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}" role="img" aria-label="{label}">{b}{body}</svg>\n'

def horizontal(uid, flat=False, mono=None, dark=False, bg=None):
    em = emblem(uid, flat, mono, dark)
    if mono:
        wm, tw = wordmark(620, 268, 200, mono, mono, mono, mono, mono)
    elif dark:
        wm, tw = wordmark(620, 268, 200, P['blue2'], P['red_light'], '#FFFFFF', P['red_light'], '#FFFFFF')
    else:
        wm, tw = wordmark(620, 268, 200, P['blue'], P['red'], P['navy'], P['red'], P['navy'])
    W = int(620 + tw + 40)
    return svg(W, 480, f'<g transform="translate(20 6)">{em}</g>{wm}', bg)

def stacked(uid, flat=False, mono=None, dark=False, bg=None):
    em = emblem(uid, flat, mono, dark)
    size = 170
    _, tw = wordmark(0, 0, size, '#000', '#000', '#000', '#000', '#000')
    W = int(max(tw, 560) + 80)
    ex = (W - 560) / 2
    wx = (W - tw) / 2
    if mono: wm, _ = wordmark(wx, 640, size, mono, mono, mono, mono, mono)
    elif dark: wm, _ = wordmark(wx, 640, size, P['blue2'], P['red_light'], '#FFFFFF', P['red_light'], '#FFFFFF')
    else: wm, _ = wordmark(wx, 640, size, P['blue'], P['red'], P['navy'], P['red'], P['navy'])
    return svg(W, 760, f'<g transform="translate({ex} 20)">{em}</g>{wm}', bg)

def emblem_only(uid, flat=False, mono=None, dark=False, bg=None):
    return svg(600, 500, f'<g transform="translate(20 15)">{emblem(uid, flat, mono, dark)}</g>', bg)

def app_icon(uid, bg):
    dark = bg == P['navy']
    return svg(1024, 1024, f'<g transform="translate(92 120) scale(1.5)">{emblem(uid, False, None, dark)}</g>', bg)

def favicon(bg='#0B2B5B'):
    """Simplified for 16-48 px: globe, red N, blue road and the plane; no ship, truck or grid detail."""
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="NgenSaaS">
<rect width="64" height="64" fill="{bg}"/>
<circle cx="35" cy="25" r="18" fill="#1667D9"/>
<ellipse cx="35" cy="25" rx="8" ry="18" fill="none" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="1.5"/>
<line x1="17" y1="25" x2="53" y2="25" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="1.5"/>
<path d="M7 60 L7 31 C7 25 13 23 17 27 L45 60 L35 60 L17 40 L17 60 Z" fill="#E1232B"/>
<path d="M38 62 C44 48 48 33 53 18" fill="none" stroke="{'#3D8BFF' if bg == '#0B2B5B' else '#0B3D91'}" stroke-width="7"/>
<path d="M49 15 L62 5 L58 21 Z" fill="{'#FFFFFF' if bg == '#0B2B5B' else '#1667D9'}"/>
</svg>
'''

OUT = sys.argv[1]
os.makedirs(OUT, exist_ok=True)
files = {
  'ngensaas-logo-horizontal.svg': horizontal('h'),
  'ngensaas-logo-horizontal-on-navy.svg': horizontal('hd', dark=True, bg=P['navy']),
  'ngensaas-logo-horizontal-on-dark.svg': horizontal('ht', dark=True),
  'ngensaas-logo-stacked.svg': stacked('s'),
  'ngensaas-logo-stacked-on-navy.svg': stacked('sd', dark=True, bg=P['navy']),
  'ngensaas-logo-stacked-on-dark.svg': stacked('st', dark=True),
  'ngensaas-emblem.svg': emblem_only('e'),
  'ngensaas-emblem-on-navy.svg': emblem_only('ed', dark=True, bg=P['navy']),
  'ngensaas-emblem-on-dark.svg': emblem_only('et', dark=True),
  'ngensaas-logo-flat.svg': horizontal('f', flat=True),
  'ngensaas-logo-mono-navy.svg': horizontal('mn', mono=P['navy']),
  'ngensaas-logo-mono-white.svg': horizontal('mw', mono=P['white'], bg=P['navy']),
  'ngensaas-app-icon.svg': app_icon('a', P['white']),
  'ngensaas-app-icon-navy.svg': app_icon('an', P['navy']),
  'ngensaas-favicon.svg': favicon(),
  'ngensaas-favicon-light.svg': favicon('#FFFFFF'),
}
for n, s in files.items():
    open(os.path.join(OUT, n), 'w').write(s)
print('\n'.join(files))
