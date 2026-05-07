const { app, BrowserWindow, dialog, ipcMain, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');

const isDev = !app.isPackaged;
const PROJECT_MANIFEST = 'project.aistudio.json';

function getRecentProjectsPath() {
  return path.join(app.getPath('userData'), 'recent-projects.json');
}

function getSecretsPath() {
  return path.join(app.getPath('userData'), 'secrets.json');
}

function sanitizeName(name) {
  return String(name || 'Untitled Project')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Untitled Project';
}

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function readJson(filePath, fallback) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function readRecentProjects() {
  return readJson(getRecentProjectsPath(), []);
}

async function writeRecentProjects(recentProjects) {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(getRecentProjectsPath(), JSON.stringify(recentProjects, null, 2), 'utf8');
}

async function rememberProject(projectPath) {
  const current = await readRecentProjects();
  const recentProjects = Array.from(new Set([projectPath, ...current])).slice(0, 8);
  await writeRecentProjects(recentProjects);
  return recentProjects;
}

async function ensureProjectFolders(projectPath) {
  await fs.mkdir(projectPath, { recursive: true });
  await fs.mkdir(path.join(projectPath, 'assets'), { recursive: true });
  await fs.mkdir(path.join(projectPath, 'outputs'), { recursive: true });
  await fs.mkdir(path.join(projectPath, 'cache'), { recursive: true });
}

function mimeFromExtension(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/png';
}

async function toPreviewUrl(projectPath, relativePath) {
  if (!projectPath || !relativePath) {
    return undefined;
  }
  try {
    const absolutePath = path.join(projectPath, relativePath);
    const bytes = await fs.readFile(absolutePath);
    return `data:${mimeFromExtension(absolutePath)};base64,${bytes.toString('base64')}`;
  } catch {
    return undefined;
  }
}

function stripRuntimeFields(project) {
  return {
    ...project,
    workflow: {
      ...(project.workflow || {}),
      nodes: (project.workflow?.nodes || []).map((node) => ({
        ...node,
        data: {
          ...(node.data || {}),
          previewUrl: undefined,
          displayPreviewUrl: undefined,
          generatedPreviewUrl: undefined,
          referencePreviewUrl: undefined,
        },
      })),
    },
    assets: (project.assets || []).map((asset) => ({
      ...asset,
      previewUrl: undefined,
    })),
  };
}

async function hydrateProject(project, projectPath) {
  const assets = await Promise.all(
    (project.assets || []).map(async (asset) => ({
      ...asset,
      previewUrl: asset.type === 'image' ? await toPreviewUrl(projectPath, asset.path || asset.meta) : undefined,
    })),
  );
  const assetById = new Map(assets.map((asset) => [asset.id, asset]));

  return {
    ...project,
    projectPath,
    assets,
    workflow: {
      ...(project.workflow || {}),
      nodes: await Promise.all((project.workflow?.nodes || []).map(async (node) => {
        const asset = node.data?.assetId ? assetById.get(node.data.assetId) : undefined;
        const assetPath = node.data?.assetPath || asset?.path;
        const displayAsset = node.data?.displayAssetId ? assetById.get(node.data.displayAssetId) : undefined;
        const displayAssetPath = node.data?.displayAssetPath || displayAsset?.path;
        const referenceAsset = node.data?.referenceAssetId ? assetById.get(node.data.referenceAssetId) : undefined;
        const referenceAssetPath = node.data?.referenceAssetPath || referenceAsset?.path;
        const previewUrl =
          node.data?.kind === 'input.image' ? asset?.previewUrl || (await toPreviewUrl(projectPath, assetPath)) : undefined;
        const displayPreviewUrl =
          node.data?.kind === 'image.generate'
            ? displayAsset?.previewUrl || (await toPreviewUrl(projectPath, displayAssetPath))
            : undefined;
        const referencePreviewUrl =
          node.data?.kind === 'image.generate'
            ? referenceAsset?.previewUrl || (await toPreviewUrl(projectPath, referenceAssetPath))
            : undefined;
        return {
          ...node,
          data: {
            ...(node.data || {}),
            previewUrl,
            displayPreviewUrl,
            generatedPreviewUrl: undefined,
            referencePreviewUrl,
            assetPath,
            displayAssetPath,
            referenceAssetPath,
          },
        };
      })),
    },
  };
}

function normalizeProjectForSave(project, projectPath) {
  const cleanProject = stripRuntimeFields(project);
  return {
    ...cleanProject,
    projectPath: undefined,
    updatedAt: new Date().toISOString(),
    settings: {
      ...(project.settings || {}),
      secrets: undefined,
    },
  };
}

async function writeProject(projectPath, project) {
  await ensureProjectFolders(projectPath);
  const manifest = normalizeProjectForSave(project, projectPath);
  await fs.writeFile(path.join(projectPath, PROJECT_MANIFEST), JSON.stringify(manifest, null, 2), 'utf8');
  const recentProjects = await rememberProject(projectPath);
  return { project: await hydrateProject(manifest, projectPath), projectPath, manifestPath: path.join(projectPath, PROJECT_MANIFEST), recentProjects };
}

function createWindow() {
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1120,
    minHeight: 720,
    title: 'AI Creative Studio',
    backgroundColor: '#0b0f14',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  if (isDev) {
    void window.loadURL('http://127.0.0.1:5173');
    window.webContents.openDevTools({ mode: 'detach' });
  } else {
    void window.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

app.whenReady().then(() => {
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

ipcMain.handle('project:create', async (_event, project) => {
  const result = await dialog.showOpenDialog({
    title: 'Choose Parent Folder',
    defaultPath: app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const projectPath = path.join(result.filePaths[0], sanitizeName(project.name));
  const saved = await writeProject(projectPath, project);
  return { canceled: false, ...saved };
});

ipcMain.handle('project:save', async (_event, project) => {
  if (!project.projectPath) {
    return { canceled: true, reason: 'missing-project-path' };
  }
  const saved = await writeProject(project.projectPath, project);
  return { canceled: false, ...saved };
});

ipcMain.handle('project:save-as', async (_event, project) => {
  const result = await dialog.showOpenDialog({
    title: 'Choose Project Folder',
    defaultPath: app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const selected = result.filePaths[0];
  const manifestExists = await pathExists(path.join(selected, PROJECT_MANIFEST));
  const projectPath = manifestExists ? selected : path.join(selected, sanitizeName(project.name));
  const saved = await writeProject(projectPath, project);
  return { canceled: false, ...saved };
});

ipcMain.handle('project:open', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Open AI Studio Project',
    properties: ['openDirectory', 'openFile'],
    filters: [{ name: 'AI Studio Project', extensions: ['aistudio.json', 'json'] }],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const selected = result.filePaths[0];
  const stat = await fs.stat(selected);
  const projectPath = stat.isDirectory() ? selected : path.dirname(selected);
  const manifestPath = stat.isDirectory() ? path.join(selected, PROJECT_MANIFEST) : selected;
  const project = await readJson(manifestPath, null);

  if (!project) {
    return { canceled: true, reason: 'invalid-project' };
  }

  const recentProjects = await rememberProject(projectPath);
  return { canceled: false, projectPath, manifestPath, project: await hydrateProject(project, projectPath), recentProjects };
});

function inferAssetType(ext) {
  if (['.mp4', '.mov'].includes(ext.toLowerCase())) {
    return 'video';
  }
  if (['.txt', '.json'].includes(ext.toLowerCase())) {
    return 'prompt';
  }
  return 'image';
}

function isSupportedImage(name, type) {
  const ext = path.extname(name).toLowerCase();
  return Boolean(type?.startsWith('image/')) || ['.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(ext);
}

async function createAssetFromPath(projectPath, sourcePath) {
  await ensureProjectFolders(projectPath);
  const ext = path.extname(sourcePath);
  const base = path.basename(sourcePath, ext).replace(/[^\w.-]+/g, '-');
  const fileName = `${Date.now()}-${base}${ext}`;
  const relativePath = path.join('assets', fileName);
  const destinationPath = path.join(projectPath, relativePath);
  await fs.copyFile(sourcePath, destinationPath);
  const normalizedPath = relativePath.replace(/\\/g, '/');

  return {
    id: `asset-${Date.now()}`,
    type: inferAssetType(ext),
    name: path.basename(sourcePath),
    meta: normalizedPath,
    path: normalizedPath,
    previewUrl: inferAssetType(ext) === 'image' ? await toPreviewUrl(projectPath, normalizedPath) : undefined,
    tone: 'teal',
  };
}

ipcMain.handle('project:import-asset', async (_event, projectPath) => {
  if (!projectPath) {
    return { canceled: true, reason: 'missing-project-path' };
  }

  const result = await dialog.showOpenDialog({
    title: 'Import Asset',
    properties: ['openFile'],
    filters: [
      { name: 'Media and prompts', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'mp4', 'mov', 'txt', 'json'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const sourcePath = result.filePaths[0];
  const asset = await createAssetFromPath(projectPath, sourcePath);

  return {
    canceled: false,
    asset,
  };
});

ipcMain.handle('project:import-dropped-assets', async (_event, projectPath, files) => {
  if (!projectPath) {
    return { canceled: true, reason: 'missing-project-path' };
  }

  const imageFiles = (files || []).filter((file) => isSupportedImage(file.name, file.type));
  if (imageFiles.length === 0) {
    return { canceled: true, reason: 'unsupported-file-type' };
  }

  await ensureProjectFolders(projectPath);
  const assets = [];

  for (const file of imageFiles) {
    const ext = path.extname(file.name) || '.png';
    const base = path.basename(file.name, ext).replace(/[^\w.-]+/g, '-');
    const fileName = `${Date.now()}-${base}${ext}`;
    const relativePath = path.join('assets', fileName);
    const normalizedPath = relativePath.replace(/\\/g, '/');
    const destinationPath = path.join(projectPath, relativePath);
    if (file.sourcePath && (await pathExists(file.sourcePath))) {
      await fs.copyFile(file.sourcePath, destinationPath);
    } else {
      const bytes = file.bytes instanceof ArrayBuffer ? Buffer.from(new Uint8Array(file.bytes)) : Buffer.from(file.bytes || []);
      if (bytes.length === 0) {
        return { canceled: true, reason: 'empty-file' };
      }
      await fs.writeFile(destinationPath, bytes);
    }
    assets.push({
      id: `asset-${Date.now()}-${assets.length}`,
      type: 'image',
      name: file.name,
      meta: normalizedPath,
      path: normalizedPath,
      previewUrl: await toPreviewUrl(projectPath, normalizedPath),
      tone: 'teal',
    });
  }

  return { canceled: false, assets };
});

ipcMain.handle('template:export', async (_event, project) => {
  const result = await dialog.showSaveDialog({
    title: 'Export Workflow Template',
    defaultPath: `${sanitizeName(project.name)}.workflow.json`,
    filters: [{ name: 'Workflow Template', extensions: ['workflow.json', 'json'] }],
  });

  if (result.canceled || !result.filePath) {
    return { canceled: true };
  }

  const template = {
    version: 1,
    name: project.name,
    exportedAt: new Date().toISOString(),
    workflow: project.workflow,
  };
  await fs.writeFile(result.filePath, JSON.stringify(template, null, 2), 'utf8');
  return { canceled: false, filePath: result.filePath };
});

ipcMain.handle('template:import', async () => {
  const result = await dialog.showOpenDialog({
    title: 'Import Workflow Template',
    properties: ['openFile'],
    filters: [{ name: 'Workflow Template', extensions: ['workflow.json', 'json'] }],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { canceled: true };
  }

  const filePath = result.filePaths[0];
  const template = await readJson(filePath, null);
  if (!template?.workflow?.nodes || !template?.workflow?.edges) {
    return { canceled: true, reason: 'invalid-template' };
  }
  return { canceled: false, filePath, template };
});

async function readSecrets() {
  return readJson(getSecretsPath(), {});
}

async function writeSecrets(secrets) {
  await fs.mkdir(app.getPath('userData'), { recursive: true });
  await fs.writeFile(getSecretsPath(), JSON.stringify(secrets, null, 2), 'utf8');
}

function encryptSecret(value) {
  if (!value) {
    return '';
  }
  if (safeStorage.isEncryptionAvailable()) {
    return `safe:${safeStorage.encryptString(value).toString('base64')}`;
  }
  return `plain:${Buffer.from(value, 'utf8').toString('base64')}`;
}

function decryptSecret(value) {
  if (!value) {
    return '';
  }
  if (value.startsWith('safe:') && safeStorage.isEncryptionAvailable()) {
    return safeStorage.decryptString(Buffer.from(value.slice(5), 'base64'));
  }
  if (value.startsWith('plain:')) {
    return Buffer.from(value.slice(6), 'base64').toString('utf8');
  }
  return '';
}

ipcMain.handle('secrets:list', async () => {
  const secrets = await readSecrets();
  return Object.fromEntries(Object.entries(secrets).map(([providerId, encrypted]) => [providerId, Boolean(encrypted)]));
});

ipcMain.handle('secrets:set', async (_event, providerId, value) => {
  const secrets = await readSecrets();
  if (value) {
    secrets[providerId] = encryptSecret(value);
  } else {
    delete secrets[providerId];
  }
  await writeSecrets(secrets);
  return Object.fromEntries(Object.entries(secrets).map(([id, encrypted]) => [id, Boolean(encrypted)]));
});

ipcMain.handle('secrets:get', async (_event, providerId) => {
  const secrets = await readSecrets();
  return decryptSecret(secrets[providerId]);
});

ipcMain.handle('project:recent', readRecentProjects);
