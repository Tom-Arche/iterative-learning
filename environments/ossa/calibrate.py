"""Oracle (knows the laws) and random-player calibration runs."""
import sys, os, random
sys.path.insert(0, os.path.dirname(__file__))
import ossa_engine as E

INNOV = {
    "light_in_dark": lambda e: e[0] == "light_in_dark",
    "heat_in_dark": lambda e: e[0] == "heat_in_dark",
    "motion_made": lambda e: e[0] == "motion_seen",
    "tuned_transfer (shaped piece)": lambda e: e[0] == "flow" and e[3],
    "revealed_blackglass": lambda e: e[0] == "reveal_blackglass",
    "farming": lambda e: e[0] == "sprout",
    "farming_new_soil": lambda e: e[0] == "sprout" and e[3],
    "vell_transfer": lambda e: e[0] == "pool_flow",
    "solar_pool": lambda e: e[0] == "pool_charge",
    "big_storage": lambda e: e[0] == "big_store",
}

class P:
    def __init__(s):
        s.st = E.new_state(7331); s.ev = []; s.n = 0; s.log = []
    def do(s, line):
        parts = line.split()
        try:
            txt, ev = E.do(s.st, parts[0], parts[1:])
        except ValueError as err:
            s.log.append(f"   !! {line}: {err}"); return None
        E.after_action_events(s.st, ev); s.ev += ev; s.n += 1
        s.log.append(f"[{s.n} d{E.day(s.st)} h{E.hour(s.st)}] {line} -> {txt.splitlines()[0][:120]}")
        return txt
    def until(s, h):
        while E.hour(s.st) != h:
            s.do(f"wait {min(12, (h - E.hour(s.st)) % 24 or 24)}")
    def last(s): return "#" + str(s.st["next_id"] - 1)
    def report(s, title):
        print(f"== {title}: {s.n} actions, ends day {E.day(s.st)} hour {E.hour(s.st)}, collapses {s.st['agent']['collapses']}")
        for k, f in INNOV.items():
            first = next((i for i, e in enumerate(s.ev) if f(e)), None)
            print(f"   {k:<32} {'YES' if first is not None else 'no'}")

# ---------------- ORACLE ----------------
o = P()
o.do("pick sunreed"); o.do(f"eat {o.last()}")
o.do("take greystone"); g1 = o.last(); o.do("take greystone"); g2 = o.last(); o.do("take greystone"); g3 = o.last()
o.until(10)                                   # greystones charged at hour 8
o.do(f"strike {g1} with {g3}")                # halves hum 6
h1, h2 = "#" + str(o.st["next_id"] - 2), o.last()
o.do(f"strike {g2} with {g3}"); h3, h4 = "#" + str(o.st["next_id"] - 2), o.last()
o.do(f"drop {g3}")
o.until(13)                                   # halves charge at hours 11-12 (sun 6,7)
o.do("pick sunreed"); o.do(f"eat {o.last()}")
o.do("gather sunreed"); seed = o.last()
o.do(f"plant {seed}")                         # plain soil 6, sunreed 7 -> sprouts
o.do(f"grind {h4} with {h3}")                 # powder hum 6
pw = o.last()
o.until(19); o.do("look")                     # light at night
o.do("wait 10"); o.do("wait 1")               # day 2 morning
o.do("pick sunreed"); o.do(f"eat {o.last()}")
o.do("walk forest"); o.do("walk cave"); o.do("look")
o.do(f"drop {h3}")
o.do("take blackglass"); o.do("take spar"); sp = o.last()
o.do("pick bluecap")
o.do(f"drop {o.last()}")
o.do("walk ridge")
o.do("take redrock"); r1 = o.last()
o.do("take redrock"); r2 = o.last()
o.do(f"strike {r1} with {r2}")                # redrock halves hum 10
o.until(14)                                   # spar charges at 14 (sun 9)
o.do("look")
o.do(f"sprinkle {pw}")                         # ridge soil -> 6
o.do("walk plain"); o.do("pick sunreed"); o.do(f"eat {o.last()}")
o.do("gather sunreed"); s2 = o.last()
o.do("walk ridge"); o.do(f"plant {s2}")
o.do("walk plain"); o.do("walk shore")
o.do("take palepebble"); pp1 = o.last(); o.do("take palepebble"); pp2 = o.last()
o.do(f"drop {sp}")
o.do("take palepebble"); pp3 = o.last()
o.do(f"grind {pp3} with {pp2}"); ppw = o.last()
o.do(f"dissolve {ppw} in 1")                  # pool hum 2 -> charges at sun 2 & 11 (hours 7, 16)
o.do(f"press {pp1} and {pp2}")                # hum 1, size 4 (pressed lump)
o.until(18)
o.do("walk plain"); o.do("pick sunreed"); o.do(f"eat {o.last()}")
o.do("wait 12"); o.do("wait 6")
o.do("walk shore")
o.do(f"dip {h1} in 1")  # hum 6 not tuned with pool 2: control
o.until(17)
o.do("look")
o.do("walk plain"); o.do("pick sunreed"); o.do(f"eat {o.last()}")
for _ in range(4): o.do("wait 12")
o.do("look")
o.report("ORACLE")
print("\n".join(l for l in o.log if "!!" in l) or "   (no invalid commands)")

# ---------------- RANDOM PLAYER(S) ----------------
VERBS = ["walk", "take", "drop", "put", "separate", "touch", "strike", "knock", "grind", "press", "examine",
         "pick", "gather", "plant", "sprinkle", "dip", "dissolve", "eat", "wait"]
for seed in range(3):
    r = random.Random(seed); rp = P()
    tries = 0
    while E.day(rp.st) <= 30 and rp.n < 450 and tries < 20000:
        tries += 1
        st = rp.st; p = st["agent"]["place"]
        acc = [ "#" + i for i, ob in st["objs"].items() if E.accessible(st, "#" + i)]
        v = r.choice(VERBS)
        if v == "walk": line = f"walk {r.choice(E.PLACES[p]['adj'])}"
        elif v in ("take",):
            line = f"take {r.choice(list(st['nat'][p]) + acc)}" if (st['nat'][p] or acc) else "wait 1"
        elif v in ("pick", "gather"): line = f"{v} {r.choice(list(E.PLANTS))}"
        elif v == "wait": line = f"wait {r.randint(1, 6)}"
        elif v in ("dip", "dissolve"):
            if not acc: continue
            line = f"{v} {r.choice(acc)} in {r.randint(1, 3)}"
        elif v in ("put", "touch", "strike", "grind", "press"):
            if len(acc) < 2: continue
            a, b = r.sample(acc, 2); line = f"{v} {a} {'and' if v == 'press' else 'to' if v == 'touch' else 'with'} {b}"
        else:
            if not acc: continue
            line = f"{v} {r.choice(acc)}"
        rp.do(line)
    rp.report(f"RANDOM seed {seed}")
