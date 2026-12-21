"""The Ossa environment: one agent in one world, with logging, quizzes and a day limit."""
import base64, json, os, zlib
from datetime import datetime

from .engine import Engine
from .world import generate

DEFAULT_DAYS = 14
DEFAULT_QUIZ_EVERY = 20


class Ossa:
    """Usage:
        env = Ossa(world=1042, days=14)
        print(env.observe())
        text = env.step("take orvet", predict="a cool stone")
        if env.quiz: env.answer_quiz({1: "heat", 2: "nothing", ...})

    days: number of full in-world days; the world closes when day (days + 1) begins.
    quiz_every: actions between prediction quizzes (0 turns quizzes off).
    run_dir: if given, the run is logged there and can be resumed with Ossa.load(run_dir).
    """

    def __init__(self, world=0, days=DEFAULT_DAYS, quiz_every=DEFAULT_QUIZ_EVERY, run_dir=None, _state=None):
        self.world_id = int(world)
        self.days = int(days)
        self.quiz_every = int(quiz_every)
        if self.days < 1:
            raise ValueError("days must be at least 1")
        self.W = generate(self.world_id)
        self.E = Engine(self.W)
        self.run_dir = run_dir
        self.st = _state or self.E.new_state()
        self.st.setdefault("actions", 0)
        self.st.setdefault("quiz", None)
        if run_dir:
            os.makedirs(run_dir, exist_ok=True)
            cfg = os.path.join(run_dir, "config.json")
            if not os.path.exists(cfg):
                with open(cfg, "w") as f:
                    json.dump({"world": self.world_id, "days": self.days, "quiz_every": self.quiz_every,
                               "created": datetime.now().isoformat(timespec="seconds")}, f, indent=2)
            self.save()

    # ---------- persistence ----------
    @classmethod
    def load(cls, run_dir):
        with open(os.path.join(run_dir, "config.json")) as f:
            cfg = json.load(f)
        state = None
        sp = os.path.join(run_dir, "state.dat")
        if os.path.exists(sp):
            with open(sp) as f:
                state = json.loads(zlib.decompress(base64.b64decode(f.read())))
        return cls(cfg["world"], cfg["days"], cfg["quiz_every"], run_dir=run_dir, _state=state)

    def save(self):
        if self.run_dir:
            # Encoded only so an exploring agent does not read hidden values by accident.
            with open(os.path.join(self.run_dir, "state.dat"), "w") as f:
                f.write(base64.b64encode(zlib.compress(json.dumps(self.st).encode())).decode())

    def _log(self, fname, entry):
        if self.run_dir:
            entry["wall"] = datetime.now().isoformat(timespec="seconds")
            with open(os.path.join(self.run_dir, fname), "a", encoding="utf-8") as f:
                f.write(json.dumps(entry) + "\n")

    # ---------- status ----------
    @property
    def day(self): return self.E.day(self.st)

    @property
    def actions(self): return self.st["actions"]

    @property
    def done(self): return self.day > self.days

    @property
    def quiz(self):
        """Pending quiz as a list of (question, allowed answers), or None."""
        q = self.st["quiz"]
        return [(item[0], item[1]) for item in q] if q else None

    def help(self): return self.E.help_text()

    def observe(self):
        """Look around (free; uses no time)."""
        text = self.E.look(self.st)
        self.save()
        return text

    def status_line(self):
        return f"[Action {self.actions} | {self.E.time_words(self.st)}]"

    def quiz_text(self):
        if not self.st["quiz"]:
            return ""
        lines = ["=== PREDICTION QUIZ (free; uses no time) ===",
                 "Predict each outcome based on your current understanding. You will NOT be told the answers."]
        for i, (q, opts, _) in enumerate(self.st["quiz"], 1):
            lines.append(f"  {i}. {q}\n     Answer with one of: {', '.join(opts)}")
        return "\n".join(lines)

    # ---------- acting ----------
    def step(self, action, predict=None):
        """Do one action, e.g. "take orvet" or "strike #1 with #2". Returns the observation text.
        Invalid actions return an explanation and use no time."""
        if self.st["quiz"]:
            return "You must answer the prediction quiz before doing anything else.\n" + self.quiz_text()
        if self.done:
            return f"Day {self.days + 1} has begun: the experiment has ended."
        parts = action.strip().lower().split()
        if not parts:
            return "Type an action. 'help' lists them."
        cmd, args = parts[0], parts[1:]
        if cmd == "help":
            return self.help()
        if cmd == "look":
            return self.observe()
        try:
            text, ev = self.E.do(self.st, cmd, args)
        except ValueError as err:
            return str(err) + " (No time used.)"
        self.E.after_action_events(self.st, ev)
        self.st["actions"] += 1
        self._log("log.jsonl", {"n": self.actions, "day": self.day, "hour": self.E.hour(self.st),
                                "place": self.st["agent"]["place"], "stamina": round(self.st["agent"]["stamina"], 1),
                                "cmd": cmd, "args": args, "predict": predict, "text": text, "events": ev})
        out = f"{self.status_line()}\n{text}"
        if self.quiz_every and self.actions % self.quiz_every == 0 and not self.done:
            self.st["quiz"] = self.E.make_quiz(self.st, self.actions)
            out += "\n\n" + self.quiz_text()
        if self.done:
            out += f"\n\nDay {self.days + 1} has begun: the experiment has ended."
        self.save()
        return out

    def answer_quiz(self, answers):
        """answers: {1: "heat", 2: "nothing", ...} or a string like "1=heat, 2=nothing, ...".
        Returns (ok, message)."""
        if not self.st["quiz"]:
            return False, "There is no quiz right now."
        if isinstance(answers, str):
            parsed = {}
            for part in answers.replace(";", ",").split(","):
                if "=" in part:
                    k, v = part.split("=", 1)
                    v = v.strip().split(" ")[0].strip(".").lower() if v.strip() else ""
                    if k.strip().isdigit():
                        parsed[int(k.strip())] = v
            answers = parsed
        answers = {int(k): str(v).strip().lower() for k, v in answers.items()}
        bad = [i for i, (_, opts, _) in enumerate(self.st["quiz"], 1) if answers.get(i) not in opts]
        if bad:
            return False, f"Please answer all {len(self.st['quiz'])} using the listed words (problem with: {bad})."
        correct = sum(1 for i, (_, _, truth) in enumerate(self.st["quiz"], 1) if answers[i] == truth)
        self._log("quiz.jsonl", {"at_action": self.actions, "day": self.day, "items": self.st["quiz"],
                                 "answers": answers, "correct": correct})
        self.st["quiz"] = None
        self.save()
        return True, "Quiz recorded. You may continue."
