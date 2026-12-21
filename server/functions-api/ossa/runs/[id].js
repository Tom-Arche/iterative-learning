// GET /api/ossa/runs/:id?since=N: a run's settings and everything after action N.
import { json, db, LIMITS } from "../_lib.js";

export async function onRequestGet({ params, request, env }) {
  try {
    const since = Math.max(0, Number.parseInt(new URL(request.url).searchParams.get("since") || "0", 10) || 0);
    const D = db(env);
    const run = await D.prepare("SELECT * FROM runs WHERE id = ?").bind(params.id).first();
    if (!run) return json({ error: "No such run." }, 404);
    const rows = await D.prepare("SELECT data FROM events WHERE run_id = ? AND n > ? ORDER BY n LIMIT ?")
      .bind(params.id, since, LIMITS.batch).all();
    const events = rows.results.map(r => JSON.parse(r.data));
    return json({
      meta: { id: run.id, world: run.world, days: run.days, quiz_every: run.quiz_every, protocol: run.protocol,
              model: run.model, created: run.created, updated: run.updated, done: !!run.done },
      events, total: run.total, more: events.length === LIMITS.batch,
      quizzes: JSON.parse(run.quizzes || "[]"), notebook: run.notebook, findings: run.findings,
      scorecard: run.scorecard ? JSON.parse(run.scorecard) : null,
    });
  } catch (e) {
    return json({ error: String(e.message || e) }, 503);
  }
}
