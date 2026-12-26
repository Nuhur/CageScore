const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const page = $("#page"), desktop = window.cagescoreWindow;      // desktop: only there inside the installed app
let leave = () => {};          // clean-up for the current screen
if (desktop) document.body.classList.add("desktop");

const ICON = {
  plus: "M12 5v14M5 12h14", home: "M3 11 12 4l9 7M5 10v10h5v-6h4v6h5V10", people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7M18 14.5a7 7 0 0 1 4 6.5",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13", play: "M7 4l13 8-13 8z", pause: "M8 5v14M16 5v14", sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19",
  moon: "M20 14A8 8 0 0 1 10 4a8 8 0 1 0 10 10", shirt: "M8 3 3 6l2 5 2-1v11h10V10l2 1 2-5-5-3a4 4 0 0 1-8 0z", film: "M4 5h16v14H4zM8 5v14M16 5v14M4 12h16", back: "M15 5l-7 7 7 7",
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[n]}"/></svg>`;

async function api(path, method = "GET", body) {
  const r = await fetch("/api/" + path, { method, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(typeof d.detail === "string" ? d.detail : "Something went wrong. Try that again.");
  return d;
}
function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("show"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("show"), 4000); }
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

// ---------- frame ----------
function nav(m, on, title) {
  $("#nav").innerHTML = m ? `<span class="where">${esc(m.name)}</span><div class="links">` + [["page", "Match"], ["review", "Review"], ["setup", "Setup"]]
    .filter(([k]) => k === "setup" || m.status === "ready").map(([k, t]) => `<a href="#/m/${m.id}/${k}" class="${k === on ? "on" : ""}">${t}</a>`).join("") + "</div>" : `<span class="where">${title || ""}</span>`;
  rail(m?.id);
}
async function rail(current) {
  const at = location.hash.slice(2).split("/")[0], link = (h, i, t, on) => `<a href="${h}" class="${on ? "on" : ""}">${icon(i)}<span>${t}</span></a>`;
  const top = link("#/", "home", "Matches", !at) + link("#/players", "people", "Players", at === "players" || at === "p") + link("#/teams", "shirt", "Teams", at === "teams");
  if (!$("#rail").children.length) $("#rail").innerHTML = top;
  const { matches } = await api("matches").catch(() => ({ matches: [] }));
  $("#rail").innerHTML = top + (matches.length ? `<div class="head">Recent</div>` + matches.slice(0, 7).map(m => `<a class="mini ${m.id === current ? "on" : ""}" href="${matchLink(m)}"><span class="grow">${esc(m.name)}</span>${m.best ? `<b>${m.score.bibs}:${m.score.others}</b>` : BUSY.includes(m.status) ? `<b>${Math.round(m.progress * 100)}%</b>` : ""}</a>`).join("") : "");
}
const matchLink = m => `#/m/${m.id}/${m.status === "ready" ? (m.best ? "page" : "review") : "setup"}`;
function theme(t) { document.documentElement.dataset.theme = t; try { localStorage.theme = t; } catch {} $("#theme").innerHTML = icon(t === "dark" ? "sun" : "moon"); desktop?.theme(t); }
$("#theme").onclick = () => theme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
$("#railadd").innerHTML = icon("plus") + "<span>Add a match</span>";

// updates: the desktop window finds them, this shows them
function updates() {
  api("version").then(v => $("#ver").innerHTML = `Version ${v.version}${desktop ? ` <button class="plain small" id="check" style="min-height:0;padding:0 .3rem">Check for updates</button>` : ""}`).then(() => { if ($("#check")) $("#check").onclick = () => desktop.check(true); });
  desktop?.onZoom?.(n => toast(`Size ${n}%`));
  desktop?.onUpdate(u => {
    const box = $("#update");
    if (u.state === "downloading") box.innerHTML = `<b>Getting version ${esc(u.version)}</b><div class="pbar"><i style="width:${u.percent || 0}%"></i></div>`;
    else if (u.state === "ready") { box.innerHTML = `<b>Version ${esc(u.version)} is ready</b><button class="main wide">Restart to update</button>`; $("button", box).onclick = () => desktop.install(); }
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
    const last = d.matches.find(m => m.best), busy = d.matches.some(m => BUSY.includes(m.status));
    const load = tryTo(async e => { e.currentTarget.disabled = true; await api("demo", "POST"); toast("Loading the demo match"); rail(); draw(); });
    if (!d.matches.length) {
      page.innerHTML = `<div class="empty"><img src="/static/icon.svg" width="84" height="84" alt=""><h1>Film a game, get your ratings</h1><p>Put a camera up, play your match, then add the video here. You'll get player ratings, a shot map and everyone's stats.</p><div class="row"><a class="btn main" href="#/new">Add a match</a><button id="demo">Try the demo match</button></div></div>`;
      $("#demo").onclick = load; return;
    }
    page.innerHTML = `<div class="home"><div>${last ? `<a class="hero mesh" href="${matchLink(last)}"><div class="row between"><b>${esc(last.name)}</b><span class="soft small">${niceDate(last.played)}</span></div>
        <div class="vs"><div class="side"><span>Bibs</span>${kit(true)}</div><div class="score">${last.score.bibs}<span class="soft" style="font-weight:400"> : </span>${last.score.others}</div><div class="side">${kit(false)}<span>Non-bibs</span></div></div>
        <div class="stars">${last.top.slice(0, 4).map(p => `<span>${face(p)}${esc(p.name)} ${rate(p.rating)}</span>`).join("")}</div></a>` : ""}
      <div class="fixtures">${d.matches.map(m => `<a class="fixture" href="${matchLink(m)}"><span class="small" style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${m.best ? `${esc(m.name)}<br>` : ""}<span class="soft">${niceDate(m.played)}</span></span>${m.best ? `<b class="l">Bibs</b><span class="score">${m.score.bibs} : ${m.score.others}</span><b>Non-bibs</b><span class="row more" style="flex-wrap:nowrap"><span class="grow small soft" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.best.name)}</span>${rate(m.best.rating)}</span>`
        : `<b style="grid-column:span 2">${esc(m.name)}</b><span class="small soft" style="grid-column:span 2">${BUSY.includes(m.status) ? `${esc(m.message)}<span class="pbar" style="display:block;margin-top:.35rem"><i style="width:${m.progress * 100}%"></i></span>` : m.status === "ready" ? "Ready for you to review" : m.status === "failed" ? esc(m.message) : "Needs setting up"}</span>`}
        <button class="icon" data-del="${m.id}" aria-label="Delete ${esc(m.name)}">${icon("trash")}</button></a>`).join("")}</div>
      <button class="plain small" id="demo" style="margin-top:.7rem">Load the demo match</button></div>
      <section class="panel"><div class="row between"><h2>Top rated</h2>${d.season.length ? `<a href="#/players" class="small soft">Everyone</a>` : ""}</div>${d.season.length ? `<div style="margin-top:.7rem">${d.season.slice(0, 8).map((p, i) => `<a class="leader" href="#/p/${encodeURIComponent(p.name.toLowerCase())}"><span class="soft">${i + 1}</span>${face({ name: p.name })}<span><b style="font-weight:600">${esc(p.name)}</b><br><span class="soft small">${p.games} ${p.games === 1 ? "game" : "games"}, ${p.goals} ${p.goals === 1 ? "goal" : "goals"}</span></span>${rate(p.rating)}</a>`).join("")}</div>` : `<p class="soft small" style="margin-top:.5rem">Fills up once you've counted some moments in a match.</p>`}</section></div>`;
    $("#demo").onclick = load;
    $$("[data-del]").forEach(b => b.onclick = tryTo(async e => { e.preventDefault(); e.stopPropagation(); if (await ask("Delete this match?", "The video and ratings are removed from CageScore. Your original video file isn't touched.", "Delete", true)) { await api("matches/" + b.dataset.del, "DELETE"); rail(); draw(); } }));
    clearTimeout(timer); if (busy) timer = setTimeout(() => { rail(); draw(); }, 1500);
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
const SHAPES = ["3-2-1", "2-3-1", "2-2-2", "3-1-2", "1-3-2"], LINES = ["DEF", "MID", "ATT"], DEEP = { GK: .055, DEF: .17, MID: .3, ATT: .42 };
const spotsOf = shape => [[DEEP.GK, .5, "GK"], ...shape.split("-").flatMap((n, l) => ({ 1: [.5], 2: [.3, .7], 3: [.19, .5, .81] })[n].map(y => [DEEP[LINES[l]], y, LINES[l]]))];
const PREFER = { DEF: ["DEF", "GK", "MID", "ATT"], MID: ["MID", "ATT", "DEF", "GK"], ATT: ["ATT", "MID", "DEF", "GK"] };
const freeSlot = (line, side, shape, pos) => { const S = spotsOf(shape); for (const want of PREFER[pos] || ["MID", "DEF", "ATT", "GK"]) for (let i = 0; i < 7; i++) if (S[i][2] === want && !line[side + i]) return side + i; return null; };
// Lines a side up in a formation: everyone in the role they're asked for first, then the gaps
function arrange(line, side, shape, role) {
  const ps = [0, 1, 2, 3, 4, 5, 6].map(i => line[side + i]).filter(Boolean), out = { ...line }, S = spotsOf(shape); for (let i = 0; i < 7; i++) delete out[side + i];
  const left = ps.filter(id => { const i = S.findIndex(([, , p], i) => p === role(id) && !out[side + i]); if (i < 0) return true; out[side + i] = id; return false; });
  for (const id of left) out[freeSlot(out, side, shape, role(id))] = id;
  return out;
}
async function teams() {
  nav(null, null, "Teams");
  let [list, { slots: line, shapes }] = await Promise.all([squad(), api("lineup")]), sel = null;
  list = list.filter(p => p.id); const who = id => list.find(p => p.id === id);
  if (!list.length) { page.innerHTML = `<div class="empty"><h1>Add your players first</h1><p>Once they're on the Players page you can drag them into teams here.</p><a class="btn main" href="#/players">Go to players</a></div>`; return; }
  const mini = (p, bib) => `<span class="mini ${metal(p.card.overall)}"><i>${p.card.overall}</i>${bib ? kit(true) : ""}<span class="who">${PHOTO[p.name.toLowerCase()] ? `<img src="${PHOTO[p.name.toLowerCase()]}" alt="">` : initials(p.name)}</span><span class="nm">${esc(p.name)}</span></span>`;
  const save = tryTo(async (next, shape = {}) => { const old = [line, shapes]; line = next; shapes = { ...shapes, ...shape }; sel = null; draw(); try { await api("lineup", "PUT", { slots: line, shapes }); } catch (e) { [line, shapes] = old; draw(); throw e; } });
  const role = k => spotsOf(shapes[k[0]])[+k[1]][2], posOf = id => who(id)?.position;
  // someone already in a team, dragged to another part of their own half: what formation would that make?
  function shift(id, side, deep) {
    const from = slotOf(id); if (from?.[0] !== side) return null;
    const was = role(from), to = deep < .11 ? "GK" : deep < .235 ? "DEF" : deep < .36 ? "MID" : "ATT"; if (was === to) return null;
    if (was === "GK" || to === "GK") return { keeper: true };
    const n = shapes[side].split("-").map(Number); n[LINES.indexOf(was)]--; n[LINES.indexOf(to)]++; const shape = n.join("-");
    return { shape, to, ok: SHAPES.includes(shape) };
  }
  const slotOf = id => Object.keys(line).find(k => line[k] === id);
  // to: a slot, "b" or "n" for anywhere on that side, or "out"
  function move(id, to, deep) {
    const from = slotOf(id), next = { ...line }, s = to.length === 1 && deep != null && shift(id, to, deep);
    if (s?.keeper) to += deep < .11 ? 0 : [1, 2, 3, 4, 5, 6].find(i => role(to + i) === (deep < .235 ? "DEF" : deep < .36 ? "MID" : "ATT"));      // the keeper swaps with someone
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
    const L = 44.4, W = L / 1.86, n = side => Object.keys(line).filter(k => k[0] === side).length, out = list.filter(p => !slotOf(p.id));
    const spots = ["b", "n"].map(side => spotsOf(shapes[side]).map(([x, y, t], i) => { const k = side + i, p = who(line[k]); return `<button class="spot ${p ? "" : "empty"} ${sel && p?.id === sel ? "sel" : ""}" data-slot="${k}" ${p ? `data-id="${p.id}"` : ""} style="left:${(side === "b" ? x : 1 - x) * 100}%;top:${(side === "b" ? y : 1 - y) * 100}%" aria-label="${side === "b" ? "Bibs" : "Non-bibs"} ${t}, ${p ? esc(p.name) : "empty"}">${p ? mini(p, side === "b") : t}</button>`; }).join("")).join("");
    const pickShape = side => `<select data-shape="${side}" aria-label="${side === "b" ? "Bibs" : "Non-bibs"} formation">${SHAPES.map(x => `<option ${x === shapes[side] ? "selected" : ""}>${x}</option>`).join("")}</select>`;
    page.innerHTML = `<div class="teamhead"><h2>${kit(true)}Bibs <span class="soft">${n("b")}</span>${pickShape("b")}</h2><div class="row"><button id="tidy" ${n("b") + n("n") ? "" : "disabled"}>Auto arrange</button><button class="plain" id="wipe" ${n("b") + n("n") ? "" : "disabled"}>Clear</button></div><h2>${pickShape("n")}Non-bibs <span class="soft">${n("n")}</span>${kit(false)}</h2></div>
      <div class="pickers"><div class="field"><svg viewBox="0 0 ${L} ${W}" preserveAspectRatio="none" aria-hidden="true">${pitchLines(L, W, 3.7)}</svg><div class="half" data-side="b"></div><div class="half" data-side="n"></div>${spots}<div class="says" role="status"></div></div>
      <section class="panel pool" data-side="out"><p class="soft small">Drag someone onto a team and they go to their position. Drop them on another player to swap. Drag someone forward or back to change the formation. Drag them back here to take them out.</p>${POS.map(([k, t]) => { const ps = out.filter(p => (p.position || null) === k); return ps.length ? `<h3>${t}</h3><div class="names">${ps.map(p => `<button data-id="${p.id}" class="${p.id === sel ? "sel" : ""}"><b>${p.card.overall}</b>${esc(p.name)}</button>`).join("")}</div>` : ""; }).join("")}</section></div>`;
    $("#tidy").onclick = () => save(arrange(arrange(line, "b", shapes.b, posOf), "n", shapes.n, posOf));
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

// ---------- add a match ----------
function add() {
  nav(null, null, "Add a match");
  const sizes = { "Our pitch": [44.4, 27, 3.7], "5-a-side": [36, 24, 3.66], "7-a-side": [55, 37, 3.66], "11-a-side": [100, 64, 7.32] };
  page.innerHTML = `<form class="form stack">
    <label class="drop panel">${icon("film")}<b id="fname">Drop the match video here</b><span class="soft small" id="fsub">or click to choose a file</span><input type="file" accept="video/*,.mkv,.mts" required aria-label="Match video"></label>
    <section class="panel stack"><div class="two"><label>Match name<input name="name" placeholder="Saturday at the cage" maxlength="80"></label><label>Date<input type="date" name="played" value="${new Date().toLocaleDateString("en-CA")}"></label></div>
    <div><span class="soft small">Where was the camera?</span><div class="seg" style="display:flex;margin-top:.3rem"><button type="button" class="grow on" data-view="end">Behind a goal</button><button type="button" class="grow" data-view="corner">In a corner</button><button type="button" class="grow" data-view="side">On the sideline</button></div><input type="hidden" name="view" value="end"></div>
    <div><span class="soft small">Pitch size</span><div class="seg" style="display:flex;margin-top:.3rem">${Object.keys(sizes).map((k, i) => `<button type="button" data-s="${k}" class="grow ${i ? "" : "on"}">${k}</button>`).join("")}</div></div>
    <div class="three"><label>Length (m)<input name="length" type="number" step="any" value="44.4" required></label><label>Width (m)<input name="width" type="number" step="any" value="27" required></label><label>Goal width (m)<input name="goal_width" type="number" step="any" value="3.7" required></label></div>
    <p class="soft small">Length is goal to goal. Shot distances depend on these, so use the real size if you know it.</p></section>
    <div id="up" hidden><div class="pbar"><i></i></div><p class="soft small" style="margin-top:.5rem">Copying the video in. Stay on this page until it's done.</p></div>
    <button class="main wide" style="min-height:46px">Add match</button></form>`;
  const f = $("form"), file = $("[type=file]", f), drop = $(".drop", f);
  const picked = () => { const v = file.files[0]; if (!v) return; $("#fname").textContent = v.name; $("#fsub").textContent = v.size > 1e9 ? (v.size / 1e9).toFixed(1) + " GB" : Math.max(1, Math.round(v.size / 1e6)) + " MB"; };
  file.onchange = picked;
  drop.ondragover = e => { e.preventDefault(); drop.classList.add("over"); }; drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove("over"); if (e.dataTransfer.files.length) { file.files = e.dataTransfer.files; picked(); } };
  $$("[data-view]").forEach(b => b.onclick = () => { $$("[data-view]").forEach(x => x.classList.toggle("on", x === b)); $("[name=view]", f).value = b.dataset.view; });
  $$("[data-s]").forEach(b => b.onclick = () => { $$("[data-s]").forEach(x => x.classList.toggle("on", x === b)); ["length", "width", "goal_width"].forEach((n, i) => $(`[name=${n}]`, f).value = sizes[b.dataset.s][i]); });
  let xhr; leave = () => xhr?.abort();
  f.onsubmit = tryTo(async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f)), btn = $("button.main", f);
    btn.disabled = true;
    try {
      const { id } = await api("matches", "POST", v);
      $("#up").hidden = false;
      await new Promise((ok, no) => {
        xhr = new XMLHttpRequest(); xhr.open("PUT", `/api/matches/${id}/video`);
        xhr.upload.onprogress = p => $("#up i").style.width = 100 * p.loaded / p.total + "%";
        xhr.onload = () => xhr.status < 300 ? ok() : no(new Error("The video couldn't be saved. Check you have enough disk space.")); xhr.onerror = () => no(new Error("The copy stopped. Try again.")); xhr.send(file.files[0]);
      });
      location.hash = `#/m/${id}/setup`;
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

// ---------- setup ----------
async function setup(id) {
  let s = await api("matches/" + id), m = s.match, timer;
  nav(m, "setup");
  if (["new", "failed"].includes(m.status)) {
    page.innerHTML = `<div class="empty"><h1>This match has no video</h1><p>${esc(m.message || "The video didn't finish copying.")}</p><p>Delete it from the matches list and add it again.</p><a class="btn main" href="#/">Back to matches</a></div>`; return;
  }
  if (["converting", "analysing"].includes(m.status)) {
    page.innerHTML = `<div class="empty"><h1>${m.status === "converting" ? "Getting the video ready" : "Finding everyone"}</h1><p id="msg"></p><div class="pbar" style="width:min(460px,70vw)"><i></i></div><p class="soft">You can leave this page. Just keep the app running.</p></div>`;
    const poll = tryTo(async () => { m = (await api("matches")).matches.find(x => x.id === id) || m; if (!$("#msg")) return; $("#msg").textContent = m.message; $(".pbar i").style.width = m.progress * 100 + "%"; if (["converting", "analysing"].includes(m.status)) timer = setTimeout(poll, 1200); else m.status === "ready" ? location.hash = `#/m/${id}/review` : route(); });
    leave = () => clearTimeout(timer); poll(); return;
  }
  const L = m.length, W = m.width, G = m.goal_width;
  const spots = { corner_far_left: [0, 0, "far left corner"], half_far: [L / 2, 0, "halfway line, far side"], corner_far_right: [L, 0, "far right corner"], left_post_far: [0, W / 2 - G / 2, "left goal, far post"], left_post_near: [0, W / 2 + G / 2, "left goal, near post"], centre: [L / 2, W / 2, "centre spot"], right_post_far: [L, W / 2 - G / 2, "right goal, far post"], right_post_near: [L, W / 2 + G / 2, "right goal, near post"], corner_near_left: [0, W, "near left corner"], half_near: [L / 2, W, "halfway line, near side"], corner_near_right: [L, W, "near right corner"] };
  const end = m.view !== "side", turn = `matrix(0 -1 1 0 0 ${L})`;      // behind a goal, the diagram stands upright like the video
  if (end) { const t = { corner_far_left: "near left corner", corner_near_left: "near right corner", corner_far_right: "far left corner", corner_near_right: "far right corner", half_far: "halfway line, left side", half_near: "halfway line, right side", left_post_far: "near goal, left post", left_post_near: "near goal, right post", right_post_far: "far goal, left post", right_post_near: "far goal, right post" }; for (const k in t) spots[k][2] = t[k]; }
  const order = m.view === "corner" ? ["corner_far_right", "corner_near_right", "corner_near_left", "corner_far_left", "half_far", "half_near", "left_post_far", "left_post_near", "right_post_far", "right_post_near", "centre"] : end ? ["corner_far_right", "corner_near_right", "half_far", "half_near", "left_post_far", "left_post_near", "right_post_far", "right_post_near", "centre", "corner_far_left", "corner_near_left"] : Object.keys(spots);
  let marks = { ...(m.corners || {}) }, mode = "mark", cur = order.find(k => !marks[k]), err = "", bibRgb = null, mouse = null;
  page.innerHTML = `<div class="work"><div id="vid"></div><aside class="side panel"><ol class="steps">
    <li><h2>Mark the pitch</h2>${m.view === "corner" ? `<p class="small soft">The goal nearest the camera is at the bottom.</p>` : ""}<p class="small" id="hint"></p><svg class="marks" viewBox="${-L * .06} ${-L * .06} ${(end ? W : L) + L * .12} ${(end ? L : W) + L * .12}" style="max-height:340px"></svg><p class="small" id="fit"></p><button class="plain" id="clear" style="margin-left:-.5rem">Clear all points</button></li>
    <li><h2>Pick the bib colour</h2><div class="row"><span class="swatch"></span><button id="bib">Click a bib in the video</button></div></li>
    <li><h2>Which way are the bibs attacking?</h2><div class="seg">${end ? `<button data-d="right">Away from the camera</button><button data-d="left">Towards it</button>` : `<button data-d="left">Left</button><button data-d="right">Right</button>`}</div><div class="row small"><button data-t="switch_frame">Teams swap ends here</button><span></span></div></li>
    <li><h2>Cut out the warm-up</h2><div class="row small"><button data-t="start_frame">Game starts here</button><span></span></div><div class="row small"><button data-t="end_frame">Game ends here</button><span></span></div></li>
    <li><button class="main" id="go"></button>${m.message ? `<p class="bad small">${esc(m.message)}</p>` : ""}</li></ol></aside></div>`;
  const P = new Player($("#vid"), m, s.fps, x => {
    const u = m.w / 1280;
    if (s.outline && Object.keys(marks).length > 3 && !err) for (const [k, c] of [["lines", "#fff"], ["goals", "#1fd36e"]]) for (const l of s.outline[k]) { x.beginPath(); l.forEach((p, i) => i ? x.lineTo(...p) : x.moveTo(...p)); x.strokeStyle = c; x.globalAlpha = .8; x.lineWidth = (k === "goals" ? 5 : 2) * u; x.stroke(); x.globalAlpha = 1; }
    for (const [k, p] of Object.entries(marks)) { x.beginPath(); x.arc(...p, 7 * u, 0, 7); x.strokeStyle = k === cur && mode === "mark" ? "#1fd36e" : "#fff"; x.lineWidth = 3 * u; x.stroke(); x.beginPath(); x.arc(...p, 1.5 * u, 0, 7); x.fillStyle = "#fff"; x.fill(); }
    if (mouse) { const [mx, my] = mouse, z = $(".loupe").getContext("2d"), r = 26 * u; z.fillStyle = "#000"; z.fillRect(0, 0, 180, 180); z.drawImage(P.v, mx - r, my - r, 2 * r, 2 * r, 0, 0, 180, 180); z.strokeStyle = "#1fd36e"; z.beginPath(); z.moveTo(90, 60); z.lineTo(90, 120); z.moveTo(60, 90); z.lineTo(120, 90); z.stroke(); }
  });
  const loupe = document.createElement("canvas"); loupe.className = "loupe"; loupe.width = loupe.height = 180; loupe.hidden = true; $(".screen").append(loupe);
  P.c.onpointermove = e => { mouse = P.at(e); const r = P.c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; loupe.hidden = false; loupe.style.left = (x > r.width - 230 ? x - 210 : x + 30) + "px"; loupe.style.top = Math.max(0, Math.min(r.height - 186, y - 90)) + "px"; };
  P.c.onpointerleave = () => { mouse = null; loupe.hidden = true; };
  if (m.start_frame) P.seek(m.start_frame);
  const n = () => Object.keys(marks).length;
  const draw = () => {
    $("#hint").textContent = mode !== "mark" ? "Pick a point on the diagram to go back to marking." : cur ? `Click the ${spots[cur][2]} in the video. If it's out of shot, pick a different point below.` : "Every point is marked.";
    $("#fit").textContent = err || (n() < 4 ? `${n()} of at least 4 marked. Spread them out.` : "The white lines should sit on the real pitch lines. Add more points or redo any that are off."); $("#fit").className = "small" + (err ? " bad" : "");
    $(".marks").innerHTML = `<g transform="${end ? turn : ""}">` + pitchLines(L, W, G) + Object.entries(spots).map(([k, [x, y, t]]) => `<g data-k="${k}" tabindex="0" role="button" aria-label="${t}${marks[k] ? ", marked" : ""}"><circle cx="${x}" cy="${y}" r="${L * .028}" fill="${k === cur && mode === "mark" ? "#1fd36e" : marks[k] ? "#fff" : "#10352c"}" stroke="#fff" stroke-width="${L * .006}"/></g>`).join("") + "</g>";
    $$(".marks g[data-k]").forEach(g => { g.onclick = () => { cur = g.dataset.k; mode = "mark"; draw(); }; g.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); g.onclick(); } }; });
    $("#bib").classList.toggle("on", mode === "bib"); $("#bib").textContent = mode === "bib" ? "Now click someone's bib" : m.bib_lab ? "Pick again" : "Click a bib in the video";
    if (bibRgb) $(".swatch").style.background = `rgb(${bibRgb})`; else if (m.bib_lab) { const [l, a, b] = m.bib_lab; $(".swatch").style.background = `lab(${l / 2.55}% ${a - 128} ${b - 128})`; }
    $$("[data-d]").forEach(b => b.classList.toggle("on", m.bibs_attack === b.dataset.d));
    $$("[data-t]").forEach(b => { const v = m[b.dataset.t], el = b.nextElementSibling; el.innerHTML = v ? `${clock(v, s.fps)} <button class="plain">Remove</button>` : `<span class="soft">${b.dataset.t === "switch_frame" ? "They don't swap" : b.dataset.t === "start_frame" ? "Start of the video" : "End of the video"}</span>`; const q = $("button", el); if (q) q.onclick = () => save({ [b.dataset.t]: null }); });
    $("#go").textContent = m.status === "ready" ? "Find everyone again" : "Find everyone"; $("#go").disabled = n() < 4 || !!err || !m.bib_lab;
  };
  const save = tryTo(async b => { s = await api("matches/" + id, "PATCH", b); m = s.match; draw(); });
  const saveMarks = async () => { err = ""; if (n() >= 4) try { s = await api("matches/" + id, "PATCH", { corners: marks }); m = s.match; } catch (e) { err = e.message; } draw(); };
  P.c.onclick = tryTo(async e => {
    const p = P.at(e);
    if (mode === "bib") { const r = await api(`matches/${id}/bib-colour`, "POST", { frame: P.frame, x: p[0], y: p[1] }); bibRgb = r.rgb; m.bib_lab = r.bib_lab; mode = "mark"; draw(); return; }
    if (!cur) return; marks[cur] = p; cur = order.find(k => !marks[k]); await saveMarks();
  });
  $("#clear").onclick = () => { marks = {}; cur = order[0]; err = ""; draw(); };
  $("#bib").onclick = () => { mode = mode === "bib" ? "mark" : "bib"; draw(); };
  $$("[data-d]").forEach(b => b.onclick = () => save({ bibs_attack: b.dataset.d }));
  $$("[data-t]").forEach(b => b.onclick = () => save({ [b.dataset.t]: P.frame }));
  $("#go").onclick = tryTo(async () => { if (m.status === "ready" && !await ask("Start again?", "It goes back through the video from scratch. Names and moments in this match will be lost.", "Start again", true)) return; await api(`matches/${id}/analyse`, "POST"); route(); });
  leave = () => P.end(); draw();
}

// ---------- review ----------
const KIND = { shot: "Shot", pass: "Pass", dribble: "Dribble", tackle: "Tackle", interception: "Interception", error: "Mistake", own_goal: "Own goal" };
const RESULT = { shot: [["goal", "Goal"], ["saved", "Saved"], ["off", "Off target"], ["blocked", "Blocked"]], pass: [["good", "Reached a team mate"], ["bad", "Misplaced"]], dribble: [["good", "Got past them"], ["bad", "Lost the ball"]] };
const labelAt = (ls, f) => { let r = null; for (const [a, p] of ls || []) if (a <= f) r = p; return r; };

async function review(id) {
  let s = await api("matches/" + id), m = s.match;
  if (m.status !== "ready") { location.hash = `#/m/${id}/setup`; return; }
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

  const P = new Player($("#vid"), m, s.fps, (x, f) => {
    const S = sample(f), u = m.w / 1280, now = s.events.find(e => e.id === open);
    g.clearRect(0, 0, map.width, map.height); if (lines.complete) g.drawImage(lines, 0, 0);
    const M = (a, b) => end ? [pad + b * scale, pad + (L - a) * scale] : [pad + a * scale, pad + b * scale];
    if (now?.type === "shot" && now.x != null) { g.strokeStyle = "#fff"; g.lineWidth = 3; g.setLineDash([8, 7]); g.beginPath(); g.moveTo(...M(now.x, now.y)); g.lineTo(...M(now.goal_x ?? L, W / 2)); g.stroke(); g.setLineDash([]); g.beginPath(); g.arc(...M(now.x, now.y), 9, 0, 7); g.stroke(); }
    if (!S) return;
    for (const [t, x1, y1, x2, y2, X, Y] of S[1]) {
      const bib = s.bibs[t], p = person(labelAt(s.labels[t], f)), hot = focus.includes(t), none = labelAt(s.labels[t], f) == null && (s.labels[t] || []).length;
      if (none && !hot) continue;
      x.strokeStyle = hot ? "#fff" : bib ? "#4be04f" : "#e6ecf4"; x.lineWidth = (hot ? 4 : 2) * u; x.beginPath(); x.ellipse((x1 + x2) / 2, y2, (x2 - x1) * .7, (x2 - x1) * .25, 0, 0, 7); x.stroke();
      if (hot) x.strokeRect(x1 - 4 * u, y1 - 4 * u, x2 - x1 + 8 * u, y2 - y1 + 8 * u);
      const T = p ? p.name : hot ? "Who?" : "?"; x.font = `600 ${13 * u}px Archivo,sans-serif`; const w = x.measureText(T).width + 8 * u; x.fillStyle = bib ? "#4be04f" : "#e6ecf4"; x.fillRect((x1 + x2) / 2 - w / 2, y1 - 22 * u, w, 17 * u); x.fillStyle = bib ? "#06210a" : "#10151c"; x.textAlign = "center"; x.fillText(T, (x1 + x2) / 2, y1 - 9 * u);
      const [a, b] = M(X, Y); g.beginPath(); g.arc(a, b, k, 0, 7); g.fillStyle = bib ? "#4be04f" : "#e6ecf4"; g.fill(); if (hot) { g.strokeStyle = "#fff"; g.lineWidth = 5; g.stroke(); }
      g.fillStyle = bib ? "#06210a" : "#10151c"; g.font = `600 30px Archivo,sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(p ? p.number : "?", a, b + 1); if (p) { g.font = `26px Archivo,sans-serif`; g.fillStyle = "#fff"; g.fillText(p.name, a, b + k + 18); }
    }
    if (S[2]) { g.beginPath(); g.arc(...M(...S[2]), 12, 0, 7); g.fillStyle = "#fff"; g.fill(); g.strokeStyle = "#e6ecf4"; g.lineWidth = 2; g.stroke(); }
  });
  const set = d => { s = d; draw(); }, go = f => tryTo(async (...a) => set(await f(...a)));
  const closePick = () => { pick?.remove(); pick = null; };
  const nameIt = go(async (track, frame, player_id) => { closePick(); return api(`matches/${id}/name`, "POST", { track, frame, player_id }); });

  // click a player in the video to say who they are
  P.c.onclick = e => {
    closePick(); const [cx, cy] = P.at(e), f = P.frame, S = sample(f); if (!S) return;
    const hit = S[1].filter(q => cx > q[1] - 12 && cx < q[3] + 12 && cy > q[2] - 12 && cy < q[4] + 12).sort((a, b) => Math.abs((a[1] + a[3]) / 2 - cx) - Math.abs((b[1] + b[3]) / 2 - cx))[0]; if (!hit) return;
    P.v.pause(); focus = [hit[0]]; const side = s.players.filter(p => !!p.bib === s.bibs[hit[0]]);
    if (!s.players.length) { toast("Add everyone's names on the right first."); tab = "people"; draw(); return; }
    pick = document.createElement("div"); pick.className = "pick"; const r = P.c.getBoundingClientRect(), left = Math.min(e.clientX - r.left + 14, r.width - 230), h = 60 + s.players.length * 36;
    pick.innerHTML = `<p class="small soft" style="padding:0 .4rem">From here on, this is</p>` + [...side, ...s.players.filter(p => !side.includes(p))].map(p => `<button data-p="${p.id}">${chip(p)}${esc(p.name)}</button>`).join("") + `<button data-p="">Not a player</button>`;
    pick.style.cssText = `left:${left}px;top:${Math.max(6, Math.min(e.clientY - r.top, r.height - h))}px`; $("#vid").style.position = "relative"; $("#vid").append(pick);
    $$("button", pick).forEach(b => b.onclick = () => nameIt(hit[0], f, b.dataset.p ? +b.dataset.p : null)); $("button", pick).focus();
  };
  map.onclick = go(async e => { const ev = s.events.find(x => x.id === open); if (ev?.type !== "shot") return s; const r = map.getBoundingClientRect(), z = map.width / r.width; const u = ((e.clientX - r.left) * z - pad) / scale, v = ((e.clientY - r.top) * z - pad) / scale, [x, y] = end ? [L - v, u] : [u, v]; return api("events/" + ev.id, "PATCH", { x: Math.max(0, Math.min(L, x)), y: Math.max(0, Math.min(W, y)) }); });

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
    const live = s.events.filter(e => e.status !== "rejected"), L = live.filter(e => e.type === kind), wait = L.filter(e => e.status === "suggested" && e.player_id), opts = (v, none) => `<option value="">${none}</option>` + s.players.map(p => `<option value="${p.id}" ${p.id === v ? "selected" : ""}>${esc(p.name)}</option>`).join("");
    const second = e => ({ shot: e.outcome === "goal" ? "Assist" : e.outcome === "saved" ? "Saved by" : null, pass: "To", dribble: "Against", tackle: "Ball won from", interception: "Pass by" })[e.type];
    $("#body").innerHTML = `${s.questions.some(q => q.needed) ? `<p class="small soft" style="margin-bottom:.8rem">${s.questions.filter(q => q.needed).length} name checks left in Who's who. Doing those first means fewer fixes here.</p>` : ""}
      <div class="kinds">${Object.keys(KIND).map(t => `<button data-kind="${t}" class="${t === kind ? "on" : ""}">${KIND[t]}<b>${live.filter(e => e.type === t).length}</b></button>`).join("")}</div>
      <div class="row" style="margin:.9rem 0"><button data-new="${kind}">Add ${/^[io]/.test(kind) ? "an" : "a"} ${KIND[kind].toLowerCase()} at this time</button>${wait.length > 1 && kind !== "shot" ? `<button id="all">Accept all ${wait.length}</button>` : ""}</div>
      ${L.map(e => `<div class="moment ${e.id === open ? "open" : ""}"><button data-e="${e.id}" aria-expanded="${e.id === open}"><span class="soft">${clock(e.frame, s.fps)}</span><span>${say(e)}</span><span class="tag ${e.status === "confirmed" ? "ok" : ""}">${e.status === "confirmed" ? "Counted" : "Check"}</span></button>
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
    const left = s.questions.filter(q => all || q.needed).length, un = s.events.filter(e => e.status === "suggested").length;
    $("[data-tab=people]").textContent = `Who's who${left ? ` (${left})` : ""}`; $("[data-tab=moments]").textContent = `Moments${un ? ` (${un})` : ""}`;
    $$("[data-tab]").forEach(b => { b.classList.toggle("on", b.dataset.tab === tab); b.onclick = () => { tab = b.dataset.tab; asked = null; focus = []; draw(); }; });
    $$(".track i").forEach(i => i.remove()); for (const e of s.events) if (e.status !== "rejected" && e.type !== "pass") { const i = document.createElement("i"); i.className = (e.type === "shot" ? "shot " : "") + (e.status === "confirmed" ? "done" : ""); i.style.left = 100 * e.frame / m.frames + "%"; i.title = KIND[e.type]; $(".track").append(i); }
    tab === "people" ? people() : moments();
  }
  const keys = e => {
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
  nav(s.match, "page");
  if (!s.players.length || !d.events.length) { page.innerHTML = `<div class="empty"><h1>No ratings yet</h1><p>${s.players.length ? "Count some moments and the ratings will show up here." : "Name the players first, then go through the moments."}</p><a class="btn main" href="#/m/${id}/review">Go to review</a></div>`; return; }
  renderReport(page, d, false);
}

async function route() {
  leave(); leave = () => {};
  const p = location.hash.slice(2).split("/");
  if ($("#ask").open) $("#ask").close(); page.innerHTML = ""; page.scrollTop = 0;
  try {
    if (p[0] === "new") add();
    else if (p[0] === "players") await players();
    else if (p[0] === "teams") await teams();
    else if (p[0] === "p") await player(decodeURIComponent(p[1]));
    else if (p[0] === "m") await ({ setup, review, page: matchPage }[p[2]] || matchPage)(+p[1]);
    else await home();
  } catch (e) { nav(); page.innerHTML = `<div class="empty"><h1>That didn't open</h1><p>${esc(e.message)}</p><a class="btn main" href="#/">Back to matches</a></div>`; }
}
window.addEventListener("hashchange", route); theme(document.documentElement.dataset.theme); updates(); squad().catch(() => {}).then(route);
