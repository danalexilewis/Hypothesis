const { contextBridge, ipcRenderer } = require('electron')

// Only the desktop app can open its fixed inbox. The page never supplies a path.
contextBridge.exposeInMainWorld('hypothesisDesktop', {
  openPapers: () => ipcRenderer.invoke('hypothesis:open-papers'),
})
