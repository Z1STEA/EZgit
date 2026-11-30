const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ezgit", {
  authStatus: () => ipcRenderer.invoke("auth:status"),
  startLogin: () => ipcRenderer.invoke("auth:start"),
  pollLogin: (deviceCode) => ipcRenderer.invoke("auth:poll", deviceCode),
  logout: () => ipcRenderer.invoke("auth:logout"),
  githubRequest: (path) => ipcRenderer.invoke("github:request", path),
  openExternal: (url) => ipcRenderer.invoke("app:open-external", url),
  chooseLocalFolder: () => ipcRenderer.invoke("git:choose-folder"),
  localGitStatus: () => ipcRenderer.invoke("git:status"),
  localGitCommit: (message) => ipcRenderer.invoke("git:commit", message),
  localGitPush: () => ipcRenderer.invoke("git:push")
});
