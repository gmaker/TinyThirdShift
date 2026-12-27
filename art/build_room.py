"""Машинный зал — основная игровая сцена «Третьей смены».

Запуск:  blender --background --python build_room.py
Создаёт рядом: room.blend, room.glb, preview_room_320.png / _x3.png,
               preview_room_shop_320.png / _x3.png
С переменной окружения LOOK=<программа> ничего не сохраняет и не экспортирует, а только рендерит зал в облике
этой программы (src/game/Looks.js: краска, сукно, стол, лампа в углу, машина) — в папку LOOK_OUT или рядом.

Игрок нависает над игорным столом, напротив в темноте — ЭВМ. Единицы — метры, Z вверх, игрок смотрит по +Y.
Весь интерфейс — предметы на столе:
  места хода    play_slot_N (куда ложится карта) и разметка play_mark_N на сукне
  лоток ЭВМ     foe_ledge, центр ряда её карт — foe_slot
  считыватель   reader_*; reader_card — где карта стоит перед щелью
  колода        deck, верх стопки — deck_top
  пуск / сброс  btn_start, key_7
  табло         справа: tablo_* (семисегментные, каждый сегмент — объект)
  пульт слева   маршрут квартала route_lamp_N и тумблеры модулей toggle_N
  выговоры      reprimand_N на планшете
  завхоз        окошко hatch_* на правой стене (камера Cam_shop)
  облик         у каждой программы свой кабинет: игра перекрашивает wall_*_lo, desk_baize, foe_ledge_felt, desk_top,
                desk_pedestal_*, glamp_shade и надевает на машину acc_visor / acc_third / acc_horns (здесь они есть все)
Рука игрока в сцене не лежит: игра держит её перед камерой (src/game/CardMesh.js, handPose).
Лица карт игра рисует сама; для превью этот скрипт читает те же рисунки из src/game/CardArt.js.
"""
import bpy, bmesh, math, os, random, json, re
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
    ('stencil', (0.27, 0.42, 0.24)), ('brass', (0.42, 0.30, 0.09)),
    ('lamp_shade', (0.02, 0.30, 0.12), 1.1), ('leaf', (0.04, 0.16, 0.06)),
    ('leaf_lt', (0.07, 0.25, 0.09)), ('bakelite', (0.02, 0.02, 0.025)),
    ('bead', (0.30, 0.12, 0.05)), ('pennant', (0.62, 0.05, 0.04)),
    ('gold', (0.75, 0.55, 0.12)), ('water', (0.26, 0.40, 0.44)),
    ('glass', (0.50, 0.60, 0.62)), ('folder', (0.36, 0.30, 0.15)),
    ('card_back', (0.07, 0.10, 0.13)), ('ash', (0.22, 0.22, 0.22)),
    ('ember', (1.0, 0.35, 0.05), 3.0), ('phone_red', (0.50, 0.05, 0.04)),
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
for sx in (-1, 1):                                 # латунные уголки на дальних углах
    box(f'desk_corner_{sx:+d}', (0.11, 0.11, 0.034), (sx * (TW / 2 - 0.055), TY1 - 0.055, DZ + 0.017), 'brass')

# ── карты ───────────────────────────────────────────────────────────────────
FONT = {0: '111101101101111', 1: '010110010010111', 2: '111001111100111', 3: '111001111001111',
        4: '101101111001001', 5: '111100111001111', 6: '111100111101111', 7: '111001010010010',
        8: '111101111101111', 9: '111101111001111'}
CW, CH = 0.125, 0.175                              # карта вертикальная, 15 x 21 «пиксель»
CU = CW / 15
PLAY_S, FOE_S, DECK_S = 1.6, 1.75, 1.45            # во сколько раз карта крупнее на своём месте, на лотке ЭВМ и в колоде

def flat(name, rects, m, loc, rot=(0, 0, 0), parent=None):
    """Плоская разметка: прямоугольники (x0, y0, x1, y1) в локальной плоскости XY, одним объектом."""
    bm = bmesh.new()
    for x0, y0, x1, y1 in rects:
        bm.faces.new([bm.verts.new(p) for p in ((x0, y0, 0), (x1, y0, 0), (x1, y1, 0), (x0, y1, 0))])
    o = bm_object(name, bm, [m], parent)
    o.location, o.rotation_euler = loc, rot
    return o

def brackets(w, h, t=0.007, arm=0.045):
    """Трафаретные уголки рамки w x h."""
    out = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * w / 2, sy * h / 2
            out.append((min(x, x - sx * arm), min(y, y - sy * t), max(x, x - sx * arm), max(y, y - sy * t)))
            out.append((min(x, x - sx * t), min(y, y - sy * arm), max(x, x - sx * t), max(y, y - sy * arm)))
    return out

def digit(n, px, cx=0.0, cy=0.0):
    """Цифра 3 x 5 клеток размером px."""
    return [(cx + (i % 3 - 1.5) * px, cy + (2.5 - i // 3 - 1) * px, cx + (i % 3 - 0.5) * px, cy + (2.5 - i // 3) * px)
            for i, bit in enumerate(FONT[n]) if bit == '1']

# места под ваш ход: четыре рамки с номерами, карты играются слева направо.
# Пустышка play_slot_N — поза карты; разметка play_mark_N гаснет в игре, пока место не куплено.
SLOT_Y, SLOT_STEP = -0.085, 0.23
for k in range(4):
    x = (k - 1.5) * SLOT_STEP
    empty(f'play_slot_{k}', (x, SLOT_Y, DZ + 0.010), (0.04, 0, 0))
    flat(f'play_mark_{k}', brackets(CW * PLAY_S + 0.014, CH * PLAY_S + 0.014) + digit(k + 1, 0.024),
         'stencil', (x, SLOT_Y, DZ + 0.0042))
# считыватель: за рядом мест, карты по очереди встают над щелью и уходят в неё
RDY = 0.10
box('reader_bezel', (0.36, 0.07, 0.014), (0, RDY, DZ + 0.007), 'chrome')
box('reader_slot', (0.29, 0.02, 0.016), (0, RDY, DZ + 0.007), 'ink')
box('reader_lamp', (0.018, 0.018, 0.008), (0.163, RDY, DZ + 0.016), 'lamp_green')
empty('reader_card', (0, RDY, DZ + CH * PLAY_S / 2 + 0.008), (math.pi / 2, 0, 0))

# слева у вас: колода и клавиша сброса
DKX, DKY, DKR = -0.80, -0.44, 0.06
DKW, DKH = CW * DECK_S, CH * DECK_S
box('deck', (DKW, DKH, 0.05), (DKX, DKY, DZ + 0.025), 'card', rot=(0, 0, DKR))
for k in range(4):
    box(f'deck_line_{k}', (DKW + 0.002, DKH + 0.002, 0.002), (DKX, DKY, DZ + 0.01 + k * 0.01), 'ink', rot=(0, 0, DKR))
box('deck_edge', (DKW, DKH, 0.002), (DKX, DKY, DZ + 0.0505), 'ink', rot=(0, 0, DKR))               # рубашка: тёмная, в линейку, как бланк
flat('deck_back', [(-DKW / 2 + 0.008, -DKH / 2 + 0.008, DKW / 2 - 0.008, DKH / 2 - 0.008)], 'card_back', (DKX, DKY, DZ + 0.0522), (0, 0, DKR))
flat('deck_rules', [(-DKW / 2 + 0.025, y - 0.004, DKW / 2 - 0.025, y + 0.004) for y in (-0.08, -0.04, 0.0, 0.04, 0.08)],
     'stencil', (DKX, DKY, DZ + 0.0528), (0, 0, DKR))
empty('deck_top', (DKX, DKY, DZ + 0.056), (0, 0, DKR))
KX, KY = -0.80, -0.235                             # клавиша «сброс»: две встречные стрелки
box('key_base', (0.15, 0.105, 0.012), (KX, KY, DZ + 0.006), 'metal')
box('key_7', (0.125, 0.08, 0.022), (KX, KY, DZ + 0.02), 'suit_y')
for sign, dy in ((1, 0.016), (-1, -0.016)):
    box(f'key_7_shaft_{sign:+d}', (0.058, 0.009, 0.002), (KX - sign * 0.008, KY + dy, DZ + 0.032), 'ink')
    box(f'key_7_head_{sign:+d}', (0.014, 0.026, 0.002), (KX + sign * 0.028, KY + dy, DZ + 0.032), 'ink')

# справа у вас: кнопка ПУСК (стрелка от вас) и лоток с талонами
BX = 0.80
cyl('btn_start_base', 0.085, 0.016, (BX, DKY, DZ + 0.008), 'chrome', verts=10)
btn = cyl('btn_start', 0.066, 0.035, (BX, DKY, DZ + 0.032), 'btn_red', verts=10)
for nm, size, y in (('shaft', (0.018, 0.04, 0.003), -0.016), ('head_0', (0.058, 0.013, 0.003), 0.008),
                    ('head_1', (0.038, 0.013, 0.003), 0.020), ('head_2', (0.018, 0.012, 0.003), 0.031)):
    box(f'btn_start_{nm}', size, (0, y, 0.019), 'paper', parent=btn)        # едут вместе с кнопкой
box('talon_tray', (0.20, 0.12, 0.014), (BX, KY, DZ + 0.007), 'metal')
for k, s_ in enumerate(('y', 'g', 'y')):
    box(f'talon_{k}', (0.06, 0.035, 0.003), (BX - 0.03 + k * 0.03, KY - 0.01 + k * 0.012, DZ + 0.016 + k * 0.001),
        'suit_' + s_, rot=(0, 0, 0.3 * k - 0.2))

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
        for s_, (dx, dy, sx, sy) in geo.items():
            box(f'{name}_{i}_{s_}', (sx, sy, 0.004), (cx + (i - 1) * pitch + dx, cy + dy, 0.008),
                'seg_on' if s_ in SEG[ch] else 'seg_off', parent=panel)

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

# ── пульт слева: низкий клин, чтобы не заслонять дальний угол стола. Сверху — маршрут квартала ──
# (восемь ламп: пройдено / сейчас / впереди, последняя — комиссия), снизу — тумблеры модулей.
PX0 = -0.775
P_FRONT, P_BACK, P_LO, P_HI = SY - 0.121, SY + 0.21, 0.022, 0.125
prism('route_box', [(P_FRONT, DZ), (P_BACK, DZ), (P_BACK, DZ + P_HI), (P_FRONT, DZ + P_LO)], PX0 - 0.26, PX0 + 0.26, 'console')
P_TILT = math.atan2(P_HI - P_LO, P_BACK - P_FRONT)
pn = Vector((0, -math.sin(P_TILT), math.cos(P_TILT)))
panel = empty('route_panel', Vector((PX0, (P_FRONT + P_BACK) / 2, DZ + (P_LO + P_HI) / 2)) + pn * 0.001, (P_TILT, 0, 0))
RY = 0.082                                         # маршрут: крупные лампы зигзагом, последняя — комиссия, в кольце
box('route_plate', (0.49, 0.160, 0.004), (0, RY, 0.002), 'panel_black', parent=panel)
route_at = [(-0.203 + k * 0.058, RY + (0.030 if k % 2 else -0.030)) for k in range(8)]
route_at[7] = (route_at[7][0] - 0.004, RY + 0.022)
for k, (x, y) in enumerate(route_at):
    if k:
        x0, y0 = route_at[k - 1]
        seg = Vector((x - x0, y - y0, 0))
        box(f'route_line_{k}', (seg.length, 0.008, 0.002), ((x + x0) / 2, (y + y0) / 2, 0.005), 'key',
            rot=(0, 0, math.atan2(seg.y, seg.x)), parent=panel)
    big = k == 7
    if big:
        cyl('route_ring', 0.040, 0.004, (x, y, 0.006), 'chrome', verts=10, parent=panel)
    # на превью — как в середине квартала: две смены сданы, одна провалена, четвёртая идёт
    box(f'route_lamp_{k}', (0.054 if big else 0.040,) * 2 + (0.006,), (x, y, 0.010),
        ('lamp_green', 'lamp_green', 'lamp_red', 'lamp_amber')[k] if k < 4 else 'lamp_off', parent=panel)
TGY = -0.088                                       # модули: 6 мест, 2 занято (в игре — по купленным)
box('toggle_plate', (0.49, 0.135, 0.004), (0, TGY, 0.002), 'panel_black', parent=panel)
for k in range(6):
    u, on = -0.19 + k * 0.076, k < 2
    box(f'toggle_lamp_{k}', (0.022, 0.022, 0.008), (u, TGY + 0.040, 0.008), 'lamp_green' if on else 'lamp_off', parent=panel)
    cyl(f'toggle_nut_{k}', 0.017, 0.008, (u, TGY - 0.02, 0.008), 'chrome' if on else 'metal', verts=6, parent=panel)
    if on:
        cyl(f'toggle_{k}', 0.008, 0.05, (u, TGY - 0.012, 0.030), 'chrome', rot=(-0.4, 0, 0), verts=6, parent=panel)

# лоток на сукне: сюда машина выкладывает свои карты, наклон — к игроку
LEDGE = [(0.15, DZ), (0.50, DZ), (0.50, DZ + 0.22), (0.37, DZ + 0.22)]
prism('foe_ledge', LEDGE, -0.50, 0.50, 'wood')
LA = math.atan2(LEDGE[3][1] - LEDGE[0][1], LEDGE[3][0] - LEDGE[0][0])
lc = (Vector((0, LEDGE[0][0], LEDGE[0][1])) + Vector((0, LEDGE[3][0], LEDGE[3][1]))) / 2
ln = Vector((0, -math.sin(LA), math.cos(LA)))
LEDGE_C, LEDGE_N = lc, ln
box('foe_ledge_felt', (0.94, 0.30, 0.003), lc + ln * 0.002, 'baize', rot=(LA, 0, 0))
flat('foe_mark', brackets(0.90, 0.27, arm=0.06), 'stencil', lc + ln * 0.0045, (LA, 0, 0))
empty('foe_slot', lc + ln * 0.008, (LA, 0, 0))
# провода от лотка к приборам: машина сама читает стол
for nm, pts in (('L', ((-0.50, 0.30), (-0.60, 0.235), (-0.66, 0.19))), ('R', ((0.50, 0.30), (0.56, 0.25), (0.60, 0.19)))):
    for k in range(len(pts) - 1):
        rod(f'cable_{nm}_{k}', (*pts[k], DZ + 0.012), (*pts[k + 1], DZ + 0.012), 0.009, 'bakelite')

# ── дальний левый угол стола: настольная лампа, телефон, чай, пепельница, выговоры ──
GLX, GLY = -1.14, 0.38                             # лампа с зелёным плафоном: свой круг света в углу
cyl('glamp_base', 0.075, 0.02, (GLX, GLY, DZ + 0.01), 'brass', verts=10)
cyl('glamp_stem', 0.012, 0.26, (GLX, GLY, DZ + 0.15), 'brass', verts=6)
rod('glamp_arm', (GLX, GLY, DZ + 0.27), (GLX + 0.10, GLY - 0.03, DZ + 0.30), 0.010, 'brass')
box('glamp_shade', (0.26, 0.12, 0.07), (GLX + 0.14, GLY - 0.04, DZ + 0.31), 'lamp_shade', rot=(0, 0, -0.28))
box('glamp_cap', (0.20, 0.06, 0.02), (GLX + 0.14, GLY - 0.04, DZ + 0.352), 'brass', rot=(0, 0, -0.28))
box('glamp_glow', (0.20, 0.07, 0.012), (GLX + 0.14, GLY - 0.04, DZ + 0.272), 'bulb', rot=(0, 0, -0.28))

phone = empty('phone', (-0.87, 0.53, DZ), (0, 0, 0.30))                      # красный телефон: прямой, к начальству
box('phone_body', (0.21, 0.16, 0.05), (0, 0, 0.025), 'phone_red', parent=phone)
box('phone_top', (0.16, 0.11, 0.035), (0, 0.015, 0.065), 'phone_red', parent=phone)
cyl('phone_dial', 0.05, 0.012, (0, -0.045, 0.056), 'paper', rot=(0.5, 0, 0), verts=10, parent=phone)
cyl('phone_dial_hub', 0.02, 0.016, (0, -0.045, 0.058), 'bakelite', rot=(0.5, 0, 0), verts=8, parent=phone)
box('phone_handset', (0.25, 0.04, 0.03), (0, 0.03, 0.105), 'bakelite', parent=phone)
for sx in (-1, 1):
    cyl(f'phone_cup_{sx:+d}', 0.032, 0.035, (sx * 0.105, 0.03, 0.092), 'bakelite', verts=8, parent=phone)

# чай в подстаканнике, ложечка. Стакан в натуральную величину (6 см в поперечнике, 9 в высоту) и стоит
# отдельно, между лампой и телефоном: рядом с телефоном вплотную он казался ведром
TEAX, TEAY, TEAR = -1.00, 0.33, 0.030
cyl('tea_holder', TEAR, 0.060, (TEAX, TEAY, DZ + 0.030), 'chrome', verts=8)               # подстаканник — на две трети стакана
cyl('tea_glass', TEAR - 0.004, 0.022, (TEAX, TEAY, DZ + 0.071), 'tea', verts=8)           # над ним сквозь стекло виден чай
cyl('tea_rim', TEAR - 0.004, 0.008, (TEAX, TEAY, DZ + 0.086), 'glass', verts=8)           # до краёв не долит
cyl('tea_top', TEAR - 0.009, 0.002, (TEAX, TEAY, DZ + 0.091), 'tea', verts=8)
box('tea_handle', (0.026, 0.008, 0.040), (TEAX + TEAR + 0.011, TEAY - 0.006, DZ + 0.032), 'chrome', rot=(0, 0, -0.5))
rod('tea_spoon', (TEAX - 0.008, TEAY, DZ + 0.07), (TEAX - 0.034, TEAY + 0.016, DZ + 0.122), 0.003, 'chrome', verts=4)
empty('fx_steam', (TEAX, TEAY, DZ + 0.10))

ASX, ASY = -1.07, 0.55                             # пепельница, сигарета дымится
cyl('ashtray', 0.055, 0.018, (ASX, ASY, DZ + 0.009), 'metal', verts=10)
cyl('ashtray_ash', 0.042, 0.004, (ASX, ASY, DZ + 0.019), 'ash', verts=10)
box('cigarette', (0.07, 0.009, 0.009), (ASX + 0.03, ASY - 0.02, DZ + 0.024), 'paper', rot=(0, 0.12, -0.6))
box('cigarette_ember', (0.012, 0.011, 0.011), (ASX + 0.001, ASY - 0.0005, DZ + 0.028), 'ember', rot=(0, 0.12, -0.6))
empty('fx_smoke', (ASX + 0.001, ASY, DZ + 0.036))

CBX, CBY, CBR = -0.635, 0.45, -0.10                # планшет: выговоры ложатся стопкой со сдвигом
box('clipboard', (0.22, 0.20, 0.01), (CBX, CBY, DZ + 0.005), 'cork', rot=(0, 0, CBR))
box('clipboard_clip', (0.08, 0.025, 0.012), (CBX + 0.009, CBY + 0.09, DZ + 0.016), 'chrome', rot=(0, 0, CBR))
for k in range(4):
    px, py, pz = CBX - 0.03 + k * 0.018, CBY - k * 0.012, DZ + 0.012 + k * 0.004
    tilt = (0, 0, CBR + random.uniform(-0.12, 0.12))
    box(f'reprimand_{k}', (0.15, 0.17, 0.003), (px, py, pz), 'paper', rot=tilt)
    box(f'reprimand_{k}_stamp', (0.05, 0.03, 0.002), (px + 0.03, py - 0.05, pz + 0.003), 'suit_r', rot=tilt)
rod('pencil', (-0.50, 0.565, DZ + 0.012), (-0.66, 0.60, DZ + 0.012), 0.006, 'suit_y', verts=4)

# ── дальний правый угол: всё высокое, иначе его не видно из-за табло ──────────────
PNX, PNY = 0.66, 0.43                              # вымпел на подставке
cyl('pennant_base', 0.05, 0.02, (PNX, PNY, DZ + 0.01), 'brass', verts=8)
cyl('pennant_pole', 0.007, 0.40, (PNX, PNY, DZ + 0.21), 'brass', verts=5)
box('pennant_bar', (0.17, 0.008, 0.008), (PNX, PNY - 0.006, DZ + 0.39), 'brass')
bm = bmesh.new()
f = bm.faces.new([bm.verts.new(p) for p in ((-0.075, 0, 0), (0.075, 0, 0), (0, 0, -0.24))])
f = bm.faces.new([bm.verts.new(p) for p in ((-0.016, -0.002, -0.05), (0.016, -0.002, -0.05), (0.016, -0.002, -0.085), (-0.016, -0.002, -0.085))])
f.material_index = 1
o = bm_object('pennant', bm, ['pennant', 'gold'])
o.location = (PNX, PNY - 0.012, DZ + 0.385)

CFX, CFY = 0.93, 0.44                              # графин и стакан
cyl('carafe', 0.065, 0.17, (CFX, CFY, DZ + 0.085), 'water', verts=8, r_top=0.05)
cyl('carafe_neck', 0.024, 0.09, (CFX, CFY, DZ + 0.215), 'glass', verts=6)
cyl('carafe_stopper', 0.03, 0.03, (CFX, CFY, DZ + 0.275), 'glass', verts=6, r_top=0.012)
cyl('carafe_glass', 0.032, 0.085, (CFX - 0.12, CFY - 0.03, DZ + 0.0425), 'glass', verts=8)

FDX, FDY = 1.135, 0.35                             # стопка дел, сверху счёты
for k in range(4):
    box(f'folder_{k}', (0.22, 0.31, 0.034), (FDX + random.uniform(-0.012, 0.012), FDY + random.uniform(-0.012, 0.012), DZ + 0.017 + k * 0.035),
        'folder' if k % 2 == 0 else 'paper', rot=(0, 0, random.uniform(-0.08, 0.08)))
abacus = empty('abacus', (FDX, FDY, DZ + 0.146), (0.03, 0, 0.10))
for nm, size, loc in (('l', (0.014, 0.27, 0.02), (-0.095, 0, 0.01)), ('r', (0.014, 0.27, 0.02), (0.095, 0, 0.01)),
                      ('n', (0.204, 0.014, 0.02), (0, -0.128, 0.01)), ('f', (0.204, 0.014, 0.02), (0, 0.128, 0.01))):
    box(f'abacus_frame_{nm}', size, loc, 'wood', parent=abacus)
for j in range(6):
    y = -0.10 + j * 0.04
    box(f'abacus_rod_{j}', (0.18, 0.004, 0.004), (0, y, 0.012), 'metal', parent=abacus)
    left = random.randint(2, 6)
    box(f'abacus_beads_{j}_a', (left * 0.014, 0.024, 0.018), (-0.088 + left * 0.007, y, 0.014), 'bead', parent=abacus)
    box(f'abacus_beads_{j}_b', ((8 - left) * 0.014, 0.024, 0.018), (0.088 - (8 - left) * 0.007, y, 0.014), 'bakelite' if j % 3 == 1 else 'bead', parent=abacus)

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
    for z in (MB0 + 0.045, MB1 - 0.045):
        mbox(f'machine_rivet_{side:+d}_{z:.2f}', (0.022, 0.006, 0.022), (side * 0.45, -0.009, z), 'chrome')
mbox('machine_plate', (0.26, 0.006, 0.04), (0, -0.009, MB1 - 0.045), 'chrome')            # шильдик
mbox('machine_plate_ink', (0.18, 0.004, 0.014), (0, -0.013, MB1 - 0.045), 'ink')
mbox('machine_beacon', (0.05, 0.012, 0.03), (0.34, -0.012, MB1 - 0.045), 'lamp_red')      # дежурная лампа: мигает и когда ящик ушёл в темноту
# то, что носят не все машины: игра показывает эти части только у тех программ, которым они положены (Looks.js)
mbox('acc_visor', (0.90, 0.17, 0.03), (0, -0.085, EZ + ER + 0.105), 'console_dk', rot=(0.32, 0, 0))     # козырёк над глазами
mbox('acc_visor_edge', (0.90, 0.014, 0.036), (0, -0.166, EZ + ER + 0.078), 'chrome', rot=(0.32, 0, 0))
mbox('acc_third', (0.115, 0.012, 0.115), (0, -0.010, EZ), 'glass_dark')                                  # третий глаз между двумя
mbox('acc_third_rim', (0.135, 0.008, 0.135), (0, -0.006, EZ), 'chrome')
mbox('acc_third_lamp', (0.046, 0.014, 0.046), (0, -0.020, EZ), 'lamp_red')
for side, nm in ((-1, 'L'), (1, 'R')):                                                                  # рупоры по бокам
    hx = side * (MWID / 2 + 0.105)
    cyl(f'acc_horns_{nm}', 0.03, 0.17, (hx, -0.03, 1.19), 'brass', rot=AX_Y, verts=8, r_top=0.10, parent=machine)
    cyl(f'acc_horns_{nm}_dark', 0.02, 0.012, (hx, -0.118, 1.19), 'glass_dark', rot=AX_Y, verts=8, r_top=0.085, parent=machine)
    mbox(f'acc_horns_{nm}_arm', (0.09, 0.03, 0.03), (side * (MWID / 2 + 0.035), 0.03, 1.19), 'metal')

# ── темнота вокруг машины ───────────────────────────────────────────────────
# шкафы накопителей по бокам: бобины вращаются, лампы мигают — всё, что от них видно
def rack(tag, x):
    y0 = 0.95                                      # лицевая плоскость
    box(f'rack_{tag}', (0.62, 0.50, 1.78), (x, y0 + 0.25, 0.89), 'cabinet')
    box(f'rack_{tag}_face', (0.54, 0.01, 0.62), (x, y0 - 0.004, 1.40), 'console_dk')
    box(f'rack_{tag}_top', (0.66, 0.54, 0.03), (x, y0 + 0.25, 1.795), 'chrome')
    for i, dx in enumerate((-0.135, 0.135)):
        reel = empty(f'rack_reel_{tag}_{i}', (x + dx, y0 - 0.018, 1.50), (math.pi / 2, 0, 0))
        cyl(f'rack_reel_{tag}_{i}_disc', 0.11, 0.016, (0, 0, 0), 'reel', verts=12, parent=reel)
        for k in range(3):
            a = k * 2.094 + i
            cyl(f'rack_reel_{tag}_{i}_hole_{k}', 0.028, 0.018, (0.065 * math.cos(a), 0.065 * math.sin(a), 0), 'glass_dark', verts=6, parent=reel)
        cyl(f'rack_reel_{tag}_{i}_hub', 0.035, 0.022, (0, 0, 0), 'ink', verts=8, parent=reel)
    box(f'rack_{tag}_tape', (0.20, 0.006, 0.012), (x, y0 - 0.012, 1.375), 'tape_brown')
    box(f'rack_{tag}_head', (0.10, 0.02, 0.05), (x, y0 - 0.014, 1.35), 'chrome')
    for k in range(10):
        box(f'rack_lamp_{tag}_{k}', (0.03, 0.008, 0.03), (x - 0.18 + (k % 5) * 0.09, y0 - 0.01, 1.215 - (k // 5) * 0.065),
            random.choice(('lamp_off', 'lamp_amber', 'lamp_green', 'lamp_red')))
    for k in range(6):
        box(f'rack_{tag}_vent_{k}', (0.46, 0.012, 0.022), (x, y0 - 0.006, 0.55 + k * 0.075), 'metal')
rack('L', -1.30)
rack('R', 1.30)

# фикус в кадке слева от машины: листья лезут в свет
FX, FY = -1.02, 0.93
cyl('ficus_tub', 0.17, 0.34, (FX, FY, 0.17), 'door', verts=8, r_top=0.21)
cyl('ficus_soil', 0.195, 0.02, (FX, FY, 0.335), 'floor_b', verts=8)
rod('ficus_trunk', (FX, FY, 0.33), (FX + 0.03, FY - 0.02, 1.30), 0.018, 'wood', verts=5)
for k in range(13):
    ang, h = k * 2.4, 0.86 + k * 0.062
    L, Wd = 0.30 - k * 0.006, 0.15
    bm = bmesh.new()
    v = [bm.verts.new(q) for q in ((0, 0, 0), (L * 0.45, Wd / 2, 0.025), (L, 0, -0.02), (L * 0.45, -Wd / 2, 0.025))]
    bm.faces.new((v[0], v[1], v[2]))
    bm.faces.new((v[0], v[2], v[3]))
    leaf = bm_object(f'ficus_leaf_{k}', bm, ['leaf' if k % 2 else 'leaf_lt'])
    leaf.location = (FX + 0.03 * h + math.cos(ang) * 0.03, FY - 0.02 * h + math.sin(ang) * 0.03, h)
    leaf.rotation_euler = (0, 0.35 + 0.25 * math.sin(k * 1.7), ang)

# задняя стена на высоте взгляда: щиток справа от машины, план-график слева, труба вдоль плинтуса
WYL = Y1 - 0.02
box('fuse_box', (0.30, 0.08, 0.42), (0.76, WYL - 0.03, 1.20), 'console_dk')
box('fuse_door', (0.24, 0.01, 0.34), (0.76, WYL - 0.074, 1.20), 'console')
box('fuse_handle', (0.02, 0.03, 0.10), (0.85, WYL - 0.09, 1.20), 'chrome')
box('fuse_lamp', (0.035, 0.02, 0.035), (0.69, WYL - 0.085, 1.32), 'lamp_red')
rod('fuse_conduit', (0.76, WYL - 0.03, 1.41), (0.76, WYL - 0.03, 2.3), 0.02, 'radiator')
box('plan_sheet', (0.36, 0.008, 0.44), (-0.72, WYL, 1.20), 'paper')
box('plan_head', (0.30, 0.004, 0.045), (-0.72, WYL - 0.006, 1.375), 'banner')
for k, (hgt, m_) in enumerate(((0.10, 'suit_b'), (0.16, 'suit_g'), (0.22, 'suit_y'), (0.29, 'suit_r'))):
    box(f'plan_bar_{k}', (0.05, 0.004, hgt), (-0.84 + k * 0.08, WYL - 0.006, 1.02 + hgt / 2), m_)
rod('wall_pipe', (-RX, Y1 - 0.06, 0.93), (RX, Y1 - 0.06, 0.93), 0.03, 'radiator')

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
# справа от окошка две клавиши со значками: сверху «заменить товар» (две стрелки навстречу),
# под ней «готово» (галочка) — закрыть окошко и идти дальше. Имена клавиш — контракт с игрой:
# hatch_reroll и hatch_bell (на месте галочки раньше был звонок).
def wall_key(name, y, z, cap, ink, art, size=0.13):
    """Клавиша на правой стене: хромовая рамка, колпачок `name` (на него жмут) и значок из клеточек.
    Строки `art` идут сверху вниз, '#' — закрашенная клеточка; на экране «право» — это -Y."""
    rows, cols = len(art), len(art[0])
    px = size * 0.8 / max(rows, cols)
    box(name + '_plate', (0.02, size + 0.03, size + 0.03), (HX - 0.01, y, z), 'chrome')
    box(name, (0.03, size, size), (HX - 0.035, y, z), cap)
    for r, row in enumerate(art):
        c = 0
        while c < cols:
            if row[c] != '#':
                c += 1
                continue
            e = c
            while e < cols and row[e] == '#':
                e += 1
            box(f'{name}_icon_{r}_{c}', (0.006, (e - c) * px, px),
                (HX - 0.052, y + (cols / 2 - (c + e) / 2) * px, z + (rows / 2 - r - 0.5) * px), ink)
            c = e

wall_key('hatch_reroll', -1.12, 1.37, 'suit_y', 'ink', (
    '..#......',
    '.##......',
    '########.',
    '.##......',
    '..#...#..',
    '......##.',
    '.########',
    '......##.',
    '......#..'))
wall_key('hatch_bell', -1.12, 1.17, 'suit_g', 'paper', (
    '........#',
    '.......##',
    '......###',
    '#....###.',
    '##..###..',
    '######...',
    '.####....',
    '..##.....',
    '.........'))

# образцы материалов, которые игра назначает сама: в glb попадает только то, что на чём-то надето
for k, key in enumerate(('lamp_off', 'lamp_amber', 'lamp_green', 'lamp_red', 'seg_on', 'seg_off', 'chrome', 'metal',
                         'paper', 'card', 'ink', 'suit_r', 'suit_b', 'suit_g', 'suit_y', 'stencil')):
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
# зелёная настольная лампа в дальнем левом углу и отсвет ламп правого шкафа: два пятна цвета в темноте
light('L_green', 'POINT', (GLX + 0.17, GLY - 0.07, DZ + 0.24), (0.70, 1.0, 0.58), 2.4, shadow_soft_size=0.08)
light('L_racks', 'POINT', (1.02, 0.72, 1.32), (1.0, 0.42, 0.18), 1.6, shadow_soft_size=0.2)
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

cam_main = camera('Cam_console', (0, -0.93, 1.90), (0, 0.10, 0.93))      # нависает над столом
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

# ── образцы только для превью: карты с теми же лицами, что рисует игра ────────────
ART = json.loads(re.search(r'/\*json\*/(.*)/\*json\*/', open(os.path.join(OUT, '..', 'src', 'game', 'CardArt.js'), encoding='utf-8').read(), re.S).group(1))
def rgb(key):
    return tuple(M[key].diffuse_color[:3])
TONE = {'atk': rgb('suit_r'), 'def': rgb('suit_b'), 'heal': rgb('suit_g'), 'gear': rgb('suit_y'), 'pierce': (0.22, 0.07, 0.42),
        'counter': (0.75, 0.22, 0.02), 'drain': (0.45, 0.02, 0.22), 'copy': (0.02, 0.36, 0.40), 'ram': (0.33, 0.17, 0.05),
        'amp': (0.80, 0.12, 0.45)}
_cm = {}
def cmat(col, emit):
    key = tuple(round(c, 3) for c in col) + (emit,)
    if key not in _cm:
        _cm[key] = f'cardcol_{len(_cm)}'
        mat(_cm[key], col)
        if emit:                                   # светится тепло, как под лампой (WARM в CardMesh.js)
            b = M[_cm[key]].node_tree.nodes['Principled BSDF']
            b.inputs['Emission Color'].default_value = (col[0] * 1.12, col[1] * 0.86, col[2] * 0.58, 1)
            b.inputs['Emission Strength'].default_value = emit
    return _cm[key]

def face(name, kind, value, emit=0.0):
    """Лицо карты как в src/game/CardMesh.js: плоскость XY, лицом к +Z, верх к +Y."""
    tone, ink, paper = TONE[kind], rgb('ink'), rgb('card')
    pal = {'#': tone, '+': tuple(v + (1 - v) * 0.45 for v in tone), '-': tuple(v * 0.5 for v in tone), 'o': ink,
           'w': (0.86, 0.84, 0.76), 'g': (0.30, 0.32, 0.34), 'y': (0.80, 0.36, 0.05)}
    bm, mats = bmesh.new(), []
    def idx(col):
        key = cmat(col, emit)
        if key not in mats:
            mats.append(key)
        return mats.index(key)
    P = lambda x, y, z: ((x - 7.5) * CU, (10.5 - y) * CU, z)
    def poly(pts, col, z):
        bm.faces.new([bm.verts.new(P(x, y, z)) for x, y in pts]).material_index = idx(col)
    def rect(x0, y0, x1, y1, col, z=0.0006):
        poly(((x0, y1), (x1, y1), (x1, y0), (x0, y0)), col, z)
    def sheet(inset, col, z):
        a, b, c, d, k = inset, 15 - inset, inset, 21 - inset, 1.2 - inset * 0.4
        poly(((a + k, d), (b - k, d), (b, d - k), (b, c + k), (b - k, c), (a + k, c), (a, c + k), (a, d - k)), col, z)
    sheet(0, ink, 0)
    sheet(0.55, paper, 0.0003)
    rect(0.55, 1.4, 1.6, 19.6, tone)
    rect(2, 20, 14, 20.45, tone)
    digits = str(value)
    for i, ch in enumerate(digits):
        for b, bit in enumerate(ART['digits'][ch]):
            if bit == '1':
                rect(2.25 + i * 4 + b % 3, 1.5 + b // 3, 3.25 + i * 4 + b % 3, 2.5 + b // 3, ink)
    rect(2.25 + len(digits) * 4, 1.5, 14, 2.4, tone)
    shade = tuple(v * 0.42 for v in paper)
    for r, row in enumerate(ART['pictures'][kind]):
        for k, ch in enumerate(row):
            if ch != '.':
                rect(2.5 + k, 7.75 + r, 3.5 + k, 8.75 + r, shade, 0.00045)
                rect(2 + k, 7.25 + r, 3 + k, 8.25 + r, pal[ch])
    o = bm_object(name, bm, mats)
    put(o, PREVIEW)
    return o

HAND_SAMPLES, TABLE_SAMPLES, SHOP_SAMPLES = [], [], []
# рука — перед камерой, как её держит игра (числа — HAND из CardMesh.js)
HD = {k: float(v) for k, v in re.findall(r'(\w+): ([\d.]+)', re.search(r'export const HAND = \{(.*?)\}',
      open(os.path.join(OUT, '..', 'src', 'game', 'CardMesh.js'), encoding='utf-8').read()).group(1))}
bpy.context.view_layer.update()
hand = [('atk', 5), ('def', 4), ('heal', 3), ('copy', 3), ('ram', 2)]
for i, (kind, val) in enumerate(hand):
    k, lifted = i - (len(hand) - 1) / 2, i == 3
    o = face(f'sample_hand_{i}', kind, val, emit=0.7)
    local = Matrix.Translation((k * HD['step'], -HD['drop'] - k * k * HD['sag'] + (HD['lift'] if lifted else 0),
                                -(HD['dist'] - i * 0.004 - (HD['near'] if lifted else 0))))
    o.matrix_world = (cam_main.matrix_world @ local @ Matrix.Rotation(0 if lifted else -k * HD['fan'], 4, 'Z')
                      @ Matrix.Rotation(-HD['tilt'], 4, 'X') @ Matrix.Scale(HD['scale'], 4))
    HAND_SAMPLES.append(o)
# две карты на местах хода и две на лотке машины
for k, (kind, val) in enumerate((('gear', 3), ('atk', 4))):
    slot = bpy.data.objects[f'play_slot_{k}']
    o = face(f'sample_play_{k}', kind, val)
    o.location, o.rotation_euler, o.scale = slot.location, slot.rotation_euler, (PLAY_S,) * 3
    TABLE_SAMPLES.append(o)
for k, (kind, val) in enumerate((('atk', 4), ('def', 3))):
    o = face(f'sample_foe_{k}', kind, val)
    o.location, o.rotation_euler, o.scale = LEDGE_C + LEDGE_N * 0.008 + Vector(((k - 0.5) * 0.24, 0, 0)), (LA, 0, 0), (FOE_S,) * 3
    TABLE_SAMPLES.append(o)
# товар в ячейках окошка
for k, slot in enumerate(SLOTS):
    m = slot.matrix_basis
    if k < 2:
        o = face(f'sample_{k}', ('pierce', 'amp')[k], 6 - k * 4)
        o.location, o.rotation_euler, o.scale = m @ Vector((0, CH * 1.25 / 2 + 0.004, 0.002)), slot.rotation_euler, (1.25,) * 3
    else:
        o = box(f'sample_{k}', (0.16, 0.15, 0.12), m @ Vector((0, 0.075, 0)), 'suit_y' if k == 2 else 'metal', rot=slot.rotation_euler)
        put(o, PREVIEW)
    SHOP_SAMPLES.append(o)

# ── облик кабинета под программу: в игре его надевает RoomScene (#wheelIn), здесь — только для превью ──
LOOKS = json.loads(re.search(r'/\*json\*/(.*)/\*json\*/', open(os.path.join(OUT, '..', 'src', 'game', 'Looks.js'), encoding='utf-8').read(), re.S).group(1))
LOOK = os.environ.get('LOOK', '')
look = LOOKS[LOOK or 'ledger']
ACC = [o for o in STATIC.objects if o.name.startswith('acc_')]
for o in ACC:
    o.hide_render = o.name.split('_')[1] not in look['extra']
if LOOK:
    def paint(key, col, glow=False):
        b = M[key].node_tree.nodes['Principled BSDF']
        b.inputs['Base Color'].default_value = (*col, 1)
        if glow:
            b.inputs['Emission Color'].default_value = (*col, 1)
    paint('wall_green', look['wall']); paint('baize', look['baize']); paint('desk_wood', look['wood']); paint('lamp_shade', look['lamp'], True)
    bpy.data.lights['L_green'].color = [0.4 + 0.6 * v / max(look['lamp']) for v in look['lamp']]
    machine.scale = (look['wide'], 1, 1)
    for k in range(7):
        bpy.data.objects[f'mouth_lamp_{k}'].hide_render = abs(k - 3) > (look['mouth'] - 1) / 2
    for i, nm in enumerate('LR'):
        for name in (f'eye_{nm}', f'eye_{nm}_well', f'pupil_{nm}'):
            o = bpy.data.objects[name]
            o.scale = tuple(v * look['eyes'][i] for v in o.scale)
    tinted = {}
    for o in STATIC.objects:                         # кожух: игра красит все узлы machine_* в цвет программы
        if o.name.startswith('machine_') and o.type == 'MESH':
            for i, m in enumerate(o.data.materials):
                if m.name not in tinted:
                    c, col = m.copy(), m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value
                    c.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (*[col[a] * look['body'][a] for a in range(3)], 1)
                    tinted[m.name] = c
                o.data.materials[i] = tinted[m.name]
else:
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'room.blend'))

shop_light, shelf_light, hand_light = bpy.data.objects['L_shop'], bpy.data.objects['L_shelf'], bpy.data.objects['L_hand']
hand_light.hide_render = True
# свет на превью — как его выставляет игра (RoomScene.init): окно выключено, заполняющий почти погашен
bpy.data.objects['L_window'].hide_render = True
fill_full = bpy.data.lights['L_fill'].energy
bpy.data.lights['L_fill'].energy = fill_full * 0.10
slats = [o for o in STATIC.objects if o.name.startswith('hatch_slat_')]
for cam, stem, shop_on in ((cam_main, 'preview_room', False), (cam_shop, 'preview_room_shop', True)):
    scene.camera = cam
    shop_light.hide_render = shelf_light.hide_render = not shop_on
    for o in slats:
        o.hide_render = shop_on                     # шкаф показываем открытым
    for o in SHOP_SAMPLES:
        o.hide_render = not shop_on
    for o in HAND_SAMPLES + TABLE_SAMPLES:
        o.hide_render = shop_on
    scene.render.filepath = os.path.join(os.environ.get('LOOK_OUT', OUT) if LOOK else OUT, f'{stem}_{LOOK}_320.png' if LOOK else stem + '_320.png')
    bpy.ops.render.render(write_still=True)
    upscale3(scene.render.filepath, scene.render.filepath.replace('_320.png', '_x3.png'))
if LOOK:
    raise SystemExit(0)
scene.camera = cam_main
shop_light.hide_render = shelf_light.hide_render = hand_light.hide_render = False
bpy.data.objects['L_window'].hide_render = False
bpy.data.lights['L_fill'].energy = fill_full
for o in slats + ACC:
    o.hide_render = False

# ── экспорт ─────────────────────────────────────────────────────────────────
bpy.ops.object.select_all(action='DESELECT')
for o in list(STATIC.objects) + list(RIG.objects):
    o.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'room.glb'), export_format='GLB',
                          use_selection=True, export_apply=True, export_yup=True,
                          export_cameras=True, export_lights=True)
print('DONE', len(STATIC.objects), 'static objects')
