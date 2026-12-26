// The CageScore window. Starts the Python server, shows it, and handles updates.
const { app, BrowserWindow, dialog, ipcMain, shell } = require("electron");
const { spawn } = require("child_process");
const fs = require("fs");
const net = require("net");
const path = require("path");

app.setAppUserModelId("com.nuhur.cagescore");      // keeps a pinned taskbar icon and the window together
if (!app.requestSingleInstanceLock()) app.quit();

const packed = app.isPackaged;
const backend = packed ? path.join(process.resourcesPath, "backend") : path.join(__dirname, "..");
const python = process.env.CAGESCORE_PYTHON || (packed ? path.join(process.resourcesPath, "python", "python.exe") : "python");
const home = app.getPath("userData"), log = path.join(home, "server.log"), sizeFile = path.join(home, "window.json");
const LOOK = { dark: { color: "#0b0f12", symbolColor: "#93a3a6", height: 52 }, light: { color: "#f1f5f3", symbolColor: "#56655f", height: 52 } };
let win, server, url, quitting = false, zoom = 1, look = "dark";

const freePort = () => new Promise(ok => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const wait = ms => new Promise(r => setTimeout(r, ms));

async function startServer() {
  const port = await freePort();
  fs.mkdirSync(home, { recursive: true });
  const out = fs.openSync(log, "w");
  server = spawn(python, ["-s", "-u", "serve.py", String(port), String(process.pid)], {
    cwd: backend, windowsHide: true, stdio: ["ignore", out, out],
    env: { ...process.env, CAGESCORE_DATA: process.env.CAGESCORE_DATA || path.join(home, "data"), CAGESCORE_VERSION: app.getVersion(), PYTHONDONTWRITEBYTECODE: "1", PYTHONUTF8: "1" },
  });
  let dead = null;
  server.on("error", e => dead = e.message);
  server.on("exit", code => { dead = dead || `It stopped with code ${code}.`; if (url && !quitting) failed(dead); });
  for (let i = 0; i < 480; i++) {
    if (dead) throw new Error(dead);
    try { if ((await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(3000) })).ok) return url = `http://127.0.0.1:${port}/`; } catch {}
    await wait(250);
  }
  throw new Error("It took too long to start.");
}

function remember() {      // window size and zoom, for next time
  const { width, height } = win.getNormalBounds();
  try { fs.writeFileSync(sizeFile, JSON.stringify({ width, height, max: win.isMaximized(), zoom })); } catch {}
}

// Ctrl and + or - (or the mouse wheel) make everything bigger or smaller, Ctrl 0 puts it back
const SIZES = [.5, .67, .75, .8, .9, 1, 1.1, 1.25, 1.5, 1.75, 2];
function resize(way) {
  const next = way === 0 ? 1 : way > 0 ? SIZES.find(z => z > zoom + .001) : SIZES.findLast(z => z < zoom - .001);
  if (next) zoom = next;
  showSize(); remember(); win.webContents.send("zoom", Math.round(zoom * 100));
}
function showSize() {
  win.webContents.setZoomFactor(zoom);
  if (process.platform === "win32") win.setTitleBarOverlay({ ...LOOK[look], height: Math.max(30, Math.round(52 * zoom)) });      // keeps the window buttons in line
}

function failed(why) {
  let tail = ""; try { tail = fs.readFileSync(log, "utf8").trim().split("\n").slice(-6).join("\n"); } catch {}
  dialog.showErrorBox("CageScore had to stop", `${why}\n\n${tail}\n\nThe full log is at ${log}`);
  quitting = true; app.quit();
}

function openWindow() {
  let b = { width: 1560, height: 960 }; try { b = { ...b, ...JSON.parse(fs.readFileSync(sizeFile)) }; } catch {}
  win = new BrowserWindow({
    width: b.width, height: b.height, minWidth: 900, minHeight: 600, show: false, title: "CageScore", icon: path.join(__dirname, "build", "icon.png"),
    backgroundColor: LOOK.dark.color, titleBarStyle: "hidden", titleBarOverlay: LOOK.dark, autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
  });
  win.removeMenu();
  if (b.max) win.maximize();
  if (SIZES.includes(b.zoom)) zoom = b.zoom;
  win.webContents.on("did-finish-load", showSize);
  win.webContents.on("before-input-event", (e, k) => {
    if (k.type !== "keyDown" || !(k.control || k.meta) || k.alt) return;
    const way = { "+": 1, "=": 1, "-": -1, "_": -1, "0": 0 }[k.key];
    if (way !== undefined) { e.preventDefault(); resize(way); }
  });
  win.webContents.on("zoom-changed", (_, way) => resize(way === "in" ? 1 : -1));
  win.once("ready-to-show", () => win.show());
  win.loadFile(path.join(__dirname, "loading.html"));
  win.webContents.setWindowOpenHandler(({ url: u }) => { if (/^https:/.test(u)) shell.openExternal(u); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, u) => { if (!url || !u.startsWith(url)) e.preventDefault(); });
  win.on("close", async e => {
    if (!win.isMinimized()) remember();
    if (quitting || !url) return;
    e.preventDefault();
    const busy = await fetch(url + "api/busy").then(r => r.json()).then(r => r.busy).catch(() => false);
    if (busy && dialog.showMessageBoxSync(win, { type: "question", title: "CageScore", message: "A match is still being worked on", detail: "If you close now, it has to start that match again.", buttons: ["Keep open", "Close anyway"], defaultId: 0, cancelId: 0 }) === 0) return;
    quitting = true; win.destroy(); app.quit();
  });
}

// ---------- updates, from the GitHub releases page ----------
let asked = false, version = "";
const tell = (state, more = {}) => { win?.webContents.send("update", { state, version, asked, ...more }); if (!["downloading"].includes(state)) asked = false; };
let updater;
function setUpUpdates() {
  if (!packed) return;
  updater = require("electron-updater").autoUpdater;
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;            // also installs quietly next time it closes
  updater.on("update-available", i => { version = i.version; tell("downloading", { percent: 0 }); });
  updater.on("download-progress", p => tell("downloading", { percent: p.percent }));
  updater.on("update-downloaded", i => { version = i.version; tell("ready"); });
  updater.on("update-not-available", () => tell("none"));
  updater.on("error", () => tell("error"));
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 4000); setInterval(check, 6 * 3600e3);
}
ipcMain.on("check", () => { asked = true; updater ? updater.checkForUpdates().catch(() => {}) : tell("off"); });
ipcMain.on("install", () => { quitting = true; updater?.quitAndInstall(true, true); });
ipcMain.on("theme", (_, t) => { if (LOOK[t]) { look = t; if (win) showSize(); } });

app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on("window-all-closed", () => app.quit());
app.on("will-quit", () => { quitting = true; server?.kill(); });
app.whenReady().then(async () => {
  openWindow();
  try { await win.loadURL(await startServer()); setUpUpdates(); } catch (e) { if (!quitting) failed(e.message); }
});
