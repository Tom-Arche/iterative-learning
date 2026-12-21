import hashlib, os, shutil, sys, time
from datetime import datetime
d = sys.argv[1]
src = os.path.join(d, "notebook.md"); hist = os.path.join(d, "notebook_history")
os.makedirs(hist, exist_ok=True)
last, n = None, 0
while True:
    if os.path.exists(src):
        try:
            h = hashlib.md5(open(src, "rb").read()).hexdigest()
        except OSError:
            h = last
        if h != last:
            n += 1
            # tag snapshot with the latest action number in the world log
            act = 0
            lp = os.path.join(d, "log.jsonl")
            if os.path.exists(lp):
                with open(lp) as f:
                    act = sum(1 for _ in f)
            shutil.copy(src, os.path.join(hist, f"{n:04d}_action{act:04d}_{datetime.now():%H%M%S}.md"))
            last = h
    if os.path.exists(os.path.join(d, "STOP_SNAPSHOTS")):
        break
    time.sleep(3)
