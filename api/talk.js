// The comments on /talk, stored in Upstash Redis.
//   comments    newest first, as JSON { id, first, last, text, re, parent, color, t, v }
//               (re: the main-page card it's about; parent: the comment it replies to in a thread;
//                v: the poster's id, never sent out)
//   rl:<ip>     hourly spam counter, keyed by a hash of the IP
const crypto = require("crypto");
const { RegExpMatcher, englishDataset, englishRecommendedTransformers } = require("obscenity");

const URL = process.env.KV_REST_API_URL;
const TOKEN = process.env.KV_REST_API_TOKEN;
const LIMIT = 5; // comments per IP per hour
const KEEP = 500; // comments kept

async function redis(cmds) {
  const r = await fetch(`${URL}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify(cmds),
  });
  if (!r.ok) throw new Error(`redis ${r.status}`);
  return (await r.json()).map((x) => x.result);
}

const clean = (s, max) => String(s || "").replace(/\s+/g, " ").trim().slice(0, max);
const hash = (s) => crypto.createHash("sha256").update(String(s)).digest();

// what the page sees of a comment: not who posted it, only whether it was you
const pub = ({ v: owner, ...c }, v) => ({ ...c, mine: !!v && owner === v });

// TALK_ADMIN_KEY may delete any comment
function isAdmin(key) {
  const real = process.env.TALK_ADMIN_KEY;
  return !!real && !!key && crypto.timingSafeEqual(hash(key), hash(real));
}

// swearing and slurs, from the obscenity word list; also tried with spaced-out letters joined up
const matcher = new RegExpMatcher({ ...englishDataset.build(), ...englishRecommendedTransformers });
const blocked = (text) => matcher.hasMatch(text) || matcher.hasMatch(text.replace(/(?<=\b\w)[\s.\-_*]+(?=\w\b)/g, ""));

// card colors must keep black text readable: WCAG AA contrast, 4.5:1
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const readable = (hex) => /^#[0-9a-f]{6}$/i.test(hex) && (luminance(hex) + 0.05) / 0.05 >= 4.5;
function randomColor() {
  const h = Math.random() * 360, s = 0.45 + Math.random() * 0.3, l = 0.72 + Math.random() * 0.14;
  const f = (n) => {
    const k = (n + h / 30) % 12;
    const c = l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255).toString(16).padStart(2, "0");
  };
  const hex = `#${f(0)}${f(8)}${f(4)}`;
  return readable(hex) ? hex : randomColor();
}

async function overLimit(req) {
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  const key = `rl:${hash(`talk:${ip}`).toString("hex").slice(0, 16)}`;
  const [n] = await redis([["INCR", key], ["EXPIRE", key, 3600, "NX"]]);
  return n > LIMIT;
}

module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!URL || !TOKEN) return res.status(503).json({ error: "not configured" });

  try {
    if (req.method === "GET") {
      const v = clean(req.query.v, 64);
      const [comments] = await redis([["LRANGE", "comments", 0, -1]]);
      return res.json({ comments: comments.map((s) => pub(JSON.parse(s), v)) });
    }

    if (req.method !== "POST") return res.status(405).end();
    const b = req.body || {};
    const v = clean(b.v, 64);

    if (b.action === "comment") {
      if (b.website) return res.json({ ok: true }); // hidden field only bots fill in
      const c = {
        id: crypto.randomUUID(), v, t: Date.now(),
        first: clean(b.first, 40), last: clean(b.last, 40), text: clean(b.text, 500),
        re: b.parent ? "" : clean(b.re, 100), parent: clean(b.parent, 64),
      };
      if (!c.text) return res.status(400).json({ error: "write something first" });
      if (b.color && !readable(b.color)) return res.status(400).json({ error: "pick a lighter color" });
      if (!c.parent) c.color = b.color || randomColor(); // replies live inside their thread's card
      if (c.parent) {
        const [list] = await redis([["LRANGE", "comments", 0, -1]]);
        if (!list.some((s) => JSON.parse(s).id === c.parent)) return res.status(400).json({ error: "that comment is gone" });
      }
      if (blocked(`${c.first} ${c.last} ${c.text}`)) return res.status(400).json({ error: "that can't be posted here" });
      if (await overLimit(req)) return res.status(429).json({ error: "too many comments, try later" });
      await redis([["LPUSH", "comments", JSON.stringify(c)], ["LTRIM", "comments", 0, KEEP - 1]]);
      return res.json(pub(c, v));
    }

    if (b.action === "delete") {
      const [list] = await redis([["LRANGE", "comments", 0, -1]]);
      const raw = list.find((s) => JSON.parse(s).id === b.id);
      if (!raw) return res.json({ ok: true });
      if (!isAdmin(b.admin) && !(v && JSON.parse(raw).v === v)) return res.status(403).json({ error: "not your comment" });
      const replies = list.filter((s) => JSON.parse(s).parent === b.id); // a thread goes with its first comment
      await redis([raw, ...replies].map((s) => ["LREM", "comments", 1, s]));
      return res.json({ ok: true });
    }

    return res.status(400).json({ error: "unknown action" });
  } catch {
    return res.status(500).json({ error: "server error" });
  }
};
