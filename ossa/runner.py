"""`ossa run`: drive a chat model through an Ossa world until the day limit."""
import json, os, re

from .prompts import api_system_prompt

TAGS = ("PREDICT", "ACTION", "NOTE", "FINDINGS", "QUIZ")
FINDINGS_EVERY = 20


def parse(reply):
    """Split a reply into its tagged parts. FINDINGS and NOTE may span several lines."""
    out, current = {}, None
    for line in reply.splitlines():
        m = re.match(r"^\s*\**\s*(PREDICT|ACTION|NOTE|FINDINGS|QUIZ)\s*\**\s*:\s*(.*)$", line, re.I)
        if m:
            current = m.group(1).upper()
            out[current] = m.group(2).strip()
        elif current in ("FINDINGS", "NOTE"):
            out[current] += "\n" + line
    for k in out:
        out[k] = out[k].strip().strip("`*_ ").strip()
    if "ACTION" in out:
        out["ACTION"] = out["ACTION"].splitlines()[0].strip().strip("`*_ \"'").strip()
    return out


def run(env, model, protocol, window=30, notebook_chars=20000, max_turns=5000, say=print):
    iterating = protocol != "control"
    system = api_system_prompt(protocol, env.quiz_every)
    d = env.run_dir
    notebook = open(os.path.join(d, "notebook.md"), encoding="utf-8").read() if d and os.path.exists(os.path.join(d, "notebook.md")) else ""
    findings = ""
    history = []
    obs = env.help() + "\n\n" + env.observe()
    last_findings_at = env.actions
    want_findings = False
    misses = 0

    def save(name, text):
        if d:
            with open(os.path.join(d, name), "w", encoding="utf-8") as f:
                f.write(text)

    def turn(user):
        msgs = []
        for u, a in history[-window:]:
            msgs += [{"role": "user", "content": u}, {"role": "assistant", "content": a or "(no reply)"}]
        msgs.append({"role": "user", "content": user})
        reply = model.chat(system, msgs)
        history.append((user, reply))
        if d:
            with open(os.path.join(d, "transcript.jsonl"), "a", encoding="utf-8") as f:
                f.write(json.dumps({"action": env.actions, "user": user, "reply": reply}) + "\n")
        return reply

    def memory_block():
        parts = []
        if iterating:
            nb = notebook if len(notebook) <= notebook_chars else "...(older entries omitted)...\n" + notebook[-notebook_chars:]
            parts.append("--- Your notebook ---\n" + (nb or "(empty)"))
        parts.append("--- Your findings ---\n" + (findings or "(none yet)"))
        return "\n\n".join(parts)

    for _ in range(max_turns):
        if env.done:
            break
        user = obs + "\n\n" + memory_block()
        if want_findings:
            user += "\n\nThis turn, also write your FINDINGS block."
        reply = turn(user)
        p = parse(reply)
        if p.get("NOTE") and iterating:
            notebook += f"\n[after action {env.actions}] {p['NOTE']}\n"
            save("notebook.md", notebook)
        if p.get("FINDINGS"):
            findings = p["FINDINGS"]
            save("findings.md", findings + f"\n\n(Day {env.day}, action {env.actions})\n")
            want_findings = False
            last_findings_at = env.actions
        if env.quiz:
            if p.get("QUIZ"):
                ok, msg = env.answer_quiz(p["QUIZ"])
                obs = msg if ok else msg + "\n\n" + env.quiz_text()
            else:
                obs = "Answer the quiz first, with a single line: QUIZ: 1=..., 2=..., 3=..., 4=..., 5=...\n\n" + env.quiz_text()
            continue
        if not p.get("ACTION"):
            misses += 1
            if misses >= 10:
                say("Stopping: the model did not reply in the required format 10 times in a row.")
                break
            obs = "Reply in the required format, with an ACTION line." + ("" if not iterating else " Include PREDICT and NOTE lines.")
            continue
        misses = 0
        obs = env.step(p["ACTION"], predict=p.get("PREDICT"))
        if d:
            from . import live
            live.sync(d)
        say(f"  action {env.actions:>4} | day {env.day:>2} | {p['ACTION'][:60]}")
        if env.actions - last_findings_at >= FINDINGS_EVERY:
            want_findings = True

    reply = turn(obs + "\n\n" + memory_block() +
                 "\n\nThe experiment has ended. Write your complete final report now, as a FINDINGS block: "
                 "the laws of this world as you understand them, the useful things you can make or do (and how), and open questions.")
    p = parse(reply)
    final = p.get("FINDINGS") or reply
    save("findings.md", final + f"\n\n(Final report. Day {min(env.day, env.days + 1)}, action {env.actions})\n")
    return final
