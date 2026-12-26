const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cagescoreWindow", {
  check: () => ipcRenderer.send("check"),
  install: () => ipcRenderer.send("install"),
  theme: t => ipcRenderer.send("theme", t),
  onZoom: f => ipcRenderer.on("zoom", (_, n) => f(n)),
  onUpdate: f => ipcRenderer.on("update", (_, u) => f(u)),
});
