"""Двор перед НИИ — блокаут сцены со светом.

Запуск:  blender --background --python build_yard.py
Создаёт рядом: yard.blend, yard.glb, preview_320.png

Единицы — метры, Z вверх. Все материалы — плоский цвет без текстур,
чтобы сцена без потерь уезжала в glTF и в низкополигональный WebGL-рендер.
Коллекции:
  STATIC — геометрия, которая экспортируется в игру
  FX     — снежинки и конус света (в игре делаются кодом, не экспортируются)
  RIG    — камера и источники света (экспортируются как узлы glTF)
"""
import bpy, bmesh, math, os, random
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
box('path', (0.9, 26, 0.004), (0, 3.0, 0.003), 'snow_path')
for i, (x, y, sx, sy, sz) in enumerate([
        (-10.0, 10.5, 2.6, 1.8, 0.55), (7.0, 10.5, 3.0, 1.6, 0.6),
        (-7.2, 14.6, 2.0, 1.3, 0.6), (3.3, 14.4, 1.9, 1.4, 0.75),
        (5.5, -1.5, 2.2, 1.5, 0.3), (-6.0, -2.5, 2.5, 2.0, 0.35),
        (-3.3, 2.3, 0.7, 0.7, 0.18)]):
    mound(f'drift_{i}', (x, y, 0), (sx, sy, sz))

# ── корпус НИИ ──────────────────────────────────────────────────────────────
BX, BY, BW, BD, BH = 0, 20, 30, 8, 10.8        # центр, ширина, глубина, высота
FRONT = BY - BD / 2                            # y фасада
box('nii_body', (BW, BD, BH), (BX, BY, BH / 2), 'brick_b')
box('nii_plinth', (BW + 0.1, BD + 0.1, 0.7), (BX, BY, 0.35), 'plinth')
box('nii_parapet', (BW + 0.2, BD + 0.2, 0.3), (BX, BY, BH + 0.15), 'concrete')
box('nii_roof_snow', (BW + 0.3, BD + 0.3, 0.22), (BX, BY, BH + 0.4), 'snow')

# кирпичная кладка фасада: одна сетка, оттенок кирпича = слот материала грани.
# Кирпичи нарочно крупные (0.9 x 0.3 м), чтобы читались в 320x240.
BR_W, BR_H, Z0 = 0.9, 0.3, 0.7
rows = math.ceil((BH - Z0) / BR_H)
band = {rows - 1, rows - 2} | {int((0.3 + f * 3.2 - Z0) / BR_H) for f in (1, 2)}
bm = bmesh.new()
y = FRONT - 0.015
for r in range(rows):
    z0 = Z0 + r * BR_H
    z1 = min(z0 + BR_H, BH)
    x = -BW / 2 - (BR_W / 2 if r % 2 else 0)   # перевязка: чётные ряды со сдвигом
    while x < BW / 2:
        x0, x1 = max(x, -BW / 2), min(x + BR_W, BW / 2)
        x += BR_W
        if x1 - x0 < 1e-4:
            continue
        f = bm.faces.new([bm.verts.new(c) for c in
                          ((x0, y, z0), (x1, y, z0), (x1, y, z1), (x0, y, z1))])
        f.material_index = 4 if r in band else random.choices(range(4), weights=(4, 5, 2, 2))[0]
bm_object('nii_bricks', bm, ['brick_a', 'brick_b', 'brick_c', 'brick_d', 'brick_lt'])

# окна: рама, стекло, переплёт с форточкой, снег на отливе
lit = {(1, 3): 'win_warm', (2, -4): 'win_warm', (2, 1): 'win_lab',
       (1, -3): 'win_warm', (2, 4): 'win_red'}
curtains, plants = {(1, 3), (1, -3)}, {(1, -3), (2, -4)}
for f in range(3):
    for c in range(-4, 5):
        if f == 0 and c == 0:
            continue                            # здесь вход
        x, z, k = c * 3.0, 1.9 + f * 3.2, f'{f}_{c}'
        box(f'win_frame_{k}', (1.72, 0.10, 1.62), (x, FRONT - 0.05, z), 'frame')
        box(f'win_glass_{k}', (1.50, 0.04, 1.40), (x, FRONT - 0.11, z), lit.get((f, c), 'win_dark'))
        box(f'win_bar_v_{k}', (0.07, 0.04, 1.40), (x - 0.22, FRONT - 0.14, z), 'frame')
        box(f'win_bar_h_{k}', (0.97, 0.04, 0.07), (x + 0.265, FRONT - 0.14, z + 0.3), 'frame')
        box(f'sill_{k}', (1.9, 0.26, 0.09), (x, FRONT - 0.14, z - 0.86), 'snow')
        if (f, c) in curtains:
            box(f'curtain_{k}', (0.5, 0.02, 1.40), (x + 0.5, FRONT - 0.135, z), 'curtain')
        if (f, c) in plants:
            box(f'pot_{k}', (0.2, 0.08, 0.14), (x - 0.5, FRONT - 0.17, z - 0.63), 'tyre')
            box(f'plant_{k}', (0.34, 0.05, 0.36), (x - 0.5, FRONT - 0.17, z - 0.38), 'plant')

# сосульки под карнизом и на козырьке
bm = bmesh.new()
def icicle(x, y, z_top):
    L, r = random.uniform(0.15, 0.75), random.uniform(0.03, 0.06)
    bmesh.ops.create_cone(bm, cap_ends=False, segments=4, radius1=0.004, radius2=r, depth=L,
                          matrix=Matrix.Translation((x, y, z_top - L / 2)))
for _ in range(46):
    icicle(random.uniform(-BW / 2, BW / 2), FRONT - 0.1, BH + 0.02)
for _ in range(9):
    icicle(random.uniform(-1.6, 1.6), FRONT - 1.68, 2.77)
bm_object('icicles', bm, ['ice'])

# водосточные трубы
for sx in (-13.5, 13.5):
    cyl(f'drainpipe_{sx:+.0f}', 0.09, BH - 0.4, (sx, FRONT - 0.12, BH / 2 + 0.2), 'metal')

# крыша: вентшахты, антенны и буквы «НИИ» (последняя не горит)
for i, vx in enumerate((-7.0, 9.0)):
    box(f'vent_{i}', (1.3, 1.3, 1.0), (vx, BY, BH + 0.9), 'concrete')
    box(f'vent_snow_{i}', (1.4, 1.4, 0.18), (vx, BY, BH + 1.48), 'snow')
for i, ax in enumerate((-11.5, 12.5)):
    cyl(f'antenna_{i}', 0.05, 3.0, (ax, BY - 1, BH + 1.9), 'metal', verts=4)
    for k, w in enumerate((1.6, 1.1, 0.7)):
        box(f'antenna_{i}_bar_{k}', (w, 0.05, 0.05), (ax, BY - 1, BH + 2.4 + k * 0.4), 'metal')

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

# вход — как подъезд на рефах: железная дверь, доска объявлений, домофон,
# боковые стенки крыльца, вытоптанный снег, тёплая лампа слева под козырьком
box('door_frame', (2.1, 0.08, 2.55), (0, FRONT - 0.04, 1.55), 'concrete')
box('door', (1.7, 0.1, 2.2), (0, FRONT - 0.09, 1.4), 'door')
box('door_split', (0.04, 0.12, 2.2), (0.3, FRONT - 0.1, 1.4), 'metal')
box('intercom', (0.14, 0.05, 0.26), (-1.2, FRONT - 0.04, 1.5), 'chrome')
box('notice_board', (0.8, 0.04, 1.0), (-2.0, FRONT - 0.04, 1.65), 'wood')
for i in range(8):
    box(f'notice_{i}', (random.uniform(0.14, 0.26), 0.02, random.uniform(0.14, 0.26)),
        (-2.0 + random.uniform(-0.27, 0.27), FRONT - 0.07, 1.65 + random.uniform(-0.35, 0.35)), 'paper')
box('sign', (0.7, 0.05, 0.45), (1.6, FRONT - 0.04, 1.75), 'sign')
box('door_steps', (3.0, 1.4, 0.3), (0, FRONT - 0.7, 0.15), 'concrete')
box('porch_trampled', (3.6, 3.0, 0.004), (0, FRONT - 2.7, 0.004), 'snow_path')
for sx in (-1.75, 1.75):
    box(f'porch_wall_{sx:+.0f}', (0.3, 1.5, 0.95), (sx, FRONT - 0.75, 0.47), 'plinth')
    box(f'porch_wall_snow_{sx:+.0f}', (0.36, 1.56, 0.14), (sx, FRONT - 0.75, 1.0), 'snow')
    cyl(f'canopy_post_{sx:+.0f}', 0.04, 1.85, (sx, FRONT - 1.4, 1.87), 'metal')
box('canopy', (3.9, 1.7, 0.16), (0, FRONT - 0.85, 2.85), 'concrete')
taper('canopy_snow', (4.0, 1.8, 0.3), (0, FRONT - 0.85, 3.08), 'snow', top=(0.9, 0.8))
box('door_bulb', (0.2, 0.12, 0.14), (-0.95, FRONT - 0.1, 2.62), 'bulb_door').visible_shadow = False

# настенный фонарь на кронштейне — подсвечивает кладку справа
WLX, WLZ = 10.5, 4.7
box('wall_lamp_arm', (0.05, 0.9, 0.05), (WLX, FRONT - 0.45, WLZ), 'metal')
box('wall_lamp_head', (0.3, 0.3, 0.1), (WLX, FRONT - 0.95, WLZ - 0.03), 'metal')
box('wall_lamp_bulb', (0.2, 0.2, 0.05), (WLX, FRONT - 0.95, WLZ - 0.1), 'bulb').visible_shadow = False

# застеклённые балконы
for c, f, glass in ((-2, 1, 'win_dark'), (-2, 2, 'win_dark'), (2, 1, 'win_warm'), (2, 2, 'win_dark')):
    x, z, k = c * 3.0, 1.9 + f * 3.2, f'{f}_{c}'
    box(f'balc_slab_{k}', (2.5, 1.05, 0.1), (x, FRONT - 0.52, z - 0.95), 'concrete')
    box(f'balc_panel_{k}', (2.4, 1.0, 1.0), (x, FRONT - 0.5, z - 0.4), 'balcony')
    box(f'balc_glass_{k}', (2.3, 0.9, 0.9), (x, FRONT - 0.5, z + 0.55), glass)
    box(f'balc_top_{k}', (2.4, 1.0, 0.08), (x, FRONT - 0.5, z + 1.04), 'frame')
    for dx in (-1.15, -0.4, 0.4, 1.15):
        box(f'balc_bar_{k}_{dx:+.1f}', (0.07, 0.04, 0.9), (x + dx, FRONT - 1.0, z + 0.55), 'frame')
    if f == 2:
        taper(f'balc_snow_{k}', (2.5, 1.1, 0.2), (x, FRONT - 0.5, z + 1.18), 'snow', top=(0.9, 0.8))

# ── фонарь ──────────────────────────────────────────────────────────────────
LX, LY, LH = -3.3, 2.3, 6.0
cyl('lamp_pole', 0.09, LH, (LX, LY, LH / 2), 'metal', r_top=0.05)
box('lamp_arm', (1.5, 0.06, 0.06), (LX + 0.7, LY, LH - 0.05), 'metal')
box('lamp_head', (0.6, 0.28, 0.12), (LX + 1.4, LY, LH - 0.12), 'metal')
bulb = box('lamp_bulb', (0.42, 0.18, 0.05), (LX + 1.4, LY, LH - 0.2), 'bulb')
bulb.visible_shadow = False
LAMP = Vector((LX + 1.4, LY, LH - 0.3))

# ── качели ──────────────────────────────────────────────────────────────────
SX, SY, SH, SW = 3.0, 3.6, 2.3, 3.0
spread = 0.85
ang = math.atan2(spread, SH)
leg = math.hypot(spread, SH)
for side in (-1, 1):
    x = SX + side * SW / 2
    for d in (-1, 1):
        cyl(f'swing_leg_{side:+d}_{d:+d}', 0.045, leg,
            (x, SY + d * spread / 2, SH / 2), 'paint_blu', rot=(d * ang, 0, 0))
cyl('swing_bar', 0.045, SW + 0.2, (SX, SY, SH), 'paint_blu', rot=(0, math.pi / 2, 0))
box('swing_bar_snow', (SW, 0.1, 0.06), (SX, SY, SH + 0.07), 'snow')
for i, (dx, tilt) in enumerate([(-0.7, 0.0), (0.7, math.radians(17))]):
    piv = empty(f'swing_pivot_{i}', (SX + dx, SY, SH))   # в игре качаем этот узел
    piv.rotation_euler.x = tilt
    for cx in (-0.2, 0.2):
        box(f'swing_chain_{i}_{cx:+.1f}', (0.025, 0.025, 1.8), (cx, 0, -0.9), 'metal', parent=piv)
    box(f'swing_seat_{i}', (0.5, 0.2, 0.04), (0, 0, -1.8), 'seat', parent=piv)
    if tilt == 0:
        box(f'swing_seat_snow_{i}', (0.5, 0.2, 0.07), (0, 0, -1.74), 'snow', parent=piv)

# ── мелочи двора ────────────────────────────────────────────────────────────
# скамейка у входа
BXc, BYc = -3.7, FRONT - 1.0
for sx in (-0.75, 0.75):
    box(f'bench_leg_{sx:+.0f}', (0.12, 0.45, 0.45), (BXc + sx, BYc, 0.22), 'concrete')
for k in range(3):
    box(f'bench_slat_{k}', (1.9, 0.12, 0.05), (BXc, BYc - 0.15 + k * 0.15, 0.47), 'wood')
box('bench_snow', (1.9, 0.44, 0.1), (BXc, BYc, 0.55), 'snow')
cyl('urn', 0.2, 0.55, (BXc + 1.35, BYc, 0.27), 'concrete', r_top=0.26, verts=8)

# стойка для выбивания ковров
for sx in (-1.1, 1.1):
    cyl(f'rack_post_{sx:+.0f}', 0.04, 2.0, (8.0 + sx, 5.5, 1.0), 'paint_grn')
cyl('rack_bar', 0.04, 2.3, (8.0, 5.5, 2.0), 'paint_grn', rot=(0, math.pi / 2, 0))

# низкая ограда палисадника вдоль фасада
for side in (-1, 1):
    x0 = side * 8.5
    cyl(f'fence_rail_{side:+d}', 0.025, 11.0, (x0, 13.5, 0.45), 'paint_grn', rot=(0, math.pi / 2, 0), verts=4)
    for k in range(6):
        cyl(f'fence_post_{side:+d}_{k}', 0.03, 0.5, (x0 - 5.5 + k * 2.2, 13.5, 0.25), 'paint_grn', verts=4)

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

tree(0, 7.6, 9.6)
tree(1, -11.0, 11.5, h=5.2)
tree(2, 12.5, 4.0, h=4.0)

# ёлка в снегу, с гирляндой — слева от тропинки, под фонарём
FIR = Vector((-2.2, 8.0, 0))
cyl('fir_trunk', 0.12, 0.7, FIR + Vector((0, 0, 0.35)), 'bark', verts=6)
bm = bmesh.new()
gar = bmesh.new()
for i, (r, h, z0) in enumerate([(1.5, 1.6, 0.5), (1.15, 1.4, 1.3), (0.8, 1.2, 2.1), (0.45, 1.0, 2.9)]):
    for mi, (rr, hh, dz) in enumerate([(r, h, 0), (r * 0.78, h * 0.7, h * 0.3 + 0.04)]):
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=7, radius1=rr, radius2=0.01, depth=hh,
                                    matrix=Matrix.Translation(FIR + Vector((0, 0, z0 + dz + hh / 2)))
                                    @ Matrix.Rotation(i * 0.5, 4, 'Z'))
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.material_index = mi
    for k in range(4):                                # лампочки гирлянды по краю яруса
        a = i * 1.1 + k * math.tau / 4
        p = FIR + Vector((math.cos(a) * r * 0.86, math.sin(a) * r * 0.86, z0 + 0.12))
        res = bmesh.ops.create_cube(gar, size=0.09, matrix=Matrix.Translation(p))
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.material_index = (i + k) % 3
bm_object('fir', bm, ['fir', 'snow'])
bm_object('fir_garland', gar, ['gar_r', 'gar_y', 'gar_b']).visible_shadow = False
mound('fir_drift', (FIR.x, FIR.y, 0), (1.5, 1.4, 0.4))

# типовой корпус одним мешем: фасад в локальных координатах смотрит по -Y, центр по X
def block(name, width, floors, loc, rot_z, lit=0.12, bricks=True, depth=8.0, entrance=True):
    H = 0.7 + floors * 3.2 + 0.5
    mats = ['brick_b', 'brick_a', 'brick_c', 'brick_d', 'brick_lt', 'plinth', 'frame',
            'win_dark', 'win_warm', 'snow', 'concrete', 'door']
    idx = {k: i for i, k in enumerate(mats)}
    bm = bmesh.new()
    def add(size, pos, m):
        res = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(pos) @ Matrix.Diagonal((*size, 1)))
        for f in {f for v in res['verts'] for f in v.link_faces}:
            f.material_index = idx[m]
    add((width, depth, H), (0, depth / 2, H / 2), 'brick_b')
    add((width + 0.1, depth + 0.1, 0.7), (0, depth / 2, 0.35), 'plinth')
    add((width + 0.3, depth + 0.3, 0.25), (0, depth / 2, H + 0.12), 'snow')
    if bricks:
        rows = math.ceil((H - 0.7) / BR_H)
        band = {rows - 1, rows - 2} | {int((0.3 + f * 3.2 - 0.7) / BR_H) for f in range(1, floors)}
        for r in range(rows):
            z0 = 0.7 + r * BR_H
            z1 = min(z0 + BR_H, H)
            x = -width / 2 - (BR_W / 2 if r % 2 else 0)
            while x < width / 2:
                x0, x1 = max(x, -width / 2), min(x + BR_W, width / 2)
                x += BR_W
                if x1 - x0 < 1e-4:
                    continue
                f = bm.faces.new([bm.verts.new(c) for c in
                                  ((x0, -0.015, z0), (x1, -0.015, z0), (x1, -0.015, z1), (x0, -0.015, z1))])
                f.material_index = 4 if r in band else random.choices((1, 0, 2, 3), weights=(4, 5, 2, 2))[0]
    ncol = int((width - 2.4) // 3) + 1
    for f in range(floors):
        for c in range(ncol):
            x, z = (c - (ncol - 1) / 2) * 3.0, 1.9 + f * 3.2
            if entrance and f == 0 and c == ncol // 2:
                add((1.7, 0.1, 2.2), (x, -0.09, 1.4), 'door')
                add((3.4, 1.7, 0.16), (x, -0.85, 2.85), 'concrete')
                add((3.5, 1.8, 0.2), (x, -0.85, 3.03), 'snow')
                continue
            add((1.72, 0.10, 1.62), (x, -0.05, z), 'frame')
            add((1.50, 0.04, 1.40), (x, -0.11, z), 'win_warm' if random.random() < lit else 'win_dark')
            add((0.07, 0.04, 1.40), (x - 0.22, -0.14, z), 'frame')
            add((1.9, 0.26, 0.09), (x, -0.14, z - 0.86), 'snow')
    o = bm_object(name, bm, mats)
    o.location, o.rotation_euler.z = loc, rot_z
    return o

# угловое крыло справа: вместе с главным корпусом замыкает двор буквой «Г»
block('wing_right', 30, 3, (BW / 2, FRONT - 15, 0), -math.pi / 2, lit=0.10)
box('wing_corner', (8, BD, BH), (BW / 2 + 4, BY, BH / 2), 'brick_b')
box('wing_corner_snow', (8.3, BD + 0.3, 0.22), (BW / 2 + 4, BY, BH + 0.4), 'snow')
# дома на фоне, развёрнутые перпендикулярно — чтобы при повороте камеры не было пустоты
block('house_left', 30, 5, (-26, 3, 0), math.pi / 2, lit=0.14, bricks=False)
block('house_far', 36, 5, (-40, 46, 0), 0, lit=0.16, bricks=False)
block('house_back', 42, 5, (0, -30, 0), math.pi, lit=0.14, bricks=False)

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
light('L_door', 'POINT', (-0.95, FRONT - 0.55, 2.5), (1.0, 0.72, 0.36), 160, shadow_soft_size=0.1)
# настенный фонарь
light('L_wall', 'POINT', (WLX, FRONT - 0.95, WLZ - 0.3), (1.0, 0.66, 0.30), 260, shadow_soft_size=0.15)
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
cam_d.lens = 24
cam = bpy.data.objects.new('Camera', cam_d)
cam.location = (2.2, -6.0, 1.6)
target = Vector((0.3, 8.0, 3.7))
cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
RIG.objects.link(cam)
scene.camera = cam

# ── рендер: 320x240, как backbuffer шаблона ─────────────────────────────────
for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT'):
    try:
        scene.render.engine = eng
        break
    except TypeError:
        pass
scene.render.resolution_x, scene.render.resolution_y = 320, 240
scene.render.resolution_percentage = 100
scene.render.filter_size = 0.5
scene.view_settings.view_transform = 'Standard'
scene.view_settings.look = 'None'
scene.render.image_settings.file_format = 'PNG'
scene.render.filepath = os.path.join(OUT, 'preview_320.png')

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'yard.blend'))
bpy.ops.render.render(write_still=True)

# ── экспорт в glTF (без FX) ─────────────────────────────────────────────────
bpy.ops.object.select_all(action='DESELECT')
for o in list(STATIC.objects) + list(RIG.objects):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'yard.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True,
                          export_cameras=True, export_lights=True)
print('DONE', len(STATIC.objects), 'static objects')
