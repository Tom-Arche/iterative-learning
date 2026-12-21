// POST /api/ossa/runs/:id/events: append actions and updates to a run (needs the run's write token).
import { json, db, sha256, readBody, LIMITS } from "../../_lib.js";

export async function onRequestPost({ params, request, env }) {
  try {
    const b = await readBody(request);
    const D = db(env);
    const run = await D.prepare("SELECT token_hash, total, quizzes, done FROM runs WHERE id = ?").bind(params.id).first();
    if (!run) return json({ error: "No such run." }, 404);
    if (!b.token || (await sha256(String(b.token))) !== run.token_hash) return json({ error: "Wrong token." }, 403);
    if (run.done) return json({ error: "This run has finished." }, 409);
    const events = Array.isArray(b.events) ? b.events : [];
    if (events.length > LIMITS.batch) return json({ error: "Too many events in one request." }, 400);
    const stmts = [];
    let total = run.total;
    for (const e of events) {
      const n = Number.parseInt(e.n, 10);
      if (!(n >= 1 && n <= LIMITS.events)) return json({ error: "Event number out of range." }, 400);
      const clean = {
        n, day: e.day | 0, hour: e.hour | 0, place: String(e.place || "").slice(0, 20), cmd: String(e.cmd || "").slice(0, 20),
        args: (Array.isArray(e.args) ? e.args : []).slice(0, 8).map(a => String(a).slice(0, 40)),
        predict: e.predict ? String(e.predict).slice(0, LIMITS.text) : null, text: String(e.text || "").slice(0, LIMITS.text),
        events: Array.isArray(e.events) ? e.events.slice(0, 60) : [],
      };
      stmts.push(D.prepare("INSERT OR IGNORE INTO events (run_id, n, data) VALUES (?, ?, ?)").bind(params.id, n, JSON.stringify(clean)));
      total = Math.max(total, n);
    }
    const sets = ["total = ?", "updated = ?"], vals = [total, new Date().toISOString()];
    if (typeof b.notebook === "string") { sets.push("notebook = ?"); vals.push(b.notebook.slice(-LIMITS.notebook)); }
    if (typeof b.findings === "string") { sets.push("findings = ?"); vals.push(b.findings.slice(-LIMITS.findings)); }
    if (Array.isArray(b.quizzes) && b.quizzes.length) {
      const q = JSON.parse(run.quizzes || "[]").concat(b.quizzes.slice(0, 50).map(x => ({ at_action: x.at_action | 0, day: x.day | 0, correct: x.correct | 0 })));
      sets.push("quizzes = ?"); vals.push(JSON.stringify(q.slice(-400)));
    }
    if (b.scorecard && typeof b.scorecard === "object") {
      const s = JSON.stringify(b.scorecard);
      if (s.length < 60000) { sets.push("scorecard = ?"); vals.push(s); }
    }
    if (b.done === true) sets.push("done = 1");
    stmts.push(D.prepare(`UPDATE runs SET ${sets.join(", ")} WHERE id = ?`).bind(...vals, params.id));
    await D.batch(stmts);
    return json({ ok: true, total });
  } catch (e) {
    return json({ error: String(e.message || e) }, 503);
  }
}
