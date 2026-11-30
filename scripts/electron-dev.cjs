/*
  EZGit development helper (used by "npm run desktop:dev", not part of the packaged app).

  Starts Electron and restarts it automatically whenever a file in the electron/
  folder changes (main.cjs, preload.cjs, local-git.cjs), so you can see your
  changes without pressing Ctrl+C and starting again.

  Screen files (index.html, style.css, script.js, git.js) don't need this:
  Vite already refreshes the EZGit window when those change.
*/
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");
const electronPath = require("electron"); // in Node, this gives the path to Electron's program

const projectRoot = path.join(__dirname, "..");
const watchedFolder = path.join(projectRoot, "electron");

let electronProcess = null;
let restarting = false;
let restartTimer = null;

function startElectron() {
  electronProcess = spawn(electronPath, ["."], { cwd: projectRoot, stdio: "inherit" });

  electronProcess.on("exit", code => {
    if (restarting) {
      restarting = false;
      startElectron();
      return;
    }
    // You closed the EZGit window yourself: stop, just like before.
    process.exit(code ?? 0);
  });
}

function restartElectron(fileName) {
  if (!electronProcess || restarting) return;
  console.log(`[ezgit] electron/${fileName} changed. Restarting EZGit...`);
  restarting = true;
  const oldProcess = electronProcess;
  oldProcess.kill();

  // Backup: if Electron has not closed after 3 seconds, ask Windows to close it
  // and its helper processes. (taskkill is part of Windows.)
  setTimeout(() => {
    const stillRunning = oldProcess.exitCode === null && oldProcess.signalCode === null;
    if (stillRunning && process.platform === "win32") {
      const taskkill = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
      spawn(taskkill, ["/pid", String(oldProcess.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true });
    }
  }, 3000);
}

fs.watch(watchedFolder, (_eventType, fileName) => {
  if (!fileName || !/\.(c?js|mjs)$/i.test(fileName)) return;
  // Editors often save in several small steps; wait until they finish.
  clearTimeout(restartTimer);
  restartTimer = setTimeout(() => restartElectron(fileName), 400);
});

// When the dev command stops (Ctrl+C), close Electron too.
function stopEverything() {
  restarting = false;
  if (electronProcess) electronProcess.kill();
  process.exit(0);
}
process.on("SIGINT", stopEverything);
process.on("SIGTERM", stopEverything);

console.log("[ezgit] Watching the electron/ folder. EZGit restarts by itself when those files change.");
startElectron();
