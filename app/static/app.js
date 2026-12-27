const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const page = $("#page"), desktop = window.cagescoreWindow;      // desktop: only there inside the installed app
let leave = () => {};          // clean-up for the current screen
if (desktop) document.body.classList.add("desktop");

const ICON = {
  plus: "M12 5v14M5 12h14", home: "M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10", people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7M18 14.5a7 7 0 0 1 4 6.5",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", play: "M7 4l13 8-13 8z", pause: "M8 5v14M16 5v14", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19",
  moon: "M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10", shirt: "M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3a4 4 0 0 1-8 0z", film: "M4 5h16v14H4zM8 5v14M16 5v14M4 12h16", back: "M15 5l-7 7 7 7", dots: "M5 12h.01M12 12h.01M19 12h.01",
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

// Each screen you open gets a number. A reply that was meant for a screen you've already left is dropped, so it can't draw over the new one
let turn = 0;
async function api(path, method = "GET", body, always) {
  const at = turn;
  const r = await fetch("/api/" + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (at !== turn && !always) return new Promise(() => {});
  if (!r.ok) throw Object.assign(new Error(typeof d.detail === "string" ? d.detail : "Something went wrong. Try that again."), { odd: d.odd });
  return d;
}
function toast(t) {      // shown again each time, so it lands on top of any box that is open
  const e = $("#toast"); try { e.hidePopover(); e.showPopover(); } catch {} e.textContent = t; requestAnimationFrame(() => e.classList.add("show")); clearTimeout(toast.t);
  toast.t = setTimeout(() => { e.classList.remove("show"); toast.t = setTimeout(() => { try { e.hidePopover(); } catch {} }, 250); }, 4000);
}
// Swaps in new HTML only if it changed, and never while the mouse is down on it, which would lose the click
let pressed = false; addEventListener("pointerdown", () => pressed = true, true); for (const k of ["pointerup", "pointercancel", "blur"]) addEventListener(k, () => setTimeout(() => pressed = false), true);
async function put(el, html, still = () => true) {
  while (pressed) await new Promise(r => setTimeout(r, 60));
  if (!still()) return false; if (el.was === html && el.firstChild) return false;
  const f = el.contains(document.activeElement) && document.activeElement.getAttribute("href"); el.innerHTML = html; el.was = html;
  if (f) $$("a", el).find(a => a.getAttribute("href") === f)?.focus({ preventScroll: true }); return true;
}
async function squad(path = "", method, body) {      // every reply is the whole squad, so photos stay up to date
  const d = await api("squad" + path, method, body);
  for (const k in PHOTO) delete PHOTO[k];
  for (const p of d.players) if (p.photo) PHOTO[p.name.toLowerCase()] = `/api/squad/${p.id}/photo?v=${p.photo}`;
  return d.players;
}
const tryTo = f => async (...a) => { try { return await f(...a); } catch (e) { toast(e.message); } };
function ask(title, text, yes, danger) {
  const d = $("#ask");
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(text)}</p><div class="row"><button data-n>Cancel</button><button class="${danger ? "danger" : "main"}" data-y>${esc(yes)}</button></div>`;
  return new Promise(ok => { d.returnValue = ""; $("[data-n]", d).onclick = () => d.close(""); $("[data-y]", d).onclick = () => d.close("y"); d.onclose = () => ok(d.returnValue === "y"); d.showModal(); });
}
const BUSY = ["converting", "analysing"];
{ const d = $("#ask"); let out = false; const past = e => { const b = d.getBoundingClientRect(); return e.target === d && (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom); };
  d.addEventListener("pointerdown", e => out = past(e)); d.addEventListener("click", e => { if (out && past(e)) d.close(""); }); }      // clicking outside a box closes it

// The video being copied in. It carries on while you look at other pages
let copying = null, known = [];
function copyIn(id, name, file) {
  const x = new XMLHttpRequest(), c = copying = { id, name, x, part: 0 };
  const show = () => { $$(`[data-copy="${id}"]`).forEach(e => e.textContent = Math.floor(c.part * 100) + "%"); if ($("#copybar")) $("#copybar").style.width = c.part * 100 + "%"; };
  const over = why => { copying = null; if (why) toast(why); if (hereNow() === id) route(); else rail(hereNow()); };
  x.upload.onprogress = p => { c.part = p.loaded / p.total; show(); };
  x.onload = () => { if (x.status < 300) return over(hereNow() === id ? "" : `${name} is in. It's getting the video ready.`); let why = ""; try { why = JSON.parse(x.responseText).detail; } catch {} over(typeof why === "string" && why || "The video couldn't be saved. Check you have enough disk space."); };
  x.onerror = () => over("The copy stopped. Try again."); x.onabort = () => over("");
  x.open("PUT", `/api/matches/${id}/video`); x.send(file);
}

// Right-click a match, or press its dots, to open, rename or delete it
const hereNow = () => +(location.hash.match(/^#\/(?:m|teams|new)\/(\d+)/)?.[1] || 0);
async function renameMatch(m) {
  const d = $("#ask");
  d.innerHTML = `<h2>Rename this match</h2><form method="dialog"><label>Name<input name="name" maxlength="80" required value="${esc(m.name)}"></label><div class="row"><button type="button" data-n>Cancel</button><button class="main">Save</button></div></form>`;
  const name = await new Promise(ok => { d.returnValue = ""; $("[data-n]", d).onclick = () => d.close(""); $("form", d).onsubmit = e => { e.preventDefault(); d.close($("input", d).value.trim()); }; d.onclose = () => ok(d.returnValue); d.showModal(); $("input", d).select(); });
  if (!name || name === m.name) return;
  await api("matches/" + m.id, "PATCH", { name }, true);
  const h = location.hash; if (h.length < 3 || hereNow() === m.id && !h.endsWith("/setup")) route(); else { rail(hereNow()); if (hereNow() === m.id && $("#nav .where")) $("#nav .where").textContent = name; }
}
async function stopMatch(m) {
  if (!await ask(`Stop ${m.name}?`, copying?.id === m.id ? "The video hasn't finished copying in, so you'd have to add it again." : m.status === "converting" ? "You'd have to add its video again." : "It has to start the tracking again from the beginning. The video and names stay.", "Stop", true)) return;
  if (copying?.id === m.id) return copying.x.abort();
  toast("Stopping"); const { stopped } = await api(`matches/${m.id}/stop`, "POST", undefined, true); toast(stopped ? "Stopped" : "It's still stopping. Give it a few seconds.");
  if (hereNow() === m.id || location.hash.length < 3) route(); else rail(hereNow());
}
async function deleteMatch(m) {
  if (!await ask(`Delete ${m.name}?`, m.status === "planned" ? "Its date and teams are removed from CageScore." : BUSY.includes(m.status) ? "It's still being worked on. This stops it, then removes its teams, video and ratings from CageScore. Your original video file isn't touched." : "Its teams, video and ratings are removed from CageScore. Your original video file isn't touched.", "Delete", true)) return;
  if (copying?.id === m.id) copying.x.abort();
  if (hereNow() === m.id) { location.hash = "#/"; await new Promise(r => setTimeout(r, 60)); }      // lets go of the video first
  toast(`Deleting ${m.name}`); await api("matches/" + m.id, "DELETE", undefined, true); toast(`${m.name} deleted`);
  if (location.hash.length < 3) route(); else rail(hereNow());
}
let shut = () => {};
const matchMenu = (id, x, y, from) => {
  shut(); const m = known.find(q => q.id === id); if (!m) return rail(hereNow());
  const busy = BUSY.includes(m.status) || copying?.id === id, box = document.createElement("div"); box.className = "menu"; box.setAttribute("role", "menu"); box.setAttribute("aria-label", m.name);
  box.innerHTML = `<button role="menuitem" data-k="open">Open</button><button role="menuitem" data-k="name">Rename</button>${busy ? `<button role="menuitem" data-k="stop">Stop</button>` : ""}<button role="menuitem" data-k="gone" class="bad">Delete</button>`;
  document.body.append(box); box.style.left = Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8)) + "px"; box.style.top = Math.max(8, Math.min(y, innerHeight - box.offsetHeight - 8)) + "px";
  const out = e => { if (!box.contains(e.target)) shut(); }, all = $$("button", box);
  shut = () => { box.remove(); removeEventListener("pointerdown", out, true); removeEventListener("scroll", shut, true); removeEventListener("blur", shut); removeEventListener("hashchange", shut); shut = () => {}; };
  addEventListener("pointerdown", out, true); addEventListener("scroll", shut, true); addEventListener("blur", shut); addEventListener("hashchange", shut);
  box.onkeydown = e => { const i = all.indexOf(document.activeElement), to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: -1 }[e.key]; if (to != null) { e.preventDefault(); all.at(to % all.length).focus(); } if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); shut(); from?.focus(); } };
  box.onclick = tryTo(async e => { const k = e.target.closest("button")?.dataset.k; if (!k) return; shut(); if (k === "open") location.hash = matchLink(m); else await { name: renameMatch, stop: stopMatch, gone: deleteMatch }[k](m); });
  all[0].focus({ preventScroll: true });
};
addEventListener("contextmenu", e => { const a = e.target.closest?.("[data-match]"); if (!a) return; e.preventDefault(); const b = a.getBoundingClientRect(), keys = !e.clientX && !e.clientY; matchMenu(+a.dataset.match, keys ? b.left + 20 : e.clientX, keys ? b.bottom : e.clientY, a); });
addEventListener("click", e => { const b = e.target.closest?.("[data-more]"); if (!b) return; e.preventDefault(); e.stopPropagation(); const r = b.getBoundingClientRect(); matchMenu(+b.dataset.more, r.left, r.bottom + 4, b); }, true);

// ---------- the clock ----------
const two = n => String(n).padStart(2, "0"), local = d => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`;
const koText = k => `${niceDate(k.slice(0, 10))}, ${k.slice(11, 16)}`;
function until(k) {
  const m = Math.round((new Date(k) - Date.now()) / 6e4), days = Math.round((new Date(k.slice(0, 10) + "T00:00") - new Date(local(new Date()).slice(0, 10) + "T00:00")) / 864e5), n = (v, t) => `${v} ${t}${v === 1 ? "" : "s"}`, span = v => v < 60 ? n(v, "minute") : `${n(Math.floor(v / 60), "hour")}${v % 60 ? " " + n(v % 60, "minute") : ""}`;
  return m > 0 ? days > 1 ? `Kick-off in ${days} days` : days === 1 && m > 720 ? "Kick-off tomorrow" : `Kick-off in ${span(m)}` : m > -75 ? "Being played now" : "Played. Add the video when you're ready";
}
const tickClock = () => { const d = new Date(); $("#now").textContent = `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })} ${two(d.getHours())}:${two(d.getMinutes())}`; $$("[data-until]").forEach(e => e.textContent = until(e.dataset.until)); };
setInterval(tickClock, 1000); tickClock();
// the game you'd most likely mean: the last one that has started, unless that was over 12 hours ago
const nextGame = games => { const g = games.filter(m => m.status === "planned" && m.kickoff).sort((a, b) => a.kickoff < b.kickoff ? -1 : 1), started = g.filter(m => new Date(m.kickoff) < Date.now()); return started.reverse().find(m => Date.now() - new Date(m.kickoff) < 432e5) || g.find(m => new Date(m.kickoff) >= Date.now()) || started[0]; };

// ---------- frame ----------
function nav(m, on, title) {
  $("#nav").innerHTML = m ? `<span class="where">${esc(m.name)}</span><div class="links">` + [["page", "Match"], ["review", "Review"], ["setup", "Setup"]]
    .filter(([k]) => m.status === "ready" ? k === "page" || m.has_video !== false : k === "setup").map(([k, t]) => `<a href="#/m/${m.id}/${k}" class="${k === on ? "on" : ""}">${t}</a>`).join("") + "</div>" : `<span class="where">${title || ""}</span>`;
  rail(m?.id);
}
async function rail(current) {
  const at = location.hash.slice(2).split("/")[0], link = (h, i, t, on) => `<a href="${h}" class="${on ? "on" : ""}">${icon(i)}<span>${t}</span></a>`;
  const top = link("#/", "home", "Matches", !at) + link("#/players", "people", "Players", at === "players" || at === "p") + link("#/teams", "shirt", "Teams", at === "teams") + link("#/new", "film", "Add a video", at === "new");
  const mine = rail.n = (rail.n || 0) + 1; if (!$("#rail").children.length) $("#rail").innerHTML = top;
  const got = await api("matches", "GET", undefined, true).catch(() => null); if (mine !== rail.n) return;      // a newer one is on its way
  const matches = known = got ? got.matches : known;
  await put($("#rail"), top + (matches.length ? `<div class="head">Recent</div>` + matches.slice(0, 7).map(m => `<a class="mini ${m.id === current ? "on" : ""}" href="${matchLink(m)}" data-match="${m.id}"><span class="grow">${esc(m.name)}</span>${m.best ? `<b>${m.score.bibs}:${m.score.others}</b>` : copying?.id === m.id ? `<b data-copy="${m.id}">${Math.floor(copying.part * 100)}%</b>` : m.status === "planned" ? `<b>${m.kickoff.slice(11, 16)}</b>` : BUSY.includes(m.status) ? `<b>${Math.round(m.progress * 100)}%</b>` : ""}<button class="dots" data-more="${m.id}" aria-label="More for ${esc(m.name)}">${icon("dots")}</button></a>`).join("") : ""), () => mine === rail.n);
}
const matchLink = m => copying?.id === m.id ? `#/m/${m.id}/setup` : m.status === "planned" ? `#/teams/${m.id}` : `#/m/${m.id}/${m.status === "ready" ? "page" : "setup"}`;
function theme(t) { document.documentElement.dataset.theme = t; try { localStorage.theme = t; } catch {} $("#theme").innerHTML = icon(t === "dark" ? "sun" : "moon"); desktop?.theme(t); }
$("#theme").onclick = () => theme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
$("#railadd").innerHTML = icon("plus") + "<span>Set up a game</span>";

// updates: the desktop window finds them, this shows them
function updates() {
  api("version", "GET", undefined, true).then(v => $("#ver").innerHTML = `Version ${v.version}${desktop ? ` <button class="plain small" id="check" style="min-height:0;padding:0 .3rem">Check for updates</button>` : ""}`).then(() => { if ($("#check")) $("#check").onclick = () => desktop.check(true); });
  desktop?.onZoom?.(n => toast(`Size ${n}%`));
  desktop?.onUpdate(u => {
    const box = $("#update");
    if (u.state === "downloading") box.innerHTML = `<b>Getting version ${esc(u.version)}</b><div class="pbar"><i style="width:${u.percent || 0}%"></i></div>`;
    else if (u.state === "ready") { box.innerHTML = `<b>Version ${esc(u.version)} is ready</b><button class="main wide">Restart to update</button>`; $("button", box).onclick = tryTo(async () => { const { busy } = await api("busy", "GET", undefined, true); if (!busy || await ask("A match is still being worked on", "Updating restarts CageScore, so that match has to start again. You can also leave it, and the update installs by itself when you close the app.", "Update anyway", true)) desktop.install(); }); }
    else { box.innerHTML = ""; if (u.asked) toast(u.state === "none" ? "You're on the latest version." : u.state === "off" ? "Updates aren't switched on yet." : "Couldn't check for updates. Try again when you're online."); }
  });
}

// ---------- matches ----------
async function home() {
  nav(null, null, "Matches");
  let timer; leave = () => clearTimeout(timer);
  const draw = tryTo(async () => {
    const d = await api("matches");
    if (location.hash.length > 2) return;
    const last = d.matches.find(m => m.best), busy = d.matches.some(m => BUSY.includes(m.status)), next = nextGame(d.matches), rest = d.matches.filter(m => m !== next && m !== last); known = d.matches;
    const load = tryTo(async e => { e.currentTarget.disabled = true; await api("demo", "POST"); toast("Loading the demo match"); rail(); draw(); });
    const people = next ? await squad() : [], n = next ? Object.keys(next.slots).length : 0, over = next && Date.now() - new Date(next.kickoff) > 45e5;
    const plan = next ? `<section class="next" data-match="${next.id}"><div><h1>${esc(next.name)}</h1><p class="soft">${koText(next.kickoff)}${next.place ? `<br>${esc(next.place)}` : ""}</p><strong data-until="${next.kickoff}">${until(next.kickoff)}</strong><div class="row"><a class="btn ${over ? "main" : ""}" href="#/new/${next.id}">Add the video</a><a class="btn ${over || n ? "" : "main"}" href="#/teams/${next.id}">${n ? "Change teams or time" : "Pick the teams"}</a></div></div>${smallPitch(next, people)}</section>`
      : `<section class="next none"><div><h1>When's the next game?</h1><p class="soft">Set the date, kick-off, place and teams now. After you've played, add the video and CageScore already knows who's in it.</p><div class="row"><a class="btn main" href="#/teams/new">Set up a game</a><a class="btn" href="#/new">Add a match you've already played</a></div></div>${smallPitch({ slots: {}, shapes: { b: "3-2-1", n: "3-2-1" } }, [])}</section>`;
    const row = m => `<a class="fixture" href="${matchLink(m)}" data-match="${m.id}"><span class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.best ? `${esc(m.name)}<br>` : ""}<span class="soft">${niceDate(m.played)}</span></span>${m.best ? `<b class="l">Bibs</b><span class="score">${m.score.bibs} : ${m.score.others}</span><b>Non-bibs</b><span class="row more" style="flex-wrap:nowrap"><span class="grow small soft" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.best.name)}</span>${rate(m.best.rating)}</span>`
        : `<b style="grid-column:span 2">${esc(m.name)}</b><span class="small soft" style="grid-column:span 2">${m.status === "planned" ? `<span data-until="${m.kickoff}">${until(m.kickoff)}</span>` : BUSY.includes(m.status) ? `${esc(m.message)}<span class="pbar" style="display:block;margin-top:.35rem"><i style="width:${m.progress * 100}%"></i></span>` : m.status === "ready" ? "Nothing counted yet" : m.status === "failed" ? esc(m.message) : m.status === "new" ? "Needs its video" : "Needs setting up"}</span>`}
        <button class="icon" data-del="${m.id}" aria-label="Delete ${esc(m.name)}">${icon("trash")}</button></a>`;
    const fresh = await put(page, `<div class="home"><div>${plan}${last ? `<a class="hero mesh" href="${matchLink(last)}" data-match="${last.id}"><div class="row between"><b>${esc(last.name)}</b><span class="soft small">${niceDate(last.played)}</span></div>
        <div class="vs"><div class="side"><span>Bibs</span>${kit(true)}</div><div class="score">${last.score.bibs}<span class="soft" style="font-weight:400"> : </span>${last.score.others}</div><div class="side">${kit(false)}<span>Non-bibs</span></div></div>
        <div class="stars">${last.top.slice(0, 4).map(p => `<span>${face(p)}${esc(p.name)} ${rate(p.rating)}</span>`).join("")}</div></a>` : ""}
      ${rest.length ? `<div class="fixtures">${rest.map(row).join("")}</div>` : ""}
      <button class="plain small" id="demo" style="margin-top:.7rem">Load the demo match</button></div>
      <section class="panel"><div class="row between"><h2>Top rated</h2>${d.season.length ? `<a href="#/players" class="small soft">Everyone</a>` : ""}</div>${d.season.length ? `<div style="margin-top:.7rem">${d.season.slice(0, 8).map((p, i) => `<a class="leader" href="#/p/${encodeURIComponent(p.name.toLowerCase())}"><span class="soft">${i + 1}</span>${face({ name: p.name })}<span><b style="font-weight:600">${esc(p.name)}</b><br><span class="soft small">${p.games} ${p.games === 1 ? "game" : "games"}, ${p.goals} ${p.goals === 1 ? "goal" : "goals"}</span></span>${rate(p.rating)}</a>`).join("")}</div>` : `<p class="soft small" style="margin-top:.5rem">Fills up after your first match. The demo doesn't count.</p>`}</section></div>`, () => location.hash.length < 3);
    clearTimeout(timer); if (busy && location.hash.length < 3) timer = setTimeout(() => { rail(); draw(); }, 1500);
    if (!fresh) return;
    $("#demo").onclick = load;
    $$("[data-del]").forEach(b => b.onclick = tryTo(async e => { e.preventDefault(); e.stopPropagation(); const m = known.find(q => q.id === +b.dataset.del); if (m) await deleteMatch(m); }));
  });
  await draw();
}

// ---------- players ----------
const trend = p => `<div class="trend">${p.history.slice().reverse().slice(-14).map(g => `<a href="#/m/${g.match}/page" title="${esc(g.name)}"><b style="color:var(--ink)">${g.rating.toFixed(1)}</b><i style="height:${Math.max(4, (g.rating - 3) / 7 * 100)}%;background:${rateColour(g.rating)}"></i>${niceDate(g.played).replace(/^\w+,? /, "")}</a>`).join("")}</div>`;
const POS = [["ATT", "Attackers"], ["MID", "Midfielders"], ["DEF", "Defenders"], [null, "No position yet"]];
const metal = n => n >= 80 ? "gold" : n >= 70 ? "silver" : "bronze";
function playerCard(p) {
  const c = p.card, pic = PHOTO[p.name.toLowerCase()];
  return `<a class="pcard ${metal(c.overall)}" href="#/p/${encodeURIComponent(p.name.toLowerCase())}"><span class="ov"><b>${c.overall}</b>${p.position || ""}</span>${c.form ? `<em class="${c.form === "On fire" ? "hot" : "cold"}">${c.form}</em>` : ""}
    <span class="shot">${pic ? `<img src="${pic}" alt="">` : initials(p.name)}</span><strong>${esc(p.name)}</strong>
    <span class="gm">${p.games ? `${p.games} ${p.games === 1 ? "game" : "games"}` : "No games yet"}</span></a>`;
}
async function players() {
  nav(null, null, "Players");
  let list = await squad();
  const draw = () => {
    page.innerHTML = `<div class="squad">${list.length ? "" : `<div class="empty" style="margin-bottom:1.5rem"><h1>Add your players</h1><p>Paste everyone in one go. Their cards fill up as you rate matches.</p></div>`}
      ${POS.map(([k, t]) => { const ps = list.filter(p => (p.position || null) === k); return ps.length ? `<section><h2>${t} <span class="soft">${ps.length}</span></h2><div class="pcards">${ps.map(playerCard).join("")}</div></section>` : ""; }).join("")}
      <details class="panel" ${list.length ? "" : "open"}><summary>Add players</summary><form class="stack"><label>One name a line. Put Attackers, Midfielders or Defenders on its own line above each group.<textarea rows="8" placeholder="Attackers&#10;Sam&#10;Alex&#10;&#10;Defenders&#10;Chris"></textarea></label><button class="main">Add to players</button></form></details></div>`;
    $("form", page).onsubmit = tryTo(async e => { e.preventDefault(); const count = () => list.filter(p => p.id).length, had = count(); list = await squad("", "POST", { text: $("textarea", page).value }); draw(); toast(count() > had ? `Added ${count() - had} ${count() - had === 1 ? "player" : "players"}.` : "They were already in, so positions were updated."); });
  };
  draw();
}
const square = file => new Promise((ok, no) => {      // cropped to a square, a bit above the middle so faces stay in
  const im = new Image(); im.onerror = () => no(new Error("That picture couldn't be opened. Try a JPG or PNG."));
  im.onload = () => { const n = Math.min(im.width, im.height), c = document.createElement("canvas"); c.width = c.height = 512; c.getContext("2d").drawImage(im, (im.width - n) / 2, (im.height - n) * .25, n, n, 0, 0, 512, 512); URL.revokeObjectURL(im.src); c.toBlob(ok, "image/jpeg", .9); };
  im.src = URL.createObjectURL(file);
});
async function player(n) {
  const everyone = await squad(), p = everyone.find(x => x.name.toLowerCase() === n), season = everyone.filter(x => x.games);
  nav(null, null, p ? p.name : "Player");
  if (!p) throw new Error("That player isn't here any more.");
  const edit = p.id ? `<details class="panel" ${player.open === p.id ? "open" : ""}><summary>Edit ${esc(p.name)}</summary><div class="two" style="margin-top:.8rem"><label>Name<input id="pname" value="${esc(p.name)}" maxlength="40"></label><label>Position<select id="ppos">${POS.map(([k, t]) => `<option value="${k || ""}" ${k === (p.position || null) ? "selected" : ""}>${k ? t.slice(0, -1) : t}</option>`).join("")}</select></label></div>
    <div style="margin-top:.9rem"><span class="soft small">Card rating</span><div class="row" style="margin-top:.3rem"><div class="seg"><button data-hand="0" class="${p.manual == null ? "on" : ""}" aria-pressed="${p.manual == null}">From matches</button><button data-hand="1" class="${p.manual == null ? "" : "on"}" aria-pressed="${p.manual != null}">Set by hand</button></div>${p.manual == null ? `<span class="soft small">Goes up and down with how they play.</span>` : `<input id="phand" type="number" min="1" max="99" value="${p.manual}" style="width:84px" aria-label="Rating for ${esc(p.name)}"><span class="soft small">Stays put until you change it. Matches would make it ${p.earned}.</span>`}</div></div>
    <div class="row" style="margin-top:.9rem"><label class="btn" style="color:var(--ink)">${p.photo ? "Change photo" : "Add a photo"}<input type="file" id="pphoto" accept="image/*" hidden></label>${p.photo ? `<button class="plain" id="nophoto">Remove photo</button>` : ""}<button class="plain bad" id="gone" style="margin-left:auto">Remove from players</button></div></details>` : `<section class="panel row between"><span class="soft">Not in your players list yet.</span><button id="join">Add ${esc(p.name)}</button></section>`;
  const editing = () => {
    const at = "/" + p.id, back = tryTo(async (...a) => { await squad(...a); await player(n); });
    if ($("#join")) $("#join").onclick = () => back("", "POST", { text: p.name });
    if (!p.id) return;
    $("#pname").onchange = tryTo(async e => { await squad(at, "PATCH", { name: e.target.value }); const now = (await squad()).find(x => x.id === p.id); location.replace("#/p/" + encodeURIComponent(now.name.toLowerCase())); if (now.name.toLowerCase() === n) await player(n); });
    $("#ppos").closest("details").ontoggle = e => player.open = e.target.open ? p.id : null;      // stays open while you change things
    $$("[data-hand]").forEach(b => b.onclick = () => back(at, "PATCH", { manual: b.dataset.hand === "1" ? p.manual ?? p.earned : null }));
    if ($("#phand")) $("#phand").onchange = e => back(at, "PATCH", { manual: Math.round(+e.target.value) || 0 });
    $("#ppos").onchange = e => back(at, "PATCH", { position: e.target.value });
    $("#pphoto").onchange = tryTo(async e => { const f = e.target.files[0]; if (!f) return; const r = await fetch(`/api/squad/${p.id}/photo`, { method: "PUT", body: await square(f) }); if (!r.ok) throw new Error("That picture couldn't be saved."); await player(n); });
    if ($("#nophoto")) $("#nophoto").onclick = () => back(at + "/photo", "DELETE");
    $("#gone").onclick = tryTo(async () => { if (await ask(`Remove ${p.name}?`, "Their photo and position go. Any games they've played stay.", "Remove", true)) { await squad(at, "DELETE"); location.hash = "#/players"; } });
  };
  if (!p.games) { page.innerHTML = `<div class="pp"><div class="solo">${playerCard(p)}</div>${edit}</div>`; editing(); return; }
  const add = k => p.history.reduce((t, g) => t + (g[k] || 0), 0);
  page.innerHTML = `<div class="pp"><section class="top">${playerCard(p)}<div><h1>${esc(p.name)}</h1><span class="soft">Average rating ${p.rating.toFixed(2)}</span></div><div class="facts">${[["Games", p.games], ["Goals", p.goals], ["Assists", p.assists], ["Player of the match", p.motm]].map(([t, v]) => `<div><b>${v}</b><span class="soft small">${t}</span></div>`).join("")}</div></section>
    ${edit}<section class="panel"><h2>Ratings</h2>${trend(p)}</section>
    ${season.length > 1 ? `<section class="panel"><div class="row between"><h2>Head to head</h2><label class="row small" style="width:auto">against<select id="rival" style="width:auto;min-width:9rem;margin:0">${season.filter(x => x !== p).map(x => `<option value="${esc(x.name.toLowerCase())}">${esc(x.name)}</option>`).join("")}</select></label></div><div id="h2h"></div></section>` : ""}
    <section class="panel"><h2>Every game</h2><table style="margin-top:.4rem"><thead><tr><th>Match</th><th>Rating</th><th>Goals</th><th>Assists</th><th>Shots</th><th>xG</th><th>Passes</th><th>Dribbles</th><th>Tackles</th><th>Saves</th></tr></thead><tbody>${p.history.map(g => `<tr class="go" data-m="${g.match}"><td><a href="#/m/${g.match}/page">${esc(g.name)}</a> <span class="soft small">${niceDate(g.played)}</span></td><td>${rate(g.rating)}</td>${["goal", "assist", "shots", "xg", "pass", "dribble", "tackle", "save"].map(k => `<td>${k === "xg" ? g.xg.toFixed(2) : g[k]}</td>`).join("")}</tr>`).join("")}<tr><td class="soft">Total</td><td></td>${["goal", "assist", "shots", "xg", "pass", "dribble", "tackle", "save"].map(k => `<td><b>${k === "xg" ? add(k).toFixed(2) : add(k)}</b></td>`).join("")}</tr></tbody></table></section></div>`; editing();
  $$("tr.go").forEach(t => t.onclick = () => location.hash = `#/m/${t.dataset.m}/page`);
  const rival = $("#rival"); if (!rival) return;
  const versus = () => {
    const q = season.find(x => x.name.toLowerCase() === rival.value), per = (x, k) => x.history.reduce((t, g) => t + (k === "won" ? g.tackle + g.interception : g[k] || 0), 0) / x.games;
    const bars = [["Average rating", p.rating, q.rating, 3], ["Goals a game", per(p, "goal"), per(q, "goal")], ["Assists a game", per(p, "assist"), per(q, "assist")], ["Shots a game", per(p, "shots"), per(q, "shots")], ["Dribbles a game", per(p, "dribble"), per(q, "dribble")], ["Balls won a game", per(p, "won"), per(q, "won")]];
    // games they were both in, on opposite sides
    const met = p.history.map(g => [g, q.history.find(h => h.match === g.match)]).filter(([g, h]) => h && h.bib !== g.bib), mine = g => g.bib ? g.score.bibs - g.score.others : g.score.others - g.score.bibs;
    const w = met.filter(([g]) => mine(g) > 0).length, l = met.filter(([g]) => mine(g) < 0).length;
    $("#h2h").innerHTML = `<p class="soft small" style="margin-top:.5rem">${met.length ? `Played against each other ${met.length === 1 ? "once" : met.length + " times"}. ${esc(p.name)} won ${w}, ${esc(q.name)} won ${l}${met.length - w - l ? `, ${met.length - w - l} drawn` : ""}.` : "Never been on opposite sides yet."}</p><div class="cmp small h2h">${bars.map(([t, a, b, from = 0]) => { const m = Math.max(a, b) - from || 1; return `<div><div class="t"><span>${a.toFixed(t[0] === "A" && from ? 2 : 1)}</span><span class="soft">${t}</span><span>${b.toFixed(t[0] === "A" && from ? 2 : 1)}</span></div><div class="b"><span><i style="width:${100 * Math.max(0, a - from) / m}%"></i></span><span><i style="width:${100 * Math.max(0, b - from) / m}%"></i></span></div></div>`; }).join("")}</div>`;
  };
  rival.onchange = versus; versus();
}

// ---------- teams ----------
// Slot 0 is in goal, then the rest go from the back to the front of the formation.
// Each spot is how far from their own goal line, and how far across, as shares of the pitch.
const LINES = ["DEF", "MID", "ATT"], DEEP = { GK: .055, DEF: .17, MID: .3, ATT: .42 };
const spotsOf = shape => [[DEEP.GK, .5, "GK"], ...shape.split("-").flatMap((n, l) => ACROSS[n].map(y => [DEEP[LINES[l]], y, LINES[l]]))];
const PREFER = { DEF: ["DEF", "GK", "MID", "ATT"], MID: ["MID", "ATT", "DEF", "GK"], ATT: ["ATT", "MID", "DEF", "GK"] };
const freeSlot = (line, side, shape, pos) => { const S = spotsOf(shape); for (const want of PREFER[pos] || ["MID", "DEF", "ATT", "GK"]) for (let i = 0; i < S.length; i++) if (S[i][2] === want && !line[side + i]) return side + i; return null; };
// Lines a side up in a formation: everyone in the role they're asked for first, then the gaps.
// If there are more players than places, the last ones go back to the list
function arrange(line, side, shape, role) {
  const S = spotsOf(shape), ps = Array.from({ length: 11 }, (_, i) => line[side + i]).filter(Boolean).slice(0, S.length), out = { ...line }; for (let i = 0; i < 11; i++) delete out[side + i];
  const left = ps.filter(id => { const i = S.findIndex(([, , p], i) => p === role(id) && !out[side + i]); if (i < 0) return true; out[side + i] = id; return false; });
  for (const id of left) out[freeSlot(out, side, shape, role(id))] = id;
  return out;
}
// both teams as dots on a pitch, for the matches page
function smallPitch(g, people) {
  const L = 44.4, W = L / 1.86;
  return `<div class="field small ${Math.max(sizeOf(g.shapes.b), sizeOf(g.shapes.n)) > 7 ? "busy" : ""}"><svg viewBox="0 0 ${L} ${W}" preserveAspectRatio="none" aria-hidden="true">${pitchLines(L, W, 3.7)}</svg>${["b", "n"].map(side => spotsOf(g.shapes[side]).map(([x, y], i) => { const p = people.find(q => q.id === g.slots[side + i]); return `<span class="dot ${side === "b" ? "bib" : "non"} ${p ? "" : "gap"}" style="left:${(side === "b" ? x : 1 - x) * 100}%;top:${(side === "b" ? y : 1 - y) * 100}%"><i>${p ? PHOTO[p.name.toLowerCase()] ? `<img src="${PHOTO[p.name.toLowerCase()]}" alt="">` : initials(p.name) : ""}</i>${p ? esc(p.name) : ""}</span>`; }).join("")).join("")}</div>`;
}
// what: a match's number, "new" for a game with no date yet, or nothing for whichever game is next
async function teams(what) {
  const { matches: all } = await api("matches"), games = all.filter(m => m.status === "planned").sort((a, b) => a.kickoff < b.kickoff ? -1 : 1);
  const game = what === "new" ? null : what ? all.find(m => m.id === +what) : nextGame(all), at = "lineup" + (game ? "?game=" + game.id : "");
  if (what && what !== "new" && !game) throw new Error("That game isn't here any more.");
  if (game?.status === "ready") { location.replace(`#/m/${game.id}/review`); return; }
  nav(null, null, game ? game.name : "New game"); rail(game?.id);
  let [list, { slots: line, shapes }] = await Promise.all([squad(), api(at)]), sel = null;
  const day = new Date(); if (day.getHours() >= 20) day.setDate(day.getDate() + 1);
  const lastPlanned = all.filter(m => m.kickoff).sort((a, b) => a.kickoff < b.kickoff ? 1 : -1)[0], ko = game?.kickoff || `${local(day).slice(0, 10)}T${lastPlanned?.kickoff.slice(11, 16) || "20:00"}`;
  const form = { date: ko.slice(0, 10), time: ko.slice(11, 16), place: game ? game.place || "" : all.find(m => m.place)?.place || "", name: game?.name || "" };
  const filmed = game && game.status !== "planned";
  list = list.filter(p => p.id); const who = id => list.find(p => p.id === id);
  if (!list.length) { page.innerHTML = `<div class="empty"><h1>Add your players first</h1><p>Once they're on the Players page you can drag them into teams here.</p><a class="btn main" href="#/players">Go to players</a></div>`; return; }
  const mini = (p, bib) => `<span class="tcard ${metal(p.card.overall)}"><i>${p.card.overall}</i>${bib ? kit(true) : ""}<span class="who">${PHOTO[p.name.toLowerCase()] ? `<img src="${PHOTO[p.name.toLowerCase()]}" alt="">` : initials(p.name)}</span><span class="nm">${esc(p.name)}</span></span>`;
  const save = tryTo(async (next, shape = {}) => { const old = [line, shapes]; line = next; shapes = { ...shapes, ...shape }; sel = null; draw(); try { await api(at, "PUT", { slots: line, shapes }); } catch (e) { [line, shapes] = old; draw(); throw e; } });
  const role = k => spotsOf(shapes[k[0]])[+k.slice(1)][2], posOf = id => who(id)?.position;
  // someone already in a team, dragged to another part of their own half: what formation would that make?
  function shift(id, side, deep) {
    const from = slotOf(id); if (from?.[0] !== side) return null;
    const was = role(from), to = deep < .11 ? "GK" : deep < .235 ? "DEF" : deep < .36 ? "MID" : "ATT"; if (was === to) return null;
    if (was === "GK" || to === "GK") return { keeper: true };
    const n = shapes[side].split("-").map(Number); n[LINES.indexOf(was)]--; n[LINES.indexOf(to)]++; const shape = n.join("-");
    return { shape, to, ok: FORMS[sizeOf(shape)].includes(shape) };
  }
  const slotOf = id => Object.keys(line).find(k => line[k] === id);
  // to: a slot, "b" or "n" for anywhere on that side, or "out"
  function move(id, to, deep) {
    const from = slotOf(id), next = { ...line }, s = to.length === 1 && deep != null && shift(id, to, deep);
    if (s?.keeper) to += deep < .11 ? 0 : spotsOf(shapes[to]).findIndex((_, i) => i && role(to + i) === (deep < .235 ? "DEF" : deep < .36 ? "MID" : "ATT"));      // the keeper swaps with someone
    else if (s?.ok) return save(arrange(line, to, s.shape, x => x === id ? s.to : role(slotOf(x))), { [to]: s.shape });
    else if (s) return toast(`${s.shape} isn't one of the formations.`);
    if (to === "out") { if (!from) return; delete next[from]; return save(next); }
    if (to.length === 1) { if (from?.[0] === to) return; to = freeSlot(line, to, shapes[to], posOf(id)); if (!to) return toast("That team's full. Drop them on someone to swap."); }
    if (to === from) return;
    const there = line[to]; if (from) delete next[from];
    if (there && from) next[from] = there;                 // swap places, or bump them back to the list
    next[to] = id; return save(next);
  }
  function draw() {
    const size = Math.max(sizeOf(shapes.b), sizeOf(shapes.n)), L = 44.4, W = L / 1.86, n = side => Object.keys(line).filter(k => k[0] === side).length, out = list.filter(p => !slotOf(p.id));
    const spots = ["b", "n"].map(side => spotsOf(shapes[side]).map(([x, y, t], i) => { const k = side + i, p = who(line[k]); return `<button class="spot ${p ? "" : "empty"} ${sel && p?.id === sel ? "sel" : ""}" data-slot="${k}" ${p ? `data-id="${p.id}"` : ""} style="left:${(side === "b" ? x : 1 - x) * 100}%;top:${(side === "b" ? y : 1 - y) * 100}%" aria-label="${side === "b" ? "Bibs" : "Non-bibs"} ${t}, ${p ? esc(p.name) : "empty"}">${p ? mini(p, side === "b") : t}</button>`; }).join("")).join("");
    const pickShape = side => `<select data-shape="${side}" aria-label="${side === "b" ? "Bibs" : "Non-bibs"} formation">${FORMS[sizeOf(shapes[side])].map(x => `<option ${x === shapes[side] ? "selected" : ""}>${x}</option>`).join("")}</select>`;
    page.innerHTML = `<form class="panel gamebar">${games.length || game ? `<div class="tabs">${(filmed ? [game, ...games] : games).map(m => `<a href="#/teams/${m.id}" class="${m.id === game?.id ? "on" : ""}">${m.kickoff ? koText(m.kickoff) : esc(m.name)}</a>`).join("")}<a href="#/teams/new" class="${game ? "" : "on"}">New game</a></div>` : ""}
        ${filmed ? `<div class="row between"><span class="soft">Teams for ${esc(game.name)}. The video's already in.</span><a class="btn main" href="#/m/${game.id}/setup">Back to setup</a></div>` : `<div class="when"><label>Date<input type="date" data-w="date" value="${form.date}" required></label><label>Kick-off<input type="time" data-w="time" value="${form.time}" required></label><label>Location<input data-w="place" value="${esc(form.place)}" placeholder="Where are you playing?" maxlength="80" list="places"></label><label>Name<input data-w="name" value="${esc(form.name)}" placeholder="Leave blank for the day" maxlength="80"></label>
        ${game ? `<a class="btn main" href="#/new/${game.id}">Add the video</a>` : `<button class="main">Save game</button>`}</div><datalist id="places">${[...new Set(all.map(m => m.place).filter(Boolean))].map(x => `<option value="${esc(x)}">`).join("")}</datalist>
        <p class="soft small">${game ? `<span data-until="${game.kickoff}">${until(game.kickoff)}</span>. Changes save by themselves.` : "Pick the teams below, then save. After the game, add the video here."}</p>`}</form>
      <div class="teamhead"><h2>${kit(true)}Bibs <span class="soft">${n("b")}</span>${pickShape("b")}</h2><div class="row"><select id="size" aria-label="How many on each side">${Object.keys(FORMS).map(k => `<option value="${k}" ${+k === size ? "selected" : ""}>${k} a side</option>`).join("")}</select><button id="tidy" ${n("b") + n("n") ? "" : "disabled"}>Auto arrange</button><button class="plain" id="wipe" ${n("b") + n("n") ? "" : "disabled"}>Clear</button></div><h2>${pickShape("n")}Non-bibs <span class="soft">${n("n")}</span>${kit(false)}</h2></div>
      <div class="pickers"><div class="field ${size > 9 ? "packed" : size > 7 ? "busy" : ""}"><svg viewBox="0 0 ${L} ${W}" preserveAspectRatio="none" aria-hidden="true">${pitchLines(L, W, 3.7)}</svg><div class="half" data-side="b"></div><div class="half" data-side="n"></div>${spots}<div class="says" role="status"></div></div>
      <section class="panel pool" data-side="out"><p class="soft small">Drag someone onto a team and they go to their position. Drop them on another player to swap. Drag someone forward or back to change the formation. Drag them back here to take them out.</p>${POS.map(([k, t]) => { const ps = out.filter(p => (p.position || null) === k); return ps.length ? `<h3>${t}</h3><div class="names">${ps.map(p => `<button data-id="${p.id}" class="${p.id === sel ? "sel" : ""}"><b>${p.card.overall}</b>${esc(p.name)}</button>`).join("")}</div>` : ""; }).join("")}</section></div>`;
    $$("[data-w]").forEach(x => { x.oninput = () => form[x.dataset.w] = x.value; if (game) x.onchange = tryTo(async () => { if (!form.date || !form.time) return; const s = await api("matches/" + game.id, "PATCH", { kickoff: `${form.date}T${form.time}`, place: form.place.trim(), ...(x.dataset.w === "name" && form.name.trim() ? { name: form.name.trim() } : {}) }); Object.assign(game, { kickoff: s.match.kickoff, name: s.match.name, place: s.match.place }); form.name = game.name; if (!$(".gamebar", page)) return rail(); nav(null, null, game.name); rail(game.id); $("[data-w=name]", page).value = form.name; $("[data-until]", page).dataset.until = game.kickoff; $(".gamebar .on", page).textContent = koText(game.kickoff); tickClock(); }); });
    $(".gamebar").onsubmit = tryTo(async e => { e.preventDefault(); if (game) return; const { id } = await api("games", "POST", { kickoff: `${form.date}T${form.time}`, place: form.place, name: form.name }); location.hash = "#/teams/" + id; toast("Game saved. Add the video here once you've played."); });
    $("#tidy").onclick = () => save(arrange(arrange(line, "b", shapes.b, posOf), "n", shapes.n, posOf));
    $("#size").onchange = tryTo(async e => {
      const shape = FORMS[e.target.value][0], next = arrange(arrange(line, "b", shape, posOf), "n", shape, posOf), off = Object.keys(line).length - Object.keys(next).length;
      await save(next, { b: shape, n: shape }); if (off) toast(`${off} ${off === 1 ? "player" : "players"} went back to the list.`);
    });
    $$("[data-shape]").forEach(x => x.onchange = () => save(arrange(line, x.dataset.shape, x.value, posOf), { [x.dataset.shape]: x.value }));
    $("#wipe").onclick = tryTo(async () => { if (await ask("Clear both teams?", "Everyone goes back to the list.", "Clear", true)) save({}); });
  }
  const target = (x, y) => { const e = document.elementFromPoint(x, y)?.closest("[data-slot],[data-side]"); return e && page.contains(e) ? e : null; };
  const deepAt = x => { const r = $(".field", page).getBoundingClientRect(), f = (x - r.left) / r.width; return f < .5 ? f : 1 - f; };
  const over = e => { $$(".over", page).forEach(o => o !== e && o.classList.remove("over")); e?.classList.add("over"); };
  let drag = null;
  const stop = () => { if ($(".says", page)) $(".says", page).textContent = ""; drag?.ghost?.remove(); drag?.el.classList.remove("held"); over(null); drag = null; };
  const down = e => { const el = e.target.closest("[data-id]"); if (!el || e.button || !page.contains(el)) return; drag = { id: +el.dataset.id, el, x: e.clientX, y: e.clientY }; };
  const go = e => {
    if (!drag) return;
    if (!drag.ghost) { if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return; const g = drag.ghost = document.createElement("div"); g.className = "ghost"; g.innerHTML = mini(who(drag.id), slotOf(drag.id)?.[0] === "b"); document.body.append(g); drag.el.classList.add("held"); }
    e.preventDefault(); drag.ghost.style.left = e.clientX + "px"; drag.ghost.style.top = e.clientY + "px"; const t = target(e.clientX, e.clientY), s = t?.dataset.side?.length === 1 && shift(drag.id, t.dataset.side, deepAt(e.clientX)); over(t);
    $(".says", page).textContent = s?.ok ? `Makes it ${s.shape}` : "";
  };
  let moved = false;
  const up = e => { if (!drag) return; const { id, ghost } = drag, t = ghost && target(e.clientX, e.clientY); moved = !!ghost; stop(); if (t) move(id, t.dataset.slot || t.dataset.side, deepAt(e.clientX)); setTimeout(() => moved = false); };
  // clicking works too: pick someone, then click where they go
  const click = e => {
    if (moved) return; const p = e.target.closest("[data-id]"), t = e.target.closest("[data-slot],[data-side]");
    if (sel && t && +(p?.dataset.id || 0) !== sel && !(p && t.dataset.side === "out")) return move(sel, t.dataset.slot || t.dataset.side, t.dataset.slot ? null : deepAt(e.clientX));
    if (p) { sel = +p.dataset.id === sel ? null : +p.dataset.id; draw(); }
  };
  const on = [[page, "pointerdown", down], [window, "pointermove", go], [window, "pointerup", up], [window, "pointercancel", stop], [page, "click", click]];
  on.forEach(([o, t, f]) => o.addEventListener(t, f)); leave = () => { stop(); on.forEach(([o, t, f]) => o.removeEventListener(t, f)); };
  draw();
}

// ---------- add the video ----------
// When a phone started recording is written inside the file, so it can be matched to a game before it's copied in
async function filmedAt(file) {
  try {
    for (let at = 0, i = 0; i < 60 && at < file.size; i++) {
      const h = new DataView(await file.slice(at, at + 32).arrayBuffer()); if (h.byteLength < 24) break;
      let n = h.getUint32(0); if (n === 1) n = Number(h.getBigUint64(8));
      if (h.getUint32(4) === 0x6d6f6f76) {      // "moov", and "mvhd" comes first inside it
        if (h.getUint32(12) !== 0x6d766864) break;
        const s = h.getUint8(16) ? Number(h.getBigUint64(20)) : h.getUint32(20), d = new Date((s - 2082844800) * 1000);
        return d.getFullYear() > 2015 && d < Date.now() + 864e5 ? d : null;
      }
      if (n < 8) break; at += n;
    }
  } catch {}
  return null;
}
async function add(id) {
  const { matches: all } = await api("matches"), waiting = all.filter(m => m.status === "planned" || (m.id === id && ["new", "failed"].includes(m.status)));
  let game = waiting.find(m => m.id === id) || null, film = null, chosen = !!game;
  nav(null, null, "Add the video"); rail(game?.id);
  const sizes = { "Our pitch": [44.4, 27, 3.7], "5-a-side": [36, 24, 3.66], "7-a-side": [55, 37, 3.66], "11-a-side": [100, 64, 7.32] }, last = all.find(m => m.detector !== "demo" && ["ready", "setup"].includes(m.status)) || game || { view: "corner", length: 44.4, width: 27, goal_width: 3.7 };
  const label = m => m.kickoff ? `${m.name}, ${koText(m.kickoff)}` : m.name;
  page.innerHTML = `<form class="form stack">
    <label class="drop panel">${icon("film")}<b id="fname">Drop the match video here</b><span class="soft small" id="fsub">or click to choose a file</span><input type="file" accept="video/*,.mkv,.mts" required aria-label="Match video"></label>
    <section class="panel stack"><label>Which game is this?<select name="game">${waiting.sort((a, b) => (a.kickoff || "") < (b.kickoff || "") ? 1 : -1).map(m => `<option value="${m.id}">${esc(label(m))}</option>`).join("")}<option value="">A game I didn't set up</option></select></label><p class="small" id="match"></p>
    <div class="two" id="fresh"><label>Match name<input name="name" placeholder="Saturday at the cage" maxlength="80"></label><label>Date<input type="date" name="played" value="${local(new Date()).slice(0, 10)}"></label></div>
    <div><span class="soft small">Where was the camera?</span><div class="seg" style="display:flex;margin-top:.3rem">${[["corner", "In a corner"], ["end", "Behind a goal"], ["side", "On the sideline"]].map(([v, t]) => `<button type="button" class="grow ${v === last.view ? "on" : ""}" data-view="${v}">${t}</button>`).join("")}</div><input type="hidden" name="view" value="${last.view}"></div>
    <details><summary>Pitch size <span class="soft" id="size"></span></summary><div class="seg" style="display:flex;margin:.8rem 0">${Object.keys(sizes).map(k => `<button type="button" data-s="${k}" class="grow">${k}</button>`).join("")}</div>
    <div class="three"><label>Length (m)<input name="length" type="number" step="any" value="${last.length}" required></label><label>Width (m)<input name="width" type="number" step="any" value="${last.width}" required></label><label>Goal width (m)<input name="goal_width" type="number" step="any" value="${last.goal_width}" required></label></div></details></section>
    <button class="main wide" style="min-height:46px">Add the video</button></form>`;
  const f = $("form"), file = $("[type=file]", f), drop = $(".drop", f), box = $("[name=game]", f), val = k => $(`[name=${k}]`, f);
  const show = why => {
    box.value = game?.id ?? ""; $("#fresh").hidden = !!game; const n = game?.slots ? Object.keys(game.slots).length : 0;
    $("#match").innerHTML = [why, game?.status === "planned" ? n ? `${n} players are already in the teams.` : `<a href="#/teams/${game.id}" style="text-decoration:underline">No teams picked yet</a>` : ""].filter(Boolean).join(" ");
    $("#size").textContent = `${val("length").value} x ${val("width").value} m`; $$("[data-s]").forEach(b => b.classList.toggle("on", sizes[b.dataset.s].every((v, i) => v === +val(["length", "width", "goal_width"][i]).value)));
  };
  box.onchange = () => { game = waiting.find(m => m.id === +box.value) || null; chosen = true; show(); };
  const picked = tryTo(async () => {
    const v = file.files[0]; if (!v) return; $("#fname").textContent = v.name; $("#fsub").textContent = v.size > 1e9 ? (v.size / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(v.size / 1e6)) + " MB";
    film = await filmedAt(v); if (!film) return show();
    const t = local(film), said = `Filmed ${koText(t)}.`; $("[name=played]", f).value = t.slice(0, 10);
    const near = m => m.kickoff && Math.abs(film - new Date(m.kickoff)), best = waiting.filter(m => m.kickoff && film - new Date(m.kickoff) > -36e5 && film - new Date(m.kickoff) < 54e5).sort((a, b) => near(a) - near(b))[0];
    if (best && !chosen) game = best;
    show(game && best === game ? `${said} That fits this game.` : best ? `<span class="bad">${said} That looks more like ${esc(label(best))}.</span>` : game?.kickoff ? `<span class="bad">${said} That's not when this game was, so check it's the right one.</span>` : said);
  });
  file.onchange = picked;
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); }; drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files.length) { file.files = e.dataTransfer.files; picked(); } };
  $$("[data-view]").forEach(b => b.onclick = () => { $$("[data-view]").forEach(x => x.classList.toggle("on", x === b)); val("view").value = b.dataset.view; });
  $$("[data-s]").forEach(b => b.onclick = () => { ["length", "width", "goal_width"].forEach((n, i) => val(n).value = sizes[b.dataset.s][i]); show($("#match").innerHTML && ""); });
  $$("details input", f).forEach(x => x.oninput = () => show());
  show();
  f.onsubmit = tryTo(async e => {
    e.preventDefault(); const v = Object.fromEntries(new FormData(f)), btn = $("button.main", f), where = { view: v.view, length: +v.length, width: +v.width, goal_width: +v.goal_width };
    if (copying) return toast(`Wait for ${copying.name} to finish copying first.`);
    btn.disabled = true;
    try {
      if (!game) { const { id } = await api("matches", "POST", { ...where, name: v.name, played: v.played }); game = { id, status: "new", name: v.name || "Match" }; waiting.push(game); box.add(new Option(game.name, id)); show(); }
      await api("matches/" + game.id, "PATCH", { ...where, filmed: film ? local(film) : null });
      copyIn(game.id, game.name, file.files[0]);
      location.hash = `#/m/${game.id}/setup`;
    } finally { btn.disabled = false; }
  });
}

// ---------- shared video player ----------
class Player {
  constructor(box, m, fps, onDraw) {
    this.fps = fps; this.frames = m.frames; this.m = m; this.onDraw = onDraw;
    box.innerHTML = `<div class="screen"><video src="/api/matches/${m.id}/video" preload="auto" muted playsinline></video><canvas width="${m.w}" height="${m.h}"></canvas></div>
      <div class="transport"><div class="track" role="slider" tabindex="0" aria-label="Time in the match" aria-valuemin="0" aria-valuemax="${m.frames}"><div class="now"></div></div>
      <div class="row"><button data-a="play" aria-label="Play">${icon("play")}</button><button data-a="-25" aria-label="Back 1 second">−1s</button><button data-a="-2" aria-label="Back a frame">−1 frame</button><button data-a="2" aria-label="Forward a frame">+1 frame</button><button data-a="25" aria-label="Forward 1 second">+1s</button>
      <button data-a="rate">1x speed</button><button data-a="mute">Sound off</button><span class="clock"></span></div></div>`;
    this.v = $("video", box); this.c = $("canvas", box); this.x = this.c.getContext("2d"); this.bar = $(".track", box); this.box = box; this.stopAt = null; this.alive = true;
    const act = { play: () => this.toggle(), rate: b => { const r = [1, .5, .25, 2][([1, .5, .25, 2].indexOf(this.v.playbackRate) + 1) % 4]; this.v.playbackRate = r; b.textContent = `${r}x speed`; }, mute: b => { this.v.muted = !this.v.muted; b.textContent = this.v.muted ? "Sound off" : "Sound on"; } };
    $$("[data-a]", box).forEach(b => b.onclick = () => act[b.dataset.a] ? act[b.dataset.a](b) : this.seek(this.frame + +b.dataset.a));
    this.v.onplay = this.v.onpause = () => { const b = $("[data-a=play]", box); b.innerHTML = icon(this.v.paused ? "play" : "pause"); b.setAttribute("aria-label", this.v.paused ? "Play" : "Pause"); };
    const drag = e => { const r = this.bar.getBoundingClientRect(); this.seek((e.clientX - r.left) / r.width * this.frames); };
    this.bar.onpointerdown = e => { this.bar.setPointerCapture(e.pointerId); drag(e); this.bar.onpointermove = drag; };
    this.bar.onpointerup = () => this.bar.onpointermove = null;
    const loop = () => { if (!this.alive) return; this.tick(); requestAnimationFrame(loop); }; loop();
  }
  // half a frame is added when seeking so rounding never lands on the frame before
  get frame() { return Math.min(this.frames - 1, Math.floor(this.v.currentTime * this.fps + .01)); }
  seek(f) { this.stopAt = null; this.v.currentTime = (Math.max(0, Math.min(this.frames - 1, Math.round(f))) + .5) / this.fps; }
  toggle() { this.stopAt = null; this.v.paused ? this.v.play() : this.v.pause(); }
  clip(a, b) { this.seek(a); this.stopAt = b; this.v.play().catch(() => {}); }
  tick() {
    const f = this.frame;
    if (this.stopAt != null && f >= this.stopAt && !this.v.seeking) { this.v.pause(); this.stopAt = null; }
    $(".now", this.box).style.left = 100 * f / this.frames + "%"; this.bar.setAttribute("aria-valuenow", f);
    $(".clock", this.box).textContent = clock(f, this.fps) + " / " + clock(this.frames, this.fps);
    this.x.clearRect(0, 0, this.c.width, this.c.height); this.onDraw(this.x, f);
  }
  at(e) { const r = this.c.getBoundingClientRect(); return [(e.clientX - r.left) * this.c.width / r.width, (e.clientY - r.top) * this.c.height / r.height]; }
  end() { this.alive = false; this.v.pause(); this.v.removeAttribute("src"); this.v.load(); }
}

// ---------- bird's eye ----------
// The whole pitch from above, filling the video's space. Everyone is the same size, with their
// close-up from the video on their spot, so people far from the camera are as easy to pick as the near ones.
class Bird {
  constructor(P, key, first) {
    this.P = P; this.m = P.m; this.spots = []; this.key = key; this.on = first; try { const v = localStorage[key]; if (v) this.on = v === "1"; } catch {}
    const L = this.m.length, W = this.m.width, w = this.m.w, h = this.m.h, z = this.z = Math.min(w * .93 / L, h * .87 / W); this.x0 = (w - L * z) / 2; this.y0 = (h - W * z) / 2;
    this.grass = new Image(); this.grass.src = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${-this.x0 / z} ${-this.y0 / z} ${w / z} ${h / z}">${pitchLines(L, W, this.m.goal_width)}</svg>`);
    const b = document.createElement("div"); b.className = "seg eye"; b.innerHTML = `<button data-eye="1">Bird's eye</button><button data-eye="0">Camera</button>`; $(".screen", P.box).append(b);
    const mark = () => $$("button", b).forEach(e => { const on = (e.dataset.eye === "1") === this.on; e.classList.toggle("on", on); e.setAttribute("aria-pressed", on); });
    $$("button", b).forEach(e => e.onclick = () => { this.on = e.dataset.eye === "1"; try { localStorage[key] = +this.on; } catch {} mark(); this.changed?.(); }); mark();
  }
  // people: [{key, x, y, box, bib, name, sel, hover, off}], pic: where the close-ups are cut from
  draw(g, people, pic, ball) {
    const { x0, y0, z } = this, { w, h, view } = this.m, r = h * .05, css = getComputedStyle(document.documentElement);
    g.fillStyle = css.getPropertyValue("--pitch"); g.fillRect(0, 0, w, h); if (this.grass.complete) g.drawImage(this.grass, 0, 0);
    g.textAlign = "center"; g.textBaseline = "alphabetic"; g.font = `500 ${h * .02}px Archivo,sans-serif`; g.fillStyle = "#ffffffb0";
    if (view === "side") g.fillText("Camera side", w / 2, h - h * .02); else { g.save(); g.translate(h * .028, h / 2); g.rotate(-Math.PI / 2); g.fillText("Camera end", 0, 0); g.restore(); }
    const at = people.map(p => ({ p, tx: x0 + p.x * z, ty: y0 + p.y * z })); for (const a of at) { a.x = a.tx; a.y = a.ty; }
    for (let n = 0; n < 24; n++) for (let i = 0; i < at.length; i++) for (let j = 0; j < i; j++) {      // people standing together get nudged apart
      const a = at[i], b = at[j], sx = (a.x - b.x) / 2.15, sy = (a.y - b.y) / 2.75, d = Math.hypot(sx, sy); if (d >= r) continue;
      const k = (r - d) / 2 / (d || 1), ux = d ? sx * k * 2.15 : 0, uy = d ? sy * k * 2.75 : r; a.x += ux; a.y += uy; b.x -= ux; b.y -= uy;
    }
    for (const a of at) { a.x = Math.max(r * 1.1, Math.min(w - r * 1.1, a.x)); a.y = Math.max(r * 1.1, Math.min(h - r * 1.75, a.y)); }
    if (ball) { g.beginPath(); g.arc(x0 + ball[0] * z, y0 + ball[1] * z, h * .011, 0, 7); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = "#0b0f12"; g.lineWidth = h * .003; g.stroke(); }
    const s = pic ? (pic.naturalWidth || pic.videoWidth || w) / w : 1;
    for (const a of at) if (Math.hypot(a.x - a.tx, a.y - a.ty) > r * .3) { g.beginPath(); g.moveTo(a.tx, a.ty); g.lineTo(a.x, a.y); g.strokeStyle = "#ffffff80"; g.lineWidth = h * .003; g.stroke(); g.beginPath(); g.arc(a.tx, a.ty, h * .006, 0, 7); g.fillStyle = "#fff"; g.fill(); }
    for (const { p, x, y } of at) {
      const [x1, y1, x2, y2] = p.box, side = Math.max(12, (y2 - y1) * .68), c = p.off ? "#7d8b90" : p.bib ? "#4be04f" : "#e6ecf4"; g.globalAlpha = p.off && !p.sel ? .45 : 1;
      g.save(); g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = "#10352c"; g.fill(); g.clip(); g.imageSmoothingQuality = "high"; if (pic) g.drawImage(pic, ((x1 + x2) / 2 - side / 2) * s, (y1 - side * .06) * s, side * s, side * s, x - r, y - r, 2 * r, 2 * r); g.restore();
      g.beginPath(); g.arc(x, y, r, 0, 7); g.strokeStyle = c; g.lineWidth = h * .007; g.stroke(); if (p.sel || p.hover) { g.beginPath(); g.arc(x, y, r + h * .008, 0, 7); g.strokeStyle = "#fff"; g.lineWidth = h * (p.sel ? .007 : .003); g.stroke(); }
      const T = p.name; if (T) { g.font = `700 ${h * .021}px Archivo,sans-serif`; const tw = g.measureText(T).width + h * .016; g.fillStyle = p.sel ? "#fff" : c; g.beginPath(); g.roundRect(x - tw / 2, y + r - h * .008, tw, h * .031, h * .006); g.fill(); g.fillStyle = p.bib && !p.sel ? "#06210a" : "#10151c"; g.fillText(T, x, y + r + h * .0145); }
      g.globalAlpha = 1;
    }
    this.spots = at.map(a => ({ key: a.p.key, x: a.x, y: a.y, r: r * 1.15 }));
  }
  hit([x, y]) { return this.spots.map(s => [Math.hypot(s.x - x, s.y - y), s]).filter(([d, s]) => d < s.r).sort((a, b) => a[0] - b[0])[0]?.[1].key ?? null; }
}

// ---------- setup ----------
// Three steps: line the pitch up, say who's who on one frozen frame, then it tracks them.
const stepper = n => `<ol class="stepper">${["Line up the pitch", "Name the players", "Track the match"].map((t, i) => `<li class="${i + 1 === n ? "on" : i + 1 < n ? "done" : ""}" ${i + 1 === n ? `aria-current="step"` : ""}><b>${i + 1}</b>${t}</li>`).join("")}</ol>`;
async function setup(id) {
  const s = await api("matches/" + id), m = s.match;
  if (m.status === "ready" && !s.has_video) { location.replace(`#/m/${id}/page`); return; }
  if (copying?.id === id) {
    nav(m, "setup"); page.innerHTML = `<div class="empty"><h1>Copying the video in</h1><p data-copy="${id}">${Math.floor(copying.part * 100)}%</p><div class="pbar" style="width:min(460px,70vw)"><i id="copybar" style="width:${copying.part * 100}%"></i></div><p class="soft">You can leave this page. Just keep the app running.</p></div>`; return;
  }
  if (m.status === "planned") { location.replace("#/teams/" + id); return; }
  nav(m, "setup");
  if (["new", "failed"].includes(m.status)) {
    page.innerHTML = `<div class="empty"><h1>This match has no video</h1><p>${esc(m.message || "The video didn't finish copying.")}</p><a class="btn main" href="#/new/${id}">Add the video</a></div>`; return;
  }
  if (BUSY.includes(m.status)) {
    let now = m, timer; const conv = m.status === "converting";
    page.innerHTML = `${conv ? "" : stepper(3)}<div class="empty"><h1>${conv ? "Getting the video ready" : "Tracking everyone"}</h1><p id="msg"></p><div class="pbar" style="width:min(460px,70vw)"><i></i></div><p class="soft">You can leave this page. Just keep the app running.</p></div>`;
    const poll = tryTo(async () => { now = (await api("matches")).matches.find(x => x.id === id) || now; if (!$("#msg")) return; $("#msg").textContent = now.message; $(".pbar i").style.width = now.progress * 100 + "%"; if (BUSY.includes(now.status) && now.status === m.status) timer = setTimeout(poll, 1200); else now.status === "ready" ? location.hash = `#/m/${id}/page` : route(); });
    leave = () => clearTimeout(timer); poll(); return;
  }
  m.corners && setup.step !== id + "/1" ? whoStep(id, s) : pitchStep(id, s);
}

// ----- step 1: where's the pitch -----
function pitchStep(id, s) {
  let m = s.match; const L = m.length, W = m.width, G = m.goal_width, end = m.view !== "side", turn = `matrix(0 -1 1 0 0 ${L})`;      // behind a goal, the diagram stands upright like the video
  const at = { corner_far_left: [0, 0], half_far: [L / 2, 0], corner_far_right: [L, 0], left_post_far: [0, W / 2 - G / 2], left_post_near: [0, W / 2 + G / 2], centre: [L / 2, W / 2], right_post_far: [L, W / 2 - G / 2], right_post_near: [L, W / 2 + G / 2], corner_near_left: [0, W], half_near: [L / 2, W], corner_near_right: [L, W] };
  const say = end ? { corner_far_right: "far left corner", corner_near_right: "far right corner", half_far: "left end of the halfway line", half_near: "right end of the halfway line", centre: "centre spot", corner_far_left: "near left corner", corner_near_left: "near right corner", right_post_far: "far goal, bottom of the left post", right_post_near: "far goal, bottom of the right post", left_post_far: "near goal, bottom of the left post", left_post_near: "near goal, bottom of the right post" }
    : { corner_far_left: "far left corner", corner_far_right: "far right corner", half_far: "far end of the halfway line", half_near: "near end of the halfway line", corner_near_left: "near left corner", corner_near_right: "near right corner", centre: "centre spot", left_post_far: "left goal, bottom of the far post", left_post_near: "left goal, bottom of the near post", right_post_far: "right goal, bottom of the far post", right_post_near: "right goal, bottom of the near post" };
  const order = m.view === "corner" ? ["corner_far_right", "corner_near_right", "half_far", "half_near", "corner_near_left", "corner_far_left", "right_post_far", "right_post_near", "left_post_far", "left_post_near", "centre"] : Object.keys(say);
  const again = !m.corners && s.last_marks; let marks = { ...(m.corners || s.last_marks || {}) }, cant = new Set(), cur = null, err = "", odd = null, more = false, mouse = null, held = null, drawn = s.outline;
  const n = () => Object.keys(marks).length, ask = () => order.find(k => !marks[k] && !cant.has(k)) || null;
  page.innerHTML = `${stepper(1)}<div class="work"><div id="vid"></div><aside class="side panel" id="help"></aside></div>`;
  const P = new Player($("#vid"), m, s.fps, x => {
    const u = m.w / 1280;
    if (drawn && n() > 3 && !err) for (const [k, c] of [["lines", "#fff"], ["goals", "#1fd36e"]]) for (const l of drawn[k]) { x.beginPath(); l.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.strokeStyle = c; x.globalAlpha = .85; x.lineWidth = (k === "goals" ? 5 : 2.5) * u; x.stroke(); x.globalAlpha = 1; }
    for (const [k, p] of Object.entries(marks)) { x.beginPath(); x.arc(...p, 9 * u, 0, 7); x.fillStyle = "#0006"; x.fill(); x.strokeStyle = k === odd ? "#ff6b6b" : k === held ? "#1fd36e" : "#fff"; x.lineWidth = 3 * u; x.stroke(); x.beginPath(); x.arc(...p, 1.5 * u, 0, 7); x.fillStyle = "#fff"; x.fill(); }
    if (mouse) { const [mx, my] = mouse, z = loupe.getContext("2d"), r = 26 * u; z.fillStyle = "#000"; z.fillRect(0, 0, 180, 180); z.drawImage(P.v, mx - r, my - r, 2 * r, 2 * r, 0, 0, 180, 180); z.strokeStyle = "#1fd36e"; z.beginPath(); z.moveTo(90, 60); z.lineTo(90, 120); z.moveTo(60, 90); z.lineTo(120, 90); z.stroke(); }
  });
  const loupe = document.createElement("canvas"); loupe.className = "loupe"; loupe.width = loupe.height = 180; loupe.hidden = true; $(".screen").append(loupe);
  if (m.start_frame) P.seek(m.start_frame);
  const draw = () => {
    if (!marks[cur]) cur = ask(); const enough = n() >= 4, fits = enough && !err, asking = cur && !marks[cur] && (!fits || more);
    const g = `<svg class="marks" viewBox="${-L * .06} ${-L * .06} ${(end ? W : L) + L * .12} ${(end ? L : W) + L * .12}" style="max-height:300px"><g transform="${end ? turn : ""}">${pitchLines(L, W, G)}${Object.entries(at).map(([k, [x, y]]) => `<g data-k="${k}" tabindex="0" role="button" aria-label="${say[k]}${marks[k] ? ", placed" : ""}"><circle cx="${x}" cy="${y}" r="${L * (asking && k === cur ? .036 : .02)}" class="${asking && k === cur ? "ask" : ""}" fill="${k === odd ? "#ff6b6b" : asking && k === cur ? "#1fd36e" : marks[k] ? "#fff" : "#10352c"}" stroke="#fff" stroke-width="${L * .005}"/></g>`).join("")}</g></svg>`;
    $("#help").innerHTML = (err ? `<h2>That doesn't line up</h2><p>${odd ? `The <b>${say[odd]}</b> looks off. Drag the red dot to the right place.` : "One of the dots is in the wrong place. Drag it to where it should be, or start again."}</p>`
      : fits && !more ? `<h2>${again && !m.corners ? "Same camera spot as last time?" : "Do the white lines sit on the pitch?"}</h2><p class="soft">${again && !m.corners ? "This is where the pitch was in your last match. If it's a bit off, drag the dots until the lines fit." : "If they're a bit off, drag any dot until they fit."}</p><div class="row"><button class="main" id="ok">Yes, that fits</button><button id="more">Add another dot</button></div>`
      : asking ? `<p class="soft small">Dot ${Math.min(n() + 1, 11)}${enough ? "" : " of 4"}</p><h2>Click the ${say[cur]} in the video</h2><p class="soft">It's the green dot below.</p><div class="row"><button id="cant">Can't see it</button>${more ? `<button class="plain" id="enough">That's enough</button>` : ""}</div>` : `<h2>Not enough to go on</h2><p>At least four of these need to be in the picture. Pick one below that you can see.</p>`)
      + g + `<p class="small soft">${end ? "The camera is at the bottom of this picture. " : ""}You can also click a dot here to place that one next.</p>${n() ? `<button class="plain" id="clear">Start again</button>` : ""}`;
    const on = (q, f) => { if ($(q)) $(q).onclick = f; };
    on("#ok", tryTo(async () => { if (!m.corners) await save(true); if (err) return; setup.step = null; whoStep(id, { ...s, match: { ...m } }); })); on("#more", () => { more = true; cur = ask(); draw(); }); on("#enough", () => { more = false; draw(); });
    on("#cant", () => { cant.add(cur); cur = ask(); draw(); }); on("#clear", () => { marks = {}; cant.clear(); cur = null; err = ""; odd = null; more = false; draw(); });
    $$(".marks g[data-k]").forEach(g => { g.onclick = () => { const k = g.dataset.k; cant.delete(k); delete marks[k]; cur = k; more = n() >= 4; err = ""; odd = null; draw(); }; g.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); g.onclick(); } }; });
  };
  const save = async force => { err = ""; odd = null; if (n() >= 4) try { const d = await api("matches/" + id, "PATCH", { corners: marks }); m = s.match = d.match; drawn = s.outline = d.outline; more = false; } catch (e) { err = e.message; odd = e.odd; } draw(); };
  const near = p => Object.entries(marks).map(([k, q]) => [Math.hypot(q[0] - p[0], q[1] - p[1]), k]).filter(q => q[0] < 16 * m.w / 1280).sort((a, b) => a[0] - b[0])[0]?.[1];
  P.c.onpointermove = e => { mouse = P.at(e); if (held) marks[held] = mouse; P.c.style.cursor = held ? "grabbing" : near(mouse) ? "grab" : ""; const r = P.c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; loupe.hidden = false; loupe.style.left = (x > r.width - 230 ? x - 210 : x + 30) + "px"; loupe.style.top = Math.max(0, Math.min(r.height - 186, y - 90)) + "px"; };
  P.c.onpointerleave = () => { if (held) return; mouse = null; loupe.hidden = true; };
  P.c.onpointerdown = e => { const p = P.at(e); held = near(p) || null; if (held) P.c.setPointerCapture(e.pointerId); };
  P.c.onpointerup = tryTo(async e => { const p = P.at(e); if (held) { marks[held] = p; held = null; return save(); } if (cur && !marks[cur] && (n() < 4 || more || err)) { marks[cur] = p; cur = null; await save(); } });
  leave = () => P.end();
  // last time's dots are only kept once you say they fit, but the lines are drawn straight away
  if (again) api(`matches/${id}/outline`, "POST", { corners: marks }).then(o => drawn = o).catch(() => { marks = {}; draw(); });
  draw();
}

// ----- step 2: who's who -----
function whoStep(id, s) {
  let m = s.match, cast = m.cast, sel = null, hover = null, busy = "", picked = 0, sided = !!cast, timer, P = null, eye = null, sharp = null; const L = m.length, W = m.width, end = m.view !== "side", person = pid => s.players.find(p => p.id === pid);
  leave(); page.innerHTML = `${stepper(2)}<div class="work who"><div id="vid"></div><div id="top"></div><aside class="side" id="help"></aside></div>`;
  const here = () => P && cast && P.frame === cast.frame, bibOf = q => q.player ? !!person(q.player)?.bib : q.bib, left = () => cast.people.filter(q => !q.player && !q.nobody);
  // the sharpest picture of this moment there is, or the video itself until it arrives
  const still = () => { if (sharp?.frame !== cast.frame) { sharp = new Image(); sharp.frame = cast.frame; sharp.src = `/api/matches/${id}/still/${cast.frame}`; } return sharp.complete && sharp.naturalWidth ? sharp : P.v; };
  P = new Player($("#vid"), m, s.fps, (x, f) => {
    if (!here()) return; const u = m.w / 1280, pic = still();
    if (eye?.on) eye.draw(x, cast.people.map((q, i) => ({ key: i, x: q.x, y: q.y, box: q.box, bib: bibOf(q), off: q.nobody, sel: i === sel, hover: i === hover, name: q.player ? person(q.player)?.name : i === sel ? "Who's this?" : "" })), pic);
    else cast.people.forEach((q, i) => {
      const [x1, y1, x2, y2] = q.box, on = i === sel, p = person(q.player), c = q.nobody ? "#7d8b90" : bibOf(q) ? "#4be04f" : "#e6ecf4", mid = (x1 + x2) / 2;
      x.globalAlpha = q.nobody && !on ? .5 : 1; x.strokeStyle = on ? "#fff" : c; x.lineWidth = (on || i === hover ? 4 : 2) * u; x.beginPath(); x.ellipse(mid, y2, Math.max(10 * u, (x2 - x1) * .7), Math.max(4 * u, (x2 - x1) * .25), 0, 0, 7); x.stroke();
      if (on || i === hover) x.strokeRect(x1 - 5 * u, y1 - 5 * u, x2 - x1 + 10 * u, y2 - y1 + 10 * u);
      const T = p ? p.name : on ? "Who's this?" : q.nobody ? "" : "?"; if (T) { x.font = `600 ${13 * u}px Archivo,sans-serif`; const w = x.measureText(T).width + 10 * u; x.fillStyle = on && !p ? "#fff" : c; x.fillRect(mid - w / 2, y1 - 25 * u, w, 18 * u); x.fillStyle = bibOf(q) && !(on && !p) ? "#06210a" : "#10151c"; x.textAlign = "center"; x.fillText(T, mid, y1 - 11.5 * u); }
      x.globalAlpha = 1;
    });
    const z = $("#crop"), q = cast.people[sel];      // a close-up of whoever's picked
    if (z && q) { const [x1, y1, x2, y2] = q.box, h = Math.max(40, (y2 - y1) * 1.25), w = h * z.width / z.height, g = z.getContext("2d"); g.fillStyle = "#000"; g.fillRect(0, 0, z.width, z.height); g.imageSmoothingQuality = "high"; const k = pic.naturalWidth ? pic.naturalWidth / m.w : 1; g.drawImage(pic, ((x1 + x2) / 2 - w / 2) * k, ((y1 + y2) / 2 - h / 2) * k, w * k, h * k, 0, 0, z.width, z.height); }
  });
  eye = new Bird(P, "namingEye", true); eye.changed = () => draw();
  let was = null; const watch = () => { const h = here(); if (h !== was) { was = h; draw(); } };
  timer = setInterval(watch, 200); leave = () => { clearInterval(timer); P.end(); };
  const scan = tryTo(async frame => {
    busy = frame == null ? "Looking for a moment where you can see everyone" : "Finding everyone"; P.v.pause(); draw();
    try { cast = await api(`matches/${id}/scan`, "POST", frame == null ? {} : { frame }); sel = null; sided = false; next(); await keep(); } finally { busy = ""; draw(); }
    P.seek(cast.frame); if (!cast.people.length) toast("Nobody found here. Try a different moment.");
  });
  // whichever half the bibs are standing in tells you which way they're attacking
  let saving = Promise.resolve(); const keep = () => saving = saving.then(keepNow);
  const keepNow = tryTo(async () => {
    const b = { cast }, xs = side => cast.people.filter(q => !q.nobody && bibOf(q) === side).map(q => q.x), avg = a => a.reduce((t, v) => t + v, 0) / a.length;
    if (!sided && xs(true).length && xs(false).length) { const gap = avg(xs(false)) - avg(xs(true)); if (Math.abs(gap) > 4) b.bibs_attack = gap > 0 ? "right" : "left"; }
    if (b.bibs_attack) m.bibs_attack = b.bibs_attack; await api("matches/" + id, "PATCH", b);
  });
  const next = () => { const i = cast.people.map((q, i) => [q.box[3] - q.box[1], i, q]).filter(([, , q]) => !q.player && !q.nobody).sort((a, b) => b[0] - a[0])[0]; sel = i ? i[1] : null; };      // nearest the camera first, they're easiest to recognise
  const give = (pid, nobody) => { const q = cast.people[sel]; if (!q) return; cast.people.forEach(o => { if (pid && o.player === pid) o.player = null; }); q.player = pid; q.nobody = !!nobody; next(); keep(); draw(); };
  const pickup = i => { if (i == null || i < 0) return; sel = i; draw(); };
  P.c.onpointermove = e => { if (!here()) return; hover = hit(P.at(e)); P.c.style.cursor = hover != null ? "pointer" : "crosshair"; $$("[data-dot]").forEach(d => d.classList.toggle("hot", +d.dataset.dot === hover)); };
  const hit = ([x, y]) => { if (eye.on) return eye.hit([x, y]); const c = cast.people.map((q, i) => [Math.hypot((q.box[0] + q.box[2]) / 2 - x, (q.box[1] + q.box[3]) / 2 - y), i, q.box]).filter(([, , b]) => x > b[0] - 10 && x < b[2] + 10 && y > b[1] - 24 && y < b[3] + 10).sort((a, b) => a[0] - b[0])[0]; return c ? c[1] : null; };
  P.c.onclick = tryTo(async e => {
    if (!here()) return; const p = P.at(e), i = hit(p); if (i != null) return pickup(i); if (eye.on) { if (sel == null) toast("To add someone who was missed, switch to Camera and click their feet."); return; }
    const q = await api(`matches/${id}/spot`, "POST", { x: p[0], y: p[1] }), near = cast.people.map(o => [Math.abs(o.box[3] - p[1]), o.box]).sort((a, b) => a[0] - b[0])[0]?.[1] || [0, 0, 24, 60], h = near[3] - near[1], w = near[2] - near[0];
    cast.people.push({ box: [p[0] - w / 2, p[1] - h, p[0] + w / 2, p[1]].map(Math.round), ...q, bib: false, player: null, added: true }); sel = cast.people.length - 1; keep(); draw();
  });
  function draw() {
    const map = cast && `<svg class="marks topdown" viewBox="${-L * .05} ${-L * .05} ${(end ? W : L) + L * .1} ${(end ? L : W) + L * .1}"><g transform="${end ? `matrix(0 -1 1 0 0 ${L})` : ""}">${pitchLines(L, W, m.goal_width)}</g>${cast.people.map((q, i) => { const [x, y] = end ? [q.y, L - q.x] : [q.x, q.y], p = person(q.player), b = bibOf(q); return `<g data-dot="${i}" class="${i === sel ? "sel" : ""}" tabindex="0" role="button" aria-label="${p ? esc(p.name) : "Not named yet"}" opacity="${q.nobody ? .35 : 1}"><circle cx="${x}" cy="${y}" r="${L * .03}" fill="${b ? "#4be04f" : "#e6ecf4"}"/><text x="${x}" y="${y + L * .011}" font-size="${L * .03}" fill="${b ? "#06210a" : "#10151c"}">${p ? initials(p.name) : q.nobody ? "" : "?"}</text>${p ? `<text x="${x}" y="${y + L * .062}" font-size="${L * .028}" fill="#fff">${esc(p.name)}</text>` : ""}</g>`; }).join("")}</svg>`;
    const used = new Set(cast?.people.map(q => q.player).filter(Boolean)), q = cast?.people[sel], names = bib => { const ps = s.players.filter(p => !!p.bib === bib); return `<div><h3>${kit(bib)}${bib ? "Bibs" : "Non-bibs"}</h3>${ps.map(p => `<button data-p="${p.id}" class="${used.has(p.id) ? "used" : ""} ${q?.player === p.id ? "on" : ""}" ${q ? "" : "disabled"}>${esc(p.name)}</button>`).join("")}<form data-add="${+bib}"><input placeholder="Someone else" maxlength="40" list="regulars" aria-label="Add someone to ${bib ? "bibs" : "non-bibs"}"></form></div>`; };
    const spare = cast ? s.players.filter(p => !used.has(p.id)) : [], done = cast && !left().length && used.size;
    const pickBox = `<section class="panel"><h2>Who played?</h2><p class="soft small" style="margin:.4rem 0 .8rem">Pick the two teams first, then you can put names on people.</p><div class="row">${picked ? `<button class="main" id="draft">Use the teams you picked</button>` : ""}<a class="btn ${picked ? "" : "main"}" href="#/teams/${id}">Pick the teams</a></div></section>`;
    $("#help").innerHTML = `${busy ? `<section class="panel"><h2>${busy}</h2><p class="soft small">This takes a few seconds.</p></section>` : !here() ? `<section class="panel"><h2>${cast ? "You've moved the video" : "Find a moment where you can see everyone"}</h2><p class="soft small" style="margin:.4rem 0 .8rem">Around kick-off is best. Tracking starts from the moment you use, so anything before it is skipped.</p><div class="row"><button class="main" id="use">Use this moment</button>${cast ? `<button id="back">Go back to the names</button>` : ""}<button class="plain" id="auto">Find one for me</button></div>${cast ? `<div class="stack" style="margin-top:1rem"><div class="row small"><button data-t="switch_frame">Teams swap ends here</button><span></span></div><div class="row small"><button data-t="end_frame">Game ends here</button><span></span></div></div>` : ""}</section>`
      : !s.players.length ? pickBox : `<section class="panel whois">${q ? `<canvas id="crop" width="260" height="340"></canvas><div><h2>${q.player ? esc(person(q.player).name) : q.nobody ? "Not a player" : "Who's this?"}</h2><p class="soft small">${left().length ? `${left().length} left to name.` : "Everyone's named."} Click anyone in the video or on the pitch to change them.</p><button class="small" id="none">Not a player</button></div>` : `<div><h2>${done ? "Everyone's named" : "Click someone"}</h2><p class="soft small">${spare.length ? `${spare.map(p => esc(p.name)).join(", ")} ${spare.length === 1 ? "isn't" : "aren't"} in this shot. Click where they are if you can see them, or carry on and you'll be asked later.` : "Click anyone in the video or on the pitch to change them."}</p></div>`}</section>`}
      ${s.players.length && here() && !busy ? `<section class="panel sides">${names(true)}${names(false)}</section>` : ""}
      ${s.players.length && here() && !busy ? `<button class="main wide big" id="go" ${used.size ? "" : "disabled"}>${m.status === "ready" ? "Track it again" : "Start tracking"}${used.size && left().length ? ` with ${used.size} named` : ""}</button>` : ""}${m.message ? `<p class="bad small">${esc(m.message)}</p>` : ""}`;
    $("#top").innerHTML = `${here() && !busy ? `${eye?.on ? "" : map}<div class="panel"><h3>Bibs are attacking</h3><div class="seg">${end ? `<button data-d="right">Away from camera</button><button data-d="left">Towards it</button>` : `<button data-d="left">Left</button><button data-d="right">Right</button>`}</div>
        <p class="soft small">Swap ends part way, or filmed past the end? Move the video there to mark it.</p>
        <button class="plain small" id="auto">Find a different moment</button><button class="plain small" id="pitch">Move the pitch lines</button></div>` : ""}`;
    const on = (k, f) => { if ($(k)) $(k).onclick = f; };
    on("#use", () => scan(P.frame)); on("#auto", () => scan()); on("#back", () => P.seek(cast.frame)); on("#none", () => give(null, true)); on("#pitch", () => { setup.step = id + "/1"; route(); });
    on("#draft", tryTo(async () => { s = await api(`matches/${id}/lineup`, "POST"); draw(); }));
    on("#go", tryTo(async () => { if (m.status === "ready" && !await ask("Track it again?", "It goes back through the video from scratch. Moments you've counted in this match will be lost.", "Track it again", true)) return; const gone = s.players.filter(p => !cast.people.some(q => q.player === p.id)); if (gone.length > 1 && !await ask(`${gone.length} players aren't named`, `${gone.map(p => p.name).join(", ")} won't get proper stats, because it only follows people with a name. Naming everyone takes about a minute.`, "Track anyway")) return; await keep(); await api(`matches/${id}/analyse`, "POST"); route(); }));
    $$("[data-p]").forEach(b => b.onclick = () => give(+b.dataset.p)); $$("[data-dot]").forEach(d => { d.onclick = () => pickup(+d.dataset.dot); d.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); d.onclick(); } }; d.onpointerenter = () => hover = +d.dataset.dot; d.onpointerleave = () => hover = null; });
    $$("[data-d]").forEach(b => { b.classList.toggle("on", m.bibs_attack === b.dataset.d); b.onclick = tryTo(async () => { sided = true; m.bibs_attack = b.dataset.d; await api("matches/" + id, "PATCH", { bibs_attack: b.dataset.d }); draw(); }); });
    $$("[data-t]").forEach(b => { const v = m[b.dataset.t], el = b.nextElementSibling, set = tryTo(async v => { m[b.dataset.t] = v; await api("matches/" + id, "PATCH", { [b.dataset.t]: v }); draw(); }); el.innerHTML = v ? `${clock(v, s.fps)} <button class="plain">Remove</button>` : ""; if ($("button", el)) $("button", el).onclick = () => set(null); b.onclick = () => set(P.frame); });
    $$("[data-add]").forEach(f => f.onsubmit = tryTo(async e => { e.preventDefault(); const name = $("input", f).value, d = await api(`matches/${id}/players`, "POST", { name, bib: f.dataset.add === "1" }), added = d.players.find(p => !person(p.id)); s.players = d.players; if (sel != null && added) give(added.id); else draw(); }));
  }
  api("lineup").then(d => { picked = Object.keys(d.slots).length; if (!s.players.length) draw(); }).catch(() => {});
  draw(); if (cast) P.seek(cast.frame); else scan();
}

// ---------- review ----------
const KIND = { shot: "Shot", pass: "Pass", dribble: "Dribble", tackle: "Tackle", interception: "Interception", error: "Mistake", own_goal: "Own goal" };
const RESULT = { shot: [["goal", "Goal"], ["saved", "Saved"], ["off", "Off target"], ["blocked", "Blocked"]], pass: [["good", "Reached a team mate"], ["bad", "Misplaced"]], dribble: [["good", "Got past them"], ["bad", "Lost the ball"]] };
const labelAt = (ls, f) => { let r = null; for (const [a, p] of ls || []) if (a <= f) r = p; return r; };

async function review(id) {
  let s = await api("matches/" + id), m = s.match;
  if (m.status !== "ready" || !s.has_video) { location.replace(`#/m/${id}/${m.status === "ready" ? "page" : "setup"}`); return; }
  nav(m, "review"); const regulars = await squad().catch(() => []), picked = Object.keys((await api("lineup").catch(() => ({}))).slots || {}).length;
  let tab = s.players.length && s.named && !s.questions.some(q => q.needed) ? "moments" : "people", kind = "shot", open = null, all = false, skipped = new Set(), focus = [], pick = null;
  const parts = {}, person = pid => s.players.find(p => p.id === pid);
  const part = k => { if (!(k in parts)) { parts[k] = []; api(`matches/${id}/tracks/${k}`).then(d => parts[k] = d).catch(() => {}); } return parts[k]; };
  const sample = f => { const a = part(Math.floor(f / (60 * s.fps))); let lo = 0, hi = a.length - 1, r = null; while (lo <= hi) { const q = (lo + hi) >> 1; if (a[q][0] <= f) { r = a[q]; lo = q + 1; } else hi = q - 1; } if (!r || f - r[0] >= 8) return null;
    const got = new Set(r[1].map(q => q[0])), dots = [...r[1]]; for (let i = a.indexOf(r) - 1; i >= 0 && f - a[i][0] < 14; i--) for (const q of a[i][1]) if (!got.has(q[0])) { got.add(q[0]); dots.push(q); }
    return [r[0], dots, r[2]]; };
  page.innerHTML = `<div class="work wide"><div id="vid"></div><aside class="side split"><canvas class="map"></canvas><div class="panel"><div class="tabs"><button data-tab="people"></button><button data-tab="moments"></button></div><div id="body"></div></div></aside></div>`;
  const map = $(".map"), end = m.view !== "side", k = 30, pad = 60, L = m.length, W = m.width, scale = 1100 / L, mw = (end ? W : L) * scale + 2 * pad, mh = (end ? L : W) * scale + 2 * pad; map.width = mw; map.height = mh; if (end) $(".work").classList.add("tall"); const g = map.getContext("2d");
  const lines = new Image(); lines.src = "data:image/svg+xml," + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${mw}" height="${mh}" viewBox="${-pad / scale} ${-pad / scale} ${mw / scale} ${mh / scale}"><g transform="${end ? `matrix(0 -1 1 0 0 ${L})` : ""}">${pitchLines(L, W, m.goal_width)}</g></svg>`);

  let P = null, eye = null; P = new Player($("#vid"), m, s.fps, (x, f) => {
    if (!P) return; const S = sample(f), u = m.w / 1280, now = s.events.find(e => e.id === open);
    g.clearRect(0, 0, map.width, map.height); if (lines.complete) g.drawImage(lines, 0, 0);
    const M = (a, b) => end ? [pad + b * scale, pad + (L - a) * scale] : [pad + a * scale, pad + b * scale];
    if (now?.type === "shot" && now.x != null) { g.strokeStyle = "#fff"; g.lineWidth = 3; g.setLineDash([8, 7]); g.beginPath(); g.moveTo(...M(now.x, now.y)); g.lineTo(...M(now.goal_x ?? L, W / 2)); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(...M(now.x, now.y), 9, 0, 7); g.stroke(); }
    if (!S) { if (eye?.on) eye.draw(x, [], null); return; }
    if (eye?.on) eye.draw(x, S[1].map(q => { const ls = s.labels[q[0]], pid = labelAt(ls, f), hot = focus.includes(q[0]); return { key: q[0], x: q[5], y: q[6], box: q.slice(1, 5), bib: s.bibs[q[0]], sel: hot, name: person(pid)?.name || (hot ? "Who?" : "?"), gone: pid == null && ls?.length && !hot }; }).filter(q => !q.gone), P.v, S[2]);
    for (const [t, x1, y1, x2, y2, X, Y] of S[1]) {
      const bib = s.bibs[t], p = person(labelAt(s.labels[t], f)), hot = focus.includes(t), none = labelAt(s.labels[t], f) == null && (s.labels[t] || []).length;
      if (none && !hot) continue;
      if (!eye?.on) { x.strokeStyle = hot ? "#fff" : bib ? "#4be04f" : "#e6ecf4"; x.lineWidth = (hot ? 4 : 2) * u; x.beginPath(); x.ellipse((x1 + x2) / 2, y2, (x2 - x1) * .7, (x2 - x1) * .25, 0, 0, 7); x.stroke();
      if (hot) x.strokeRect(x1 - 4 * u, y1 - 4 * u, x2 - x1 + 8 * u, y2 - y1 + 8 * u);
      const T = p ? p.name : hot ? "Who?" : "?"; x.font = `600 ${13 * u}px Archivo,sans-serif`; const w = x.measureText(T).width + 8 * u; x.fillStyle = bib ? "#4be04f" : "#e6ecf4"; x.fillRect((x1 + x2) / 2 - w / 2, y1 - 22 * u, w, 17 * u); x.fillStyle = bib ? "#06210a" : "#10151c"; x.textAlign = "center"; x.fillText(T, (x1 + x2) / 2, y1 - 9 * u); }
      const [a, b] = M(X, Y); g.beginPath(); g.arc(a, b, k, 0, 7); g.fillStyle = bib ? "#4be04f" : "#e6ecf4"; g.fill(); if (hot) { g.strokeStyle = "#fff"; g.lineWidth = 5; g.stroke(); }
      g.fillStyle = bib ? "#06210a" : "#10151c"; g.font = `600 30px Archivo,sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(p ? p.number : "?", a, b + 1); if (p) { g.font = `26px Archivo,sans-serif`; g.fillStyle = "#fff"; g.fillText(p.name, a, b + k + 18); }
    }
    if (S[2]) { g.beginPath(); g.arc(...M(...S[2]), 12, 0, 7); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = "#e6ecf4"; g.lineWidth = 2; g.stroke(); }
  });
  eye = new Bird(P, "reviewEye", false);
  const set = d => { s = d; draw(); }, go = f => tryTo(async (...a) => set(await f(...a)));
  const closePick = () => { pick?.remove(); pick = null; };
  const nameIt = go(async (track, frame, player_id) => { closePick(); return api(`matches/${id}/name`, "POST", { track, frame, player_id }); });

  // click a player in the video to say who they are
  P.c.onclick = e => {
    const [cx, cy] = P.at(e), S = sample(P.frame); closePick(); if (!S) return;
    const hit = eye.on ? S[1].find(q => q[0] === eye.hit([cx, cy])) : S[1].filter(q => cx > q[1] - 12 && cx < q[3] + 12 && cy > q[2] - 12 && cy < q[4] + 12).sort((a, b) => Math.abs((a[1] + a[3]) / 2 - cx) - Math.abs((b[1] + b[3]) / 2 - cx))[0]; if (hit) whoIs(hit, e);
  };
  const whoIs = (hit, e) => {
    const f = P.frame; closePick(); P.v.pause(); focus = [hit[0]]; const side = s.players.filter(p => !!p.bib === s.bibs[hit[0]]);
    if (!s.players.length) { toast("Add everyone's names on the right first."); tab = "people"; draw(); return; }
    pick = document.createElement("div"); pick.className = "pick"; const r = P.c.getBoundingClientRect(), left = Math.max(6, Math.min(e.clientX - r.left + 14, r.width - 230)), h = 60 + s.players.length * 36;
    pick.innerHTML = `<p class="small soft" style="padding:0 .4rem">From here on, this is</p>` + [...side, ...s.players.filter(p => !side.includes(p))].map(p => `<button data-p="${p.id}">${chip(p)}${esc(p.name)}</button>`).join("") + `<button data-p="">Not a player</button>`;
    pick.style.cssText = `left:${left}px;top:${Math.max(6, Math.min(e.clientY - r.top, r.height - h))}px`; $("#vid").style.position = "relative"; $("#vid").append(pick);
    $$("button", pick).forEach(b => b.onclick = () => nameIt(hit[0], f, b.dataset.p ? +b.dataset.p : null)); $("button", pick).focus();
  };
  const mapDot = e => { const r = map.getBoundingClientRect(), z = map.width / r.width, u = (e.clientX - r.left) * z, v = (e.clientY - r.top) * z, S = sample(P.frame); return S?.[1].map(q => [Math.hypot(...(end ? [pad + q[6] * scale - u, pad + (L - q[5]) * scale - v] : [pad + q[5] * scale - u, pad + q[6] * scale - v])), q]).filter(q => q[0] < k + 6).sort((a, b) => a[0] - b[0])[0]?.[1]; };
  map.onpointermove = e => map.style.cursor = mapDot(e) ? "pointer" : "";
  map.onclick = go(async e => { const on = tab === "people" && mapDot(e); if (on) { whoIs(on, e); return s; } const ev = s.events.find(x => x.id === open); if (ev?.type !== "shot") return s; const r = map.getBoundingClientRect(), z = map.width / r.width; const u = ((e.clientX - r.left) * z - pad) / scale, v = ((e.clientY - r.top) * z - pad) / scale, [x, y] = end ? [L - v, u] : [u, v]; return api("events/" + ev.id, "PATCH", { x: Math.max(0, Math.min(L, x)), y: Math.max(0, Math.min(W, y)) }); });

  // ----- who's who -----
  let asked = null;
  function people() {
    const spare = s.questions.filter(q => !q.needed).length, qs = s.questions.filter(q => (all || q.needed) && !skipped.has(q.frame + "/" + q.track)), q = qs[0], show = i => i.map(person).filter(Boolean);
    let ask = "";
    if (!s.players.length) ask = `<div class="askbox"><h3>Who's playing?</h3><p class="small">Add everyone below. Then find a moment where you can see all of them, and click each player in the video to name them.</p>${picked ? `<button class="main" id="lineup">Use the teams you picked</button>` : ""}</div>`;
    else if (!s.named) ask = `<div class="askbox"><h3>Now name them in the video</h3><p class="small">Go to a moment near the start where you can see everyone. Click each player and pick their name.</p></div>`;
    else if (q) {
      const rest = q.kind === "who" ? s.players.filter(p => !!p.bib === s.bibs[q.track] && !q.options.includes(p.id)) : [];
      ask = `<div class="askbox"><h3>${q.kind === "who" ? "Who's this?" : `Did ${esc(person(q.options[0])?.name)} and ${esc(person(q.options[1])?.name)} get mixed up?`}</h3>
        <p class="small">${q.kind === "who" ? "Someone was out of sight for a bit. They're in the white box." : "They overlapped just before this. Check the names in the video are right."}</p>
        <div class="row">${q.kind === "who" ? show(q.options).map(p => `<button data-who="${p.id}" class="main">${esc(p.name)}</button>`).join("") + rest.map(p => `<button data-who="${p.id}">${esc(p.name)}</button>`).join("") + `<button data-who="">Not a player</button>` : `<button class="main" data-swap="0">Names are right</button><button data-swap="1">They've swapped</button>`}</div>
        <div class="row small"><button class="plain" id="again">Watch again</button><button class="plain" id="skip">Skip</button><span class="soft">${qs.length} to check</span></div></div>`;
    } else ask = `<div class="askbox"><h3>Names are done</h3><p class="small">${spare && !all ? "You can go to Moments now. " : ""}If you spot a wrong name in the video, click that player and pick the right one.</p>${spare && !all ? `<div class="row"><button class="main" id="tomoments">Go to moments</button><button id="more">Do ${spare} more checks</button></div><p class="small soft" style="margin-top:.6rem">The extra checks only add missing passes and fill in heatmaps.</p>` : ""}</div>`;
    const inGoal = bib => { const ks = s.keepers.filter(k => k.bib === bib); return `<h3 class="small" style="margin-top:.9rem">In goal</h3>${ks.some(k => k.guess) ? `<p class="small soft">Worked out from who stayed nearest the goal. Fix any that are wrong.</p>` : ks.length ? "" : `<p class="small soft">Couldn't tell who was in goal. Go to each change in the video and add it here.</p>`}<ul class="people">${ks.map(k => `<li><button class="plain small" data-go="${k.frame}">${clock(k.frame, s.fps)}</button><span class="grow">${esc(person(k.player_id)?.name)}</span><button class="plain small" data-unkeep="${k.frame}" data-bib="${+bib}">Remove</button></li>`).join("")}</ul><form class="row" data-goal><select style="width:auto" class="grow" aria-label="Who went in goal">${s.players.filter(p => !!p.bib === bib).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("")}</select><button>In goal from this time</button></form>`; };
    const list = bib => `<h3 style="margin-top:1rem">${bib ? "Bibs" : "Non-bibs"}</h3><ul class="people">${s.players.filter(p => !!p.bib === bib).map(p => `<li>${chip(p)}<span class="grow">${esc(p.name)}</span><button class="plain small" data-rm="${p.id}" aria-label="Remove ${esc(p.name)}">Remove</button></li>`).join("")}</ul><form data-add="${+bib}" class="row"><input class="grow" style="width:auto" list="regulars" placeholder="Name" aria-label="Add a player to ${bib ? "bibs" : "non-bibs"}" maxlength="40"><button>Add</button></form>${s.named ? inGoal(bib) : ""}`;
    const here = new Set(s.players.map(p => p.name.toLowerCase()));
    $("#body").innerHTML = ask + list(true) + list(false) + `<datalist id="regulars">${regulars.filter(p => !here.has(p.name.toLowerCase())).map(p => `<option value="${esc(p.name)}">`).join("")}</datalist>`;
    if ($("#lineup")) $("#lineup").onclick = go(() => api(`matches/${id}/lineup`, "POST"));
    const watch = () => { focus = q.kind === "who" ? [q.track] : [q.track, q.track2]; P.clip(q.frame - (q.kind === "who" ? 10 : 45), q.frame + 12); };
    if (q && s.named) { const key = q.frame + "/" + q.track; if (asked !== key) { asked = key; watch(); } $("#again").onclick = watch; $("#skip").onclick = () => { skipped.add(key); draw(); }; } else if (!pick) focus = [];
    if ($("#more")) { $("#more").onclick = () => { all = true; draw(); }; $("#tomoments").onclick = () => { tab = "moments"; draw(); }; }
    $$("[data-who]").forEach(b => b.onclick = () => nameIt(q.track, q.frame, b.dataset.who ? +b.dataset.who : null));
    $$("[data-swap]").forEach(b => b.onclick = go(() => api(`matches/${id}/checked`, "POST", { frame: q.frame, a: q.track, b: q.track2, swap: b.dataset.swap === "1" })));
    $$("[data-go]").forEach(b => b.onclick = () => P.seek(+b.dataset.go));
    $$("[data-unkeep]").forEach(b => b.onclick = go(() => api(`matches/${id}/keepers/remove`, "POST", { bib: b.dataset.bib === "1", frame: +b.dataset.unkeep })));
    $$("[data-goal]").forEach(f => f.onsubmit = go(async e => { e.preventDefault(); return api(`matches/${id}/keepers`, "POST", { player_id: +$("select", f).value, frame: P.frame }); }));
    $$("[data-rm]").forEach(b => b.onclick = go(async () => await ask("Remove this player?", "Their moments stay but lose their name.", "Remove", true) ? api("players/" + b.dataset.rm, "DELETE") : s));
    $$("[data-add]").forEach(f => f.onsubmit = tryTo(async e => { e.preventDefault(); const side = f.dataset.add; set(await api(`matches/${id}/players`, "POST", { name: $("input", f).value, bib: side === "1" })); $(`[data-add="${side}"] input`).focus(); }));
  }

  // ----- moments -----
  const say = e => { const a = esc(person(e.player_id)?.name || "Someone"), b = person(e.player2_id) ? esc(person(e.player2_id).name) : "", o = e.outcome; return e.type === "shot" ? `${a} ${o === "goal" ? "scores" : o === "saved" ? "has a shot saved" : o === "off" ? "shoots off target" : "has a shot blocked"}${b ? (o === "saved" ? ` by ${b}` : `, from ${b}`) : ""}` : e.type === "pass" ? `${a} ${o === "good" ? "passes" : "misplaces a pass"}${b ? ` to ${b}` : ""}` : e.type === "dribble" ? `${a} ${o === "good" ? "beats" : "is stopped by"} ${b || "someone"}` : e.type === "tackle" ? `${a} tackles ${b || "someone"}` : e.type === "interception" ? `${a} cuts out ${b ? b + "'s" : "a"} pass` : e.type === "error" ? `Mistake by ${a}` : `Own goal by ${a}`; };
  const select = eid => { open = eid; const e = s.events.find(x => x.id === eid); if (e) { focus = e.edited ? [] : [e.track].filter(Boolean); P.clip(e.frame - 40, e.frame + 45); } draw(); $(".moment.open")?.scrollIntoView({ block: "nearest" }); };
  const next = () => { const L = s.events.filter(e => e.type === kind && e.status !== "rejected"), i = L.findIndex(e => e.id === open); const n = L.slice(i + 1).find(e => e.status === "suggested") || L.find(e => e.status === "suggested" && e.id !== open); n ? select(n.id) : (open = null, focus = [], draw()); };
  const judge = tryTo(async status => { const e = s.events.find(x => x.id === open); if (!e) return; if (status === "confirmed" && !e.player_id) return toast("Pick who it was first."); s = await api("events/" + e.id, "PATCH", { status }); next(); });
  const addNew = tryTo(async (type, outcome) => { P.v.pause(); const before = new Set(s.events.map(e => e.id)); s = await api(`matches/${id}/events`, "POST", { type, outcome, frame: P.frame, status: "suggested" }); kind = type; tab = "moments"; open = s.events.find(e => !before.has(e.id)).id; focus = []; draw(); $(".moment.open")?.scrollIntoView({ block: "nearest" }); });
  function moments() {
    const live = s.events.filter(e => e.status !== "rejected"), L = live.filter(e => e.type === kind), wait = L.filter(e => e.status === "suggested" && !e.counted && e.player_id), opts = (v, none) => `<option value="">${none}</option>` + s.players.map(p => `<option value="${p.id}" ${p.id === v ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    const second = e => ({ shot: e.outcome === "goal" ? "Assist" : e.outcome === "saved" ? "Saved by" : null, pass: "To", dribble: "Against", tackle: "Ball won from", interception: "Pass by" })[e.type];
    $("#body").innerHTML = `${s.questions.some(q => q.needed) ? `<p class="small soft" style="margin-bottom:.8rem">${s.questions.filter(q => q.needed).length} name checks left in Who's who. Doing those first means fewer fixes here.</p>` : ""}
      <div class="kinds">${Object.keys(KIND).map(t => `<button data-kind="${t}" class="${t === kind ? "on" : ""}">${KIND[t]}<b>${live.filter(e => e.type === t).length}</b></button>`).join("")}</div>
      <div class="row" style="margin:.9rem 0"><button data-new="${kind}">Add ${/^[io]/.test(kind) ? "an" : "a"} ${KIND[kind].toLowerCase()} at this time</button>${wait.length > 1 && kind !== "shot" ? `<button id="all">Accept all ${wait.length}</button>` : ""}</div>
      ${L.map(e => `<div class="moment ${e.id === open ? "open" : ""}"><button data-e="${e.id}" aria-expanded="${e.id === open}"><span class="soft">${clock(e.frame, s.fps)}</span><span>${say(e)}</span><span class="tag ${e.counted ? "ok" : ""}">${e.counted ? "Counted" : e.player_id ? "Not counted" : "No name"}</span></button>
        ${e.id === open ? `<div class="edit"><label>Player<select data-f="player_id">${opts(e.player_id, "Pick someone")}</select></label>${second(e) ? `<label>${second(e)}<select data-f="player2_id">${opts(e.player2_id, "Nobody")}</select></label>` : "<span></span>"}${RESULT[e.type] ? `<label>Result<select data-f="outcome">${RESULT[e.type].map(([v, t]) => `<option value="${v}" ${v === e.outcome ? "selected" : ""}>${t}</option>`).join("")}</select></label>` : ""}<label>Type<select data-f="type">${Object.entries(KIND).map(([v, t]) => `<option value="${v}" ${v === e.type ? "selected" : ""}>${t}</option>`).join("")}</select></label>
          ${e.type === "shot" ? `<p class="small soft" style="grid-column:1/-1">xG ${(e.xg || 0).toFixed(2)}. Click the pitch map if the shot spot is wrong.</p>` : ""}<div class="row"><button class="main" data-j="confirmed">Count it</button><button data-j="rejected">Didn't happen</button><button class="plain" id="replay">Watch again</button></div></div>` : ""}</div>`).join("") || `<p class="soft">None found. Add one from the video if it was missed.</p>`}
      <p class="soft small" style="margin-top:1rem">Watching through? Press <kbd>G</kbd> for a goal, <kbd>S</kbd> for a shot, <kbd>P</kbd> pass, <kbd>D</kbd> dribble or <kbd>T</kbd> tackle as it happens, then pick who.<br><kbd>Space</kbd> plays, arrows skip a second, <kbd>Enter</kbd> counts it, <kbd>X</kbd> says it didn't happen.</p>`;
    $$("[data-kind]").forEach(b => b.onclick = () => { kind = b.dataset.kind; open = null; focus = []; draw(); });
    $$("[data-e]").forEach(b => b.onclick = () => select(+b.dataset.e === open ? null : +b.dataset.e));
    $$("[data-j]").forEach(b => b.onclick = () => judge(b.dataset.j)); $("[data-new]").onclick = () => addNew(kind);
    if ($("#all")) $("#all").onclick = go(() => api(`matches/${id}/confirm-all`, "POST", { type: kind }));
    if ($("#replay")) $("#replay").onclick = () => select(open);
    $$("[data-f]").forEach(x => x.onchange = go(async () => { const f = x.dataset.f, b = { [f]: f.startsWith("player") ? (x.value ? +x.value : null) : x.value }; if (f === "type") { b.outcome = x.value === "shot" ? "off" : "good"; kind = x.value; } if (f === "outcome" && kind === "shot") b.player2_id = null; return api("events/" + open, "PATCH", b); }));
  }
  function draw() {
    if (!$(".tabs")) return;
    const left = s.questions.filter(q => all || q.needed).length;
    $("[data-tab=people]").textContent = `Who's who${left ? ` (${left})` : ""}`; $("[data-tab=moments]").textContent = "All moments";
    $$("[data-tab]").forEach(b => { b.classList.toggle("on", b.dataset.tab === tab); b.onclick = () => { tab = b.dataset.tab; asked = null; focus = []; draw(); }; });
    $$(".track i").forEach(i => i.remove()); for (const e of s.events) if (e.status !== "rejected" && e.type !== "pass") { const i = document.createElement("i"); i.className = (e.type === "shot" ? "shot " : "") + (e.status === "confirmed" ? "done" : ""); i.style.left = 100 * e.frame / m.frames + "%"; i.title = KIND[e.type]; $(".track").append(i); }
    tab === "people" ? people() : moments();
  }
  const keys = e => {
    if ($("#ask").open || $(".menu")) return;      // those keys are for the box on top
    if (e.key === "Escape") { closePick(); focus = []; return; }
    if (/INPUT|SELECT/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = e.target.tagName === "BUTTON" || e.target.tagName === "A";
    if (e.key === " " && !onButton) { e.preventDefault(); P.toggle(); } else if (e.key === "ArrowLeft") { e.preventDefault(); P.seek(P.frame - 25); } else if (e.key === "ArrowRight") { e.preventDefault(); P.seek(P.frame + 25); }
    else if (e.key === "Enter" && open && tab === "moments" && (!onButton || e.target.dataset.e)) { e.preventDefault(); judge("confirmed"); } else if ({ g: 1, s: 1, p: 1, d: 1, t: 1 }[e.key.toLowerCase()] && !e.repeat) addNew(...{ g: ["shot", "goal"], s: ["shot", "saved"], p: ["pass"], d: ["dribble"], t: ["tackle"] }[e.key.toLowerCase()]); else if (e.key.toLowerCase() === "x" && open && tab === "moments") judge("rejected");
  };
  document.addEventListener("keydown", keys);
  leave = () => { document.removeEventListener("keydown", keys); P.end(); };
  P.v.addEventListener("loadedmetadata", () => { if (m.start_frame && !P.v.currentTime) P.seek(m.start_frame); }, { once: true });
  draw();
}

// ---------- match page ----------
async function matchPage(id) {
  const [s, d] = await Promise.all([api("matches/" + id), api(`matches/${id}/report`)]);
  s.match.has_video = s.has_video; nav(s.match, "page");
  if (!s.players.length || !d.events.length) { page.innerHTML = `<div class="empty"><h1>No ratings yet</h1><p>${s.players.length ? "It didn't find anything it could count. You can add moments yourself." : "Name the players first."}</p><a class="btn main" href="#/m/${id}/review">Open review</a></div>`; return; }
  renderReport(page, d, false, matchTools);
}
// the parts of the match page only you see: the score check, fixing a moment, and what to do with the video
function matchTools(el, d) {
  const id = d.match.id, by = Object.fromEntries(d.players.map(p => [p.id, p])), name = p => by[p] ? esc(by[p].name) : "Someone", y = page.scrollTop;
  const again = async () => { const y = page.scrollTop; await matchPage(id); page.scrollTop = y; rail(id); }, act = f => tryTo(async (...a) => { if (await f(...a) !== false) await again(); });
  const film = e => {
    const t = e.frame / d.fps; let from = Math.max(0, t - 6), src = `/api/matches/${id}/video`, off = 0;
    if (!d.has_video) for (const [a, b] of d.clips) { if (t >= a && t <= b) { from = off + Math.max(0, t - 6 - a); src = `/api/matches/${id}/highlights.mp4?play=1`; break; } off += b - a; }
    const q = $("#ask"), [what, who] = momentText(e, name); q.className = "film"; q.innerHTML = `<video controls autoplay muted src="${src}"></video><div class="row"><b>${what}, ${who} ${clock(e.frame, d.fps)}</b><button>Close</button></div>`;
    const v = $("video", q); v.currentTime = from; v.ontimeupdate = () => { if (v.currentTime > from + 11) { v.pause(); v.ontimeupdate = null; } };
    $("button", q).onclick = () => q.close(); q.onclose = () => { v.pause(); v.removeAttribute("src"); v.load(); q.className = ""; q.innerHTML = ""; }; q.showModal();
  };
  // pick who scored, who set it up, and what happened. e is empty for a goal that was missed completely
  const edit = (e, side) => new Promise(ok => {
    const q = $("#ask"), opts = (v, none) => `<option value="">${none}</option>` + [true, false].map(b => `<optgroup label="${b ? "Bibs" : "Non-bibs"}">${d.players.filter(p => !!p.bib === b).map(p => `<option value="${p.id}" ${p.id === v ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</optgroup>`).join("");
    const kinds = [["goal", "Goal"], ["saved", "Saved"], ["off", "Missed"], ["own", "Own goal"], ...(e ? [["none", "It didn't happen"]] : [])], now = e ? e.type === "own_goal" ? "own" : e.outcome === "blocked" ? "off" : e.outcome : "goal";
    q.innerHTML = `<h2>${e ? `Moment at ${clock(e.frame, d.fps)}` : `Add a goal${side == null ? "" : side ? " for the bibs" : " for the non-bibs"}`}</h2><form><div style="margin-top:1rem"><label>What happened<select name="what">${(e ? kinds : kinds.filter(k => k[0] === "goal" || k[0] === "own")).map(([v, t]) => `<option value="${v}" ${v === now ? "selected" : ""}>${t}</option>`).join("")}</select></label><label><span id="l1">Scorer</span><select name="a">${opts(e?.player_id, "Pick someone")}</select></label><label id="second"><span id="l2">Assist</span><select name="b">${opts(e?.player2_id, "Nobody")}</select></label>${e ? "" : `<label>Time in the video, if you know it<input name="t" placeholder="23:10" pattern="\\d{1,3}:\\d{2}"></label>`}</div><div class="row"><button type="button" data-n>Cancel</button><button class="main">Save</button></div></form>`;
    const f = $("form", q), sync = () => { const w = f.what.value; $("#l1", q).textContent = w === "goal" ? "Scorer" : w === "own" ? "Who scored it" : "Who shot"; $("#l2", q).textContent = w === "saved" ? "Saved by" : "Assist"; $("#second", q).hidden = !["goal", "saved"].includes(w); };
    f.what.onchange = () => { f.b.value = ""; sync(); }; sync(); let saved = false; $("[data-n]", q).onclick = () => q.close(); q.onclose = () => ok(saved);
    f.onsubmit = tryTo(async ev => {
      ev.preventDefault(); const w = f.what.value, a = +f.a.value || null, b = $("#second", q).hidden ? null : +f.b.value || null; if (w !== "none" && !a) return toast("Pick who it was first.");
      const body = w === "none" ? { status: "rejected" } : { type: w === "own" ? "own_goal" : "shot", outcome: w === "own" ? "good" : w, player_id: a, player2_id: b, status: "confirmed" };
      if (e) await api("events/" + e.id, "PATCH", body); else { const [mm, ss] = f.t.value.split(":").map(Number); await api(`matches/${id}/events`, "POST", { ...body, frame: f.t.value ? Math.round((mm * 60 + ss) * d.fps) : -1 }); }
      saved = true; q.close();
    });
    q.showModal();
  });
  const find = x => [...d.events, ...d.maybe].find(e => e.id === +x);
  $$("[data-watch]", el).forEach(b => b.onclick = () => film(find(b.dataset.watch))); $$("[data-fix]", el).forEach(b => b.onclick = act(() => edit(find(b.dataset.fix))));

  // ----- does the score add up? -----
  const [fb, fn] = d.final || [], gap = d.final ? [[true, fb - d.found.bibs], [false, fn - d.found.others]].filter(([, n]) => n) : [], team = b => b ? "bibs" : "non-bibs", s = (n, t) => `${n} ${t}${n === 1 ? "" : "s"}`;
  const isGoal = e => e.type === "shot" && e.outcome === "goal", forSide = b => d.events.filter(e => (isGoal(e) && e.bib === b) || (e.type === "own_goal" && e.bib === !b));
  const row = (e, btn, does) => { const a = name(e.player_id); return `<li><span class="soft">${clock(e.frame, d.fps)}</span>${kit(e.bib)}<span class="grow"><b>${e.player_id ? a : "Not sure who"}</b> <span class="soft">${{ goal: "Scored", saved: "Saved", off: "Missed", blocked: "Blocked" }[e.outcome] || "Own goal"}</span></span>${d.has_video && e.frame >= 0 ? `<button data-look="${e.id}">Watch</button>` : "<span></span>"}<button class="main" data-${does}="${e.id}">${btn}</button></li>`; };
  const part = ([b, n]) => { const near = [...d.events, ...d.maybe].filter(e => e.type === "shot" && e.bib === b && e.outcome !== "goal").sort((x, z) => (z.xg || 0) - (x.xg || 0)).slice(0, 6).sort((x, z) => x.frame - z.frame);
    return n > 0 ? `<div><h3>${s(n, "goal")} missing for the ${team(b)}</h3><p class="soft small">${near.length ? "Did one of these go in?" : "Nothing else looked close, so add it yourself."}</p><ul class="cand">${near.map(e => row(e, "It went in", "in")).join("")}</ul><button data-hand="${+b}" style="margin-top:.6rem">Add a goal myself</button></div>` : `<div><h3>${s(-n, "goal")} too many for the ${team(b)}</h3><p class="soft small">Which one didn't go in?</p><ul class="cand">${forSide(b).map(e => row(e, "Not a goal", "out")).join("")}</ul></div>`; };
  const open = d.final || matchTools.fix === id;      // it works the score out itself, this is only for putting it right
  $("#score", el).innerHTML = open ? `<section class="panel finals"><form><b class="${d.final && !gap.length ? "good" : ""}">${d.final ? gap.length ? "The goals don't match your score yet" : "The goals match your score" : "What was the real score?"}</b><span class="row" style="flex-wrap:nowrap">${kit(true)}<input name="b" type="number" min="0" max="99" value="${fb ?? d.found.bibs}" aria-label="Bibs' goals" required><input name="n" type="number" min="0" max="99" value="${fn ?? d.found.others}" aria-label="Non-bibs' goals" required>${kit(false)}</span><button class="${d.final ? "" : "main"}">${d.final ? "Change" : "Fix it"}</button><button type="button" class="plain" id="ownscore">${d.final ? "Use the score it worked out" : "Cancel"}</button></form>${gap.map(part).join("")}</section>`
    : `<p class="wrong"><button class="plain small" id="fixscore">Score wrong?</button></p>`;
  if ($("#fixscore")) $("#fixscore").onclick = () => { matchTools.fix = id; matchTools(el, d); $("#score input").select(); };
  if ($("#ownscore")) $("#ownscore").onclick = act(() => { matchTools.fix = null; return d.final ? api("matches/" + id, "PATCH", { final: null }) : null; });
  if (open) $("#score form", el).onsubmit = act(e => { e.preventDefault(); return api("matches/" + id, "PATCH", { final: [+e.target.b.value, +e.target.n.value] }); });
  $$("[data-look]", el).forEach(b => b.onclick = () => film(find(b.dataset.look)));
  $$("[data-in]", el).forEach(b => b.onclick = act(() => edit({ ...find(b.dataset.in), outcome: "goal", player2_id: null })));
  $$("[data-out]", el).forEach(b => b.onclick = act(() => { const e = find(b.dataset.out); return api("events/" + e.id, "PATCH", e.type === "own_goal" ? { status: "rejected" } : { outcome: "off", player2_id: null }); }));
  $$("[data-hand]", el).forEach(b => b.onclick = act(() => edit(null, b.dataset.hand === "1")));

  // ----- the video -----
  const size = d.size > 1e9 ? (d.size / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(d.size / 1e6)) + " MB";
  $("#store", el).innerHTML = `<section class="panel"><h2>The video</h2><div class="cols"><div><h3 style="margin-top:.9rem">YouTube</h3>${d.youtube ? `<p class="soft small">Linked. Key moments on the page you share open it at the right second.</p><div class="row"><a class="btn" target="_blank" href="https://youtu.be/${d.youtube}">Open it</a><button class="plain" id="unlink">Remove the link</button></div>`
      : `<p class="soft small">Upload your original video, set it to Unlisted so only people with the link can see it, then paste the link here. YouTube needs a verified phone number for anything over 15 minutes.</p><form><input name="link" placeholder="https://youtu.be/..." aria-label="YouTube link" required><button>Link it</button><a class="btn" target="_blank" href="https://www.youtube.com/upload">Open YouTube</a></form>`}</div>
    <div><h3 style="margin-top:.9rem">Storage</h3>${d.has_video ? `<p class="soft small">CageScore's copy takes up ${size}. Delete it when you're happy with the match. The stats, ratings${d.reel ? " and a highlights video" : ""} stay.</p><div class="row"><button id="drop">Delete the video</button></div>` : `<p class="soft small">The full video's been deleted. The stats${d.clips.length ? " and highlights" : ""} are kept.</p>`}</div></div></section>`;
  if ($("#store form")) $("#store form").onsubmit = act(e => { e.preventDefault(); return api("matches/" + id, "PATCH", { youtube: e.target.link.value }); });
  if ($("#unlink")) $("#unlink").onclick = act(() => api("matches/" + id, "PATCH", { youtube: null }));
  if ($("#drop")) $("#drop").onclick = act(async e => {
    const b = e.currentTarget; if (!await ask("Delete the video?", `This frees ${size}. The stats and ratings stay${d.reel ? ", and it saves the highlights first" : ""}. You won't be able to track this match again or watch it all here. The file you added it from isn't touched.`, "Delete the video", true)) return false;
    b.disabled = true; b.textContent = d.reel ? "Saving the highlights first" : "Deleting"; try { await api(`matches/${id}/video`, "DELETE"); } catch (x) { b.disabled = false; b.textContent = "Delete the video"; throw x; } toast(`Freed ${size}.`);
  });
}

async function route() {
  leave(); leave = () => {}; turn++; shut(); page.was = null;
  const p = location.hash.slice(2).split("/");
  if ($("#ask").open) $("#ask").close(); page.innerHTML = ""; page.scrollTop = 0;
  try {
    if (p[0] === "new") await add(p[1] && +p[1]);
    else if (p[0] === "players") await players();
    else if (p[0] === "teams") await teams(p[1]);
    else if (p[0] === "p") await player(decodeURIComponent(p[1]));
    else if (p[0] === "m") await ({ setup, review, page: matchPage }[p[2]] || matchPage)(+p[1]);
    else await home();
  } catch (e) { nav(); page.innerHTML = `<div class="empty"><h1>That didn't open</h1><p>${esc(e.message)}</p><a class="btn main" href="#/">Back to matches</a></div>`; }
}
window.addEventListener("hashchange", route); theme(document.documentElement.dataset.theme); updates(); squad().catch(() => {}).then(route);
