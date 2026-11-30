const { app, BrowserWindow, ipcMain, safeStorage, shell, dialog } = require("electron");
const path = require("path");
const fs = require("fs");
const https = require("https");
const localGit = require("./local-git.cjs");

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


/* Local Git support. The work is done in local-git.cjs; these handlers only
   check the request and pass it on. Git runs with execFile/spawn (never a shell),
   only inside the folder the user chose, and the GitHub token never leaves
   this main process. */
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

/* Returns the top folder of the chosen Git project, or explains what is missing. */
async function requireActiveRepoRoot() {
  if (!activeProjectPath) {
    throw new Error("Open a local project folder first.");
  }
  const rootPath = await localGit.findRepoRoot(activeProjectPath);
  if (!rootPath) {
    throw new Error("This folder is not a Git project yet.");
  }
  return rootPath;
}

/* What Upload / Check / Load need to sign in to GitHub. The token stays here. */
function networkOptions(rootPath) {
  return { rootPath, token: readToken(), askpassFolder: app.getPath("userData") };
}

ipcMain.handle("git:status", async () => {
  if (!activeProjectPath) {
    throw new Error("Choose a project folder first.");
  }
  const rootPath = await localGit.findRepoRoot(activeProjectPath);
  if (!rootPath) {
    return {
      isRepo: false,
      folderPath: activeProjectPath,
      folderName: path.basename(activeProjectPath),
      branch: null,
      files: []
    };
  }
  return localGit.readProjectStatus(rootPath);
});

/* Create Save Point (Commit). selectedPaths is the list of ticked files,
   or null for all files; local-git.cjs only accepts files Git reports as changed. */
ipcMain.handle("git:commit", async (_event, commitMessage, selectedPaths) => {
  if (selectedPaths !== null && selectedPaths !== undefined) {
    if (!Array.isArray(selectedPaths) || selectedPaths.length > 10000) {
      throw new Error("The list of files to save is not valid.");
    }
  }
  const rootPath = await requireActiveRepoRoot();
  return localGit.createSavePoint(rootPath, commitMessage, selectedPaths ?? null);
});

/* Upload Changes (Push). */
ipcMain.handle("git:push", async () => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.uploadCurrentBranch(networkOptions(rootPath));
});

/* Check for Updates (Fetch). Never changes the user's files. */
ipcMain.handle("git:fetch", async () => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.checkForUpdates(networkOptions(rootPath));
});

/* Load Changes (Pull). Refuses when there are unsaved changes. */
ipcMain.handle("git:pull", async () => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.loadChanges(networkOptions(rootPath));
});

/* Undo an unfinished Load Changes (git merge --abort). */
ipcMain.handle("git:abort-merge", async () => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.undoLoadChanges(rootPath);
});

/* Experiment Versions (Branches). Names are checked here and again in
   local-git.cjs against Git's own list before anything is changed. */
function requireVersionName(name) {
  if (typeof name !== "string" || !name.trim() || name.length > 255) {
    throw new Error("Choose an Experiment Version first.");
  }
  return name;
}

/* Project Map: read-only data for the metro map on the Versions page. */
ipcMain.handle("git:project-map", async () => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.readProjectMap(rootPath);
});

ipcMain.handle("git:branches", async () => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.listExperimentVersions(rootPath);
});

ipcMain.handle("git:create-branch", async (_event, name) => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.createExperimentVersion(rootPath, requireVersionName(name));
});

ipcMain.handle("git:switch-branch", async (_event, name) => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.switchExperimentVersion(rootPath, requireVersionName(name));
});

ipcMain.handle("git:delete-branch", async (_event, name, confirmed) => {
  const rootPath = await requireActiveRepoRoot();
  return localGit.deleteExperimentVersion(rootPath, requireVersionName(name), confirmed === true);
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
