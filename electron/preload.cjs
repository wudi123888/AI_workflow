const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studio', {
  createProject: (project) => ipcRenderer.invoke('project:create', project),
  saveProject: (project) => ipcRenderer.invoke('project:save', project),
  saveProjectAs: (project) => ipcRenderer.invoke('project:save-as', project),
  openProject: () => ipcRenderer.invoke('project:open'),
  importAsset: (projectPath) => ipcRenderer.invoke('project:import-asset', projectPath),
  importDroppedAssets: (projectPath, files) => ipcRenderer.invoke('project:import-dropped-assets', projectPath, files),
  exportTemplate: (project) => ipcRenderer.invoke('template:export', project),
  importTemplate: () => ipcRenderer.invoke('template:import'),
  getRecentProjects: () => ipcRenderer.invoke('project:recent'),
  listSecrets: () => ipcRenderer.invoke('secrets:list'),
  setSecret: (providerId, value) => ipcRenderer.invoke('secrets:set', providerId, value),
  getSecret: (providerId) => ipcRenderer.invoke('secrets:get', providerId),
});
