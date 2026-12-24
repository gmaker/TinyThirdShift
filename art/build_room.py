"""Машинный зал — основная игровая сцена «Третьей смены».

Запуск:  blender --background --python build_room.py
Создаёт рядом: room.blend, room.glb, preview_room_320.png / _x3.png,
               preview_room_shop_320.png / _x3.png

Игрок сидит за столом перед пультом ЭВМ. Единицы — метры, Z вверх, игрок смотрит по +Y.
Весь интерфейс — предметы:
  рука        hand_card_N на подставке (5 перфокарт)
  колода      deck
  считыватель reader_* на наклонной панели пульта (узел 'slope')
  пуск        btn_start
  норма/итог  табло tablo_norm_* и tablo_out_* (семисегментные, каждый сегмент — объект)
  лента       tape_* из печатающего устройства
  выговоры    reprimand_N на доске за пультом
  улучшения   тумблеры toggle_N на планке слева (6 мест, 2 занято)
  начальник   динамик speaker_* с лампой вызова
  завхоз      окошко hatch_* на правой стене (камера Cam_shop)
"""
import bpy, bmesh, math, os, random
import numpy as np
from mathutils import Vector, Matrix

OUT = os.path.dirname(os.path.abspath(__file__))
random.seed(303)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def collection(name):
    c = bpy.data.collections.new(name)
    scene.collection.children.link(c)
    return c

STATIC, RIG = collection('STATIC'), collection('RIG')
PREVIEW = collection('PREVIEW')                   # только для превью-рендеров, в glb не попадает

def put(obj, coll):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    coll.objects.link(obj)
    return obj

# ── палитра ─────────────────────────────────────────────────────────────────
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
    ('wall_green', (0.09, 0.19, 0.13)), ('wall_white', (0.40, 0.39, 0.34)),
    ('wall_stripe', (0.04, 0.09, 0.06)), ('floor_a', (0.17, 0.10, 0.06)),
    ('floor_b', (0.11, 0.07, 0.045)), ('ceiling', (0.30, 0.30, 0.27)),
    ('desk_wood', (0.21, 0.10, 0.045)), ('baize', (0.05, 0.14, 0.09)),
    ('wood', (0.20, 0.13, 0.07)), ('console', (0.19, 0.25, 0.27)),
    ('console_dk', (0.11, 0.145, 0.16)), ('cabinet', (0.15, 0.20, 0.22)),
    ('panel_black', (0.03, 0.035, 0.04)), ('chrome', (0.40, 0.41, 0.43)),
    ('metal', (0.07, 0.08, 0.09)), ('ink', (0.03, 0.03, 0.03)),
    ('seg_on', (1.0, 0.33, 0.05), 3.0), ('seg_off', (0.09, 0.03, 0.012)),
    ('lamp_off', (0.10, 0.09, 0.06)), ('lamp_amber', (1.0, 0.58, 0.14), 2.5),
    ('lamp_green', (0.30, 1.0, 0.40), 2.0), ('lamp_red', (1.0, 0.10, 0.05), 2.5),
    ('btn_red', (0.55, 0.04, 0.03)), ('key', (0.45, 0.43, 0.36)),
    ('paper', (0.66, 0.65, 0.58)), ('card', (0.64, 0.57, 0.42)),
    ('suit_r', (0.60, 0.08, 0.06)), ('suit_b', (0.08, 0.20, 0.50)),
    ('suit_g', (0.10, 0.40, 0.15)), ('suit_y', (0.70, 0.50, 0.05)),
    ('cork', (0.30, 0.19, 0.10)), ('glass_dark', (0.01, 0.015, 0.02)),
    ('reel', (0.33, 0.33, 0.34)), ('tape_brown', (0.12, 0.06, 0.03)),
    ('banner', (0.45, 0.04, 0.03)), ('frame', (0.55, 0.55, 0.50)),
    ('night', (0.03, 0.06, 0.16), 0.7), ('radiator', (0.45, 0.43, 0.38)),
    ('shutter', (0.17, 0.22, 0.17)), ('tea', (0.40, 0.13, 0.02)),
    ('shade', (0.03, 0.14, 0.08)), ('bulb', (1.0, 0.72, 0.36), 6.0),
    ('snow', (0.62, 0.68, 0.80)), ('door', (0.18, 0.11, 0.06)),
]:
    mat(key, rgb, e[0] if e else 0.0)

# ── примитивы ───────────────────────────────────────────────────────────────
def box(name, size, loc, m, rot=(0, 0, 0), parent=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.object
    o.name, o.scale = name, size
    o.data.materials.append(M[m])
    put(o, STATIC)
    if parent:
        o.parent = parent
    return o

def cyl(name, r, depth, loc, m, rot=(0, 0, 0), verts=8, r_top=None, parent=None):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r if r_top is None else r_top,
                                    depth=depth, location=loc, rotation=rot)
    o = bpy.context.object
    o.name = name
    o.data.materials.append(M[m])
    put(o, STATIC)
    if parent:
        o.parent = parent
    return o

AX_Y = (math.pi / 2, 0, 0)      # цилиндр осью вдоль Y
AX_X = (0, math.pi / 2, 0)      # цилиндр осью вдоль X

def rod(name, p0, p1, r, m, verts=6):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    return cyl(name, r, d.length, (p0 + p1) / 2, m, rot=d.to_track_quat('Z', 'Y').to_euler(), verts=verts)

def bm_object(name, bm, mats, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    for m in mats:
        me.materials.append(M[m])
    o = bpy.data.objects.new(name, me)
    STATIC.objects.link(o)
    if parent:
        o.parent = parent
    return o

def prism(name, profile, x0, x1, m):
    """Выдавить профиль (y, z) вдоль X."""
    bm = bmesh.new()
    a = [bm.verts.new((x0, y, z)) for y, z in profile]
    b = [bm.verts.new((x1, y, z)) for y, z in profile]
    bm.faces.new(a)
    bm.faces.new(list(reversed(b)))
    n = len(profile)
    for i in range(n):
        bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm_object(name, bm, [m])

def empty(name, loc, rot=(0, 0, 0)):
    e = bpy.data.objects.new(name, None)
    e.location, e.rotation_euler = loc, rot
    e.empty_display_size = 0.05
    STATIC.objects.link(e)
    return e

# ── комната: 3.4 x 3.5 x 2.7, нижние 1.5 м стен — зелёная краска ─────────────
RX, Y0, Y1, RH = 1.7, -2.0, 1.5, 2.7
YC, YL = (Y0 + Y1) / 2, Y1 - Y0
bm = bmesh.new()
nx, ny = 10, 10
for i in range(nx):
    for j in range(ny):
        xa, xb = -RX + i * 2 * RX / nx, -RX + (i + 1) * 2 * RX / nx
        ya, yb = Y0 + j * YL / ny, Y0 + (j + 1) * YL / ny
        f = bm.faces.new([bm.verts.new(c) for c in ((xa, ya, 0), (xb, ya, 0), (xb, yb, 0), (xa, yb, 0))])
        f.material_index = (i + j) % 2
bm_object('floor', bm, ['floor_a', 'floor_b'])
box('ceiling', (2 * RX + 0.2, YL + 0.2, 0.1), (0, YC, RH + 0.05), 'ceiling')
for name, size_lo, loc_lo in [
        ('wall_back', (2 * RX + 0.2, 0.1, 1.0), (0, Y1 + 0.05, 0)),
        ('wall_front', (2 * RX + 0.2, 0.1, 1.0), (0, Y0 - 0.05, 0)),
        ('wall_left', (0.1, YL, 1.0), (-RX - 0.05, YC, 0))]:
    sx, sy, _ = size_lo
    x, y, _ = loc_lo
    box(name + '_lo', (sx, sy, 1.5), (x, y, 0.75), 'wall_green')
    box(name + '_hi', (sx, sy, RH - 1.5), (x, y, (RH + 1.5) / 2), 'wall_white')
# правая стена собрана из кусков: в ней проём окошка завхоза (y -0.9..-0.1, z 1.04..1.56)
HOLE_Y0, HOLE_Y1, HOLE_Z0, HOLE_Z1 = -0.90, -0.10, 1.04, 1.56
for name, y0, y1, z0, z1, m in (
        ('below', Y0, Y1, 0, HOLE_Z0, 'wall_green'), ('above', Y0, Y1, HOLE_Z1, RH, 'wall_white'),
        ('side_a_lo', Y0, HOLE_Y0, HOLE_Z0, 1.5, 'wall_green'), ('side_a_hi', Y0, HOLE_Y0, 1.5, HOLE_Z1, 'wall_white'),
        ('side_b_lo', HOLE_Y1, Y1, HOLE_Z0, 1.5, 'wall_green'), ('side_b_hi', HOLE_Y1, Y1, 1.5, HOLE_Z1, 'wall_white')):
    box(f'wall_right_{name}', (0.1, y1 - y0, z1 - z0), (RX + 0.05, (y0 + y1) / 2, (z0 + z1) / 2), m)
box('stripe_back', (2 * RX, 0.012, 0.03), (0, Y1 - 0.004, 1.5), 'wall_stripe')
box('stripe_left', (0.012, YL, 0.03), (-RX + 0.004, YC, 1.5), 'wall_stripe')
box('stripe_right_a', (0.012, HOLE_Y0 - Y0, 0.03), (RX - 0.004, (Y0 + HOLE_Y0) / 2, 1.5), 'wall_stripe')
box('stripe_right_b', (0.012, Y1 - HOLE_Y1, 0.03), (RX - 0.004, (HOLE_Y1 + Y1) / 2, 1.5), 'wall_stripe')
box('ceiling_lamp', (0.2, 1.2, 0.06), (0, -0.3, RH - 0.03), 'frame')      # не горит
box('door', (0.9, 0.06, 2.0), (0.7, Y0 + 0.02, 1.0), 'door')
box('door_frame', (1.04, 0.04, 2.1), (0.7, Y0 + 0.005, 1.05), 'frame')

# ── стол: игорный, шире кадра; камера висит над ним, как в карточных играх ───
DZ = 0.78                                          # высота столешницы
TY0, TY1 = -0.66, 0.66                             # ближний и дальний край
TYC, TYL, TW = (TY0 + TY1) / 2, TY1 - TY0, 2.6
box('desk_top', (TW, TYL, 0.05), (0, TYC, DZ - 0.025), 'desk_wood')
box('desk_baize', (TW - 0.14, TYL - 0.14, 0.004), (0, TYC, DZ + 0.001), 'baize')
for name, size, loc in (('near', (TW, 0.07, 0.03), (0, TY0 + 0.035, DZ + 0.015)), ('far', (TW, 0.07, 0.03), (0, TY1 - 0.035, DZ + 0.015)),
                        ('left', (0.07, TYL, 0.03), (-TW / 2 + 0.035, TYC, DZ + 0.015)), ('right', (0.07, TYL, 0.03), (TW / 2 - 0.035, TYC, DZ + 0.015))):
    box(f'desk_rail_{name}', size, loc, 'door')    # мягкий борт
for sx in (-0.95, 0.95):
    box(f'desk_pedestal_{sx:+.0f}', (0.4, 0.9, DZ - 0.05), (sx, 0, (DZ - 0.05) / 2), 'desk_wood')
# разметка сукна: ваша рука / ваш ход / её сторона
for k, y in enumerate((-0.325, -0.075)):
    box(f'zone_line_{k}', (1.30, 0.006, 0.002), (0, y, DZ + 0.004), 'wall_stripe')

# ── карты ───────────────────────────────────────────────────────────────────
FONT = {0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
        4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010',
        8: '111101111101111', 9: '111101111001111'}
CW, CH = 0.187, 0.10
CARD_S = 1.25                                      # карты игрока крупнее настоящих — так читаются сверху

def card(name, value, suit, loc, rot=(0, 0, 0), parent=None, seed=0, scale=1.0):
    """Карта в локальной плоскости XY, лицом к +Z, верх к +Y. В игре лицо рисуется заново,
    здесь это образец: где карта лежит и как повёрнута."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    c, w, h = 0.014, CW / 2, CH / 2
    bm.faces.new([bm.verts.new((x, y, 0)) for x, y in
                  ((-w, -h), (w, -h), (w, h), (-w + c, h), (-w, h - c))])
    def q(x0, y0, x1, y1, mi, z=0.0006):
        f = bm.faces.new([bm.verts.new(p) for p in ((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z))])
        f.material_index = mi
    q(-w + c + 0.004, h - 0.013, w, h - 0.002, 1)
    px, ox, oy = 0.009, 0.022, 0.029
    for i, bit in enumerate(FONT[value]):
        if bit == '1':
            col, row = i % 3, i // 3
            q(ox + col * px, oy - (row + 1) * px * 1.3, ox + (col + 1) * px, oy - row * px * 1.3, 2)
    q(-w + 0.02, -0.03, -w + 0.075, 0.025, 1)
    o = bm_object(name, bm, ['card', 'suit_' + suit, 'ink'], parent)
    o.location, o.rotation_euler, o.scale = loc, rot, (scale, scale, scale)
    return o

# рука: пять карт на планке у ближнего края, чуть приподняты к камере
HAND_Y, HAND_STEP = -0.455, 0.24
box('hand_rack', (1.24, 0.17, 0.012), (0, HAND_Y, DZ + 0.006), 'wood')
for i, (val, suit) in enumerate([(3, 'r'), (7, 'b'), (1, 'y'), (9, 'r'), (4, 'g')]):
    card(f'hand_card_{i}', val, suit, ((i - 2) * HAND_STEP, HAND_Y, DZ + 0.022), rot=(0.16, 0, 0), seed=i, scale=CARD_S)
# куда ложатся выбранные карты и где стоит карта перед считывателем
empty('program_slot', (0, -0.20, DZ + 0.014), (0.10, 0, 0))
box('reader_bezel', (0.32, 0.07, 0.012), (0, 0.03, DZ + 0.006), 'chrome')
box('reader_slot', (0.26, 0.02, 0.014), (0, 0.03, DZ + 0.006), 'ink')
card('reader_card', 8, 'g', (0, 0.03, DZ + 0.075), rot=(math.pi / 2, 0, 0), seed=42, scale=CARD_S)

# слева: колода, клавиша сброса, планка модулей
DX = -0.76
box('deck', (CW * CARD_S, CH * CARD_S, 0.05), (DX, HAND_Y, DZ + 0.025), 'card', rot=(0, 0, 0.08))
for k in range(4):
    box(f'deck_line_{k}', (CW * CARD_S + 0.002, CH * CARD_S + 0.002, 0.002), (DX, HAND_Y, DZ + 0.01 + k * 0.01), 'ink', rot=(0, 0, 0.08))
card('deck_top', 5, 'b', (DX, HAND_Y, DZ + 0.0515), rot=(0, 0, 0.08), seed=77, scale=CARD_S)
box('key_base', (0.13, 0.10, 0.012), (DX, -0.27, DZ + 0.006), 'metal')
box('key_7', (0.10, 0.07, 0.022), (DX, -0.27, DZ + 0.02), 'suit_y')
box('toggle_plate', (0.27, 0.23, 0.012), (DX, -0.03, DZ + 0.006), 'panel_black')
for k in range(6):                                 # 6 мест под модули, 2 занято (в игре — по купленным)
    u, v = DX - 0.085 + (k % 3) * 0.085, 0.015 - (k // 3) * 0.11
    on = k < 2
    box(f'toggle_lamp_{k}', (0.02, 0.02, 0.01), (u, v + 0.04, DZ + 0.016), 'lamp_green' if on else 'lamp_off')
    cyl(f'toggle_nut_{k}', 0.016, 0.008, (u, v, DZ + 0.016), 'chrome' if on else 'metal', verts=6)
    if on:
        cyl(f'toggle_{k}', 0.008, 0.05, (u, v + 0.008, DZ + 0.038), 'chrome', rot=(-0.4, 0, 0), verts=6)
cyl('tea_holder', 0.036, 0.06, (-0.86, 0.30, DZ + 0.03), 'chrome', verts=8)
cyl('tea_glass', 0.03, 0.035, (-0.86, 0.30, DZ + 0.077), 'tea', verts=8)
box('tea_handle', (0.05, 0.012, 0.045), (-0.82, 0.30, DZ + 0.035), 'chrome')

# справа: кнопка ПУСК, ваша коробка с индикаторами, талоны, выговоры
BX = 0.76
cyl('btn_start_base', 0.075, 0.016, (BX, HAND_Y, DZ + 0.008), 'chrome', verts=10)
cyl('btn_start', 0.058, 0.035, (BX, HAND_Y, DZ + 0.032), 'btn_red', verts=10)
box('talon_tray', (0.19, 0.15, 0.014), (BX + 0.02, 0.30, DZ + 0.007), 'metal')
for k, s in enumerate(('y', 'g', 'y')):
    box(f'talon_{k}', (0.06, 0.035, 0.003), (BX + k * 0.014, 0.28 + k * 0.03, DZ + 0.016 + k * 0.001),
        'suit_' + s, rot=(0, 0, 0.3 * k - 0.2))
box('clipboard', (0.22, 0.20, 0.01), (DX, 0.30, DZ + 0.005), 'cork')
box('clipboard_clip', (0.08, 0.025, 0.012), (DX, 0.39, DZ + 0.016), 'chrome')
for k in range(4):                                 # выговоры ложатся стопкой со сдвигом
    px, py, pz, tilt = DX - 0.03 + k * 0.018, 0.30 - k * 0.012, DZ + 0.012 + k * 0.004, (0, 0, random.uniform(-0.12, 0.12))
    box(f'reprimand_{k}', (0.15, 0.17, 0.003), (px, py, pz), 'paper', rot=tilt)
    box(f'reprimand_{k}_stamp', (0.05, 0.03, 0.002), (px + 0.03, py - 0.05, pz + 0.003), 'suit_r', rot=tilt)

# семисегментные индикаторы: в локальной плоскости XY панели, лицом к +Z
SEG = {'0': 'abcdef', '1': 'bc', '2': 'abged', '3': 'abgcd', '4': 'fgbc', '5': 'afgcd', '6': 'afgecd',
       '7': 'abc', '8': 'abcdefg', '9': 'abfgcd', '-': 'g', ' ': ''}
def display(name, panel, cx, cy, text, w=0.036, h=0.075, t=0.009, pitch=0.062):
    """Три знака: запас или его изменение. Каждый сегмент — отдельный объект, игра зажигает их сама."""
    box(f'{name}_window', (pitch * 2 + w + 0.05, h + 0.045, 0.006), (cx, cy, 0.003), 'panel_black', parent=panel)
    geo = {'a': (0, h / 2, w, t), 'd': (0, -h / 2, w, t), 'g': (0, 0, w, t),
           'f': (-w / 2, h / 4, t, h / 2), 'b': (w / 2, h / 4, t, h / 2),
           'e': (-w / 2, -h / 4, t, h / 2), 'c': (w / 2, -h / 4, t, h / 2)}
    for i, ch in enumerate(text):
        for s, (dx, dy, sx, sy) in geo.items():
            box(f'{name}_{i}_{s}', (sx, sy, 0.004), (cx + (i - 1) * pitch + dx, cy + dy, 0.008),
                'seg_on' if s in SEG[ch] else 'seg_off', parent=panel)

# ── два табло справа: на верхнем оба запаса, на нижнем — что с ними сделает ход ──
SX, SY = 0.775, -0.02
SCORE_TILT = math.radians(42)
prism('score_box', [(SY - 0.121, DZ), (SY + 0.21, DZ), (SY + 0.21, DZ + 0.268), (SY + 0.180, DZ + 0.268)], SX - 0.26, SX + 0.26, 'console')
score = empty('score_panel', (SX, SY - 0.005, DZ + 0.107), (SCORE_TILT, 0, 0))
box('score_frame_hp', (0.49, 0.135, 0.004), (0, 0.068, 0.001), 'chrome', parent=score)
box('score_frame_turn', (0.49, 0.115, 0.004), (0, -0.068, 0.001), 'chrome', parent=score)
display('tablo_norm', score, -0.118, 0.068, ' 29')          # слева — её
display('tablo_out', score, 0.118, 0.068, ' 20')            # справа — ваш
display('tablo_dnorm', score, -0.118, -0.068, ' -5', h=0.06)
display('tablo_dout', score, 0.118, -0.068, ' -4', h=0.06)
# над столбцами — кто есть кто, без слов: слева маленькая машина, справа оператор
IY = 0.190
for cx, nm in ((-0.118, 'foe'), (0.118, 'you')):
    box(f'score_plaque_{nm}', (0.20, 0.094, 0.006), (cx, IY, 0.003), 'panel_black', parent=score)
box('score_foe_body', (0.15, 0.072, 0.008), (-0.118, IY, 0.008), 'console', parent=score)
for side, nm in ((-1, 'L'), (1, 'R')):
    cyl(f'score_foe_reel_{nm}', 0.021, 0.006, (-0.118 + side * 0.036, IY + 0.010, 0.014), 'reel', verts=10, parent=score)
    box(f'score_foe_eye_{nm}', (0.013, 0.013, 0.004), (-0.118 + side * 0.036, IY + 0.010, 0.019), 'lamp_amber', parent=score)   # в игре повторяют зрачки машины
box('score_foe_mouth', (0.062, 0.011, 0.004), (-0.118, IY - 0.024, 0.014), 'panel_black', parent=score)
cyl('score_you_head', 0.024, 0.008, (0.118, IY + 0.016, 0.010), 'paper', verts=10, parent=score)
box('score_you_body', (0.090, 0.030, 0.008), (0.118, IY - 0.028, 0.010), 'paper', parent=score)
box('score_you_neck', (0.028, 0.02, 0.008), (0.118, IY - 0.010, 0.010), 'paper', parent=score)
box('score_you_badge', (0.018, 0.013, 0.004), (0.118 + 0.024, IY - 0.028, 0.016), 'suit_r', parent=score)

# лоток на сукне: сюда машина выкладывает свои карты, наклон — к игроку
LEDGE = [(0.215, DZ), (0.44, DZ), (0.44, DZ + 0.112), (0.327, DZ + 0.112)]
prism('foe_ledge', LEDGE, -0.50, 0.50, 'wood')
LA = math.atan2(LEDGE[3][1] - LEDGE[0][1], LEDGE[3][0] - LEDGE[0][0])
lc = (Vector((0, LEDGE[0][0], LEDGE[0][1])) + Vector((0, LEDGE[3][0], LEDGE[3][1]))) / 2
ln = Vector((0, -math.sin(LA), math.cos(LA)))
box('foe_ledge_felt', (0.94, 0.15, 0.003), lc + ln * 0.002, 'baize', rot=(LA, 0, 0))
empty('foe_slot', lc + ln * 0.006, (LA, 0, 0))

# ── машина: отдельный ящик за дальним бортом. Всё на ней — дети узла machine, ──
# игра двигает его целиком: вперёд из тени, когда бьёт; назад в темноту, когда защищается.
MY = 0.86                                          # плоскость «лица» в покое
machine = empty('machine', (0, MY, 0))
def mbox(name, size, loc, m, rot=(0, 0, 0)):
    return box(name, size, loc, m, rot=rot, parent=machine)
MB0, MB1, MWID = 0.86, 1.46, 0.98                  # низ и верх ящика, ширина
mbox('machine_body', (MWID, 0.42, MB1 - MB0), (0, 0.21, (MB0 + MB1) / 2), 'console')
mbox('machine_face', (MWID - 0.08, 0.008, MB1 - MB0 - 0.07), (0, -0.003, (MB0 + MB1) / 2), 'console_dk')
mbox('machine_top', (MWID + 0.04, 0.46, 0.03), (0, 0.21, MB1 + 0.015), 'chrome')
mbox('machine_neck', (0.22, 0.22, MB0 - 0.2), (0, 0.24, (MB0 + 0.2) / 2), 'metal')
mbox('machine_foot', (0.7, 0.5, 0.06), (0, 0.24, 0.2), 'metal')
EZ, ER = 1.215, 0.125
for side, nm in ((-1, 'L'), (1, 'R')):
    ex = side * 0.215
    mbox(f'eye_{nm}_well', (0.30, 0.01, 0.30), (ex, -0.008, EZ), 'glass_dark')
    eye = empty(f'eye_{nm}', (ex, -0.022, EZ), (math.pi / 2, 0, 0))     # в игре вращается вокруг своей оси
    eye.parent = machine
    cyl(f'eye_{nm}_disc', ER, 0.02, (0, 0, 0), 'reel', verts=14, parent=eye)
    for k in range(3):
        a = k * 2.094 + 0.5
        cyl(f'eye_{nm}_hole_{k}', 0.03, 0.022, (0.074 * math.cos(a), 0.074 * math.sin(a), 0), 'glass_dark', verts=6, parent=eye)
    cyl(f'eye_{nm}_hub', 0.042, 0.026, (0, 0, 0), 'ink', verts=8, parent=eye)
    mbox(f'pupil_{nm}', (0.034, 0.012, 0.034), (ex, -0.038, EZ), 'lamp_amber')
    mbox(f'brow_{nm}', (0.28, 0.03, 0.04), (ex, -0.03, EZ + ER + 0.04), 'metal')      # наклон — настроение
# рот: динамик с рядом ламп, которые прыгают, когда она говорит
MZ = 0.965
mbox('speaker_plate', (0.40, 0.012, 0.13), (0, -0.006, MZ), 'panel_black')
for k in range(2):
    mbox(f'speaker_slat_{k}', (0.34, 0.01, 0.012), (0, -0.014, MZ - 0.045 + k * 0.09), 'console')
for k in range(7):
    mbox(f'mouth_lamp_{k}', (0.034, 0.012, 0.045), ((k - 3) * 0.05, -0.016, MZ), 'lamp_off')
# лампы по краям лица — просто жизнь машины
for side in (-1, 1):
    for r in range(5):
        mbox(f'face_lamp_{side:+d}_{r}', (0.024, 0.008, 0.024), (side * 0.41, -0.008, 1.10 + r * 0.05),
             random.choice(('lamp_off', 'lamp_amber', 'lamp_green')))
    mbox(f'machine_ear_{side:+d}', (0.03, 0.12, 0.26), (side * (MWID / 2 + 0.015), 0.12, 1.2), 'chrome')

# ── задняя стена над пультом ────────────────────────────────────────────────
WY = Y1 - 0.02
# доска выговоров: 3 места, 2 занято
box('board', (0.80, 0.03, 0.52), (-0.80, WY, 1.96), 'cork')
box('board_header', (0.36, 0.004, 0.05), (-0.80, WY - 0.018, 2.17), 'paper')
# часы: 02:40
CLK = Vector((0.0, WY, 2.02))
cyl('clock_rim', 0.16, 0.04, CLK, 'metal', rot=AX_Y, verts=12)
cyl('clock_face', 0.14, 0.044, CLK, 'paper', rot=AX_Y, verts=12)
for name, ang, ln, th in (('hour', math.radians(80), 0.075, 0.014), ('minute', math.radians(240), 0.115, 0.009)):
    d = Vector((math.sin(ang), 0, math.cos(ang)))
    box(f'clock_{name}', (th, 0.004, ln), CLK + d * ln / 2 + Vector((0, -0.025, 0)), 'ink', rot=(0, ang, 0))
# красный лозунг (текст — белые штрихи)
box('banner', (0.95, 0.015, 0.20), (0.82, WY, 2.0), 'banner')
x = 0.40
for k, w in enumerate((0.13, 0.20, 0.07, 0.17, 0.14)):
    box(f'banner_word_{k}', (w, 0.004, 0.06), (x + w / 2, WY - 0.01, 2.0), 'paper')
    x += w + 0.035

# ── левая стена: окно в ночь и батарея ──────────────────────────────────────
LXW = -RX
box('window_frame', (0.06, 1.10, 1.20), (LXW + 0.03, -0.4, 1.6), 'frame')
box('window_glass', (0.02, 0.96, 1.06), (LXW + 0.065, -0.4, 1.6), 'night')
box('window_bar_v', (0.03, 0.05, 1.06), (LXW + 0.075, -0.25, 1.6), 'frame')
box('window_bar_h', (0.03, 0.96, 0.05), (LXW + 0.075, -0.4, 1.85), 'frame')
box('window_snow', (0.025, 0.96, 0.10), (LXW + 0.07, -0.4, 1.12), 'snow')
box('window_sill', (0.22, 1.20, 0.04), (LXW + 0.11, -0.4, 0.98), 'frame')
for k in range(10):
    box(f'radiator_{k}', (0.10, 0.06, 0.55), (LXW + 0.09, -0.8 + k * 0.09, 0.55), 'radiator')

# ── правая стена: окошко завхоза ────────────────────────────────────────────
HX = RX
# окошко завхоза в стене: рама, ставни, вывеска и лампочка — как было; за ставнями ниша с полочками
OY, OZ, OW, OH = -0.5, 1.30, 0.80, 0.52            # центр проёма, его ширина и высота
ND = 0.20                                          # глубина ниши (уходит в стену)
for name, size, loc in (
        ('top', (0.08, OW + 0.12, 0.05), (HX - 0.03, OY, OZ + OH / 2 + 0.025)),
        ('bottom', (0.08, OW + 0.12, 0.05), (HX - 0.03, OY, OZ - OH / 2 - 0.025)),
        ('left', (0.08, 0.06, OH), (HX - 0.03, OY + OW / 2 + 0.03, OZ)),
        ('right', (0.08, 0.06, OH), (HX - 0.03, OY - OW / 2 - 0.03, OZ))):
    box(f'hatch_frame_{name}', size, loc, 'wood')
for k in range(7):
    box(f'hatch_slat_{k}', (0.03, OW, OH / 7 - 0.006), (HX - 0.02, OY, OZ - OH / 2 + (k + 0.5) * OH / 7), 'shutter')
# ниша: светлая задняя стенка, деревянные откосы, полка и стойка делят её на четыре ячейки
box('hatch_niche_back', (0.012, OW, OH), (HX + ND, OY, OZ), 'wall_white')
for name, size, loc in (
        ('top', (ND, OW, 0.015), (HX + ND / 2, OY, OZ + OH / 2 - 0.0075)),
        ('bottom', (ND, OW, 0.015), (HX + ND / 2, OY, OZ - OH / 2 + 0.0075)),
        ('left', (ND, 0.015, OH), (HX + ND / 2, OY + OW / 2 - 0.0075, OZ)),
        ('right', (ND, 0.015, OH), (HX + ND / 2, OY - OW / 2 + 0.0075, OZ)),
        ('shelf', (ND - 0.02, OW, 0.018), (HX + ND / 2 + 0.01, OY, OZ)),
        ('post', (ND - 0.02, 0.018, OH), (HX + ND / 2 + 0.01, OY, OZ))):
    box(f'hatch_niche_{name}', size, loc, 'wood')
# ячейки: 0 и 1 — верхний ряд (карты), 2 — модуль, 3 — списание. Пустышка задаёт, где стоит товар:
# её локальная ось Y — вверх вдоль товара, Z — лицом к покупателю.
SLOTS = []
for k in range(4):
    yc = OY + (0.20 if k % 2 == 0 else -0.20)
    zb = OZ + 0.009 if k < 2 else OZ - OH / 2 + 0.015
    SLOTS.append(empty(f'shelf_slot_{k}', (HX + 0.085, yc, zb), (1.45, 0, -math.pi / 2)))
box('hatch_shelf', (0.28, 0.96, 0.04), (HX - 0.14, OY, 0.98), 'wood')          # прилавок под окошком
box('hatch_bracket', (0.22, 0.04, 0.2), (HX - 0.12, OY, 0.86), 'metal')
box('hatch_sign', (0.02, 0.5, 0.12), (HX - 0.01, OY, 1.72), 'banner')
y = OY - 0.20
for k, w in enumerate((0.12, 0.2, 0.08)):
    box(f'hatch_sign_word_{k}', (0.004, w, 0.04), (HX - 0.022, y + w / 2, 1.72), 'paper')
    y += w + 0.03
box('hatch_bulb', (0.05, 0.05, 0.05), (HX - 0.06, OY, 1.95), 'bulb').visible_shadow = False
# справа от окошка: звонок (закрыть) и под ним кнопка замены товара
box('hatch_bell_plate', (0.02, 0.09, 0.09), (HX - 0.01, -1.08, 1.30), 'chrome')
cyl('hatch_bell', 0.024, 0.03, (HX - 0.03, -1.08, 1.30), 'btn_red', rot=AX_X, verts=8)
box('hatch_reroll_plate', (0.02, 0.09, 0.09), (HX - 0.01, -1.08, 1.13), 'chrome')
cyl('hatch_reroll', 0.024, 0.03, (HX - 0.03, -1.08, 1.13), 'suit_y', rot=AX_X, verts=8)

# образцы материалов, которые игра назначает сама: в glb попадает только то, что на чём-то надето
for k, key in enumerate(('lamp_off', 'lamp_amber', 'lamp_green', 'lamp_red', 'seg_on', 'seg_off', 'chrome', 'metal',
                         'paper', 'card', 'ink', 'suit_r', 'suit_b', 'suit_g', 'suit_y')):
    box(f'swatch_{key}', (0.02, 0.02, 0.02), (-0.3 + k * 0.04, 0.9, -0.5), key)      # под полом, не видны

# плоские грани
for o in STATIC.objects:
    if o.type == 'MESH':
        for p in o.data.polygons:
            p.use_smooth = False

# ── свет ────────────────────────────────────────────────────────────────────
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

# главный: лампа над столом — тёплый круг на сукне, машина выступает из полутьмы
light('L_desk', 'SPOT', (0, -0.18, 2.1), (1.0, 0.68, 0.32), 120, aim=(0, -0.10, DZ),
      spot_size=math.radians(80), spot_blend=0.42, shadow_soft_size=0.03)      # круг света — только стол
# холодный свет из окна — скользит по шкафам и задней стене
light('L_window', 'SPOT', (LXW + 0.1, -0.4, 1.7), (0.40, 0.55, 1.0), 55, aim=(0.6, 1.3, 1.7),
      spot_size=math.radians(150), spot_blend=0.8, shadow_soft_size=0.4)
# свечение приборов
# едва заметная подсветка, чтобы тени не были чёрной дырой
light('L_fill', 'POINT', (0, -0.9, 2.3), (0.6, 0.7, 1.0), 2.2, shadow_soft_size=0.5)
# лампочка над окошком завхоза (в игре включается, когда он открыт)
light('L_shop', 'POINT', (HX - 0.12, -0.5, 1.9), (1.0, 0.70, 0.34), 5, shadow_soft_size=0.05)
# свет на товар в нише: висит перед окошком, включается вместе с лампочкой
light('L_shelf', 'POINT', (HX - 0.34, -0.5, 1.36), (1.0, 0.80, 0.55), 3.2, shadow_soft_size=0.05)
# свет «у вас в руках»: включается, когда вы перебираете колоду у окошка
light('L_hand', 'POINT', (0.44, -0.60, 1.52), (1.0, 0.90, 0.75), 3.5, shadow_soft_size=0.1)

world = bpy.data.worlds.new('dark')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.003, 0.004, 0.008, 1)
scene.world = world

# ── камеры ──────────────────────────────────────────────────────────────────
def camera(name, loc, target, lens=22):
    d = bpy.data.cameras.new(name)
    d.lens, d.clip_start = lens, 0.05
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    RIG.objects.link(o)
    return o

cam_main = camera('Cam_console', (0, -0.93, 1.90), (0, 0.10, 0.90))      # нависает над столом
cam_shop = camera('Cam_shop', (0.52, -0.60, 1.34), (HX, -0.60, 1.33))
scene.camera = cam_main

# ── рендер ──────────────────────────────────────────────────────────────────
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

def upscale3(src, dst):
    img = bpy.data.images.load(src)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4).repeat(3, 0).repeat(3, 1)
    out = bpy.data.images.new('x3', w * 3, h * 3, alpha=True)
    out.pixels.foreach_set(a.ravel())
    out.filepath_raw, out.file_format = dst, 'PNG'
    out.save()
    bpy.data.images.remove(img); bpy.data.images.remove(out)

# образцы товара в ячейках — только чтобы посмотреть открытый шкаф на превью
for k, slot in enumerate(SLOTS):
    m = slot.matrix_basis
    if k < 2:
        o = card(f'sample_{k}', 6 + k, 'rg'[k], m @ Vector((0, CH * 0.75, 0.002)), rot=slot.rotation_euler, scale=1.5)
    else:
        o = box(f'sample_{k}', (0.16, 0.15, 0.12), m @ Vector((0, 0.075, 0)), 'suit_y' if k == 2 else 'metal', rot=slot.rotation_euler)
    put(o, PREVIEW)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'room.blend'))

shop_light, shelf_light, hand_light = bpy.data.objects['L_shop'], bpy.data.objects['L_shelf'], bpy.data.objects['L_hand']
hand_light.hide_render = True
slats = [o for o in STATIC.objects if o.name.startswith('hatch_slat_')]
for cam, stem, shop_on in ((cam_main, 'preview_room', False), (cam_shop, 'preview_room_shop', True)):
    scene.camera = cam
    shop_light.hide_render = shelf_light.hide_render = not shop_on
    for o in slats:
        o.hide_render = shop_on                     # шкаф показываем открытым
    for o in PREVIEW.objects:
        o.hide_render = not shop_on
    scene.render.filepath = os.path.join(OUT, stem + '_320.png')
    bpy.ops.render.render(write_still=True)
    upscale3(scene.render.filepath, os.path.join(OUT, stem + '_x3.png'))
scene.camera = cam_main
shop_light.hide_render = shelf_light.hide_render = hand_light.hide_render = False
for o in slats:
    o.hide_render = False

# ── экспорт ─────────────────────────────────────────────────────────────────
bpy.ops.object.select_all(action='DESELECT')
for o in list(STATIC.objects) + list(RIG.objects):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'room.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True,
                          export_cameras=True, export_lights=True)
print('DONE', len(STATIC.objects), 'static objects')
