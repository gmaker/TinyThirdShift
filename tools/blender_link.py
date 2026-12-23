"""Живая связь с Blender: слушает 127.0.0.1:8765 и выполняет присланный Python.

Запуск вместе со сценой:
    blender art/yard.blend --python tools/blender_link.py
Или в уже открытом Blender: Scripting -> Open -> этот файл -> Run Script.

Код выполняется в главном потоке Blender (через таймер), поэтому bpy.ops работают.
Принимаются только соединения с этого же компьютера.
"""
import bpy, socket, threading, queue, traceback, io, contextlib

PORT = 8765
_jobs = queue.Queue()


def _serve():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(('127.0.0.1', PORT))
    srv.listen(4)
    while True:
        conn, _ = srv.accept()
        try:
            data = b''
            while chunk := conn.recv(65536):
                data += chunk
            result, done = {}, threading.Event()
            _jobs.put((data.decode('utf-8'), result, done))
            done.wait(300)
            conn.sendall(result.get('out', 'TIMEOUT').encode('utf-8'))
        except Exception:
            traceback.print_exc()
        finally:
            conn.close()


def _override():
    """Контекст с окном и 3D-видом — без него часть операторов из таймера не работает."""
    wm = bpy.context.window_manager
    for win in wm.windows:
        for area in win.screen.areas:
            if area.type == 'VIEW_3D':
                region = next((r for r in area.regions if r.type == 'WINDOW'), None)
                return dict(window=win, screen=win.screen, area=area, region=region)
    return dict(window=wm.windows[0]) if wm.windows else {}


def _pump():
    while not _jobs.empty():
        code, result, done = _jobs.get()
        buf = io.StringIO()
        try:
            with contextlib.redirect_stdout(buf), bpy.context.temp_override(**_override()):
                exec(code, {'bpy': bpy, '__name__': '__live__'})
        except Exception:
            buf.write(traceback.format_exc())
        result['out'] = buf.getvalue()
        done.set()
    return 0.1


if not getattr(bpy.app, '_tts_link', False) and 'TTS_LINK' not in bpy.app.driver_namespace:
    bpy.app.driver_namespace['TTS_LINK'] = True
    bpy.app.timers.register(_pump, persistent=True)
    threading.Thread(target=_serve, daemon=True).start()
    print(f'[blender_link] listening on 127.0.0.1:{PORT}')
