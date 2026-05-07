import type { Node } from 'reactflow';
import type { ProjectSettings, ProviderId, WorkflowNodeData } from './domain';

export type WorkflowRequest = {
  node: Node<WorkflowNodeData>;
  inputs: Node<WorkflowNodeData>[];
  settings: ProjectSettings;
};

export type CostEstimate = {
  credits: number;
  label: string;
};

export type ValidationResult = {
  ok: boolean;
  message?: string;
};

export type WorkflowResult = {
  ok: boolean;
  output?: string;
  error?: string;
};

export type ProviderAdapter = {
  id: ProviderId;
  estimateCost(request: WorkflowRequest): Promise<CostEstimate>;
  validate(request: WorkflowRequest): Promise<ValidationResult>;
  execute(request: WorkflowRequest): Promise<WorkflowResult>;
};

const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function describeGeneration(request: WorkflowRequest) {
  if (request.node.data.kind !== 'image.generate') {
    return request.node.id;
  }
  return [
    request.node.id,
    request.node.data.model,
    request.node.data.aspectRatio || '9:16',
    `x${request.node.data.outputCount || 1}`,
  ].join('/');
}

export const mockAdapter: ProviderAdapter = {
  id: 'mock',
  async estimateCost(request) {
    const credits = request.node.data.kind.includes('video') ? 12 : request.node.data.kind.includes('image') ? 4 : 1;
    return { credits, label: `${credits} credits` };
  },
  async validate() {
    return { ok: true };
  },
  async execute(request) {
    await delay(request.node.data.kind.includes('video') ? 900 : 550);
    return { ok: true, output: `mock://${describeGeneration(request)}/${Date.now()}` };
  },
};

export const localAdapter: ProviderAdapter = {
  id: 'local',
  async estimateCost() {
    return { credits: 0, label: '0 credits' };
  },
  async validate() {
    return { ok: true };
  },
  async execute(request) {
    await delay(160);
    return { ok: true, output: `local://${request.node.id}` };
  },
};

export function createCloudPlaceholderAdapter(provider: Exclude<ProviderId, 'local' | 'mock'>): ProviderAdapter {
  return {
    id: provider,
    async estimateCost(request) {
      const credits = request.node.data.kind.includes('video') ? 14 : request.node.data.kind.includes('image') ? 5 : 2;
      return { credits, label: `${credits} credits` };
    },
    async validate(request) {
      if (!request.settings.providers[provider].configured) {
        return { ok: false, message: `${provider} API key is required` };
      }
      return { ok: true };
    },
    async execute(request) {
      await delay(request.node.data.kind.includes('video') ? 1100 : 700);
      return { ok: true, output: `${provider}://placeholder/${describeGeneration(request)}/${Date.now()}` };
    },
  };
}

export function getAdapter(provider: ProviderId): ProviderAdapter {
  if (provider === 'local') {
    return localAdapter;
  }
  if (provider === 'openai' || provider === 'runway' || provider === 'luma') {
    return createCloudPlaceholderAdapter(provider);
  }
  return mockAdapter;
}
