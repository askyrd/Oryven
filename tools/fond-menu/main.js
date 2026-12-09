const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs"), path = require("path");
const cfgPath = process.env.ENCODER_CFG;
const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
const journal = (s) => fs.appendFileSync(path.join(cfg.out, "journal.txt"), s + "\n");
process.on("uncaughtException", (e) => { journal("erreur: " + e.stack); app.exit(1); });
app.whenReady().then(() => {
  const w = new BrowserWindow({ show: false, webPreferences: { offscreen: true, nodeIntegration: true, contextIsolation: false, webSecurity: false, backgroundThrottling: false } });
  ipcMain.on("info", (e, s) => journal(s));
  ipcMain.on("fin", () => app.quit());
  w.loadFile(path.join(__dirname, "page.html"), { query: { cfg: cfgPath } });
});
