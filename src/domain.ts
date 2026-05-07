import type { Edge, Node } from 'reactflow';

export type NodeKind =
  | 'input.image'
  | 'input.prompt'
  | 'prompt.enhance'
  | 'image.generate'
  | 'image.edit'
  | 'image.upscale'
  | 'video.generate'
  | 'caption.overlay'
  | 'export.asset';

export type JobStatus = 'queued' | 'running' | 'success' | 'failed' | 'skipped';

export type AssetType = 'image' | 'video' | 'prompt' | 'project';

export type ProviderStatus = 'ready' | 'needs-key';

export type ProviderId = 'local' | 'mock' | 'openai' | 'runway' | 'luma';

export type WorkflowNodeData = {
  kind: NodeKind;
  title: string;
  provider: ProviderId;
  model: string;
  cost: string;
  status: JobStatus;
  progress?: number;
  prompt?: string;
  displayAssetId?: string;
  displayAssetPath?: string;
  displayPreviewUrl?: string;
  generatedPreviewUrl?: string;
  referenceAssetId?: string;
  referenceAssetPath?: string;
  referencePreviewUrl?: string;
  aspectRatio?: string;
  outputCount?: number;
  assetId?: string;
  assetPath?: string;
  previewUrl?: string;
  error?: string;
  output?: string;
};

export type StudioAsset = {
  id: string;
  type: AssetType;
  name: string;
  meta: string;
  tone: string;
  path?: string;
  previewUrl?: string;
};

export type StudioJob = {
  id: string;
  nodeId: string;
  node: string;
  provider: ProviderId;
  status: JobStatus;
  progress: number;
  error?: string;
};

export type Provider = {
  id: ProviderId;
  name: string;
  role: string;
  status: ProviderStatus;
  models: string[];
  requiresKey: boolean;
};

export type ProviderSettings = {
  openai: { configured: boolean };
  runway: { configured: boolean };
  luma: { configured: boolean };
};

export type ProjectSettings = {
  providers: ProviderSettings;
};

export type StudioProject = {
  id: string;
  name: string;
  version: number;
  updatedAt: string;
  projectPath?: string;
  workflow: {
    nodes: Node<WorkflowNodeData>[];
    edges: Edge[];
  };
  assets: StudioAsset[];
  jobs: StudioJob[];
  settings: ProjectSettings;
};

export const defaultProviderSettings: ProviderSettings = {
  openai: { configured: false },
  runway: { configured: false },
  luma: { configured: false },
};

export const initialNodes: Node<WorkflowNodeData>[] = [
  {
    id: 'text-node',
    type: 'studio',
    position: { x: 80, y: 156 },
    data: {
      kind: 'input.prompt',
      title: 'Text',
      provider: 'local',
      model: 'Prompt Draft',
      cost: '0',
      status: 'success',
      prompt: '',
    },
  },
  {
    id: 'image-generate',
    type: 'studio',
    position: { x: 408, y: 58 },
    data: {
      kind: 'image.generate',
      title: 'Image',
      provider: 'mock',
      model: 'Mock Image',
      cost: 'medium',
      status: 'queued',
      prompt: '',
      aspectRatio: '9:16',
      outputCount: 1,
    },
  },
  {
    id: 'video-generate',
    type: 'studio',
    position: { x: 808, y: 156 },
    data: {
      kind: 'video.generate',
      title: 'Video',
      provider: 'mock',
      model: 'Mock Video',
      cost: 'high',
      status: 'queued',
      prompt: '',
    },
  },
];

export const initialEdges: Edge[] = [
  { id: 'e1', source: 'text-node', target: 'image-generate', animated: true },
  { id: 'e2', source: 'image-generate', target: 'video-generate', animated: true },
];

export const initialAssets: StudioAsset[] = [
  { id: 'a1', type: 'image', name: 'product_packshot.png', meta: 'sample asset', tone: 'teal', path: 'assets/product_packshot.png' },
  { id: 'a2', type: 'prompt', name: 'holiday_campaign.prompt', meta: 'sample prompt', tone: 'amber', path: 'assets/holiday_campaign.prompt' },
];

export const baseProviders: Provider[] = [
  {
    id: 'local',
    name: 'Local',
    role: 'Files and export',
    status: 'ready',
    models: ['File System', 'PNG / MP4'],
    requiresKey: false,
  },
  {
    id: 'mock',
    name: 'Mock Adapter',
    role: 'Local validation',
    status: 'ready',
    models: ['Mock LLM', 'Mock Image', 'Mock Video'],
    requiresKey: false,
  },
  {
    id: 'openai',
    name: 'OpenAI',
    role: 'Text / image / video',
    status: 'needs-key',
    models: ['gpt-5.2', 'gpt-image', 'Sora-compatible'],
    requiresKey: true,
  },
  {
    id: 'runway',
    name: 'Runway',
    role: 'Image to video',
    status: 'needs-key',
    models: ['Gen-4 Turbo', 'Gen-4.5'],
    requiresKey: true,
  },
  {
    id: 'luma',
    name: 'Luma',
    role: 'Image / video',
    status: 'needs-key',
    models: ['Photon', 'Ray'],
    requiresKey: true,
  },
];

export const initialJobs: StudioJob[] = [];

export function createProject(name = 'Commerce Ad Workflow MVP'): StudioProject {
  return {
    id: `project-${Date.now()}`,
    name,
    version: 2,
    updatedAt: new Date().toISOString(),
    workflow: {
      nodes: initialNodes,
      edges: initialEdges,
    },
    assets: initialAssets,
    jobs: initialJobs,
    settings: {
      providers: defaultProviderSettings,
    },
  };
}
