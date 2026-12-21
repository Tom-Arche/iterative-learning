// POST /api/ossa/runs: register a new live run. Returns its id and a secret write token.
import { json, db, sha256, randomId, readBody, ensureSchema } from "../_lib.js";

export async function onRequestPost({ request, env }) {
  try {
    const b = await readBody(request);
    const world = Number.parseInt(b.world, 10), days = Number.parseInt(b.days, 10), quiz = Number.parseInt(b.quiz_every ?? 20, 10);
    if (!(world >= 0 && world <= 100000000) || !(days >= 1 && days <= 60) || !(quiz >= 0 && quiz <= 1000)) {
      return json({ error: "Invalid world, days or quiz_every." }, 400);
    }
    const id = randomId(10), token = randomId(32), now = new Date().toISOString();
    const D = db(env);
    await ensureSchema(D);
    await D.prepare(
      "INSERT INTO runs (id, token_hash, world, days, quiz_every, protocol, model, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, await sha256(token), world, days, quiz, String(b.protocol || "").slice(0, 40) || null,
           String(b.model || "").slice(0, 80) || null, now, now).run();
    return json({ id, token });
  } catch (e) {
    return json({ error: String(e.message || e) }, 503);
  }
}
