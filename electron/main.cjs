const { app, BrowserWindow, ipcMain, safeStorage, shell, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");
const { execFile } = require("child_process");
const { promisify } = require("util");
const execFileAsync = promisify(execFile);
const { uploadCurrentBranch } = require("./git-upload.cjs");

/*
  EZGit GitHub OAuth Device Flow
  1. Create a GitHub OAuth App.
  2. Enable "Device Flow" in its settings.
  3. Paste its Client ID below.
  No client secret belongs in this desktop application.
*/
const GITHUB_CLIENT_ID = "Ov23lietCiWaKq9rIfba";
const DEVICE_CODE_URL = "https://github.com/login/device/code";
const ACCESS_TOKEN_URL = "https://github.com/login/oauth/access_token";
const API_ROOT = "https://api.github.com";

let mainWindow;
let activeProjectPath = null;

function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const req = https.request(parsed, {
      method: options.method || "GET",
      headers: {
        "Accept": options.headers?.Accept || "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "EZGit-Desktop",
        ...(options.headers || {})
      }
    }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", chunk => body += chunk);
      res.on("end", () => {
        let data;
        try { data = body ? JSON.parse(body) : {}; }
        catch { return reject(new Error("GitHub returned an unreadable response.")); }
        resolve({ status: res.statusCode, data, headers: res.headers });
      });
    });
    req.on("error", reject);
    req.setTimeout(20000, () => req.destroy(new Error("GitHub request timed out.")));
    if (options.body) req.write(options.body);
    req.end();
  });
}

function tokenFile() {
  return path.join(app.getPath("userData"), "github-token.dat");
}

function saveToken(token) {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error("Secure Windows credential storage is unavailable. EZGit has not saved the token.");
  }
  const encrypted = safeStorage.encryptString(token);
  fs.writeFileSync(tokenFile(), encrypted);
}

function readToken() {
  try {
    if (!safeStorage.isEncryptionAvailable()) return null;
    const encrypted = fs.readFileSync(tokenFile());
    return safeStorage.decryptString(encrypted);
  } catch {
    return null;
  }
}

function deleteToken() {
  try { fs.unlinkSync(tokenFile()); } catch {}
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 900,
    minHeight: 650,
    title: "EZGit",
    backgroundColor: "#1d1b28",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  if (app.isPackaged) mainWindow.loadFile(path.join(__dirname, "../dist/index.html"));
  else mainWindow.loadURL("http://127.0.0.1:5173");

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://github.com/") || url.startsWith("https://docs.github.com/")) {
      shell.openExternal(url);
    }
    return { action: "deny" };
  });
}

ipcMain.handle("auth:status", async () => {
  const token = readToken();
  if (!token) return { connected: false };
  const response = await requestJson(`${API_ROOT}/user`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  if (response.status === 401) {
    deleteToken();
    return { connected: false, expired: true };
  }
  if (response.status < 200 || response.status >= 300) {
    return { connected: false, error: response.data.message || "Could not verify GitHub connection." };
  }
  return {
    connected: true,
    user: {
      login: response.data.login,
      name: response.data.name,
      avatar_url: response.data.avatar_url,
      html_url: response.data.html_url
    }
  };
});

ipcMain.handle("auth:start", async () => {
  if (GITHUB_CLIENT_ID.startsWith("PASTE_")) {
    throw new Error("Add your GitHub OAuth App Client ID in electron/main.cjs first.");
  }
  const response = await requestJson(DEVICE_CODE_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
    body: new URLSearchParams({
      client_id: GITHUB_CLIENT_ID,
      scope: "read:user repo"
    }).toString()
  });
  if (response.status < 200 || response.status >= 300 || !response.data.device_code) {
    throw new Error(response.data.error_description || response.data.message || "Could not start GitHub sign-in.");
  }
  return {
    device_code: response.data.device_code,
    user_code: response.data.user_code,
    verification_uri: response.data.verification_uri,
    expires_in: response.data.expires_in,
    interval: response.data.interval || 5
  };
});

ipcMain.handle("auth:poll", async (_event, deviceCode) => {
  if (typeof deviceCode !== "string" || deviceCode.length > 256) {
    throw new Error("Invalid sign-in session.");
  }
  const response = await requestJson(ACCESS_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
    body: new URLSearchParams({
      client_id: GITHUB_CLIENT_ID,
      device_code: deviceCode,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code"
    }).toString()
  });

  if (response.data.error === "authorization_pending") return { status: "pending" };
  if (response.data.error === "slow_down") return { status: "slow_down" };
  if (response.data.error === "expired_token") return { status: "expired" };
  if (response.data.error === "access_denied") return { status: "denied" };

  if (response.data.access_token) {
    saveToken(response.data.access_token);
    return { status: "complete" };
  }
  throw new Error(response.data.error_description || response.data.error || "GitHub sign-in failed.");
});

ipcMain.handle("auth:logout", async () => {
  deleteToken();
  return { connected: false };
});

/* Renderer can only make read-only requests to known GitHub API paths. */
ipcMain.handle("github:request", async (_event, apiPath) => {
  if (typeof apiPath !== "string" || !apiPath.startsWith("/") || apiPath.startsWith("//")) {
    throw new Error("Invalid GitHub API path.");
  }
  const allowed =
    /^\/user$/.test(apiPath) ||
    /^\/user\/repos(?:\?.*)?$/.test(apiPath) ||
    /^\/repos\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/(commits|branches|pulls)(?:\?.*)?$/.test(apiPath);

  if (!allowed) throw new Error("This GitHub action is not enabled in EZGit yet.");

  const token = readToken();
  if (!token) throw new Error("Connect your GitHub account first.");

  const response = await requestJson(`${API_ROOT}${apiPath}`, {
    headers: { Authorization: `Bearer ${token}` }
  });

  if (response.status === 401) {
    deleteToken();
    throw new Error("Your GitHub session has expired. Please connect again.");
  }
  if (response.status < 200 || response.status >= 300) {
    throw new Error(response.data.message || `GitHub request failed (${response.status}).`);
  }
  return response.data;
});


/* Local Git support. Git is run with execFile (not a shell), so folder names
   and file names are passed as arguments rather than executable commands. */
ipcMain.handle("git:choose-folder", async () => {
  const result = await dialog.showOpenDialog(mainWindow, {
    title: "Choose a project folder",
    properties: ["openDirectory"]
  });

  if (result.canceled || !result.filePaths.length) {
    return { canceled: true };
  }

  activeProjectPath = result.filePaths[0];
  return {
    canceled: false,
    folderPath: activeProjectPath,
    folderName: path.basename(activeProjectPath)
  };
});

ipcMain.handle("git:status", async () => {
  if (!activeProjectPath) {
    throw new Error("Choose a project folder first.");
  }

  let rootPath;
  try {
    const rootResult = await execFileAsync("git", [
      "-C", activeProjectPath, "rev-parse", "--show-toplevel"
    ], { windowsHide: true, maxBuffer: 1024 * 1024 });
    rootPath = rootResult.stdout.trim();
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("Git could not be found. Check that Git for Windows is installed and available in PATH.");
    }
    return {
      isRepo: false,
      folderPath: activeProjectPath,
      folderName: path.basename(activeProjectPath),
      branch: null,
      files: []
    };
  }

  const result = await execFileAsync("git", [
    "-C", rootPath, "status", "--short", "--branch", "--untracked-files=all"
  ], { windowsHide: true, maxBuffer: 5 * 1024 * 1024 });

  const lines = result.stdout.split(/\r?\n/).filter(Boolean);
  const branchLine = lines.shift() || "";
  const sync = readBranchLine(branchLine);

  // Is this project linked to GitHub (or another remote)?
  let hasRemote = false;
  try {
    const remoteResult = await execFileAsync("git", ["-C", rootPath, "remote"], { windowsHide: true });
    hasRemote = Boolean(remoteResult.stdout.trim());
  } catch {}

  const files = lines.map(line => {
    const code = line.slice(0, 2);
    const filePath = line.slice(3).replace(/^"|"$/g, "");
    let state = "modified";

    if (code === "??") state = "untracked";
    else if (code.includes("A")) state = "added";
    else if (code.includes("D")) state = "deleted";
    else if (code.includes("R")) state = "renamed";

    return { code, state, path: filePath };
  });

  return {
    isRepo: true,
    folderPath: rootPath,
    folderName: path.basename(rootPath),
    branch: sync.branch || "No Experiment Version",
    detached: sync.detached,
    noCommits: sync.noCommits,
    hasRemote,
    upstream: sync.upstream,
    upstreamGone: sync.upstreamGone,
    ahead: sync.ahead,
    behind: sync.behind,
    files
  };
});

/* Reads the first line of "git status --short --branch", for example:
   "## main...origin/main [ahead 1, behind 2]"
   "## No commits yet on main"
   "## HEAD (no branch)" */
function readBranchLine(branchLine) {
  const info = { branch: null, detached: false, noCommits: false, upstream: null, upstreamGone: false, ahead: 0, behind: 0 };
  if (!branchLine.startsWith("## ")) return info;
  const header = branchLine.slice(3);

  const newProject = header.match(/^(?:No commits yet on|Initial commit on) (.+)$/);
  if (newProject) {
    info.branch = newProject[1];
    info.noCommits = true;
    return info;
  }
  if (header.startsWith("HEAD (no branch)")) {
    info.detached = true;
    return info;
  }

  const parts = header.match(/^(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/);
  if (!parts) return info;
  info.branch = parts[1];
  info.upstream = parts[2] || null;
  const flags = parts[3] || "";
  info.upstreamGone = /gone/.test(flags);
  info.ahead = Number((flags.match(/ahead (\d+)/) || [])[1] || 0);
  info.behind = Number((flags.match(/behind (\d+)/) || [])[1] || 0);
  return info;
}


/* Create a local Save Point (Git commit) for the selected project.
   All changed files are staged first. The commit message is passed as one
   argument to Git; it is never executed through a shell. */
ipcMain.handle("git:commit", async (_event, commitMessage) => {
  if (!activeProjectPath) {
    throw new Error("Open a local project folder first.");
  }

  if (typeof commitMessage !== "string") {
    throw new Error("Enter a message for this Save Point.");
  }

  const message = commitMessage.trim();
  if (!message) {
    throw new Error("Enter a short message before creating a Save Point.");
  }
  if (message.length > 200) {
    throw new Error("Keep the Save Point message under 200 characters.");
  }

  let rootPath;
  try {
    const rootResult = await execFileAsync("git", [
      "-C", activeProjectPath, "rev-parse", "--show-toplevel"
    ], { windowsHide: true, maxBuffer: 1024 * 1024 });
    rootPath = rootResult.stdout.trim();
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("Git could not be found. Check that Git for Windows is installed and available in PATH.");
    }
    throw new Error("This folder is not a Git project yet.");
  }

  const status = await execFileAsync("git", [
    "-C", rootPath, "status", "--porcelain"
  ], { windowsHide: true, maxBuffer: 5 * 1024 * 1024 });

  if (!status.stdout.trim()) {
    throw new Error("There are no changes to save. Your project is already up to date.");
  }

  await execFileAsync("git", [
    "-C", rootPath, "add", "--all"
  ], { windowsHide: true, maxBuffer: 5 * 1024 * 1024 });

  try {
    const result = await execFileAsync("git", [
      "-C", rootPath, "commit", "-m", message
    ], { windowsHide: true, maxBuffer: 5 * 1024 * 1024 });

    return {
      success: true,
      folderPath: rootPath,
      message,
      output: result.stdout.trim()
    };
  } catch (error) {
    const detail = String(error.stderr || error.message || "");
    if (/user\.name|user\.email|Author identity unknown/i.test(detail)) {
      throw new Error(
        "Git needs your author details before it can create a Save Point. " +
        "Open PowerShell and run: git config --global user.name \"Your Name\" " +
        "and git config --global user.email \"you@example.com\". Then try again."
      );
    }
    if (/nothing to commit/i.test(detail)) {
      throw new Error("There are no changes to save.");
    }
    throw new Error(detail.trim() || "Git could not create this Save Point.");
  }
});

/* Upload Changes (GitHub term: Push) for the selected project.
   The renderer sends no arguments: the folder comes from the folder the user
   chose, and the token is read here in the main process and never returned. */
ipcMain.handle("git:push", async () => {
  if (!activeProjectPath) {
    throw new Error("Open a local project folder first.");
  }

  let rootPath;
  try {
    const rootResult = await execFileAsync("git", [
      "-C", activeProjectPath, "rev-parse", "--show-toplevel"
    ], { windowsHide: true, maxBuffer: 1024 * 1024 });
    rootPath = rootResult.stdout.trim();
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error("Git could not be found. Check that Git for Windows is installed and available in PATH.");
    }
    throw new Error("This folder is not a Git project yet.");
  }

  return uploadCurrentBranch({
    rootPath,
    token: readToken(),
    askpassFolder: app.getPath("userData")
  });
});

ipcMain.handle("app:open-external", async (_event, url) => {
  if (typeof url !== "string") return false;
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.hostname !== "github.com") {
    throw new Error("Only official GitHub links can be opened.");
  }
  await shell.openExternal(url);
  return true;
});

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});
app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
