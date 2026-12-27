// The match page. Also gets copied into the shareable file, so it stands alone.
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";");
const clock = (f, fps) => { if (f < 0) return ""; const s = Math.floor(f / fps); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
const rateColour = r => r >= 9 ? "#3f5bff" : r >= 8 ? "#0f9fc0" : r >= 7 ? "#10b53a" : r >= 6.5 ? "#d3a200" : r >= 6 ? "#e0700f" : "#d93636";
const rate = r => `<span class="rate ${r >= 6.5 && r < 7 ? "dark" : ""}" style="background:${rateColour(r)}">${r.toFixed(1)}</span>`;
const initials = n => { const w = String(n).trim().split(/\s+/); return esc(((w[0] || "?")[0] + (w[1] ? w[1][0] : (w[0] || "")[1] || "")).toUpperCase()); };
// football, boot and star from Material Design Icons by Pictogrammers, Apache 2.0
const MARK = {
  ball: "M16.93 17.12L16.13 15.76L17.59 11.39L19 10.92L20 11.67C20 11.7 20 11.75 20 11.81C20 11.88 20.03 11.94 20.03 12C20.03 13.97 19.37 15.71 18.06 17.21L16.93 17.12M9.75 15L8.38 10.97L12 8.43L15.62 10.97L14.25 15H9.75M12 20.03C11.12 20.03 10.29 19.89 9.5 19.61L8.81 18.1L9.47 17H14.58L15.19 18.1L14.5 19.61C13.71 19.89 12.88 20.03 12 20.03M5.94 17.21C5.41 16.59 4.95 15.76 4.56 14.75C4.17 13.73 3.97 12.81 3.97 12C3.97 11.94 4 11.88 4 11.81C4 11.75 4 11.7 4 11.67L5 10.92L6.41 11.39L7.87 15.76L7.07 17.12L5.94 17.21M11 5.29V6.69L7 9.46L5.66 9.04L5.24 7.68C5.68 7 6.33 6.32 7.19 5.66S8.87 4.57 9.65 4.35L11 5.29M14.35 4.35C15.13 4.57 15.95 5 16.81 5.66C17.67 6.32 18.32 7 18.76 7.68L18.34 9.04L17 9.47L13 6.7V5.29L14.35 4.35M4.93 4.93C3 6.89 2 9.25 2 12S3 17.11 4.93 19.07 9.25 22 12 22 17.11 21 19.07 19.07 22 14.75 22 12 21 6.89 19.07 4.93 14.75 2 12 2 6.89 3 4.93 4.93Z",
  boot: "M21 8C20.76 8 20.53 8 20.3 8L20.25 7.97C18.14 7.84 16.38 7.17 15.53 6.23L14 7C13.95 7.1 13.89 7.19 13.84 7.28C14.55 7.89 15 8.65 15 9.5C15 9.83 14.91 10.14 14.79 10.45L12.92 8.58C12.7 8.83 12.47 9.07 12.22 9.29L14.25 11.32C14.04 11.57 13.8 11.79 13.5 12L11.43 9.91C11.14 10.11 10.85 10.28 10.55 10.45L12.58 12.5C12.25 12.63 11.89 12.74 11.5 12.82L9.59 10.91C9.25 11.05 8.91 11.18 8.56 11.29L10.26 13C10.17 13 10.09 13 10 13C8.5 13 7.2 12.54 6.28 11.82C5.46 11.95 4.68 12 4 12C2 12 2 15 2 15V15C2 16.11 2.89 17 4 17H4V18C4 18.55 4.45 19 5 19S6 18.55 6 18V17H7V18C7 18.55 7.45 19 8 19S9 18.55 9 18V17H10V18C10 18.55 10.45 19 11 19S12 18.55 12 18V17H15V18C15 18.55 15.45 19 16 19S17 18.55 17 18V17H18V18C18 18.55 18.45 19 19 19S20 18.55 20 18V17H21C21 17 22 17 22 12.5C22 9 21 8 21 8Z",
  star: "M12,17.27L18.18,21L16.54,13.97L22,9.24L14.81,8.62L12,2L9.19,8.62L2,9.24L7.45,13.97L5.82,21L12,17.27Z",
};
const mark = (k, t) => `<svg class="mk" viewBox="0 0 24 24" role="img" aria-label="${t}"><path d="${MARK[k]}"/></svg>`;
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

// Formations by how many are on a side, usual one first. squad.py has the same list
const FORMS = { 5: ["2-1-1", "1-2-1", "1-1-2"], 6: ["2-2-1", "3-1-1", "1-3-1", "2-1-2"], 7: ["3-2-1", "2-3-1", "2-2-2", "3-1-2", "1-3-2"], 8: ["3-3-1", "2-4-1", "4-2-1", "3-2-2", "2-3-2"], 9: ["3-3-2", "3-4-1", "4-3-1", "2-4-2", "3-2-3"], 10: ["4-4-1", "4-3-2", "3-4-2", "3-5-1", "3-3-3"], 11: ["4-4-2", "4-3-3", "4-5-1", "3-5-2", "3-4-3", "5-3-2", "5-4-1"] };
const ACROSS = { 1: [.5], 2: [.3, .7], 3: [.18, .5, .82], 4: [.13, .377, .623, .87], 5: [.1, .3, .5, .7, .9] };      // how a line of players spreads over the width
const sizeOf = shape => 1 + shape.split("-").reduce((t, n) => t + +n, 0);

// Just the lines, thin and faint, for the line-up
function plainPitch(L, W, G) {
  const box = L * .13, half = W * .27, small = L * .05, g = W * .14;
  return `<g fill="none" stroke="#fff" stroke-opacity=".16" stroke-width="${L / 620}"><rect width="${L}" height="${W}" rx="${L / 130}"/><path d="M${L / 2} 0V${W}"/><circle cx="${L / 2}" cy="${W / 2}" r="${W * .15}"/>${[0, 1].map(e => `<rect x="${e ? L - box : 0}" y="${W / 2 - half}" width="${box}" height="${half * 2}"/><rect x="${e ? L - small : 0}" y="${W / 2 - g}" width="${small}" height="${g * 2}"/>`).join("")}</g>`;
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
  return e.type === "own_goal" ? ["Own goal", a, ""] : e.outcome === "goal" ? ["Goal", a, b ? `${mark("boot", "Assist")}${b}` : ""] : e.outcome === "saved" ? ["Save", b || "Keeper", e.player_id ? `from ${a}` : ""] : [(e.xg || 0) >= .35 ? "Big miss" : "Shot", a, e.outcome === "off" ? "Off target" : "Blocked"];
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
    // Both teams lined up in their formation, bibs on the left. Picked slots win, otherwise it's
    // worked out from how far up the pitch each player stood on average.
    const out = [];
    for (const bib of [true, false]) {
      const team = d.players.filter(p => !!p.bib === bib), picked = d.shapes?.[bib ? "b" : "n"], size = Math.min(11, Math.max(5, team.length)), shape = picked && sizeOf(picked) >= team.length && team.some(p => p.slot != null) ? picked : FORMS[size][0], rows = [1, ...shape.split("-").map(Number)], spots = [];
      rows.forEach((n, r) => { for (let i = 0; i < n; i++) spots.push({ row: r, y: ACROSS[n][i] }); });
      const up = p => bib ? p.spot[0] : L - p.spot[0], side = p => p.spot ? bib ? p.spot[1] : W - p.spot[1] : W / 2, left = [];
      for (const p of team) shape === picked && p.slot != null && spots[p.slot] && !spots[p.slot].p ? spots[p.slot].p = p : left.push(p);
      left.sort((a, b) => (a.spot ? up(a) : L / 4) - (b.spot ? up(b) : L / 4));
      if (left.length === team.length) { let k = 0; rows.forEach((n, r) => { const line = left.slice(k, k += n).sort((a, b) => side(a) - side(b)), at = spots.filter(q => q.row === r); line.forEach((p, i) => at[i].p = p); }); left.splice(0, k); }
      left.forEach(p => (spots.find(q => !q.p) || spots[spots.push({ row: 2, y: .06 }) - 1]).p = p);
      const x = [.065, .19, .32, .44];
      for (const q of spots) if (q.p) out.push({ p: q.p, x: (bib ? x[q.row] : 1 - x[q.row]) * L, y: (bib ? q.y : 1 - q.y) * W });
    }
    const DRAW = {
      ball: `<g clip-path="url(#cut-ball)"><path d="M0.111 -0.110L0.235 0.039L0.131 0.203L-0.057 0.155L-0.069 -0.038zM0.137 -0.212L0.024 -0.347L0.119 -0.496L0.289 -0.453L0.301 -0.277zM0.339 0.033L0.434 -0.116L0.605 -0.073L0.616 0.103L0.452 0.168zM0.170 0.301L0.341 0.345L0.352 0.521L0.188 0.586L0.075 0.450zM-0.138 0.222L-0.127 0.398L-0.290 0.463L-0.403 0.328L-0.309 0.179zM-0.158 -0.094L-0.322 -0.029L-0.435 -0.165L-0.340 -0.314L-0.169 -0.270z" fill="#12171b"/><path d="M0.107 -0.095L0.144 -0.241M0.220 0.040L0.369 0.031M0.125 0.189L0.181 0.329M-0.045 0.146L-0.161 0.242M-0.057 -0.030L-0.184 -0.110" stroke="#12171b" stroke-width=".045"/></g><circle r=".43" fill="none" stroke="#12171b" stroke-width=".085"/>`,
      boot: `<path d="${MARK.boot}" fill="#12171b" transform="rotate(50) scale(-.044 .044) translate(-12 -12.6)"/>`,
      star: `<path d="${MARK.star}" fill="#3f5bff" transform="scale(.042) translate(-12 -12)"/>`,
    };
    // stands in until there's a photo: head and shoulders, in a green bib or a plain shirt
    const person = bib => `<g clip-path="url(#cut-face)"><path d="M-1.02 1.5C-1.02.72-.72.5-.3.4h.6c.42.1.72.32.72 1.1z" fill="${bib ? "#5d6a70" : "#46545c"}"/>${bib ? `<path d="M-.66 1.5C-.7 1-.62.7-.48.45l.2-.05c.06.24.5.24.56 0l.2.05c.14.25.22.55.18 1.05z" fill="#2fc443"/>` : `<path d="M-.28.4c.08.26.48.26.56 0" fill="none" stroke="#7c8a91" stroke-width=".07"/>`}<path d="M-.17.1h.34v.32a.17.14 0 0 1-.34 0z" fill="#8d9aa0"/><ellipse cy="-.28" rx=".43" ry=".52" fill="#9eabb0"/><path d="M-.45-.24C-.52-.72-.24-.92.02-.92c.3 0 .52.22.43.68C.4-.42.32-.52.24-.56-.02-.46-.28-.5-.36-.52c-.05.08-.07.16-.09.28z" fill="#5a676d"/></g>`;
    const badge = (x, y, icon, n, says) => `<g transform="translate(${x} ${y})"><title>${says}</title><circle r=".62" fill="#fff"/>${DRAW[icon]}${n > 1 ? `<g transform="translate(.6 -.44)"><circle r=".36" fill="#12171b"/><text y=".19" font-size=".54" font-weight="800" fill="#fff">${n}</text></g>` : ""}</g>`;
    return `<defs><clipPath id="cut-face"><circle r="1.25"/></clipPath><clipPath id="cut-ball"><circle r=".43"/></clipPath></defs>` + out.map(({ p, x, y }) => {
      const pic = PHOTO[p.name.toLowerCase()], lost = !p.spot && !p.why.length, c = p.bib ? "#4be04f" : "#e6ecf4", on = who === p.id;
      return `<g data-p="${p.id}" tabindex="0" role="button" aria-label="${esc(p.name)}, ${lost ? "not followed" : p.rating.toFixed(1)}" transform="translate(${x} ${y - .45 * k}) scale(${k * .8})"><g class="body ${on ? "picked" : ""}">
        <circle class="disc" r="1.3" fill="${pic ? "#fff" : "#dde4e6"}" stroke="${p.bib ? "#3ddc50" : "#dde4e6"}" stroke-width=".09"/>${pic ? `<image href="${pic}" x="-1.24" y="-1.24" width="2.48" height="2.48" clip-path="url(#cut-face)" preserveAspectRatio="xMidYMid slice"/>` : person(p.bib)}
        <rect x="-.66" y=".76" width="1.32" height=".94" rx=".16" stroke="#12181b" stroke-width=".1" fill="${lost ? "#56646a" : rateColour(p.rating)}"/><text y="1.49" font-size=".74" font-weight="700" fill="#fff">${lost ? "–" : p.rating.toFixed(1)}</text>
        ${p.goal ? badge(1.06, -.92, "ball", p.goal, `${p.goal} goal${p.goal > 1 ? "s" : ""}`) : ""}${p.assist ? badge(1.38, .34, "boot", p.assist, `${p.assist} assist${p.assist > 1 ? "s" : ""}`) : ""}${p === best && p.raw > 6 ? badge(-1.12, -.84, "star", 1, "Player of the match") : ""}
        <text y="2.66" font-size=".84" font-weight="500" fill="#e8eeee"><tspan fill="#6f7f84">${p.number}</tspan> ${esc(p.name)}</text></g></g>`; }).join("");
  }
  const avg = side => { const ps = d.players.filter(p => !!p.bib === side && (p.spot || p.why.length)); return ps.length ? ps.reduce((t, p) => t + p.rating, 0) / ps.length : 6; };
  const key = () => view === "shots" ? "Bigger circles were better chances. Solid ones went in."
    : view === "heat" ? `Where ${byId[who] ? name(who) : "they"} spent the game, attacking left to right.`
    : "Pick a player to see why they got their rating." + (d.players.some(p => !p.spot && !p.why.length) ? " Anyone with a dash wasn't named, so they weren't followed." : "");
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
      ${list.length ? `<ul>${list.map(e => { const [t, a, more] = momentText(e, name), at = Math.max(0, Math.floor(e.frame / d.fps) - 6), side = isGoal(e) && e.type === "own_goal" ? !e.bib : e.outcome === "saved" ? !e.bib : e.bib; return `<li><span class="soft">${clock(e.frame, d.fps)}</span>${kit(side)}<span class="grow">${e.player_id ? `${isGoal(e) ? mark("ball", "Goal") : ""}<b>${a}</b>` : isGoal(e) ? `<b class="bad">Who scored?</b>` : `<b>${a}</b>`} <span class="soft">${more}</span></span>${!watch(e) ? "" : d.youtube && (shared || !d.has_video) ? `<a class="btn" target="_blank" rel="noopener" href="https://youtu.be/${d.youtube}?t=${at}">Watch</a>` : `<button data-watch="${e.id}">Watch</button>`}${shared ? "" : `<button class="plain" data-fix="${e.id}">${e.player_id ? "Change" : "Pick"}</button>`}</li>`; }).join("")}</ul>` : `<p class="soft small" style="margin-top:.7rem">None in this match.</p>`}</section>`; };

  function draw(focus) {
    const pad = k * 1.3;
    el.innerHTML = `<div class="rep">
      <section class="top mesh"><span class="soft">${esc(d.match.name)}, ${niceDate(d.match.played)}</span>
        <div class="vs"><div class="side"><span>Bibs</span>${kit(true)}</div><div class="score">${d.score.bibs}<span class="soft" style="font-weight:400"> : </span>${d.score.others}</div><div class="side">${kit(false)}<span>Non-bibs</span></div></div>
        <div class="goals"><p>${goals(true)}</p><span></span><p>${goals(false)}</p></div>
        </section>${shared ? "" : `<div id="score"></div>`}
      <div class="body"><section class="panel"><div class="row between" style="margin-bottom:.9rem"><div class="seg">${[["ratings", "Ratings"], ["shots", "Shot map"], ["heat", "Heatmap"]].map(([v, t]) => `<button data-v="${v}" class="${view === v ? "on" : ""}" aria-pressed="${view === v}">${t}</button>`).join("")}</div>${shared ? "" : `<span class="row"><button id="pic">Copy picture</button><a class="btn" href="/api/matches/${d.match.id}/report.html" download>Share page</a></span>`}</div>
        <svg class="pitch ${view === "ratings" ? "line" : ""}" viewBox="${-pad} ${-pad} ${L + 2 * pad} ${W + 2 * pad}" role="group" aria-label="Pitch">${view === "ratings" ? plainPitch(L, W, G) : pitchLines(L, W, G)}${marks()}</svg>${view === "ratings" ? `<div class="row between avgs"><span>${kit(true)}Bibs ${rate(avg(true))}</span><span>${rate(avg(false))} Non-bibs${kit(false)}</span></div>` : ""}<p class="soft small" style="margin-top:.7rem">${key()}</p></section>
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
