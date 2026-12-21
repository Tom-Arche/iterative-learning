"""Checks for the ossa package. Run with:  python tests/test_package.py   (or pytest)"""
import importlib.util, os, random, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from ossa import Ossa, generate
from ossa.engine import Engine
from ossa.keys import answer_key, phenomena, rubric
from ossa.world import check

VERBS = ["walk", "take", "drop", "put", "separate", "touch", "strike", "knock", "grind", "press", "examine",
         "pick", "gather", "plant", "sprinkle", "dip", "dissolve", "eat", "wait", "pick", "eat"]


def _random_action(r, E, st):
    p = st["agent"]["place"]
    acc = ["#" + i for i in st["objs"] if E.accessible(st, "#" + i)]
    v = r.choice(VERBS)
    if v == "walk": return [v, r.choice(E.PLACES[p]["adj"])]
    if v == "take": return [v, r.choice(list(st["nat"][p]) + acc)]
    if v in ("pick", "gather"): return [v, r.choice(list(E.PLANTS))]
    if v == "wait": return [v, str(r.randint(1, 6))]
    if v in ("dip", "dissolve"): return [v, r.choice(acc) if acc else "#1", "in", str(r.randint(1, 3))]
    if v in ("put", "touch", "strike", "grind", "press"):
        if len(acc) < 2: return ["wait", "1"]
        x, y = r.sample(acc, 2); return [v, x, "with", y]
    return [v, r.choice(acc) if acc else "#1"]


def test_world0_matches_research_engine():
    """World 0 must reproduce the engine used in the paper, action for action."""
    path = os.path.join(ROOT, "environments", "ossa", "ossa_engine.py")
    spec = importlib.util.spec_from_file_location("orig", path); O = importlib.util.module_from_spec(spec); spec.loader.exec_module(O)
    N = Engine(generate(0))
    for seed in range(5):
        r = random.Random(seed); a = O.new_state(7331); b = N.new_state()
        for _ in range(400):
            act = _random_action(r, N, b)
            try:
                ta, ea = O.do(a, act[0], act[1:]); O.after_action_events(a, ea)
            except ValueError as e: ta, ea = str(e), []
            except KeyError: break  # known crash in the research engine when something bursts while being planted or sprinkled
            try:
                tb, eb = N.do(b, act[0], act[1:]); N.after_action_events(b, eb)
            except ValueError as e: tb, eb = str(e), []
            ea = [("reveal_hidden",) if tuple(x) == ("reveal_blackglass",) else tuple(x) for x in ea]
            assert ta == tb and ea == [tuple(x) for x in eb], (seed, act)


def test_generated_worlds_are_valid_and_differ():
    seen = set()
    for w in range(1, 101):
        W = generate(w)
        assert not check(W), (w, check(W))
        assert generate(w) == W  # deterministic
        seen.add((W["K"], tuple(W["bands"]), W["sun_dir"], W["body"], tuple(v[0] for v in W["stones"].values())))
    assert len(seen) == 100


def test_random_play_never_crashes_and_respects_day_limit():
    for w in (0, 3, 17, 250):
        env = Ossa(world=w, days=5); r = random.Random(w)
        for _ in range(2000):
            if env.done: break
            if env.quiz:
                assert env.answer_quiz({i: o[0] for i, (_, o) in enumerate(env.quiz, 1)})[0]; continue
            env.step(" ".join(_random_action(r, env.E, env.st)))
        assert env.done and "ended" in env.step("wait 1")


def test_answer_key_and_rubric_render():
    for w in (0, 1, 42):
        W = generate(w)
        assert "RESONANCE" in answer_key(W) and len(phenomena(W)) >= 30 and "Primary score" in rubric(W)


def test_run_folder_round_trip():
    with tempfile.TemporaryDirectory() as d:
        run = os.path.join(d, "r")
        env = Ossa(world=12, days=3, quiz_every=2, run_dir=run)
        env.step("wait 1", predict="time passes")
        Ossa.load(run).step("wait 1")
        env = Ossa.load(run)
        assert env.actions == 2 and env.quiz
        ok, _ = env.answer_quiz(",".join(f"{i}={o[0]}" for i, (_, o) in enumerate(env.quiz, 1)))
        assert ok and not Ossa.load(run).quiz


def test_replay_reproduces_paper_run():
    """Watching a run replays its logged actions; the world must come out identical (paper run B2)."""
    import json
    from ossa import webui
    webui.watch_start(0, 14)
    env = webui._watch["env"]
    with open(os.path.join(ROOT, "environments", "ossa", "runs", "B2", "log.jsonl"), encoding="utf-8") as f:
        for line in f:
            e = json.loads(line)
            _, ev = env.E.do(env.st, e["cmd"], e["args"]); env.E.after_action_events(env.st, ev)
            ev = [["reveal_blackglass"] if list(x) == ["reveal_hidden"] else list(x) for x in ev]
            assert ev == e["events"], e["n"]


if __name__ == "__main__":
    tests = [v for k, v in sorted(globals().items()) if k.startswith("test_")]
    for t in tests:
        t(); print("PASS", t.__name__)
    print(f"All {len(tests)} tests passed.")
