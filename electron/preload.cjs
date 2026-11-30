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
  localGitCommit: (message, selectedPaths) => ipcRenderer.invoke("git:commit", message, selectedPaths),
  localGitPush: () => ipcRenderer.invoke("git:push"),
  localGitFetch: () => ipcRenderer.invoke("git:fetch"),
  localGitPull: () => ipcRenderer.invoke("git:pull"),
  localGitAbortMerge: () => ipcRenderer.invoke("git:abort-merge"),
  localGitBranches: () => ipcRenderer.invoke("git:branches"),
  localGitProjectMap: () => ipcRenderer.invoke("git:project-map"),
  localGitCreateBranch: (name) => ipcRenderer.invoke("git:create-branch", name),
  localGitSwitchBranch: (name) => ipcRenderer.invoke("git:switch-branch", name),
  localGitDeleteBranch: (name, confirmed) => ipcRenderer.invoke("git:delete-branch", name, confirmed)
});
