"""Отправить Python-код в открытый Blender (см. blender_link.py).

    py tools/bl.py "print(len(bpy.data.objects))"
    py tools/bl.py path/to/script.py
    py tools/bl.py -            # код из stdin
"""
import socket, sys, os

arg = sys.argv[1] if len(sys.argv) > 1 else '-'
if arg == '-':
    code = sys.stdin.read()
elif os.path.isfile(arg):
    code = open(arg, encoding='utf-8').read()
else:
    code = arg

s = socket.create_connection(('127.0.0.1', 8765), timeout=5)
s.settimeout(310)
s.sendall(code.encode('utf-8'))
s.shutdown(socket.SHUT_WR)
out = b''
while chunk := s.recv(65536):
    out += chunk
sys.stdout.buffer.write(out)
