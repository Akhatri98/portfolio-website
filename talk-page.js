// /talk: every comment as its own infobox, newest top-left to oldest bottom-right, after the "Add a comment" box.
// Each one has a thread of replies that opens inside the card.
const wall = document.getElementById("collage");
const GAP = 16;
const re = new URLSearchParams(location.search).get("re") || ""; // card being replied to, from the main page
let comments = []; // newest first; replies carry the id of their thread's first comment in `parent`
const open = new Set(); // threads that are expanded

const nameFields = `<div class="names">
  <input name="first" placeholder="First name" maxlength="40" value="${esc(store.get("wiki-first"))}">
  <input name="last" placeholder="Last name" maxlength="40" value="${esc(store.get("wiki-last"))}"></div>
  <input name="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">`;
const delBtn = (c) => (c.mine || adminKey ? `<button class="talk-del" data-id="${esc(c.id)}">delete</button>` : "");
const nameOf = (c) => esc(`${c.first} ${c.last}`.trim() || "Anon (o _ o)");

// a picked card color is lightened until black text on it passes WCAG AA (4.5:1), same rule as the server
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function readableColor(hex) {
  let [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  while ((luminance(hex) + 0.05) / 0.05 < 4.5) {
    [r, g, b] = [r, g, b].map((c) => Math.round(c + (255 - c) * 0.1)); // 10% toward white
    hex = `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
  }
  return hex;
}
function paintColor(box, color) {
  box.classList.toggle("colored", !!color);
  color ? box.style.setProperty("--card", color) : box.style.removeProperty("--card");
}

function formBox() {
  const titles = ENTRIES.map((e) => e.title).sort((a, b) => a.localeCompare(b));
  const options = ["", ...titles].map((t) =>
    `<option value="${esc(t)}"${t === re ? " selected" : ""}>${t ? esc(t) : "Nothing in particular"}</option>`).join("");
  const box = document.createElement("aside");
  box.className = "infobox";
  box.innerHTML = `<h2 class="title">Add a comment</h2>
    <form class="talk-form">
      ${nameFields}
      <label>In response to <select name="re">${options}</select></label>
      <div class="color-row">Card color <input type="color" class="color-pick" value="#fff3b0">
        <span class="color-note">random</span> <button type="button" class="color-reset" hidden>use random</button></div>
      <textarea name="text" placeholder="Say something" required maxlength="500" rows="3"></textarea>
      <button>Post</button> <span class="talk-msg"></span>
    </form>`;

  // picking a color previews it on this box; until then the server picks a random one
  const f = box.querySelector("form"), pick = f.querySelector(".color-pick");
  const setColor = (color) => {
    f.dataset.color = color;
    paintColor(box, color);
    f.querySelector(".color-note").hidden = !!color;
    f.querySelector(".color-reset").hidden = !color;
  };
  pick.addEventListener("input", () => setColor(readableColor(pick.value)));
  pick.addEventListener("change", () => { pick.value = f.dataset.color; }); // show the lightened version
  f.querySelector(".color-reset").addEventListener("click", () => setColor(""));
  box.resetColor = () => setColor("");
  return box;
}

function commentBox(c) {
  const replies = comments.filter((r) => r.parent === c.id).sort((a, b) => a.t - b.t); // oldest first, like a conversation
  const box = document.createElement("aside");
  box.className = "infobox";
  box.dataset.id = c.id;
  paintColor(box, c.color);
  let rows = `<tr><th>Posted</th><td>${fmtDate(c.t)}</td></tr>`;
  if (c.re) rows += `<tr><th>In response to</th><td>${esc(c.re)}</td></tr>`;
  if (delBtn(c)) rows += `<tr><th></th><td>${delBtn(c)}</td></tr>`;
  let html = `<h2 class="title">${nameOf(c)}</h2>
    <p class="comment">${esc(c.text)}</p><table>${rows}</table>
    <div class="talk"><div class="talk-bar"><button class="thread-toggle" aria-expanded="${open.has(c.id)}">${
      replies.length ? `Replies (${replies.length})` : "Reply"}</button></div>`;
  if (open.has(c.id)) {
    html += `<div class="thread">`;
    for (const r of replies) {
      html += `<p><b>${nameOf(r)}</b> <span class="when">${fmtDate(r.t)}</span> ${delBtn(r)}<br>${esc(r.text)}</p>`;
    }
    html += `<form class="talk-form" data-parent="${esc(c.id)}">${nameFields}
      <textarea name="text" placeholder="Reply" required maxlength="500" rows="2"></textarea>
      <button>Reply</button> <span class="talk-msg"></span></form></div>`;
  }
  box.innerHTML = html + "</div>";
  return box;
}

// in order, each box into the shortest column (leftmost on ties)
function layout() {
  const C = wall.clientWidth;
  const cols = C < 560 ? 1 : C < 900 ? 2 : C < 1200 ? 3 : 4;
  const w = (C - GAP * (cols - 1)) / cols;
  const heights = Array(cols).fill(0);
  for (const box of wall.children) {
    box.style.width = `${w}px`;
    const i = heights.indexOf(Math.min(...heights));
    box.style.left = `${i * (w + GAP)}px`;
    box.style.top = `${heights[i]}px`;
    heights[i] += box.offsetHeight + GAP;
  }
  wall.style.height = `${Math.max(0, Math.max(...heights) - GAP)}px`;
}

const form = formBox(); // built once, so a half-typed comment survives redraws
function render() {
  wall.replaceChildren(form, ...comments.filter((c) => !c.parent).map(commentBox));
  layout();
  wall.classList.add("ready");
}

// redraw just one thread's card, so half-typed replies elsewhere are kept
function renderThread(id) {
  const box = wall.querySelector(`.infobox[data-id="${CSS.escape(id)}"]`);
  const c = comments.find((x) => x.id === id);
  if (box && c) {
    const fresh = commentBox(c);
    fresh.style.cssText = box.style.cssText; // stay put while the layout catches up
    box.replaceWith(fresh);
  }
  layout();
}

wall.addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const el = ev.target;
  const parent = el.dataset.parent || "";
  const f = Object.fromEntries(new FormData(el));
  const msg = el.querySelector(".talk-msg");
  const btn = el.querySelector("button");
  btn.disabled = true;
  msg.textContent = "";
  try {
    const c = await talkPost({ action: "comment", parent, color: el.dataset.color || "", ...f });
    store.set("wiki-first", f.first.trim());
    store.set("wiki-last", f.last.trim());
    if (!f.website) comments.unshift(c);
    el.elements.text.value = "";
    if (!parent) form.resetColor();
    parent ? renderThread(parent) : render();
  } catch (e) {
    msg.textContent = e.message;
  }
  btn.disabled = false;
});

wall.addEventListener("click", async (ev) => {
  const toggle = ev.target.closest(".thread-toggle");
  if (toggle) {
    const id = toggle.closest(".infobox").dataset.id;
    open.has(id) ? open.delete(id) : open.add(id);
    return renderThread(id);
  }
  const btn = ev.target.closest(".talk-del");
  if (!btn || !confirm("Delete this comment?")) return;
  const id = btn.dataset.id;
  const c = comments.find((x) => x.id === id);
  try {
    await talkPost({ action: "delete", id, admin: adminKey });
    comments = comments.filter((x) => x.id !== id && x.parent !== id); // its replies go with it
    c && c.parent ? renderThread(c.parent) : render();
  } catch (e) { alert(e.message); }
});

let t;
window.addEventListener("resize", () => {
  clearTimeout(t);
  t = setTimeout(layout, 100);
});

render(); // the form shows right away; comments fill in when they arrive
loadTalk().then((d) => {
  if (d) comments = d.comments;
  render();
  if (re) form.querySelector("textarea").focus({ preventScroll: true });
});

// light/dark toggle (remembered per browser; falls back to the OS setting)
const themeBtn = document.getElementById("theme");
const isDark = () =>
  document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === "dark"
    : matchMedia("(prefers-color-scheme: dark)").matches;
const setTheme = (mode) => {
  document.documentElement.dataset.theme = mode;
  themeBtn.textContent = mode === "dark" ? "Light" : "Dark";
};
try {
  const saved = localStorage.getItem("wiki-theme");
  if (saved) setTheme(saved);
} catch {}
themeBtn.textContent = isDark() ? "Light" : "Dark";
themeBtn.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  setTheme(next);
  try { localStorage.setItem("wiki-theme", next); } catch {}
});
