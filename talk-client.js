// Talks to /api/talk for the /talk page.
// Each browser gets a random visitor id, which is what "your comment" goes by.
const store = {
  get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch {} },
};
const vid = store.get("wiki-vid") || crypto.randomUUID();
store.set("wiki-vid", vid);

// visiting /talk?admin=<TALK_ADMIN_KEY> once shows delete links on every comment in this browser
const adminParam = new URLSearchParams(location.search).get("admin");
if (adminParam !== null) {
  store.set("wiki-admin", adminParam);
  history.replaceState(null, "", location.pathname + location.hash);
}
const adminKey = store.get("wiki-admin");

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

// { comments: [newest first] }, or null if the API isn't there
const loadTalk = () =>
  fetch(`/api/talk?v=${encodeURIComponent(vid)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);

async function talkPost(body) {
  const r = await fetch("/api/talk", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ v: vid, ...body }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "something went wrong");
  return j;
}
