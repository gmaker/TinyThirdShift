"""Площадка перед НИИ — заставка игры: зимняя ночь, один фонарь, парадный вход института.

Институт типовой: низкий длинный корпус с ленточными окнами, широкая лестница и козырёк на колоннах,
ели по сторонам от входа, справа за корпусом — высотный. Жилого двора (качели, балконы, подъезд) здесь нет.

Запуск:  blender --background --python build_yard.py
Создаёт рядом: yard.blend, yard.glb, preview_240.png, preview_x3.png (кадр вертикальный, 240 x 426)

Единицы — метры, Z вверх. Все материалы — плоский цвет без текстур,
чтобы сцена без потерь уезжала в glTF и в низкополигональный WebGL-рендер.
Коллекции:
  STATIC — геометрия, которая экспортируется в игру
  FX     — снежинки и конус света (в игре делаются кодом, не экспортируются)
  RIG    — камера и источники света (экспортируются как узлы glTF)
"""
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix

OUT = os.path.dirname(os.path.abspath(__file__))
random.seed(1984)

# ── чистая сцена ────────────────────────────────────────────────────────────
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

STATIC, FX, RIG = collection('STATIC'), collection('FX'), collection('RIG')

def put(obj, coll):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    coll.objects.link(obj)
    return obj

# ── палитра ─────────────────────────────────────────────────────────────────
def mat(name, rgb, emit=0.0, emit_rgb=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = 1.0
    if emit:
        b.inputs['Emission Color'].default_value = (*(emit_rgb or rgb), 1)
        b.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*rgb, 1)
    return m

M = dict(
    snow      = mat('snow',       (0.62, 0.68, 0.80)),
    snow_path = mat('snow_path',  (0.40, 0.45, 0.58)),
    panel     = mat('panel',      (0.30, 0.29, 0.26)),
    plinth    = mat('plinth',     (0.30, 0.16, 0.06)),
    seam      = mat('seam',       (0.20, 0.19, 0.17)),
    win_dark  = mat('win_dark',   (0.015, 0.02, 0.035)),
    win_warm  = mat('win_warm',   (1.0, 0.72, 0.34), emit=1.4),
    win_lab   = mat('win_lab',    (0.45, 1.0, 0.70), emit=1.2),
    door      = mat('door',       (0.20, 0.21, 0.20)),
    sign      = mat('sign',       (0.30, 0.03, 0.04)),
    metal     = mat('metal',      (0.07, 0.08, 0.09)),
    paint_blu = mat('paint_blue', (0.08, 0.20, 0.30)),
    paint_grn = mat('paint_green',(0.10, 0.22, 0.12)),
    seat      = mat('seat',       (0.35, 0.08, 0.05)),
    wood      = mat('wood',       (0.20, 0.13, 0.07)),
    concrete  = mat('concrete',   (0.24, 0.24, 0.23)),
    bark      = mat('bark',       (0.05, 0.04, 0.035)),
    bulb      = mat('bulb',       (1.0, 0.70, 0.32), emit=4.0),
    bulb_door = mat('bulb_door',  (1.0, 0.74, 0.38), emit=4.0),
    brick_a   = mat('brick_a',    (0.40, 0.34, 0.25)),
    brick_b   = mat('brick_b',    (0.35, 0.30, 0.22)),
    brick_c   = mat('brick_c',    (0.45, 0.39, 0.29)),
    brick_d   = mat('brick_d',    (0.28, 0.23, 0.17)),
    brick_lt  = mat('brick_band', (0.30, 0.10, 0.065)),
    frame     = mat('frame',      (0.62, 0.62, 0.58)),
    curtain   = mat('curtain',    (0.80, 0.33, 0.10), emit=0.55),
    win_red   = mat('win_red',    (1.0, 0.07, 0.04), emit=1.0),
    plant     = mat('plant',      (0.02, 0.05, 0.02)),
    paper     = mat('paper',      (0.62, 0.61, 0.55)),
    balcony   = mat('balcony',    (0.17, 0.25, 0.29)),
    fir       = mat('fir',        (0.03, 0.11, 0.06)),
    gar_r     = mat('gar_r',      (1.0, 0.12, 0.08), emit=2.5),
    gar_y     = mat('gar_y',      (1.0, 0.75, 0.15), emit=2.5),
    gar_b     = mat('gar_b',      (0.15, 0.45, 1.0), emit=2.5),
    ice       = mat('ice',        (0.55, 0.72, 0.90)),
    neon      = mat('neon',       (1.0, 0.10, 0.06), emit=1.6),
    neon_dead = mat('neon_dead',  (0.16, 0.03, 0.03)),
    car_paint = mat('car_paint',  (0.06, 0.19, 0.17)),
    chrome    = mat('chrome',     (0.36, 0.37, 0.40)),
    tyre      = mat('tyre',       (0.02, 0.02, 0.02)),
    tail      = mat('tail',       (0.40, 0.03, 0.02)),
    headlamp  = mat('headlamp',   (0.50, 0.50, 0.42)),
    granite   = mat('granite',    (0.13, 0.125, 0.12)),
    band      = mat('band',       (0.44, 0.43, 0.39)),
    panel_far = mat('panel_far',  (0.20, 0.20, 0.19)),
    win_vest  = mat('win_vest',   (1.0, 0.74, 0.40), emit=0.9),
    sign_text = mat('sign_text',  (0.80, 0.74, 0.55), emit=0.35),
    sign_red  = mat('sign_red',   (0.46, 0.07, 0.05), emit=0.22),
)

# ── примитивы ───────────────────────────────────────────────────────────────
def box(name, size, loc, m, rot=(0, 0, 0), coll=None, parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.scale = size
    o.data.materials.append(M[m])
    put(o, coll or STATIC)
    if parent:
        o.parent = parent
    return o

def cyl(name, r, depth, loc, m, rot=(0, 0, 0), verts=6, r_top=None, coll=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r,
                                    radius2=r if r_top is None else r_top,
                                    depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(M[m])
    return put(o, coll or STATIC)

def mound(name, loc, scale):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=loc)
    o = bpy.context.object
    o.name = name
    o.scale = scale
    o.rotation_euler.z = random.uniform(0, math.pi)
    o.data.materials.append(M['snow'])
    return put(o, STATIC)

def taper(name, size, loc, m, top=(0.8, 0.8), shift=0.0, parent=None):
    """Коробка с суженным верхом (кабина машины, шапка снега)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        if v.co.z > 0:
            v.co.x = v.co.x * top[0] + shift
            v.co.y *= top[1]
    o = bm_object(name, bm, [m])
    o.location, o.scale = loc, size
    if parent:
        o.parent = parent
    return o

def bm_object(name, bm, mats, coll=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(M[m])
    o = bpy.data.objects.new(name, me)
    (coll or STATIC).objects.link(o)
    return o

def empty(name, loc, coll=None):
    e = bpy.data.objects.new(name, None)
    e.location = loc
    e.empty_display_size = 0.2
    (coll or STATIC).objects.link(e)
    return e

# ── земля ───────────────────────────────────────────────────────────────────
box('ground', (170, 170, 0.2), (0, 5, -0.1), 'snow')
box('path', (0.9, 21, 0.004), (0, 0.5, 0.003), 'snow_path')
for i, (x, y, sx, sy, sz) in enumerate([
        (-10.5, 10.8, 2.6, 1.8, 0.55), (10.5, 9.5, 3.0, 1.6, 0.6),
        (-11.5, 15.2, 2.6, 0.9, 0.5), (13.5, 17.2, 2.8, 0.9, 0.5),
        (5.5, -1.5, 2.2, 1.5, 0.3), (-6.0, -2.5, 2.5, 2.0, 0.35),
        (-3.3, 2.3, 0.7, 0.7, 0.18)]):
    mound(f'drift_{i}', (x, y, 0), (sx, sy, sz))

# ── главный корпус НИИ ─────────────────────────────────────────────────────
# Низкий длинный корпус: бетон, ленточные окна, подоконные полосы и вертикальные рёбра. Вход — напротив
# x = 0; правее корпус упирается в высотный (см. ниже).
BAY = 1.5                                      # шаг остекления
X0, X1 = -18.0, 7.5                            # торцы корпуса
BW, BD = X1 - X0, 9.0
BX, BY = (X0 + X1) / 2, 20.5
FRONT = BY - BD / 2                            # y фасада
PL, FH, FLOORS = 0.9, 3.1, 3                   # цоколь (он же высота крыльца), этаж, число этажей.
# Выше корпус делать нельзя: буквы на крыше уйдут под строку «квартал, стаж» в главном меню
BH = PL + FLOORS * FH + 0.6
PORTAL = 4.5                                   # полуширина входной части
box('nii_body', (BW, BD, BH), (BX, BY, BH / 2), 'panel')
box('nii_plinth', (BW + 0.2, BD + 0.2, PL), (BX, BY, PL / 2), 'granite')
box('nii_parapet', (BW + 0.3, BD + 0.3, 0.35), (BX, BY, BH + 0.17), 'concrete')
box('nii_roof_snow', (BW + 0.4, BD + 0.4, 0.22), (BX, BY, BH + 0.45), 'snow')

class Parts:
    """Много коробок одним мешем: материал коробки — слот её граней."""
    def __init__(self, mats):
        self.bm, self.mats = bmesh.new(), mats
    def add(self, size, pos, m):
        res = bmesh.ops.create_cube(self.bm, size=1, matrix=Matrix.Translation(pos) @ Matrix.Diagonal((*size, 1)))
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.material_index = self.mats.index(m)
    def build(self, name):
        return bm_object(name, self.bm, self.mats)

# какие окна горят: (этаж, пролёт от левого торца). Зелёным — машинный зал: там идёт третья смена
LIT = {(1, 2): 'win_warm', (1, 3): 'win_warm', (1, 4): 'win_warm',
       (2, 13): 'win_lab', (2, 14): 'win_lab', (2, 15): 'win_lab',
       (0, 1): 'win_warm', (2, 6): 'win_red', (1, 16): 'win_warm'}
fa = Parts(['band', 'frame', 'win_dark', 'win_warm', 'win_lab', 'win_red', 'snow', 'win_vest', 'door'])
def strip(xa, xb, zb):
    """Подоконная полоса от xa до xb и снег на ней."""
    fa.add((xb - xa, 0.16, 0.6), ((xa + xb) / 2, FRONT - 0.08, zb - 0.42), 'band')
    fa.add((xb - xa, 0.26, 0.05), ((xa + xb) / 2, FRONT - 0.13, zb - 0.10), 'snow')
for f in range(FLOORS):
    zb = PL + f * FH + 1.0                      # низ окон этажа
    if f:
        strip(X0, X1, zb)
    else:                                       # на первом этаже полосу разрывает вход
        strip(X0, -PORTAL, zb)
        strip(PORTAL, X1, zb)
    for c in range(round(BW / BAY)):
        x = X0 + (c + 0.5) * BAY
        if f == 0 and abs(x) < PORTAL + BAY:
            continue                            # вход и глухие простенки по его сторонам
        fa.add((BAY, 0.04, 2.0), (x, FRONT - 0.02, zb + 0.95), 'frame')           # переплёт: виден в щелях между стёклами
        fa.add((BAY - 0.14, 0.05, 1.86), (x, FRONT - 0.045, zb + 0.95), LIT.get((f, c), 'win_dark'))
fa.add((BW, 0.16, 0.5), (BX, FRONT - 0.08, BH - 0.25), 'band')                     # фриз под парапетом
for x in (X0 + 0.18, -13.5, -9.0, -PORTAL, PORTAL, X1 - 0.18):                    # рёбра на всю высоту
    fa.add((0.36, 0.42, BH - PL), (x, FRONT - 0.21, PL + (BH - PL) / 2), 'band')
# вход: остеклённый вестибюль, в нём свет — вахта не спит
fa.add((2 * PORTAL - 0.4, 0.06, 2.7), (0, FRONT - 0.03, PL + 1.35), 'win_vest')
for k in range(7):
    fa.add((0.12, 0.08, 2.7), (-4.2 + k * 1.4, FRONT - 0.06, PL + 1.35), 'door')   # стойки дверей
fa.add((2 * PORTAL - 0.4, 0.08, 0.14), (0, FRONT - 0.06, PL + 2.15), 'door')       # над дверями — фрамуга
fa.add((2 * PORTAL, 0.2, 0.55), (0, FRONT - 0.1, PL + 3.0), 'band')
fa.build('nii_facade')

# крыльцо во всю ширину входа и широкая лестница к нему; середина вытоптана
PD = 3.8                                        # глубина крыльца
STEPS, STEP_D = 6, 0.40
STEP_H = PL / STEPS
PW = 2 * PORTAL + 2.6
box('porch', (PW, PD, PL), (0, FRONT - PD / 2, PL / 2), 'granite')
box('porch_trampled', (4.0, PD - 0.3, 0.012), (0, FRONT - PD / 2, PL + 0.006), 'snow_path')
for side in (-1, 1):
    box(f'porch_snow_{side:+d}', (3.6, PD - 0.2, 0.05), (side * 3.9, FRONT - PD / 2, PL + 0.025), 'snow')
for k in range(STEPS - 1):
    top, y = PL - STEP_H * (k + 1), FRONT - PD - STEP_D * (k + 0.5)
    box(f'step_{k}', (PW, STEP_D, top), (0, y, top / 2), 'granite')
    box(f'step_snow_{k}', (PW, 0.30, 0.03), (0, y - 0.05, top + 0.015), 'snow')    # кромка ступени остаётся тёмной
    box(f'step_path_{k}', (3.6, 0.31, 0.032), (0, y - 0.05, top + 0.016), 'snow_path')
FOOT = FRONT - PD - STEP_D * (STEPS - 1)        # y подножия лестницы
box('steps_apron', (4.4, 1.6, 0.004), (0, FOOT - 0.8, 0.004), 'snow_path')
for side in (-1, 1):                            # тумбы по бокам лестницы, на них бетонные вазоны под снегом
    cx = side * (PW / 2 + 0.45)
    box(f'cheek_{side:+d}', (0.9, FRONT - PD - FOOT + 1.2, PL + 0.25), (cx, (FOOT + FRONT - PD) / 2 + 0.3, (PL + 0.25) / 2), 'granite')
    box(f'cheek_snow_{side:+d}', (0.96, FRONT - PD - FOOT + 1.26, 0.1), (cx, (FOOT + FRONT - PD) / 2 + 0.3, PL + 0.3), 'snow')
    cyl(f'vase_{side:+d}', 0.26, 0.5, (cx, FOOT + 0.25, PL + 0.6), 'band', r_top=0.42, verts=8)
    mound(f'vase_snow_{side:+d}', (cx, FOOT + 0.25, PL + 0.83), (0.42, 0.42, 0.24))
# метки для игры: где лестница начинается, где кончается и где встают перед дверьми
empty('walk_foot', (0, FOOT, 0))
empty('walk_top', (0, FRONT - PD, PL))
empty('walk_door', (0, FRONT - 2.6, PL))

# козырёк на четырёх колоннах, по его кромке — вывеска: красная доска, слова светлыми брусками
CZ = PL + 3.2                                   # низ козырька
CY = FRONT - PD - 0.2                           # его передняя кромка
box('canopy', (2 * PORTAL + 1.6, PD + 0.2, 0.3), (0, (CY + FRONT) / 2, CZ + 0.15), 'concrete')
taper('canopy_snow', (2 * PORTAL + 1.7, PD + 0.3, 0.32), (0, (CY + FRONT) / 2, CZ + 0.46), 'snow', top=(0.95, 0.9))
for x in (-4.9, -2.3, 2.3, 4.9):
    box(f'canopy_col_{x:+.1f}', (0.32, 0.32, CZ - PL), (x, CY + 0.5, PL + (CZ - PL) / 2), 'band')
box('canopy_sign', (7.6, 0.08, 0.62), (0, CY - 0.05, CZ + 0.18), 'sign_red')
x = -3.3
for k, w in enumerate((1.1, 0.5, 1.7, 0.9, 1.4)):
    box(f'canopy_sign_word_{k}', (w, 0.03, 0.26), (x + w / 2, CY - 0.1, CZ + 0.18), 'sign_text')
    x += w + 0.25
for side in (-1, 1):                            # светильники под козырьком и таблички на простенках
    box(f'door_bulb_{side:+d}', (0.34, 0.34, 0.06), (side * 2.3, FRONT - 1.9, CZ - 0.03), 'bulb_door').visible_shadow = False
    box(f'plaque_{side:+d}', (0.9, 0.05, 0.6), (side * (PORTAL + 0.75), FRONT - 0.03, PL + 2.4), 'sign')
    for j in range(3):
        box(f'plaque_line_{side:+d}_{j}', (0.6 - j * 0.12, 0.02, 0.07), (side * (PORTAL + 0.75), FRONT - 0.06, PL + 2.56 - j * 0.15), 'sign_text')

# сосульки под карнизом и на козырьке
bm = bmesh.new()
def icicle(x, y, z_top):
    L, r = random.uniform(0.15, 0.75), random.uniform(0.03, 0.06)
    bmesh.ops.create_cone(bm, cap_ends=False, segments=4, radius1=0.004, radius2=r, depth=L,
                          matrix=Matrix.Translation((x, y, z_top - L / 2)))
for _ in range(40):
    icicle(random.uniform(X0, X1), FRONT - 0.2, BH + 0.02)
for _ in range(14):
    icicle(random.uniform(-PORTAL - 0.7, PORTAL + 0.7), CY - 0.02, CZ + 0.02)
bm_object('icicles', bm, ['ice'])

cyl('drainpipe', 0.09, BH - 0.4, (X0 + 0.55, FRONT - 0.3, BH / 2 + 0.2), 'metal')

# крыша: вентшахты, антенна и буквы «НИИ» над входом (последняя не горит)
for i, vx in enumerate((-12.0, 4.5)):
    box(f'vent_{i}', (1.3, 1.3, 1.0), (vx, BY, BH + 0.9), 'concrete')
    box(f'vent_snow_{i}', (1.4, 1.4, 0.18), (vx, BY, BH + 1.48), 'snow')
cyl('antenna_0', 0.05, 3.0, (-15.5, BY - 1, BH + 1.9), 'metal', verts=4)
for k, w in enumerate((1.6, 1.1, 0.7)):
    box(f'antenna_0_bar_{k}', (w, 0.05, 0.05), (-15.5, BY - 1, BH + 2.4 + k * 0.4), 'metal')

GLYPH = {'Н': ('10001', '10001', '10001', '11111', '10001', '10001', '10001'),
         'И': ('10001', '10001', '10011', '10101', '11001', '10001', '10001')}
PX, LZ, LY = 0.3, BH + 1.0, FRONT + 0.6
word = 'НИИ'
step = 5 * PX + 0.5
for i, ch in enumerate(word):
    bm = bmesh.new()
    ox = (i - (len(word) - 1) / 2) * step - 2.5 * PX
    for row, bits in enumerate(GLYPH[ch]):
        for col, bit in enumerate(bits):
            if bit == '1':
                pos = (ox + (col + 0.5) * PX, LY, LZ + (6.5 - row) * PX)
                bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(pos)
                                      @ Matrix.Diagonal((PX, 0.12, PX, 1)))
    bm_object(f'roof_letter_{i}', bm, ['neon_dead' if i == len(word) - 1 else 'neon'])
for sx in (-2.6, -0.9, 0.9, 2.6):
    cyl(f'letters_strut_{sx:+.1f}', 0.04, 3.2, (sx, LY + 0.15, BH + 2.0), 'metal', verts=4)
for k in (0, 1):
    box(f'letters_rail_{k}', (5.6, 0.06, 0.06), (0, LY + 0.1, LZ + 0.3 + k * 1.5), 'metal')

# настенный фонарь на кронштейне — подсвечивает левое крыло фасада
WLX, WLZ = -13.5, PL + FH + 0.25
box('wall_lamp_arm', (0.05, 0.9, 0.05), (WLX, FRONT - 0.85, WLZ), 'metal')
box('wall_lamp_head', (0.3, 0.3, 0.1), (WLX, FRONT - 1.35, WLZ - 0.03), 'metal')
box('wall_lamp_bulb', (0.2, 0.2, 0.05), (WLX, FRONT - 1.35, WLZ - 0.1), 'bulb').visible_shadow = False

def slab(name, width, floors, loc, rot_z, lit=0.1, depth=9.0, style='ribbon', body='panel_far', fine=False):
    """Корпус института одним мешем: фасад в локальных координатах смотрит по -Y, центр по X.
    'ribbon' — ленточные окна, 'grid' — отдельные окна между рёбрами; fine — с переплётами и снегом."""
    H = PL + floors * FH + 0.6
    pp = Parts([body, 'granite', 'band', 'frame', 'win_dark', 'win_warm', 'win_lab', 'snow', 'concrete'])
    pp.add((width, depth, H), (0, depth / 2, H / 2), body)
    pp.add((width + 0.1, depth + 0.1, PL), (0, depth / 2, PL / 2), 'granite')
    pp.add((width + 0.3, depth + 0.3, 0.3), (0, depth / 2, H + 0.15), 'concrete')
    pp.add((width + 0.4, depth + 0.4, 0.2), (0, depth / 2, H + 0.4), 'snow')
    bay = BAY if style == 'ribbon' else 2.0
    n = int(width // bay)
    x0 = -n * bay / 2
    for f in range(floors):
        zb = PL + f * FH + 1.0
        if style == 'ribbon':
            pp.add((width, 0.16, 0.6), (0, -0.08, zb - 0.42), 'band')
        glass, run = 'win_dark', 0
        for c in range(n):
            if run == 0:                          # свет горит в комнате, а не в одном окне: по два-три пролёта
                glass = random.choices(('win_warm', 'win_lab', 'win_dark'), weights=(lit, lit * 0.15, 1 - lit * 1.15))[0]
                run = random.choice((2, 3)) if glass != 'win_dark' and style == 'ribbon' else 1
            run -= 1
            x = x0 + (c + 0.5) * bay
            if style == 'ribbon':
                if fine:
                    pp.add((bay, 0.04, 2.0), (x, -0.02, zb + 0.95), 'frame')
                pp.add((bay - 0.14, 0.05, 1.86), (x, -0.045, zb + 0.95), glass)
            else:
                pp.add((1.5, 0.06, 1.8), (x, -0.03, zb + 0.9), 'frame')
                pp.add((1.3, 0.05, 1.6), (x, -0.06, zb + 0.9), glass)
                if fine:
                    pp.add((1.7, 0.24, 0.06), (x, -0.12, zb - 0.03), 'snow')
    if style == 'grid':
        for c in range(n + 1):                    # рёбра между окнами на всю высоту
            pp.add((0.32, 0.26, H - PL), (x0 + c * bay, -0.13, PL + (H - PL) / 2), 'band')
    o = pp.build(name)
    o.location, o.rotation_euler.z = loc, rot_z
    return o

# высотный корпус: стоит вплотную справа и на два метра глубже, верх уходит за кадр
TW, TFRONT = 16.0, FRONT + 2.0
slab('tower', TW, 8, (X1 + TW / 2 + 0.02, TFRONT, 0), 0, lit=0.07, depth=12.0, style='grid', body='brick_b', fine=True)
# доска почёта у его подножия
HBX, HBY = X1 + 4.6, TFRONT - 2.6
for sx in (-1.15, 1.15):
    cyl(f'honour_post_{sx:+.0f}', 0.06, 2.3, (HBX + sx, HBY, 1.15), 'metal', verts=4)
box('honour_board', (2.8, 0.1, 1.5), (HBX, HBY, 1.65), 'plinth')
box('honour_head', (2.8, 0.12, 0.3), (HBX, HBY - 0.01, 2.25), 'sign')
box('honour_head_text', (1.6, 0.03, 0.12), (HBX, HBY - 0.08, 2.25), 'sign_text')
for r in range(2):
    for c in range(4):
        box(f'honour_photo_{r}_{c}', (0.42, 0.03, 0.5), (HBX - 0.96 + c * 0.64, HBY - 0.06, 1.75 - r * 0.62), 'paper')
box('honour_snow', (2.9, 0.2, 0.12), (HBX, HBY, 2.46), 'snow')

# ── фонарь ──────────────────────────────────────────────────────────────────
LX, LY, LH = -3.3, 2.3, 6.0
cyl('lamp_pole', 0.09, LH, (LX, LY, LH / 2), 'metal', r_top=0.05)
box('lamp_arm', (1.5, 0.06, 0.06), (LX + 0.7, LY, LH - 0.05), 'metal')
box('lamp_head', (0.6, 0.28, 0.12), (LX + 1.4, LY, LH - 0.12), 'metal')
bulb = box('lamp_bulb', (0.42, 0.18, 0.05), (LX + 1.4, LY, LH - 0.2), 'bulb')
bulb.visible_shadow = False
LAMP = Vector((LX + 1.4, LY, LH - 0.3))

# ── перед входом ────────────────────────────────────────────────────────────
# скамейка и урна у лестницы
BXc, BYc = 8.0, FRONT - PD - 0.3
for sx in (-0.75, 0.75):
    box(f'bench_leg_{sx:+.0f}', (0.12, 0.45, 0.45), (BXc + sx, BYc, 0.22), 'concrete')
for k in range(3):
    box(f'bench_slat_{k}', (1.9, 0.12, 0.05), (BXc, BYc - 0.15 + k * 0.15, 0.47), 'wood')
box('bench_snow', (1.9, 0.44, 0.1), (BXc, BYc, 0.55), 'snow')
cyl('urn', 0.2, 0.55, (BXc - 1.35, BYc, 0.27), 'concrete', r_top=0.26, verts=8)

# голое дерево
def branch(name, base, direction, length, r):
    d = Vector(direction).normalized()
    q = d.to_track_quat('Z', 'Y').to_euler()
    cyl(name, r, length, Vector(base) + d * length / 2, 'bark', rot=q, r_top=r * 0.4, verts=5)
    return Vector(base) + d * length

def tree(n, x, y, h=4.5):
    cyl(f'tree{n}_whitewash', 0.2, 1.1, (x, y, 0.55), 'frame', r_top=0.18, verts=6)
    top = branch(f'tree{n}_trunk', (x, y, 0), (random.uniform(-.06, .06), 0.02, 1), h, 0.17)
    for i in range(5):
        a = i * math.tau / 5 + random.uniform(-0.4, 0.4)
        d = (math.cos(a) * 0.75, math.sin(a) * 0.75, random.uniform(0.9, 1.5))
        tip = branch(f'tree{n}_br_{i}', top - Vector((0, 0, 0.45 * i)), d, random.uniform(2.4, 3.2), 0.08)
        for j in range(3):
            d2 = (d[0] + random.uniform(-.9, .9), d[1] + random.uniform(-.9, .9), random.uniform(0.6, 1.4))
            tip2 = branch(f'tree{n}_tw_{i}_{j}', tip, d2, random.uniform(1.2, 1.9), 0.04)
            branch(f'tree{n}_tw_{i}_{j}b', tip2, (d2[0] * 1.5, d2[1] * 1.5, 0.5), 0.9, 0.025)

tree(0, 12.0, 8.5)
tree(1, -12.5, 11.5, h=5.2)
tree(2, 12.5, 2.0, h=4.0)

def fir(name, at, tiers, garland=False):
    """Ель ярусами (радиус, высота, z низа), на каждом ярусе снежная шапка; с гирляндой — лампочки по краям."""
    at = Vector(at)
    cyl(f'{name}_trunk', 0.12 * tiers[0][0] / 1.5, tiers[0][2] + 0.2, at + Vector((0, 0, (tiers[0][2] + 0.2) / 2)), 'bark', verts=6)
    bm, gar = bmesh.new(), bmesh.new()
    for i, (r, h, z0) in enumerate(tiers):
        for mi, (rr, hh, dz) in enumerate([(r, h, 0), (r * 0.78, h * 0.7, h * 0.3 + 0.04)]):
            res = bmesh.ops.create_cone(bm, cap_ends=True, segments=7, radius1=rr, radius2=0.01, depth=hh,
                                        matrix=Matrix.Translation(at + Vector((0, 0, z0 + dz + hh / 2)))
                                        @ Matrix.Rotation(i * 0.5, 4, 'Z'))
            for f in {f for v in res['verts'] for f in v.link_faces}:
                f.material_index = mi
        for k in range(4 if garland else 0):
            a = i * 1.1 + k * math.tau / 4
            p = at + Vector((math.cos(a) * r * 0.86, math.sin(a) * r * 0.86, z0 + 0.12))
            res = bmesh.ops.create_cube(gar, size=0.09, matrix=Matrix.Translation(p))
            for f in {f for v in res['verts'] for f in v.link_faces}:
                f.material_index = (i + k) % 3
    bm_object(name, bm, ['fir', 'snow'])
    if garland:
        bm_object(f'{name}_garland', gar, ['gar_r', 'gar_y', 'gar_b']).visible_shadow = False
    mound(f'{name}_drift', (at.x, at.y, 0), (tiers[0][0], tiers[0][0] * 0.93, 0.4))

# новогодняя ёлка с гирляндой — слева от дорожки, под фонарём
fir('fir', (-2.2, 8.0, 0), [(1.5, 1.6, 0.5), (1.15, 1.4, 1.3), (0.8, 1.2, 2.1), (0.45, 1.0, 2.9)], garland=True)
# две высокие ели по сторонам от входа — как у всякого института
SPRUCE = [(2.0, 1.9, 0.9), (1.75, 1.8, 1.9), (1.5, 1.7, 2.9), (1.25, 1.6, 3.9), (1.0, 1.5, 4.9), (0.72, 1.4, 5.8), (0.42, 1.3, 6.7)]
for side in (-1, 1):
    fir(f'spruce_{side:+d}', (side * 8.6, FRONT - 2.4, 0), SPRUCE)

# корпуса института на фоне — чтобы при повороте камеры не было пустоты
slab('lab_left', 30, 4, (-27, 3, 0), math.pi / 2, lit=0.10)
slab('lab_far', 36, 5, (-40, 46, 0), 0, lit=0.12)
slab('lab_back', 42, 4, (0, -30, 0), math.pi, lit=0.10)

# машина под снегом (обобщённый угловатый седан); всё висит на узле 'car'
CAR_X, CAR_Y, CAR_A = -5.6, 6.2, math.radians(-18)
car = empty('car', (CAR_X, CAR_Y, 0))
car.rotation_euler.z = CAR_A
box('car_body', (4.1, 1.6, 0.5), (0, 0, 0.55), 'car_paint', parent=car)
taper('car_cabin', (2.2, 1.5, 0.5), (-0.2, 0, 1.05), 'win_dark', top=(0.70, 0.86), shift=-0.03, parent=car)
box('car_roof', (1.56, 1.3, 0.05), (-0.27, 0, 1.32), 'car_paint', parent=car)
for sx in (-2.07, 2.07):
    box(f'car_bumper_{sx:+.0f}', (0.1, 1.64, 0.1), (sx, 0, 0.4), 'chrome', parent=car)
for sy in (-0.55, 0.55):
    box(f'car_head_{sy:+.1f}', (0.04, 0.24, 0.2), (2.06, sy, 0.62), 'headlamp', parent=car)
    box(f'car_tail_{sy:+.1f}', (0.04, 0.3, 0.14), (-2.06, sy, 0.62), 'tail', parent=car)
for sx in (-1.3, 1.3):
    for sy in (-0.74, 0.74):
        w = cyl(f'car_wheel_{sx:+.0f}_{sy:+.0f}', 0.3, 0.2, (sx, sy, 0.3), 'tyre',
                rot=(math.pi / 2, 0, 0), verts=8)
        w.parent = car
taper('car_snow_roof', (1.7, 1.45, 0.26), (-0.27, 0, 1.47), 'snow', top=(0.78, 0.8), parent=car)
taper('car_snow_hood', (1.15, 1.55, 0.17), (1.45, 0, 0.88), 'snow', top=(0.8, 0.85), shift=-0.05, parent=car)
taper('car_snow_trunk', (0.85, 1.55, 0.16), (-1.6, 0, 0.88), 'snow', top=(0.8, 0.85), parent=car)
taper('car_snow_windshield', (0.5, 1.3, 0.3), (0.72, 0, 0.98), 'snow', top=(0.3, 0.8), shift=-0.25, parent=car)
rot = Matrix.Rotation(CAR_A, 3, 'Z')
for i, (lx, ly, sc) in enumerate([(-1.5, 0.9, (1.6, 0.8, 0.42)), (1.6, -0.9, (1.1, 0.6, 0.3)),
                                  (2.3, 0.3, (0.8, 1.0, 0.33))]):
    wpos = rot @ Vector((lx, ly, 0)) + Vector((CAR_X, CAR_Y, 0))
    mound(f'car_drift_{i}', wpos, sc)

# плоская заливка граней (никакого сглаживания — в духе PS1)
for o in STATIC.objects:
    if o.type == 'MESH':
        for p in o.data.polygons:
            p.use_smooth = False

# ── FX: падающий снег и конус света (только для превью в Blender) ───────────
bm = bmesh.new()
for _ in range(420):
    if random.random() < 0.65:                 # гуще под фонарём
        z = random.uniform(0.2, LAMP.z)
        r = (LAMP.z - z) * 0.75 * math.sqrt(random.random())
        a = random.uniform(0, math.tau)
        p = Vector((LAMP.x + r * math.cos(a), LAMP.y + r * math.sin(a), z))
    else:
        p = Vector((random.uniform(-10, 10), random.uniform(-6, 9), random.uniform(0.2, 8)))
    bmesh.ops.create_cube(bm, size=random.uniform(0.025, 0.05), matrix=Matrix.Translation(p))
me = bpy.data.meshes.new('snowflakes')
bm.to_mesh(me); bm.free()
flakes = bpy.data.objects.new('snowflakes', me)
flakes.data.materials.append(mat('flake', (1, 1, 1), emit=1.2))
flakes.visible_shadow = False
FX.objects.link(flakes)

cone_h = LAMP.z
bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=cone_h * 0.8, radius2=0.2, depth=cone_h,
                                end_fill_type='NOTHING', location=(LAMP.x, LAMP.y, cone_h / 2))
cone = put(bpy.context.object, FX)
cone.name = 'light_cone'
cone.visible_shadow = False
cm = bpy.data.materials.new('light_cone')
cm.use_nodes = True
nt = cm.node_tree
nt.nodes.clear()
out = nt.nodes.new('ShaderNodeOutputMaterial')
mix = nt.nodes.new('ShaderNodeMixShader')
tr = nt.nodes.new('ShaderNodeBsdfTransparent')
em = nt.nodes.new('ShaderNodeEmission')
em.inputs['Color'].default_value = (1.0, 0.62, 0.28, 1)
em.inputs['Strength'].default_value = 1.0
mix.inputs['Fac'].default_value = 0.011
nt.links.new(tr.outputs[0], mix.inputs[1])
nt.links.new(em.outputs[0], mix.inputs[2])
nt.links.new(mix.outputs[0], out.inputs['Surface'])
for attr, val in (('surface_render_method', 'BLENDED'), ('blend_method', 'BLEND')):
    try: setattr(cm, attr, val)
    except Exception: pass
cm.use_backface_culling = False
cone.data.materials.append(cm)

# ── свет ────────────────────────────────────────────────────────────────────
def light(name, kind, loc, rgb, energy, **kw):
    d = bpy.data.lights.new(name, kind)
    d.color, d.energy = rgb, energy
    for k, v in kw.items():
        setattr(d, k, v)
    o = bpy.data.objects.new(name, d)
    o.location = loc
    RIG.objects.link(o)
    return o

# главный: один тёплый фонарь
light('L_lamp', 'SPOT', LAMP, (1.0, 0.62, 0.26), 2600,
      spot_size=math.radians(125), spot_blend=0.85, shadow_soft_size=0.15)
# лампа под козырьком — тёплая, как на рефах
light('L_door', 'POINT', (0, FRONT - 1.9, CZ - 0.6), (1.0, 0.72, 0.36), 300, shadow_soft_size=0.1)
# настенный фонарь
light('L_wall', 'POINT', (WLX, FRONT - 1.35, WLZ - 0.3), (1.0, 0.66, 0.30), 260, shadow_soft_size=0.15)
# слабый отсвет от окон на снег
light('L_windows', 'POINT', (-6, FRONT - 2.5, 5.0), (1.0, 0.6, 0.25), 60, shadow_soft_size=1.0)
# луна — чтобы силуэты не проваливались в чёрное
moon = light('L_moon', 'SUN', (0, 0, 20), (0.45, 0.6, 1.0), 0.2)
moon.rotation_euler = (math.radians(55), 0, math.radians(-140))

world = bpy.data.worlds.new('night')
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.010, 0.016, 0.040, 1)
bg.inputs['Strength'].default_value = 1.0
scene.world = world

# ── камера: взгляд человека, идущего по тропинке ко входу ───────────────────
cam_d = bpy.data.cameras.new('Camera')
cam_d.lens = 24                                 # в вертикальном кадре плёнка 36 мм — это высота: 74° по вертикали
cam = bpy.data.objects.new('Camera', cam_d)
cam.location = (1.7, -4.4, 1.6)
target = Vector((0.2, 8.0, 4.6))                # корпус с вывеской — в верхней половине, снег под кнопки меню — в нижней
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
RIG.objects.link(cam)
scene.camera = cam

# ── рендер: 240x426, как backbuffer игры ─────────────────────────────────────
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = eng
        break
    except TypeError:
        pass
scene.render.resolution_x, scene.render.resolution_y = 240, 426
scene.render.resolution_percentage = 100
scene.render.filter_size = 0.5
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = os.path.join(OUT, 'preview_240.png')

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'yard.blend'))
bpy.ops.render.render(write_still=True)

def upscale3(src, dst):
    img = bpy.data.images.load(src)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4).repeat(3, 0).repeat(3, 1)
    out = bpy.data.images.new('x3', w * 3, h * 3, alpha=True)
    out.pixels.foreach_set(a.ravel())
    out.filepath_raw, out.file_format = dst, 'PNG'
    out.save()
    bpy.data.images.remove(img); bpy.data.images.remove(out)
upscale3(scene.render.filepath, os.path.join(OUT, 'preview_x3.png'))

# ── экспорт в glTF (без FX) ─────────────────────────────────────────────────
bpy.ops.object.select_all(action='DESELECT')
for o in list(STATIC.objects) + list(RIG.objects):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'yard.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True,
                          export_cameras=True, export_lights=True)
print('DONE', len(STATIC.objects), 'static objects')
