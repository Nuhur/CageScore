// The match page. Also gets copied into the shareable file, so it stands alone.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const clock = (f, fps) => { if (f < 0) return ""; const s = Math.floor(f / fps); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
// 6.0 is where everyone starts, so it's a neutral grey rather than a warning colour
const rateColour = r => r >= 9 ? "#3b6cf0" : r >= 8 ? "#0b8577" : r >= 7 ? "#25843f" : r >= 6.5 ? "#e0b13a" : r >= 6 ? "#5a6b7d" : "#cf3f3f";
const rate = r => `<span class="rate ${r >= 6.5 && r < 7 ? "dark" : ""}" style="background:${rateColour(r)}">${r.toFixed(1)}</span>`;
const initials = n => { const w = String(n).trim().split(/\s+/); return esc(((w[0] || "?")[0] + (w[1] ? w[1][0] : (w[0] || "")[1] || "")).toUpperCase()); };
const PHOTO = {};         // name in small letters: picture address, filled in by the app
const face = (p, big) => { const pic = PHOTO[String(p.name).toLowerCase()]; return `<span class="face ${p.bib == null ? "" : p.bib ? "bib" : "non"} ${big ? "big" : ""} ${pic ? "pic" : ""}">${pic ? `<img src="${pic}" alt="">` : initials(p.name)}</span>`; };
const chip = p => `<span class="chip ${p.bib ? "bib" : "non"}">${p.number}</span>`;
const BIB = "M-1-1.15h.5a.5.5 0 0 0 1 0h.5v.9a.6.6 0 0 0 .35.5v1.1h-2.7v-1.1a.6.6 0 0 0 .35-.5z";
const kit = bib => `<svg class="kit" viewBox="-1.5 -1.4 3 3" aria-hidden="true">${bib ? `<path class="b" d="${BIB}"/>` : `<path class="n" d="M-.55-1.15a.6.4 0 0 0 1.1 0l.85.45-.3.8-.35-.12v1.4h-1.5v-1.4l-.35.12-.3-.8z"/>`}</svg>`;
const niceDate = d => { const t = new Date(d + "T12:00"); return isNaN(t) ? esc(d) : t.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); };

function pitchLines(L, W, G) {
  const box = Math.min(L * .16, 16.5), half = Math.min(W * .3, 20), n = 10;
  return `<g>${Array.from({ length: n }, (_, i) => i % 2 ? `<rect x="${L / n * i}" width="${L / n}" height="${W}" fill="#fff" opacity=".025"/>` : "").join("")}</g><g fill="none" stroke="#fff" stroke-opacity=".42" stroke-width="${L / 300}">
    <rect width="${L}" height="${W}"/><path d="M${L / 2} 0V${W}"/><circle cx="${L / 2}" cy="${W / 2}" r="${W * .125}"/>
    <rect y="${W / 2 - half}" width="${box}" height="${half * 2}"/><rect x="${L - box}" y="${W / 2 - half}" width="${box}" height="${half * 2}"/>
    <path stroke-opacity=".95" stroke-width="${L / 110}" d="M0 ${W / 2 - G / 2}v${G}M${L} ${W / 2 - G / 2}v${G}"/></g>`;
}

// One picture with the score, everyone's rating and the highlights
async function matchPicture(d) {
  await Promise.all([400, 600, 800].map(w => document.fonts.load(`${w} 40px Archivo`)));
  const X = 1080, pad = 56, sides = [true, false].map(b => d.players.filter(p => !!p.bib === b)), rows = Math.max(...sides.map(s => s.length), 1);
  const awards = (d.awards || []).slice(0, 6), top = 372, rowH = 84, talkY = top + rows * rowH + 40, Y = talkY + (awards.length ? 66 + Math.ceil(awards.length / 2) * 118 : 0) + 74;
  const c = document.createElement("canvas"); c.width = X; c.height = Y; const g = c.getContext("2d");
  const text = (t, x, y, size, weight, fill, align = "left", max) => {
    g.font = `${weight} ${size}px Archivo, sans-serif`; g.fillStyle = fill; g.textAlign = align; t = String(t);
    if (max && g.measureText(t).width > max) { while (t && g.measureText(t + "…").width > max) t = t.slice(0, -1); t = t.trimEnd() + "…"; }
    g.fillText(t, x, y); return g.measureText(t).width;
  };
  const box = (x, y, w, h, r, fill) => { g.fillStyle = fill; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  g.fillStyle = "#0b0f12"; g.fillRect(0, 0, X, Y); box(pad - 20, 36, X - 2 * pad + 40, 270, 26, "#13191d");
  text(`${d.match.name}, ${niceDate(d.match.played).replace(/&#(\d+);/g, (_, n) => String.fromCharCode(n))}`, X / 2, 92, 30, 500, "#93a3a6", "center", 860);
  text(`${d.score.bibs} : ${d.score.others}`, X / 2, 240, 136, 800, "#f2f6f5", "center");
  text("Bibs", 220, 214, 42, 700, "#4be04f", "center"); text("Non-bibs", X - 220, 214, 42, 700, "#e6ecf4", "center");
  const w = (X - 2 * pad - 32) / 2;
  sides.forEach((ps, s) => ps.forEach((p, i) => {
    const x = pad + s * (w + 32), y = top + i * rowH;
    g.fillStyle = "#28333a"; if (i) g.fillRect(x, y - 24, w, 1.5);
    const did = [[p.goal, "goal"], [p.assist, "assist"], [p.save, "save"]].filter(q => q[0]).map(([n, t]) => `${n} ${t}${n > 1 ? "s" : ""}`).slice(0, 2).join(", ");
    text(p.name, x, y + (did ? 12 : 24), 34, 600, "#f2f6f5", "left", w - 116); if (did) text(did, x, y + 43, 24, 500, "#93a3a6", "left", w - 116);
    box(x + w - 92, y - 10, 92, 54, 13, rateColour(p.rating)); text(p.rating.toFixed(1), x + w - 46, y + 29, 34, 800, p.rating >= 6.5 && p.rating < 7 ? "#17120a" : "#fff", "center");
  }));
  if (awards.length) text("Highlights", pad, talkY + 34, 36, 800, "#f2f6f5");
  awards.forEach((a, i) => {
    const x = pad + (i % 2) * (w + 32), y = talkY + 66 + Math.floor(i / 2) * 118, who = d.players.find(p => p.id === a.player_id);
    box(x, y, w, 102, 16, "#13191d"); text(a.title, x + 24, y + 42, 26, 600, a.kind === "good" ? "#1fd36e" : "#ff6b6b", "left", w - 48);
    const n = text(who?.name || "", x + 24, y + 79, 29, 700, "#f2f6f5", "left", 190); text(a.line, x + 36 + n, y + 79, 24, 500, "#93a3a6", "left", w - 60 - n);
  });
  text("CageScore", X / 2, Y - 34, 26, 800, "#1fd36e", "center");
  return c;
}
async function sharePicture(d) {
  const c = await matchPicture(d), blob = await new Promise(r => c.toBlob(r, "image/png"));
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); return true; }
  catch { const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${d.match.name.replace(/[^\w -]/g, "") || "match"}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); return false; }
}

// what a key moment says
function momentText(e, name) {
  const a = name(e.player_id), b = e.player2_id ? name(e.player2_id) : "";
  return e.type === "own_goal" ? ["Own goal", a, ""] : e.outcome === "goal" ? ["Goal", a, b ? `Assist ${b}` : ""] : e.outcome === "saved" ? ["Save", b || "Keeper", e.player_id ? `from ${a}` : ""] : [(e.xg || 0) >= .35 ? "Big miss" : "Shot", a, e.outcome === "off" ? "Off target" : "Blocked"];
}
function renderReport(el, d, shared, tools) {
  const { length: L, width: W, goal_width: G } = d.match, k = L / 36;
  const byId = Object.fromEntries(d.players.map(p => [p.id, p])), best = d.players[0];
  let view = "ratings", who = best?.id;
  const name = id => byId[id] ? esc(byId[id].name) : "Unknown";
  const goals = side => d.events.filter(e => (e.type === "shot" && e.outcome === "goal" && e.bib === side) || (e.type === "own_goal" && e.bib === !side))
    .map(e => `${name(e.player_id)} ${clock(e.frame, d.fps)}${e.type === "own_goal" ? " (own goal)" : ""}`).join("<br>");

  function marks() {
    if (view === "shots") return d.events.filter(e => e.type === "shot" && e.x != null).map(e => {
      const r = (.4 + 1.2 * Math.sqrt(e.xg || .02)) * k, goal = e.outcome === "goal", c = e.bib ? "var(--bib)" : "#e6ecf4";
      return `<circle cx="${e.x}" cy="${e.y}" r="${r}" fill="${c}" fill-opacity="${goal ? 1 : .22}" stroke="${c}" stroke-width="${.13 * k}"><title>${name(e.player_id)}, ${e.outcome === "off" ? "off target" : e.outcome}, xG ${(e.xg || 0).toFixed(2)}</title></circle>`;
    }).join("");
    if (view === "heat") {
      const p = byId[who]; if (!p) return "";
      const m = Math.max(1, ...p.heat.flat()), cw = L / 24, ch = W / 16;
      return `<defs><filter id="b" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="${.9 * k}"/></filter><clipPath id="c"><rect width="${L}" height="${W}"/></clipPath></defs><g clip-path="url(#c)"><g filter="url(#b)">` +
        p.heat.map((r, y) => r.map((v, x) => v ? `<rect x="${x * cw}" y="${y * ch}" width="${cw}" height="${ch}" fill="#ff8c32" opacity="${Math.min(1, 1.4 * Math.sqrt(v / m)).toFixed(2)}"/>` : "").join("")).join("") + "</g></g>";
    }
    // bibs shown attacking right, the others mirrored so both teams face each other
    const size = d.players.length > 10 ? .8 : 1;
    const at = d.players.filter(p => p.spot).map(p => ({ p, x: p.bib ? p.spot[0] : L - p.spot[0], y: p.bib ? p.spot[1] : W - p.spot[1] }));
    for (let n = 0; n < 160; n++) for (const a of at) for (const b of at) {      // nudge apart anyone overlapping
      const dx = b.x - a.x || .01, dy = b.y - a.y || .01, need = k * 4.1 * size, gap = Math.hypot(dx, dy * .85);
      if (a !== b && gap < need) { const m = (need - gap) / gap * .25; a.x -= dx * m; a.y -= dy * m; b.x += dx * m; b.y += dy * m; }
      for (const q of [a, b]) { q.x = Math.max(1.6 * k, Math.min(L - 1.6 * k, q.x)); q.y = Math.max(1.6 * k, Math.min(W - 2.2 * k, q.y)); }
    }
    return at.map(({ p, x, y }) => `<g data-p="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)}, ${p.rating.toFixed(1)}" transform="translate(${x} ${y}) scale(${k * 1.15 * size})">
        ${who === p.id ? `<circle r="1.75" fill="#fff" opacity=".18"/>` : ""}
        ${p.bib ? `<path d="${BIB}" fill="var(--bib)"/>` : `<circle r="1.12" fill="#e6ecf4"/>`}
        <text y=".5" text-anchor="middle" font-size=".95" font-weight="800" fill="${p.bib ? "var(--bib-ink)" : "#10151c"}">${p.number}</text>
        <rect x=".62" y="-1.85" width="1.8" height="1.08" rx=".32" fill="${rateColour(p.rating)}"/><text x="1.52" y="-1.02" text-anchor="middle" font-size=".84" font-weight="700" fill="${p.rating >= 6.5 && p.rating < 7 ? "#17120a" : "#fff"}">${p.rating.toFixed(1)}</text>
        <text y="2.2" text-anchor="middle" font-size=".88" font-weight="600" fill="#fff">${esc(p.name)}</text></g>`).join("");
  }
  const key = () => view === "shots" ? "Bigger circles were better chances. Solid ones went in."
    : view === "heat" ? `Where ${byId[who] ? name(who) : "they"} spent the game, attacking left to right.`
    : "Rough average positions. Bibs attack left to right. Pick a player to see why they got their rating.";
  const cols = [["goal", "Goals"], ["assist", "Assists"], ["shots", "Shots"], ["xg", "xG"], ["pass", "Passes"], ["bad_pass", "Misplaced"], ["dribble", "Dribbles"], ["tackle", "Tackles"], ["interception", "Interceptions"], ["lost_ball", "Lost ball"], ["missed", "Big misses"], ["in_goal", "Mins in goal"], ["save", "Saves"], ["conceded", "Conceded"], ["error", "Mistakes"]];
  const sum = (side, c) => d.players.filter(p => !!p.bib === side).reduce((t, p) => t + p[c], 0);
  const compare = [["xg", "Expected goals (xG)"], ["shots", "Shots"], ["save", "Saves"], ["pass", "Passes"], ["dribble", "Dribbles"], ["tackle", "Tackles"], ["interception", "Interceptions"]].map(([c, t]) => {
    const a = sum(true, c), b = sum(false, c), n = a + b || 1, f = v => c === "xg" ? v.toFixed(2) : v;
    return `<div><div class="t"><span>${f(a)}</span><span class="soft">${t}</span><span>${f(b)}</span></div><div class="b"><span><i style="width:${100 * a / n}%"></i></span><span><i style="width:${100 * b / n}%"></i></span></div></div>`;
  }).join("");
  const card = p => !p ? "" : `<div class="hd">${face(p, true)}<div class="grow"><h2>${esc(p.name)}</h2><span class="soft small">${p === best ? "Player of the match" : p.bib ? "Bibs" : "Non-bibs"}${p.in_goal ? `, ${p.in_goal} min in goal` : ""}</span></div>${rate(p.rating)}</div>
    <ul class="why"><li><span>Everyone starts on</span><span></span><span>6.0</span></li>${p.why.map(w => `<li><span>${w.name}</span><span class="soft">${w.count}</span><span class="${w.points > 0 ? "good" : "bad"}">${w.points > 0 ? "+" : "−"}${Math.abs(w.points).toFixed(2)}</span></li>`).join("")}</ul>${p.why.length ? "" : `<p class="soft small" style="margin-top:.6rem">Nothing counted for them yet.</p>`}`;

  const talk = d.awards?.length ? `<section class="panel talk"><div class="row between"><h2>Highlights</h2>${shared || !d.reel ? "" : `<button id="reel">Save highlights video</button>`}</div><div>${d.awards.map(a => `<button class="${a.kind}" data-p="${a.player_id}">${face(byId[a.player_id])}<span><b>${a.title}</b>${name(a.player_id)}</span><span class="soft small">${a.line}</span></button>`).join("")}</div></section>` : "";

  const KEY = [["goals", "Goals"], ["saves", "Saves"], ["misses", "Big misses"]], isGoal = e => e.type === "own_goal" || (e.type === "shot" && e.outcome === "goal");
  const inKind = { goals: isGoal, saves: e => e.type === "shot" && e.outcome === "saved", misses: e => e.type === "shot" && (e.outcome === "off" || e.outcome === "blocked") && (e.xg || 0) >= .35 };
  let kind = "goals";
  const watch = e => e.frame >= 0 && (d.youtube || (!shared && (d.has_video || d.clips.some(([a, b]) => e.frame / d.fps >= a && e.frame / d.fps <= b))));
  const moments = () => { const list = d.events.filter(inKind[kind]); return `<section class="panel key"><div class="row between"><h2>Key moments</h2><div class="seg">${KEY.map(([k, t]) => `<button data-kind="${k}" class="${k === kind ? "on" : ""}" aria-pressed="${k === kind}">${t} ${d.events.filter(inKind[k]).length}</button>`).join("")}</div></div>
      ${list.length ? `<ul>${list.map(e => { const [t, a, more] = momentText(e, name), at = Math.max(0, Math.floor(e.frame / d.fps) - 6), side = isGoal(e) && e.type === "own_goal" ? !e.bib : e.outcome === "saved" ? !e.bib : e.bib; return `<li><span class="soft">${clock(e.frame, d.fps)}</span>${kit(side)}<span class="grow">${e.player_id ? `<b>${a}</b>` : isGoal(e) ? `<b class="bad">Who scored?</b>` : `<b>${a}</b>`} <span class="soft">${more}</span></span>${!watch(e) ? "" : d.youtube && (shared || !d.has_video) ? `<a class="btn" target="_blank" rel="noopener" href="https://youtu.be/${d.youtube}?t=${at}">Watch</a>` : `<button data-watch="${e.id}">Watch</button>`}${shared ? "" : `<button class="plain" data-fix="${e.id}">${e.player_id ? "Change" : "Pick"}</button>`}</li>`; }).join("")}</ul>` : `<p class="soft small" style="margin-top:.7rem">None in this match.</p>`}</section>`; };

  function draw(focus) {
    const pad = k * 1.3;
    el.innerHTML = `<div class="rep">
      <section class="top mesh"><span class="soft">${esc(d.match.name)}, ${niceDate(d.match.played)}</span>
        <div class="vs"><div class="side"><span>Bibs</span>${kit(true)}</div><div class="score">${d.score.bibs}<span class="soft" style="font-weight:400"> : </span>${d.score.others}</div><div class="side">${kit(false)}<span>Non-bibs</span></div></div>
        <div class="goals"><p>${goals(true)}</p><span></span><p>${goals(false)}</p></div>
        </section>${shared ? "" : `<div id="score"></div>`}
      <div class="body"><section class="panel"><div class="row between" style="margin-bottom:.9rem"><div class="seg">${[["ratings", "Ratings"], ["shots", "Shot map"], ["heat", "Heatmap"]].map(([v, t]) => `<button data-v="${v}" class="${view === v ? "on" : ""}" aria-pressed="${view === v}">${t}</button>`).join("")}</div>${shared ? "" : `<span class="row"><button id="pic">Copy picture</button><a class="btn" href="/api/matches/${d.match.id}/report.html" download>Share page</a></span>`}</div>
        <svg class="pitch" viewBox="${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}" role="group" aria-label="Pitch">${pitchLines(L, W, G)}${marks()}</svg><p class="soft small" style="margin-top:.7rem">${key()}</p></section>
        <div class="stack"><section class="panel card">${card(byId[who])}</section><section class="panel"><h2>Bibs v non-bibs</h2><div class="cmp small">${compare}</div></section></div></div>
      ${moments()}${talk}${shared ? "" : `<div id="store"></div>`}
      <section class="scroll panel"><table><thead><tr><th>Player</th><th>Rating</th>${cols.map(c => `<th>${c[1]}</th>`).join("")}</tr></thead><tbody>
      ${d.players.map(p => `<tr class="go" data-p="${p.id}"><td><span class="row" style="flex-wrap:nowrap">${chip(p)}<b style="font-weight:600">${esc(p.name)}</b></span></td><td>${rate(p.rating)}</td>${cols.map(([c]) => `<td class="${p[c] ? "" : "soft"}">${c === "xg" ? p.xg.toFixed(2) : p[c] || "0"}</td>`).join("")}</tr>`).join("")}</tbody></table></section></div>`;
    el.querySelectorAll("[data-kind]").forEach(b => b.onclick = () => { kind = b.dataset.kind; draw(`[data-kind=${kind}]`); }); tools?.(el, d);
    el.querySelectorAll("[data-v]").forEach(b => b.onclick = () => { view = b.dataset.v; draw(`[data-v=${view}]`); });
    el.querySelectorAll("[data-p]").forEach(b => { b.onclick = () => { who = +b.dataset.p; draw(`g[data-p="${who}"]`); }; b.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); b.onclick(); } }; });
    if (el.querySelector("#pic")) el.querySelector("#pic").onclick = async e => { const b = e.currentTarget; b.disabled = true; b.textContent = await sharePicture(d) ? "Copied, paste it in the chat" : "Saved as a picture"; setTimeout(() => { b.disabled = false; b.textContent = "Copy picture"; }, 3500); };
    if (el.querySelector("#reel")) el.querySelector("#reel").onclick = async e => {
      const b = e.currentTarget; b.disabled = true; b.textContent = "Cutting the clips";
      try { const r = await fetch(`/api/matches/${d.match.id}/highlights`, { method: "POST" }); if (!r.ok) throw 0; const a = document.createElement("a"); a.href = `/api/matches/${d.match.id}/highlights.mp4`; a.download = ""; a.click(); b.textContent = "Save highlights video"; }
      catch { b.textContent = "Couldn't make the video, try again"; } b.disabled = false; };
    if (focus) el.querySelector(focus)?.focus({ preventScroll: true });
  }
  draw();
}
