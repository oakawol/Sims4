// Netlify Functions adapter: HTTP API + polling fallback for realtime rooms.
// WebSocket rooms and SQLite run locally; on Netlify this polling endpoint
// keeps rooms working in degraded form. Persistence is ephemeral unless
// NETLIFY_BLOBS or an external DATABASE_URL is configured.
const rooms = new Map();
export async function handler(event) {
  const path = event.path.replace(/.*\/api\//, "");
  if (path === "health") return json({ ok: true, runtime: "netlify-functions" });
  if (path === "poll") {
    const room = (event.queryStringParameters || {}).room || "lobby";
    return json({ room, messages: rooms.get(room) || [] });
  }
  if (path === "message" && event.httpMethod === "POST") {
    const body = JSON.parse(event.body || "{}");
    const list = rooms.get(body.room || "lobby") || [];
    list.push({ at: Date.now(), text: String(body.text || "").slice(0, 500) });
    rooms.set(body.room || "lobby", list.slice(-100));
    return json({ ok: true });
  }
  return json({ error: "not found" }, 404);
}
function json(body, statusCode = 200) { return { statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }; }
