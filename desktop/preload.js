const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("cagescoreWindow", {
  check: () => ipcRenderer.send("check"),
  install: () => ipcRenderer.send("install"),
  theme: t => ipcRenderer.send("theme", t),
  onUpdate: f => ipcRenderer.on("update", (_, u) => f(u)),
});
