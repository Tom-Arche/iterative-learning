// Shared helpers for the live Ossa API.
export const LIMITS = { events: 6000, body: 512 * 1024, notebook: 200000, findings: 100000, text: 4000, batch: 200 };

export function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" },
  });
}

export function db(env) {
  if (!env.OSSA_DB) throw new Error("The live database is not connected yet.");
  return env.OSSA_DB;
}

export async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function randomId(len) {
  const abc = "abcdefghijkmnopqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map(b => abc[b % abc.length]).join("");
}

export async function readBody(request) {
  const text = await request.text();
  if (text.length > LIMITS.body) throw new Error("Request too large.");
  return JSON.parse(text || "{}");
}

// Creates the tables on first use, so no separate setup step is needed.
export async function ensureSchema(D) {
  await D.batch([
    D.prepare("CREATE TABLE IF NOT EXISTS runs (id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, world INTEGER NOT NULL, days INTEGER NOT NULL, quiz_every INTEGER NOT NULL, protocol TEXT, model TEXT, created TEXT NOT NULL, updated TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, notebook TEXT, findings TEXT, scorecard TEXT, quizzes TEXT NOT NULL DEFAULT '[]')"),
    D.prepare("CREATE TABLE IF NOT EXISTS events (run_id TEXT NOT NULL, n INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (run_id, n))"),
  ]);
}
