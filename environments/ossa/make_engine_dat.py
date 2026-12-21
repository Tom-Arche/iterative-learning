"""Re-encode ossa_engine.py into engine.dat, the form world.py loads.

The engine is encoded only so that an agent exploring the world does not read
the laws by accident. It is not a security measure: anyone can decode it.
Run this after editing ossa_engine.py.
"""
import base64, os, zlib

here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, "ossa_engine.py"), "rb").read()
open(os.path.join(here, "engine.dat"), "w").write(base64.b64encode(zlib.compress(src)).decode())
print("engine.dat written")
