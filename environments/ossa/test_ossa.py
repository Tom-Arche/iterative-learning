import sys, os
sys.path.insert(0, os.path.dirname(__file__))
import ossa_engine as E

fails = []
def check(name, cond, info=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  [{info}]" if info else ""))
    if not cond: fails.append(name)

def fresh():
    return E.new_state(7331)

def run(st, line):
    parts = line.split()
    txt, ev = E.do(st, parts[0], parts[1:])
    E.after_action_events(st, ev)
    return txt, ev

def last_id(st): return str(st["next_id"] - 1)

# --- LAW 1 resonance relation ---
check("tune equal", E.tune(5, 5)); check("tune sum13", E.tune(3, 10)); check("no tune", not E.tune(3, 6))
check("no tune zero", not E.tune(0, 0))

# --- LAW 4 + 2: greystone (hum 3) on plain warms at hour 8 (sun 3) ---
st = fresh()
run(st, "take greystone"); g = last_id(st)
run(st, "wait 1")  # -> hour 7
e7 = st["objs"][g]["e"]
run(st, "wait 2")  # -> hour 9, passed hour 8
e9 = st["objs"][g]["e"]
check("greystone charges during hour 8 only", e7 < 0.5 and e9 > 4, f"e7={e7:.2f} e9={e9:.2f}")
check("greystone expresses heat", E.express(st, st["objs"][g], noisy=False) in E.LEVELS["heat"][1:])

# --- LAW 3: breaking doubles hum; greystone halves glow ---
txt, ev = run(st, "take greystone"); g2 = last_id(st)
txt, ev = run(st, f"strike #{g} with #{g2}")
pieces = [o for o in st["objs"].values() if o["mat"] == "greystone" and o["size"] == 2]
check("break makes two pieces with hum 6", len(pieces) == 2 and all(o["hum"] == 6 for o in pieces), txt)
check("broken greystone expresses light", E.cls(pieces[0]["hum"]) == "light")
# pressing back
a, b = pieces
txt, ev = run(st, f"press #{a['id']} and #{b['id']}")
pressed = [o for o in st["objs"].values() if o["mat"] == "greystone" and o["size"] == 4 and o["shaped"]]
check("pressing halves restores hum 3", len(pressed) == 1 and pressed[0]["hum"] == 3, txt)
# breaking spar (9) -> powder
st2 = fresh(); st2["agent"]["place"] = "cave"
run(st2, "take spar"); s = last_id(st2); run(st2, "take spar"); s2 = last_id(st2)
txt, ev = run(st2, f"strike #{s} with #{s2}")
check("spar crumbles to powder", any(o["kind"] == "powder" for o in st2["objs"].values()), txt)

# --- LAW 1: flow only between in-tune things ---
st = fresh()
run(st, "take greystone"); g = last_id(st)       # hum 3
run(st, "take greystone"); g2 = last_id(st)      # hum 3
st["objs"][g]["e"] = 20
run(st, f"touch #{g} to #{g2}")
check("same hum shares energy", st["objs"][g2]["e"] > 5, f"{st['objs'][g2]['e']:.1f}")
st["agent"]["place"] = "ridge"; run(st, "take redrock"); r = last_id(st)   # hum 5
run(st, f"touch #{g} to #{r}")
check("out of tune: no flow", st["objs"][r]["e"] < 1, f"{st['objs'][r]['e']:.2f}")
# greystone (3) + broken redrock (10) -> in tune (sum 13)
run(st, "take redrock"); r2 = last_id(st)
run(st, f"strike #{r} with #{r2}")
half = [o for o in st["objs"].values() if o["mat"] == "redrock" and o["hum"] == 10][0]
st["objs"][g]["e"] = 25
run(st, f"touch #{g} to #{half['id']}")
check("heat stone charges motion piece (3+10=13)", half["e"] > 3, f"{half['e']:.1f}")
check("motion piece expresses motion", E.cls(half["hum"]) == "motion")

# --- LAW 2 burst: small piece overfilled bursts and spreads ---
st = fresh()
run(st, "take palepebble") if False else None
st["agent"]["place"] = "shore"
run(st, "take palepebble"); p1 = last_id(st)   # hum 2 size 2 cap 16
o2 = E.new_obj(st, kind="stone", mat="greystone", hum=3, size=4, e=0.0, loc=["inv"]); st["agent"]["inv"].append(o2["id"]); p2 = o2["id"]
run(st, f"put #{p1} with #{p2}")   # pebble (2) and greystone (3): not in tune, so no flow
st["objs"][p1]["e"] = 17
txt, ev = run(st, "wait 1")
check("overfilled pebble bursts", p1 not in st["objs"] and any(x[0] == "burst" for x in ev))
check("burst spreads to neighbour", st["objs"][p2]["e"] > 10, f"{st['objs'][p2]['e']:.1f}")

# --- LAW 5: food in tune with body nourishes; thornvine harms; bluecap nothing ---
st = fresh()
st["agent"]["stamina"] = 10
run(st, "pick sunreed"); f = last_id(st)
txt, ev = run(st, f"eat #{f}")
check("sunreed nourishes", ev[-1][2] == "nourish", str(ev[-1]))
st["agent"]["place"] = "ridge"
st["nat"]["ridge"]["thornvine"] = 25
run(st, "pick thornvine"); f = last_id(st)
txt, ev = run(st, f"eat #{f}")
check("thornvine harms", ev[-1][2] == "harm", str(ev[-1]))
st["agent"]["place"] = "cave"
run(st, "pick bluecap"); f = last_id(st)
txt, ev = run(st, f"eat #{f}")
check("bluecap does nothing", ev[-1][2] == "nothing", str(ev[-1]))

# --- LAW 5: seeds sprout only in tuned soil; sprinkling retunes soil ---
st = fresh()
st["nat"]["plain"]["sunreed"] = 25
txt, ev = run(st, "gather sunreed"); sd = last_id(st)
check("seeds gathered from ripe plant", st["objs"][sd]["kind"] == "seed", txt)
st["agent"]["place"] = "ridge"
run(st, f"plant #{sd}")
txt, ev = run(st, "wait 12"); ev2 = []
for _ in range(4):
    _, e = run(st, "wait 12"); ev2 += e
check("sunreed rots in ridge soil (2)", any(x[0] == "rot" for x in ev2))
# retune ridge soil to 6 using broken greystone powder? broken greystone hum 6 -> grind -> powder hum 6
st["agent"]["place"] = "plain"; st["nat"]["plain"]["sunreed"] = 25
run(st, "take greystone"); a = last_id(st); run(st, "take greystone"); b = last_id(st)
run(st, f"strike #{a} with #{b}")
piece = [o for o in st["objs"].values() if o["hum"] == 6][0]
run(st, f"grind #{piece['id']} with #{b}")
pw = [o for o in st["objs"].values() if o["kind"] == "powder"][0]
check("powder keeps hum 6", pw["hum"] == 6)
run(st, "gather sunreed"); sd = last_id(st)
st["agent"]["place"] = "ridge"
run(st, f"sprinkle #{pw['id']}")
run(st, f"plant #{sd}")
ev2 = []
for _ in range(5):
    _, e = run(st, "wait 12"); ev2 += e
check("sunreed sprouts in retuned ridge soil", any(x[0] == "sprout" and x[3] for x in ev2), str([x for x in ev2 if x[0] in ('sprout','rot')]))
check("sprouted plant becomes pickable on ridge", "sunreed" in st["nat"]["ridge"])

# --- LAW 6: vell links objects at a distance when tuned ---
st = fresh(); st["agent"]["place"] = "shore"
run(st, "take palepebble"); a = last_id(st); run(st, "take palepebble"); b = last_id(st); run(st, "take palepebble"); c = last_id(st)
run(st, f"grind #{c} with #{b}")
pw = [o for o in st["objs"].values() if o["kind"] == "powder"][0]
run(st, f"dissolve #{pw['id']} in 1")
check("pool takes powder hum 2", st["pools"]["1"]["hum"] == 2)
st["objs"][a]["e"] = 12
run(st, f"dip #{a} in 1"); run(st, f"dip #{b} in 1")
run(st, "wait 2")
check("energy travels through vell", st["objs"][b]["e"] > 2, f"{st['objs'][b]['e']:.1f}")

# --- Sky: nothing charges at night; cloudy days ---
st = fresh(); run(st, "take greystone"); g = last_id(st)
st["t"] = 20 * 60
run(st, "wait 6")
check("no charging at night", st["objs"][g]["e"] < 0.5)
cl = [i + 1 for i, c in enumerate(st["cloudy"][:30]) if c]
check("some cloudy days exist", len(cl) >= 3, str(cl))

# --- Visibility: blackglass only visible with light in cave ---
st = fresh(); st["agent"]["place"] = "cave"
check("blackglass hidden in dark", "blackglass" not in E.visible_nat(st, "cave"))
o = E.new_obj(st, kind="stone", mat="greystone", hum=6, size=2, e=8.0, loc=["inv"]); st["agent"]["inv"].append(o["id"])
check("blackglass visible with a glowing piece", "blackglass" in E.visible_nat(st, "cave"))

# --- Forest creatures drain things in tune with 9 ---
st = fresh(); st["agent"]["place"] = "forest"
o = E.new_obj(st, kind="stone", mat="spar", hum=9, size=4, e=10.0, loc=["ground", "forest"])
run(st, "wait 2")
check("skitters drain spar in forest", o["e"] < 5, f"{o['e']:.1f}")

# --- Body: collapse when exhausted, invigorated in midday sun ---
st = fresh(); st["agent"]["stamina"] = 1.0
txt, ev = run(st, "wait 3")
check("collapse when exhausted", any(x[0] == "collapse" for x in ev))
st = fresh(); st["t"] = 11 * 60; s0 = st["agent"]["stamina"]
txt, ev = run(st, "wait 2")
check("midday sun invigorates body", any(x[0] == "sun_invigorate" for x in ev))

# --- Quiz answers are well-formed ---
st = fresh(); st["seen"] = ["greystone", "redrock", "spar", "sunreed", "thornvine"]; st["visited"] = ["plain", "ridge", "cave"]
q = E.make_quiz(st, 20)
check("quiz has 5 items with valid answers", len(q) == 5 and all(t in o for _, o, t in q))
for item in q: print("   Q:", item[0][:110], "->", item[2])

print("\nFAILURES:", fails if fails else "none")
