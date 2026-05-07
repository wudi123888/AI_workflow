/// <reference types="vite/client" />

type ProjectMutationResult =
  | { canceled: true; reason?: string }
  | {
      canceled: false;
      projectPath: string;
      manifestPath: string;
      project: unknown;
      recentProjects: string[];
    };

type ProjectOpenResult =
  | { canceled: true; reason?: string }
  | {
      canceled: false;
      projectPath: string;
      manifestPath: string;
      project: unknown;
      recentProjects: string[];
    };

type AssetImportResult =
  | { canceled: true; reason?: string }
  | {
      canceled: false;
      asset: unknown;
    };

type DroppedAssetImportResult =
  | { canceled: true; reason?: string }
  | {
      canceled: false;
      assets: unknown[];
    };

type TemplateExportResult = { canceled: true } | { canceled: false; filePath: string };

type TemplateImportResult =
  | { canceled: true; reason?: string }
  | {
      canceled: false;
      filePath: string;
      template: {
        name?: string;
        workflow: unknown;
      };
    };

interface Window {
  studio?: {
    createProject: (project: unknown) => Promise<ProjectMutationResult>;
    saveProject: (project: unknown) => Promise<ProjectMutationResult>;
    saveProjectAs: (project: unknown) => Promise<ProjectMutationResult>;
    openProject: () => Promise<ProjectOpenResult>;
    importAsset: (projectPath?: string) => Promise<AssetImportResult>;
    importDroppedAssets: (
      projectPath: string | undefined,
      files: Array<{ name: string; type: string; bytes: ArrayBuffer; sourcePath?: string }>,
    ) => Promise<DroppedAssetImportResult>;
    exportTemplate: (project: unknown) => Promise<TemplateExportResult>;
    importTemplate: () => Promise<TemplateImportResult>;
    getRecentProjects: () => Promise<string[]>;
    listSecrets: () => Promise<Record<string, boolean>>;
    setSecret: (providerId: string, value: string) => Promise<Record<string, boolean>>;
    getSecret: (providerId: string) => Promise<string>;
  };
}
