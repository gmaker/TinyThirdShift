"""Коридор между сменами «Третьей смены»: три двери, за каждой — свой кабинет со своей программой.

Запуск:  blender --background --python build_hall.py
Создаёт рядом: hall.blend, hall.glb, preview_hall_240.png / _x3.png (три двери на выбор),
               preview_hall_open_*.png (средняя открыта), preview_hall_last_*.png (открыта одна — комиссия)

Единицы — метры, Z вверх, игрок смотрит по +Y на стену с дверями (её лицо — плоскость y = 0).
Кадр вертикальный, 240 x 426: двери стоят тесно, во всю ширину кадра, под ними — место для бумажки о кабинете.
Имена — договор с игрой (src/scenes/Hall.js):
  door_N          петля двери: пустышка, игра вращает её вокруг вертикали, дверь уходит внутрь
  door_N_leaf     полотно: игра красит его в цвет кабинета (src/game/Looks.js)
  door_sign_N     табличка над дверью: название программы игра пишет сама
  door_lamp_N     лампочка над табличкой, L_door_N — её свет; у закрытого кабинета не горят
  L_inside_N      свет из кабинета: загорается, когда дверь открывают
  Cam_hall        общий вид; Cam_door_N — куда камера идёт, когда дверь выбрана
Цвета дверей на превью — из того же src/game/Looks.js.
"""
import bpy, bmesh, math, os, random, json, re
import numpy as np
from mathutils import Vector, Matrix

OUT = os.path.dirname(os.path.abspath(__file__))
random.seed(204)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

STATIC, RIG = collection('STATIC'), collection('RIG')

LOOKS = json.loads(re.search(r'/\*json\*/(.*)/\*json\*/', open(os.path.join(OUT, '..', 'src', 'game', 'Looks.js'), encoding='utf-8').read(), re.S).group(1))
SAMPLE = tuple(os.environ['SAMPLE'].split(',')) if os.environ.get('SAMPLE') else ('inspection', 'crunch', 'layoffs')      # чьи двери на превью
DRAFT = os.environ.get('HALL_OUT', '')             # с этой переменной — только превью в эту папку: ни blend, ни glb
DOORS = 3

# ── палитра ───────────────────────────────────────────────────────────────
M = {}
def mat(key, rgb, emit=0.0):
    m = bpy.data.materials.new(key)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*rgb, 1)
    b.inputs['Roughness'].default_value = 1.0
    if emit:
        b.inputs['Emission Color'].default_value = (*rgb, 1)
        b.inputs['Emission Strength'].default_value = emit
    m.diffuse_color = (*rgb, 1)
    M[key] = m

for key, rgb, *e in [
    ('paint', (0.13, 0.17, 0.15)), ('whitewash', (0.36, 0.35, 0.31)), ('stripe', (0.05, 0.08, 0.07)),
    ('ceiling', (0.28, 0.28, 0.25)), ('floor_a', (0.17, 0.11, 0.07)), ('floor_b', (0.11, 0.075, 0.05)),
    ('skirting', (0.09, 0.055, 0.035)), ('frame', (0.11, 0.065, 0.04)), ('reveal', (0.05, 0.035, 0.025)),
    ('runner', (0.34, 0.04, 0.035)), ('runner_edge', (0.07, 0.15, 0.07)), ('runner_line', (0.50, 0.38, 0.10)),
    ('brass', (0.50, 0.36, 0.11)), ('chrome', (0.42, 0.43, 0.45)), ('metal', (0.16, 0.17, 0.18)),
    ('paper', (0.66, 0.65, 0.58)), ('ink', (0.03, 0.035, 0.04)), ('cork', (0.30, 0.19, 0.10)),
    ('sign', (0.62, 0.59, 0.47), 0.85), ('sign_frame', (0.07, 0.045, 0.03)),
    ('bulb', (1.0, 0.74, 0.38), 6.0), ('lamp_off', (0.10, 0.09, 0.08)),
    ('room_glow', (1.0, 0.58, 0.24), 1.15), ('room_dark', (0.02, 0.02, 0.022)),
    ('lamp_amber', (1.0, 0.62, 0.12), 3.0), ('fire_red', (0.52, 0.05, 0.04)), ('wood', (0.24, 0.14, 0.07)),
    ('seat', (0.30, 0.10, 0.07)), ('glass_dark', (0.02, 0.03, 0.04)), ('clock_face', (0.60, 0.58, 0.50), 0.25),
    ('door_shut', (0.10, 0.07, 0.05)), ('pipe', (0.22, 0.23, 0.21)), ('banner', (0.45, 0.04, 0.03)),
    ('leaf', (0.04, 0.16, 0.06)), ('leaf_lt', (0.07, 0.25, 0.09)), ('tub', (0.20, 0.13, 0.08)),
]:
    mat(key, rgb, e[0] if e else 0.0)
for k, who in enumerate(SAMPLE):
    mat(f'door_{k}', LOOKS[who]['door'])

# ── примитивы ─────────────────────────────────────────────────────────────
def box(name, size, loc, m, rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name, o.scale = name, size
    o.data.materials.append(M[m])
    for c in list(o.users_collection):
        c.objects.unlink(o)
    STATIC.objects.link(o)
    if parent:
        o.parent = parent
    return o

def cyl(name, r, depth, loc, m, rot=(0, 0, 0), verts=8, r_top=None, parent=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r_top is None else r_top,
                                    depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(M[m])
    for c in list(o.users_collection):
        c.objects.unlink(o)
    STATIC.objects.link(o)
    if parent:
        o.parent = parent
    return o

AX_Y = (math.pi / 2, 0, 0)

def multi(name, parts, parent=None):
    """Много брусков одним объектом: мелочь на двери не должна стоить игре по вызову отрисовки на штуку."""
    bm, mats = bmesh.new(), []
    for size, loc, m in parts:
        if m not in mats:
            mats.append(m)
        made = bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation(loc) @ Matrix.Diagonal((*size, 1)))
        for f in {f for v in made['verts'] for f in v.link_faces}:
            f.material_index = mats.index(m)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(M[m])
    o = bpy.data.objects.new(name, me)
    STATIC.objects.link(o)
    if parent:
        o.parent = parent
    return o

def empty(name, loc, rot=(0, 0, 0), parent=None):
    e = bpy.data.objects.new(name, None)
    e.location, e.rotation_euler = loc, rot
    e.empty_display_size = 0.05
    STATIC.objects.link(e)
    if parent:
        e.parent = parent
    return e

# ── коридор ───────────────────────────────────────────────────────────────
HX, HY, HH = 5.0, 5.2, 3.0                         # полуширина вдоль стены, глубина от стены к зрителю, высота
PITCH, DW, DH = 1.18, 0.95, 2.05                   # шаг дверей, проём
DX = [(k - (DOORS - 1) / 2) * PITCH for k in range(DOORS)]
WT = 0.26                                          # толщина стены

# пол: плитка в шашку и ковровая дорожка вдоль стены
bm = bmesh.new()
TILE = 0.5
for i in range(int(2 * HX / TILE)):
    for j in range(int(HY / TILE)):
        x0, y0 = -HX + i * TILE, -HY + j * TILE
        f = bm.faces.new([bm.verts.new(p) for p in ((x0, y0, 0), (x0 + TILE, y0, 0), (x0 + TILE, y0 + TILE, 0), (x0, y0 + TILE, 0))])
        f.material_index = (i + j) % 2
me = bpy.data.meshes.new('hall_floor')
bm.to_mesh(me); bm.free()
me.materials.append(M['floor_a']); me.materials.append(M['floor_b'])
STATIC.objects.link(bpy.data.objects.new('hall_floor', me))
RY0, RY1 = -1.50, -0.42
multi('runner', [((2 * HX, RY1 - RY0, 0.012), (0, (RY0 + RY1) / 2, 0.006), 'runner'),
                 ((2 * HX, 0.13, 0.014), (0, RY0 + 0.10, 0.007), 'runner_edge'), ((2 * HX, 0.13, 0.014), (0, RY1 - 0.10, 0.007), 'runner_edge'),
                 ((2 * HX, 0.025, 0.016), (0, RY0 + 0.20, 0.008), 'runner_line'), ((2 * HX, 0.025, 0.016), (0, RY1 - 0.20, 0.008), 'runner_line')])
box('hall_ceiling', (2 * HX, HY + WT, 0.1), (0, (WT - HY) / 2, HH + 0.05), 'ceiling')

# стена с проёмами: простенки, перемычки над дверями; низ — краска, верх — побелка
edges = [-HX] + [x + s * DW / 2 for x in DX for s in (-1, 1)] + [HX]
for i in range(0, len(edges), 2):
    x0, x1 = edges[i], edges[i + 1]
    box(f'wall_lo_{i // 2}', (x1 - x0, WT, 1.5), ((x0 + x1) / 2, WT / 2, 0.75), 'paint')
    box(f'wall_hi_{i // 2}', (x1 - x0, WT, HH - 1.5), ((x0 + x1) / 2, WT / 2, (HH + 1.5) / 2), 'whitewash')
    box(f'wall_stripe_{i // 2}', (x1 - x0, 0.012, 0.03), ((x0 + x1) / 2, -0.004, 1.5), 'stripe')
    box(f'skirting_{i // 2}', (x1 - x0, 0.02, 0.11), ((x0 + x1) / 2, -0.01, 0.055), 'skirting')
for k, x in enumerate(DX):
    box(f'wall_over_{k}', (DW, WT, HH - DH), (x, WT / 2, (HH + DH) / 2), 'whitewash')
box('wall_pipe', (2 * HX, 0.03, 0.03), (0, -0.03, 2.86), 'pipe')                     # проводка под потолком

# ── двери ─────────────────────────────────────────────────────────────────
FR = 0.075                                         # наличник
for k, x in enumerate(DX):
    multi(f'door_frame_{k}', [((FR, 0.05, DH + FR), (x - DW / 2 - FR / 2, -0.025, (DH + FR) / 2), 'frame'),
                              ((FR, 0.05, DH + FR), (x + DW / 2 + FR / 2, -0.025, (DH + FR) / 2), 'frame'),
                              ((DW + 2 * FR, 0.05, FR), (x, -0.025, DH + FR / 2), 'frame'),
                              ((0.012, WT, DH), (x - DW / 2 + 0.006, WT / 2, DH / 2), 'reveal'),       # откосы
                              ((0.012, WT, DH), (x + DW / 2 - 0.006, WT / 2, DH / 2), 'reveal'),
                              ((DW, WT, 0.012), (x, WT / 2, DH - 0.006), 'reveal'),
                              ((DW, WT + 0.02, 0.02), (x, WT / 2, 0.01), 'skirting')])                   # порог
    # полотно висит на петле слева и уходит внутрь; обивка в ромб из гвоздиков, ручка, номерок
    hinge = empty(f'door_{k}', (x - DW / 2, 0.03, 0))
    box(f'door_{k}_leaf', (DW - 0.012, 0.05, DH - 0.012), (DW / 2, 0, DH / 2), f'door_{k}', parent=hinge)
    fit = [((0.05, 0.03, 0.16), (DW - 0.10, -0.04, 1.02), 'chrome'), ((0.07, 0.012, 0.22), (DW - 0.10, -0.028, 1.02), 'metal'),
           ((0.17, 0.008, 0.10), (DW / 2, -0.028, 1.62), 'paper'), ((0.11, 0.004, 0.012), (DW / 2, -0.033, 1.635), 'ink'),
           ((0.08, 0.004, 0.012), (DW / 2, -0.033, 1.605), 'ink'),
           ((DW - 0.012, 0.012, 0.16), (DW / 2, -0.028, 0.09), 'metal')]                                  # отбойник внизу
    for r in range(8):
        z = 0.34 + r * 0.22
        for c in range(4 if r % 2 == 0 else 3):
            cx = 0.13 + c * 0.23 + (0 if r % 2 == 0 else 0.115)
            if abs(cx - DW / 2) < 0.14 and abs(z - 1.62) < 0.10:
                continue                            # под номерком гвоздей нет
            fit.append(((0.02, 0.008, 0.02), (cx, -0.028, z), 'brass'))
    multi(f'door_{k}_fit', fit, parent=hinge)
    # что за дверью: тёплый свет кабинета и тень машины с двумя глазами
    RW = PITCH - 0.04                               # кабинеты стоят вплотную: каждый не шире шага дверей
    multi(f'door_inside_{k}', [((RW, 0.02, 2.6), (x, 1.9, 1.3), 'room_glow'),
                               ((RW, 1.7, 0.02), (x, 1.05, 0.0), 'floor_b'),
                               ((0.02, 1.7, 2.6), (x - RW / 2, 1.05, 1.3), 'room_dark'), ((0.02, 1.7, 2.6), (x + RW / 2, 1.05, 1.3), 'room_dark'),
                               ((0.62, 0.3, 0.50), (x, 1.5, 1.22), 'room_dark'), ((0.16, 0.3, 0.75), (x, 1.5, 0.60), 'room_dark'),
                               ((1.00, 0.5, 0.06), (x, 1.2, 0.80), 'room_dark'), ((0.10, 0.4, 0.8), (x - 0.42, 1.2, 0.4), 'room_dark'),
                               ((0.10, 0.4, 0.8), (x + 0.42, 1.2, 0.4), 'room_dark'),
                               ((0.05, 0.02, 0.05), (x - 0.14, 1.34, 1.30), 'lamp_amber'), ((0.05, 0.02, 0.05), (x + 0.14, 1.34, 1.30), 'lamp_amber')])
    # табличка: игра пишет на ней название программы, длинное — в две строки
    box(f'door_sign_{k}_frame', (1.08, 0.02, 0.40), (x, -0.012, 2.35), 'sign_frame')
    box(f'door_sign_{k}', (1.02, 0.02, 0.34), (x, -0.024, 2.35), 'sign')
    # лампочка в решётке над табличкой
    multi(f'door_lamp_{k}_cage', [((0.10, 0.10, 0.03), (x, -0.05, 2.74), 'metal'), ((0.012, 0.012, 0.13), (x - 0.05, -0.10, 2.665), 'metal'),
                                  ((0.012, 0.012, 0.13), (x + 0.05, -0.10, 2.665), 'metal'), ((0.11, 0.012, 0.012), (x, -0.10, 2.60), 'metal')])
    box(f'door_lamp_{k}', (0.07, 0.07, 0.09), (x, -0.075, 2.67), 'bulb')

# ── что стоит и висит по сторонам от дверей: между ними места нет ───────────────
GL, GR = DX[0] - 1.35, DX[2] + 1.35
# слева: пожарный шкаф и огнетушитель под ним
multi('fire_box', [((0.46, 0.10, 0.56), (GL, -0.05, 1.30), 'fire_red'), ((0.30, 0.012, 0.34), (GL, -0.104, 1.32), 'glass_dark'),
                   ((0.20, 0.014, 0.05), (GL, -0.106, 1.10), 'paper'), ((0.03, 0.03, 0.06), (GL + 0.19, -0.11, 1.30), 'chrome')])
cyl('extinguisher', 0.065, 0.42, (GL, -0.10, 0.25), 'fire_red', verts=8)
cyl('extinguisher_top', 0.03, 0.08, (GL, -0.10, 0.50), 'metal', verts=6)
box('extinguisher_label', (0.09, 0.012, 0.10), (GL, -0.162, 0.28), 'paper')
# справа: доска объявлений и стул под ней
multi('board', [((0.62, 0.03, 0.74), (GR, -0.015, 1.42), 'frame'), ((0.56, 0.012, 0.68), (GR, -0.034, 1.42), 'cork'),
                ((0.20, 0.006, 0.26), (GR - 0.14, -0.042, 1.56), 'paper'), ((0.17, 0.006, 0.20), (GR + 0.13, -0.042, 1.60), 'paper'),
                ((0.26, 0.006, 0.15), (GR + 0.08, -0.042, 1.27), 'paper'), ((0.14, 0.006, 0.18), (GR - 0.17, -0.042, 1.24), 'banner'),
                ((0.12, 0.004, 0.012), (GR - 0.14, -0.046, 1.64), 'ink'), ((0.14, 0.004, 0.012), (GR - 0.14, -0.046, 1.60), 'ink'),
                ((0.10, 0.004, 0.012), (GR - 0.14, -0.046, 1.56), 'ink'), ((0.11, 0.004, 0.012), (GR + 0.13, -0.046, 1.64), 'ink'),
                ((0.18, 0.004, 0.012), (GR + 0.08, -0.046, 1.29), 'ink'), ((0.12, 0.004, 0.012), (GR + 0.08, -0.046, 1.25), 'ink')])
multi('chair', [((0.40, 0.40, 0.04), (GR, -0.30, 0.45), 'seat'), ((0.40, 0.04, 0.34), (GR, -0.12, 0.80), 'seat'),
                ((0.035, 0.035, 0.45), (GR - 0.18, -0.47, 0.225), 'wood'), ((0.035, 0.035, 0.45), (GR + 0.18, -0.47, 0.225), 'wood'),
                ((0.035, 0.035, 1.0), (GR - 0.18, -0.12, 0.5), 'wood'), ((0.035, 0.035, 1.0), (GR + 0.18, -0.12, 0.5), 'wood')])
# часы над пожарным шкафом, радиоточка над доской
CZ = 1.86
cyl('clock', 0.15, 0.04, (GL, -0.02, CZ), 'frame', rot=AX_Y, verts=12)
cyl('clock_face', 0.125, 0.045, (GL, -0.022, CZ), 'clock_face', rot=AX_Y, verts=12)
box('clock_hand_h', (0.014, 0.01, 0.075), (GL + 0.02, -0.05, CZ + 0.03), 'ink', rot=(0, 0.6, 0))
box('clock_hand_m', (0.010, 0.01, 0.105), (GL - 0.012, -0.05, CZ + 0.05), 'ink', rot=(0, -0.25, 0))
multi('radio', [((0.26, 0.09, 0.20), (GR, -0.045, 1.96), 'wood'), ((0.18, 0.012, 0.12), (GR, -0.094, 1.97), 'cork'),
                ((0.04, 0.02, 0.03), (GR + 0.08, -0.098, 1.885), 'chrome')])
# по краям, уже в тени: пальма в кадке слева и батарея справа
PX = DX[0] - 2.30
cyl('palm_tub', 0.20, 0.36, (PX, -0.38, 0.18), 'tub', verts=8, r_top=0.24)
cyl('palm_trunk', 0.035, 0.75, (PX, -0.38, 0.72), 'wood', verts=5)
for i in range(7):
    a = i * 0.9 + 0.3
    box(f'palm_leaf_{i}', (0.50, 0.11, 0.012), (PX + 0.20 * math.cos(a), -0.38 + 0.20 * math.sin(a), 1.12 + (i % 3) * 0.06),
        'leaf_lt' if i % 2 else 'leaf', rot=(0, -0.45 - (i % 3) * 0.12, a))
BX = DX[2] + 2.40
multi('radiator', [((0.07, 0.10, 0.55), (BX - 0.36 + i * 0.09, -0.08, 0.42), 'pipe') for i in range(9)]
                  + [((0.84, 0.03, 0.03), (BX, -0.08, 0.17), 'metal'), ((0.84, 0.03, 0.03), (BX, -0.08, 0.67), 'metal')])

# образцы материалов, которые игра надевает сама: в glb попадает только то, что на чём-то надето
for i, key in enumerate(('bulb', 'lamp_off', 'door_shut', 'sign', 'ink')):
    box(f'swatch_{key}', (0.02, 0.02, 0.02), (-0.2 + i * 0.05, -1.0, -0.5), key)

for o in STATIC.objects:
    if o.type == 'MESH':
        for p in o.data.polygons:
            p.use_smooth = False

# ── свет ──────────────────────────────────────────────────────────────────
def light(name, kind, loc, rgb, energy, aim=None, **kw):
    d = bpy.data.lights.new(name, kind)
    d.color, d.energy = rgb, energy
    for k, v in kw.items():
        setattr(d, k, v)
    o = bpy.data.objects.new(name, d)
    o.location = loc
    if aim is not None:
        o.rotation_euler = (Vector(loc) - Vector(aim)).to_track_quat('Z', 'Y').to_euler()
    RIG.objects.link(o)
    return o

door_lights, inside_lights = [], []
for k, x in enumerate(DX):
    # лампа над дверью: тёплый конус на полотно и на дорожку перед ним
    door_lights.append(light(f'L_door_{k}', 'SPOT', (x, -0.62, 2.70), (1.0, 0.70, 0.36), 150, aim=(x, -0.02, 1.0),
                             spot_size=math.radians(78), spot_blend=0.5, shadow_soft_size=0.05))
    inside_lights.append(light(f'L_inside_{k}', 'POINT', (x, 0.55, 1.7), (1.0, 0.72, 0.38), 60, shadow_soft_size=0.2))
# коридор за пределами ламп — холодные сумерки
light('L_hall', 'POINT', (0, -2.6, 2.6), (0.55, 0.68, 1.0), 14, shadow_soft_size=0.6)

world = bpy.data.worlds.new('dark')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.003, 0.004, 0.008, 1)
scene.world = world

# ── камеры ────────────────────────────────────────────────────────────────
LENS = 18 / math.tan(math.radians(40))             # 80° по высоте: в вертикальном кадре плёнка 36 мм — это высота
def camera(name, loc, target, lens=LENS):
    d = bpy.data.cameras.new(name)
    d.lens, d.clip_start = lens, 0.05
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    RIG.objects.link(o)
    return o

cam_hall = camera('Cam_hall', (0, -4.05, 1.45), (0, 0, 0.56))      # двери в верхней половине кадра, низ — под бумажку
for k, x in enumerate(DX):
    camera(f'Cam_door_{k}', (x, -0.95, 1.50), (x, 1.5, 1.32))
scene.camera = cam_hall

# ── рендер ────────────────────────────────────────────────────────────────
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

def upscale3(src, dst):
    img = bpy.data.images.load(src)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4).repeat(3, 0).repeat(3, 1)
    out = bpy.data.images.new('x3', w * 3, h * 3, alpha=True)
    out.pixels.foreach_set(a.ravel())
    out.filepath_raw, out.file_format = dst, 'PNG'
    out.save()
    bpy.data.images.remove(img); bpy.data.images.remove(out)

if not DRAFT:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'hall.blend'))

def shot(stem):
    scene.render.filepath = os.path.join(DRAFT or OUT, stem + '_240.png')
    bpy.ops.render.render(write_still=True)
    upscale3(scene.render.filepath, os.path.join(DRAFT or OUT, stem + '_x3.png'))

obj = bpy.data.objects
for l in inside_lights:
    l.hide_render = True
shot('preview_hall')
# средняя дверь открыта: полотно ушло внутрь, из кабинета свет
obj['door_1'].rotation_euler = (0, 0, math.radians(100))
inside_lights[1].hide_render = False
shot('preview_hall_open')
obj['door_1'].rotation_euler = (0, 0, 0)
inside_lights[1].hide_render = True
# последняя смена: открыт один кабинет — комиссия; у остальных лампы не горят
mat('door_last', LOOKS['committee']['door'])
keep = {}
for k in range(DOORS):
    leaf, bulb, sign = obj[f'door_{k}_leaf'], obj[f'door_lamp_{k}'], obj[f'door_sign_{k}']
    keep[k] = (leaf.data.materials[0], bulb.data.materials[0], sign.data.materials[0])
    leaf.data.materials[0] = M['door_last'] if k == 1 else M['door_shut']
    if k != 1:
        bulb.data.materials[0], sign.data.materials[0] = M['lamp_off'], M['sign_frame']
        door_lights[k].hide_render = True
shot('preview_hall_last')
for k in range(DOORS):
    obj[f'door_{k}_leaf'].data.materials[0], obj[f'door_lamp_{k}'].data.materials[0], obj[f'door_sign_{k}'].data.materials[0] = keep[k]
    door_lights[k].hide_render = False
for l in inside_lights:
    l.hide_render = False
if DRAFT:
    raise SystemExit(0)

# ── экспорт ───────────────────────────────────────────────────────────────
bpy.ops.object.select_all(action='DESELECT')
for o in list(STATIC.objects) + list(RIG.objects):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'hall.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True,
                          export_cameras=True, export_lights=True)
print('DONE', len(STATIC.objects), 'static objects')
