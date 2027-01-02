const { contextBridge, ipcRenderer } = require('electron')

// Only the desktop app can open its fixed inbox. The page never supplies a path.
contextBridge.exposeInMainWorld('hypothesisDesktop', {
  openPapers: () => ipcRenderer.invoke('hypothesis:open-papers'),
  choosePdf: () => ipcRenderer.invoke('hypothesis:choose-pdf'),
  chooseText: () => ipcRenderer.invoke('hypothesis:choose-text'),
  chooseFolder: () => ipcRenderer.invoke('hypothesis:choose-folder'),
  openPdf: id => ipcRenderer.invoke('hypothesis:open-pdf', id),
  openSource: id => ipcRenderer.invoke('hypothesis:open-source', id),
  mcpStatus: () => ipcRenderer.invoke('hypothesis:mcp-status'),
  setMcp: enabled => ipcRenderer.invoke('hypothesis:mcp-set', enabled),
})

contextBridge.exposeInMainWorld('hypothesisResearch', {
  libraryLink: (action,value) => ipcRenderer.invoke('hypothesis:library-link',action,value),
  settings: (action,provider,value) => ipcRenderer.invoke('hypothesis:research-settings',action,provider,value),
  lookup: (target,sources) => ipcRenderer.invoke('hypothesis:research-lookup',target,sources),
  pdf: (action,id) => ipcRenderer.invoke('hypothesis:research-pdf',action,id),
})
