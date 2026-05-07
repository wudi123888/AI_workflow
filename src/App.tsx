import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactFlow, {
  Background,
  Controls,
  Handle,
  MiniMap,
  Position,
  addEdge,
  useEdgesState,
  useNodesState,
  type Connection,
  type Node,
  type NodeProps,
  type ReactFlowInstance,
} from 'reactflow';
import {
  Archive,
  ArrowUp,
  Bot,
  Box,
  ChevronDown,
  CircleDollarSign,
  Clapperboard,
  Download,
  FileJson,
  FolderOpen,
  Image,
  KeyRound,
  Layers3,
  LayoutTemplate,
  Loader2,
  Play,
  Plus,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Square,
  SquarePen,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  baseProviders,
  createProject,
  defaultProviderSettings,
  initialEdges,
  initialNodes,
  type JobStatus,
  type NodeKind,
  type ProjectSettings,
  type ProviderId,
  type ProviderSettings,
  type StudioAsset,
  type StudioJob,
  type StudioProject,
  type WorkflowNodeData,
} from './domain';
import { runWorkflow } from './workflowEngine';
import { getAdapter } from './providerAdapters';

type ResourceTab = 'assets' | 'nodes' | 'models';

const supportedImageExtensions = ['.png', '.jpg', '.jpeg', '.webp', '.gif'];
const aspectRatioOptions = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'];
const outputCountOptions = [1, 2, 3, 4];
const imageModelOptions: Array<{ provider: ProviderId; model: string; label: string }> = [
  { provider: 'mock', model: 'Mock Image', label: 'Mock Image' },
  { provider: 'openai', model: 'gpt-image', label: 'gpt-image' },
  { provider: 'luma', model: 'Photon', label: 'Photon' },
];
const coreNodeKinds: NodeKind[] = ['input.prompt', 'image.generate', 'video.generate'];

const statusLabel: Record<JobStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  success: 'Done',
  failed: 'Failed',
  skipped: 'Skipped',
};

const nodeLibrary: Array<{
  kind: NodeKind;
  title: string;
  provider: ProviderId;
  model: string;
  cost: string;
  icon: 'image' | 'prompt' | 'video';
}> = [
  { kind: 'input.prompt', title: 'Text', provider: 'local', model: 'Prompt Draft', cost: '0', icon: 'prompt' },
  { kind: 'image.generate', title: 'Image', provider: 'mock', model: 'Mock Image', cost: 'medium', icon: 'image' },
  { kind: 'video.generate', title: 'Video', provider: 'mock', model: 'Mock Video', cost: 'high', icon: 'video' },
];

function nodeIcon(kind: string, size = 17) {
  if (kind.includes('video')) return <Clapperboard size={size} />;
  if (kind.includes('image')) return <Image size={size} />;
  if (kind.includes('prompt')) return <Wand2 size={size} />;
  if (kind.includes('export')) return <Download size={size} />;
  return <Box size={size} />;
}

function isSupportedImageFile(file: File) {
  const lowerName = file.name.toLowerCase();
  return file.type.startsWith('image/') || supportedImageExtensions.some((extension) => lowerName.endsWith(extension));
}

function aspectRatioToCss(value?: string) {
  return (value || '9:16').replace(':', ' / ');
}

function imageModelFor(model?: string) {
  return imageModelOptions.find((option) => option.model === model) || imageModelOptions[0];
}

function escapeSvgText(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function generatedImagePreview(data: WorkflowNodeData, output?: string) {
  const label = data.model || 'Mock Image';
  const meta = `${data.aspectRatio || '9:16'} / 2K / *${data.outputCount || 1}`;
  const prompt = escapeSvgText(data.prompt?.trim() || 'Generated image');
  const outputLabel = escapeSvgText(output || 'mock output');
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="720" height="960" viewBox="0 0 720 960">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="#17232d"/>
          <stop offset="0.54" stop-color="#1f3a3d"/>
          <stop offset="1" stop-color="#2c2237"/>
        </linearGradient>
      </defs>
      <rect width="720" height="960" fill="url(#bg)"/>
      <rect x="56" y="56" width="608" height="848" rx="32" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.24)"/>
      <text x="84" y="130" fill="#d7fff8" font-family="Arial, sans-serif" font-size="34" font-weight="700">${label}</text>
      <text x="84" y="178" fill="#c7d2fe" font-family="Arial, sans-serif" font-size="22">${meta}</text>
      <text x="84" y="820" fill="#f8fafc" font-family="Arial, sans-serif" font-size="24">${prompt.slice(0, 42)}</text>
      <text x="84" y="860" fill="#94a3b8" font-family="Arial, sans-serif" font-size="16">${outputLabel}</text>
    </svg>
  `;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function dispatchNodePatch(nodeId: string, patch: Partial<WorkflowNodeData>) {
  window.dispatchEvent(new CustomEvent('studio:update-node-data', { detail: { nodeId, patch } }));
}

function createNodeData(template: (typeof nodeLibrary)[number]): WorkflowNodeData {
  const base: WorkflowNodeData = {
    kind: template.kind,
    title: template.title,
    provider: template.provider,
    model: template.model,
    cost: template.cost,
    status: template.kind.startsWith('input.') ? 'success' : 'queued',
  };

  if (template.kind === 'input.prompt') {
    return { ...base, prompt: '' };
  }
  if (template.kind === 'image.generate') {
    return { ...base, prompt: '', aspectRatio: '9:16', outputCount: 1 };
  }
  if (template.kind === 'video.generate') {
    return { ...base, prompt: '' };
  }
  return base;
}

function onlyCoreWorkflow(nodes: Node<WorkflowNodeData>[], edges: typeof initialEdges) {
  const coreNodes = nodes.filter((node) => coreNodeKinds.includes(node.data.kind));
  const coreNodeIds = new Set(coreNodes.map((node) => node.id));
  return {
    nodes: coreNodes,
    edges: edges.filter((edge) => coreNodeIds.has(edge.source) && coreNodeIds.has(edge.target)),
  };
}

type StudioNodeViewProps = {
  id: string;
  data: WorkflowNodeData;
  selected: boolean;
};

function ImageGenerateNode({ id, data, selected }: StudioNodeViewProps) {
  const aspectRatio = data.aspectRatio || '9:16';
  const outputCount = data.outputCount || 1;
  const activeModel = imageModelFor(data.model);
  const [openPicker, setOpenPicker] = useState<'type' | 'model' | 'ratio' | 'count' | null>(null);
  const mainPreview = data.generatedPreviewUrl || data.displayPreviewUrl;
  const isImportedDisplay = Boolean(data.displayPreviewUrl && !data.generatedPreviewUrl && !data.output);
  const frameStyle = isImportedDisplay ? undefined : { aspectRatio: aspectRatioToCss(aspectRatio) };
  const progress = Math.max(1, Math.min(99, Math.round(data.progress || 4)));

  const updatePrompt = (event: React.ChangeEvent<HTMLTextAreaElement>) => {
    dispatchNodePatch(id, { prompt: event.target.value });
  };

  const updateAspectRatio = (value: string) => {
    dispatchNodePatch(id, { aspectRatio: value });
    setOpenPicker(null);
  };

  const updateOutputCount = (value: number) => {
    dispatchNodePatch(id, { outputCount: value });
    setOpenPicker(null);
  };

  const updateModel = (model: string) => {
    const option = imageModelFor(model);
    dispatchNodePatch(id, { provider: option.provider, model: option.model, status: 'queued', error: undefined });
    setOpenPicker(null);
  };

  const importReference = (event: React.MouseEvent) => {
    event.stopPropagation();
    window.dispatchEvent(new CustomEvent('studio:import-reference-for-node', { detail: { nodeId: id } }));
  };

  const generateImage = (event: React.MouseEvent) => {
    event.stopPropagation();
    window.dispatchEvent(new CustomEvent('studio:run-image-node', { detail: { nodeId: id } }));
  };

  return (
    <div className={`studio-node generate-node is-${data.status} ${selected ? 'is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="generate-head">
        <div className="generate-title">
          <span className="node-icon">{nodeIcon(data.kind)}</span>
          <div>
            <strong>{data.title}</strong>
            <span>{data.provider} / {data.model}</span>
          </div>
        </div>
        <span className={`generate-status is-${data.status}`}>{statusLabel[data.status]}</span>
      </div>

      <div className={`generate-frame ${isImportedDisplay ? 'has-imported-display' : ''}`} style={frameStyle}>
        {mainPreview ? (
          <img className="generate-frame-image" src={mainPreview} alt={data.generatedPreviewUrl ? 'Generated' : 'Display'} />
        ) : data.output ? (
          <div className="generate-output">
            <Image size={30} />
            <span>{data.output}</span>
          </div>
        ) : (
          <Image size={34} />
        )}
        {data.status === 'running' ? (
          <div className="generate-progress-overlay">
            <div className="generate-progress-backdrop" />
            <strong>{progress}%</strong>
            <div className="generate-progress-wave" style={{ width: `${progress}%` }} />
          </div>
        ) : null}
      </div>

      <div className="generate-compose nodrag nopan">
        <button className="reference-button" type="button" onClick={importReference}>
          {data.referencePreviewUrl ? (
            <img src={data.referencePreviewUrl} alt="Reference" />
          ) : (
            <span>
              <Image size={15} />
            </span>
          )}
        </button>
        <textarea
          value={data.prompt || ''}
          placeholder="Describe the image you want to generate..."
          onChange={updatePrompt}
          onClick={(event) => event.stopPropagation()}
        />
      </div>

      <div className="generate-controls nodrag nopan">
        <div className="option-picker">
          <button className="option-trigger" type="button" onClick={() => setOpenPicker(openPicker === 'type' ? null : 'type')}>
            Image Generate
            <ChevronDown size={15} />
          </button>
          {openPicker === 'type' ? (
            <div className="option-popover compact-popover">
              <button className="is-active" type="button" onClick={() => setOpenPicker(null)}>
                <Image size={15} />
                Image Generate
              </button>
              <button disabled type="button">
                <Wand2 size={15} />
                Image Edit
              </button>
              <button disabled type="button">
                <Sparkles size={15} />
                Upscale
              </button>
            </div>
          ) : null}
        </div>
        <div className="option-picker">
          <button className="option-trigger" type="button" onClick={() => setOpenPicker(openPicker === 'model' ? null : 'model')}>
            {activeModel.label}
            <ChevronDown size={15} />
          </button>
          {openPicker === 'model' ? (
            <div className="option-popover compact-popover">
              {imageModelOptions.map((option) => (
                <button
                  className={option.model === activeModel.model ? 'is-active' : ''}
                  key={option.model}
                  type="button"
                  onClick={() => updateModel(option.model)}
                >
                  <Bot size={15} />
                  {option.label}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <div className="ratio-picker">
          <button className="ratio-trigger" type="button" onClick={() => setOpenPicker(openPicker === 'ratio' ? null : 'ratio')}>
            <span className="ratio-trigger-icon" style={{ aspectRatio: aspectRatioToCss(aspectRatio) }} />
            {aspectRatio} / 2K
            <ChevronDown size={15} />
          </button>
          {openPicker === 'ratio' ? (
            <div className="ratio-popover">
              <strong>Aspect Ratio</strong>
              <div className="ratio-popover-grid">
                {aspectRatioOptions.map((ratio) => (
                  <button
                    className={ratio === aspectRatio ? 'is-active' : ''}
                    key={ratio}
                    type="button"
                    onClick={() => updateAspectRatio(ratio)}
                  >
                    <span style={{ aspectRatio: aspectRatioToCss(ratio) }} />
                    {ratio}
                  </button>
                ))}
              </div>
              <strong>Resolution</strong>
              <div className="resolution-popover-toggle">
                <button className="is-active" type="button">2K</button>
                <button disabled type="button">4K</button>
              </div>
            </div>
          ) : null}
        </div>
        <div className="option-picker count-picker">
          <button className="option-trigger" type="button" onClick={() => setOpenPicker(openPicker === 'count' ? null : 'count')}>
            *{outputCount}
            <ChevronDown size={15} />
          </button>
          {openPicker === 'count' ? (
            <div className="option-popover count-popover">
              {outputCountOptions.map((count) => (
                <button className={count === outputCount ? 'is-active' : ''} key={count} type="button" onClick={() => updateOutputCount(count)}>
                  *{count}
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <button className="generate-run-button" type="button" onClick={generateImage} disabled={data.status === 'running'}>
          {data.status === 'running' ? <Loader2 className="spin" size={18} /> : <ArrowUp size={20} />}
        </button>
      </div>

      {data.error ? <p className="node-error">{data.error}</p> : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function TextNode({ id, data, selected }: StudioNodeViewProps) {
  return (
    <div className={`studio-node text-node is-${data.status} ${selected ? 'is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="node-title-row">
        <span className="node-icon">{nodeIcon(data.kind)}</span>
        <strong>{data.title}</strong>
      </div>
      <textarea
        className="node-textarea nodrag nopan"
        value={data.prompt || ''}
        placeholder="Write prompt text..."
        onChange={(event) => dispatchNodePatch(id, { prompt: event.target.value })}
        onClick={(event) => event.stopPropagation()}
      />
      <div className="node-footer">
        <span>{statusLabel[data.status]}</span>
        <span>{data.model}</span>
      </div>
      {data.error ? <p className="node-error">{data.error}</p> : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

function StudioNode({ id, data, selected }: NodeProps<WorkflowNodeData>) {
  if (data.kind === 'input.prompt') {
    return <TextNode id={id} data={data} selected={selected} />;
  }
  if (data.kind === 'image.generate') {
    return <ImageGenerateNode id={id} data={data} selected={selected} />;
  }

  const showImagePreview = data.kind === 'input.image' || Boolean(data.previewUrl);
  const importNodeImage = (event: React.MouseEvent) => {
    event.stopPropagation();
    window.dispatchEvent(new CustomEvent('studio:import-image-for-node', { detail: { nodeId: id } }));
  };

  return (
    <div className={`studio-node is-${data.status} ${selected ? 'is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="node-title-row">
        <span className="node-icon">{nodeIcon(data.kind)}</span>
        <strong>{data.title}</strong>
      </div>
      <div className="node-meta">
        <span>{data.provider}</span>
        <span>{data.model}</span>
      </div>
      {showImagePreview ? (
        <div className={`node-preview ${data.previewUrl ? 'has-image' : 'is-empty'}`}>
          {data.previewUrl ? <img src={data.previewUrl} alt={data.title} /> : <span>Drop image here</span>}
        </div>
      ) : null}
      {data.kind === 'input.image' ? (
        <button className="node-import-button nodrag nopan" type="button" onClick={importNodeImage}>
          <Upload size={14} />
          Import image
        </button>
      ) : null}
      <div className="node-footer">
        <span>{statusLabel[data.status]}</span>
        <span>{data.cost}</span>
      </div>
      {data.error ? <p className="node-error">{data.error}</p> : null}
      <Handle type="source" position={Position.Right} />
    </div>
  );
}

const nodeTypes = { studio: StudioNode };

function mergeSettings(settings?: Partial<ProjectSettings>): ProjectSettings {
  return {
    providers: {
      ...defaultProviderSettings,
      ...(settings?.providers || {}),
    } as ProviderSettings,
  };
}

export default function App() {
  const initialProject = useMemo(() => createProject(), []);
  const [nodes, setNodes, onNodesChange] = useNodesState(initialProject.workflow.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialProject.workflow.edges);
  const [projectName, setProjectName] = useState(initialProject.name);
  const [projectPath, setProjectPath] = useState<string | undefined>(initialProject.projectPath);
  const [assets, setAssets] = useState<StudioAsset[]>(initialProject.assets);
  const [jobs, setJobs] = useState<StudioJob[]>(initialProject.jobs);
  const [settings, setSettings] = useState<ProjectSettings>(initialProject.settings);
  const [secretStatus, setSecretStatus] = useState<Record<string, boolean>>({});
  const [keyDrafts, setKeyDrafts] = useState<Record<string, string>>({});
  const [activeTab, setActiveTab] = useState<ResourceTab>('assets');
  const [message, setMessage] = useState('Project not saved');
  const [skipCompleted, setSkipCompleted] = useState(true);
  const [isRunning, setIsRunning] = useState(false);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>('image-generate');
  const cancelRunRef = useRef(false);
  const canvasRef = useRef<HTMLElement | null>(null);
  const [reactFlowInstance, setReactFlowInstance] = useState<ReactFlowInstance<WorkflowNodeData> | null>(null);

  useEffect(() => {
    void window.studio?.listSecrets().then((status) => {
      setSecretStatus(status);
      setSettings((current) => ({
        ...current,
        providers: {
          ...current.providers,
          openai: { configured: Boolean(status.openai) },
          runway: { configured: Boolean(status.runway) },
          luma: { configured: Boolean(status.luma) },
        },
      }));
    });
  }, []);

  const onConnect = useCallback(
    (connection: Connection) => setEdges((eds) => addEdge({ ...connection, animated: true }, eds)),
    [setEdges],
  );

  const project = useMemo<StudioProject>(
    () => ({
      id: initialProject.id,
      name: projectName,
      version: 2,
      updatedAt: new Date().toISOString(),
      projectPath,
      workflow: { nodes, edges },
      assets,
      jobs,
      settings,
    }),
    [assets, edges, initialProject.id, jobs, nodes, projectName, projectPath, settings],
  );

  const providerRows = useMemo(
    () =>
      baseProviders.map((provider) => {
        if (provider.id === 'mock' || provider.id === 'local') {
          return { ...provider, status: 'ready' as const };
        }
        return { ...provider, status: secretStatus[provider.id] ? ('ready' as const) : ('needs-key' as const) };
      }),
    [secretStatus],
  );

  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) || null,
    [nodes, selectedNodeId],
  );

  const selectedProvider = useMemo(
    () => baseProviders.find((provider) => provider.id === selectedNode?.data.provider),
    [selectedNode],
  );

  const readyProviders = providerRows.filter((provider) => provider.status === 'ready').length;
  const failedJobs = jobs.filter((job) => job.status === 'failed').length;

  const loadProject = (loaded: Partial<StudioProject>, loadedPath?: string) => {
    const loadedSettings = mergeSettings(loaded.settings);
    const workflow = onlyCoreWorkflow(loaded.workflow?.nodes || initialNodes, loaded.workflow?.edges || initialEdges);
    setProjectName(loaded.name || 'Untitled Project');
    setProjectPath(loaded.projectPath || loadedPath);
    setNodes(workflow.nodes.length ? workflow.nodes : initialNodes);
    setEdges(workflow.nodes.length ? workflow.edges : initialEdges);
    setAssets(loaded.assets || []);
    setJobs(loaded.jobs || []);
    setSettings({
      ...loadedSettings,
      providers: {
        ...loadedSettings.providers,
        openai: { configured: Boolean(secretStatus.openai) },
        runway: { configured: Boolean(secretStatus.runway) },
        luma: { configured: Boolean(secretStatus.luma) },
      },
    });
    setSelectedNodeId((workflow.nodes.length ? workflow.nodes : initialNodes)[0]?.id || null);
  };

  const createNewProject = async () => {
    const nextProject = createProject(projectName || 'Commerce Ad Workflow MVP');
    if (!window.studio) {
      loadProject(nextProject);
      setMessage('Created browser-only project');
      return;
    }

    const result = await window.studio.createProject(nextProject);
    if (!result.canceled) {
      loadProject(result.project as StudioProject, result.projectPath);
      setMessage(`Created ${result.projectPath}`);
    }
  };

  const saveProject = async () => {
    if (!window.studio) {
      setMessage('Save requires the Electron desktop shell');
      return;
    }

    const result = projectPath ? await window.studio.saveProject(project) : await window.studio.saveProjectAs(project);
    if (!result.canceled) {
      setProjectPath(result.projectPath);
      setMessage(`Saved ${result.manifestPath}`);
    } else if (result.reason === 'missing-project-path') {
      setMessage('Choose Save As before saving this project');
    }
  };

  const saveProjectAs = async () => {
    if (!window.studio) {
      setMessage('Save As requires the Electron desktop shell');
      return;
    }
    const result = await window.studio.saveProjectAs(project);
    if (!result.canceled) {
      setProjectPath(result.projectPath);
      setMessage(`Saved as ${result.projectPath}`);
    }
  };

  const openProject = async () => {
    if (!window.studio) {
      setMessage('Open requires the Electron desktop shell');
      return;
    }
    const result = await window.studio.openProject();
    if (!result.canceled) {
      loadProject(result.project as StudioProject, result.projectPath);
      setMessage(`Opened ${result.projectPath}`);
    } else if (result.reason) {
      setMessage(`Open failed: ${result.reason}`);
    }
  };

  const importAsset = async () => {
    if (!window.studio) {
      setMessage('Asset import requires the Electron desktop shell');
      return;
    }
    const result = await window.studio.importAsset(projectPath);
    if (!result.canceled) {
      const asset = result.asset as StudioAsset;
      setAssets((current) => [...current, asset]);
      if (asset.type === 'image') {
        createImageNodeFromAsset(asset, getCanvasCenterPosition());
        setMessage('Image imported and added to canvas');
      } else {
        setMessage('Asset imported into project folder');
      }
    } else if (result.reason === 'missing-project-path') {
      setMessage('Create or save a project folder before importing assets');
    }
  };

  const getCanvasCenterPosition = () => {
    const bounds = canvasRef.current?.getBoundingClientRect();
    const point = {
      x: (bounds?.left || 0) + (bounds?.width || 700) / 2,
      y: (bounds?.top || 0) + (bounds?.height || 420) / 2,
    };
    const instance = reactFlowInstance as
      | (ReactFlowInstance<WorkflowNodeData> & {
          screenToFlowPosition?: (position: { x: number; y: number }) => { x: number; y: number };
          project?: (position: { x: number; y: number }) => { x: number; y: number };
        })
      | null;

    if (instance?.screenToFlowPosition) {
      return instance.screenToFlowPosition(point);
    }
    return instance?.project ? instance.project({ x: point.x - (bounds?.left || 0), y: point.y - (bounds?.top || 0) - 48 }) : { x: 360, y: 180 };
  };

  const createImageNodeFromAsset = (asset: StudioAsset, position: { x: number; y: number }) => {
    const id = `image.generate-${Date.now()}`;
    const nextNode: Node<WorkflowNodeData> = {
      id,
      type: 'studio',
      position,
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
        displayAssetId: asset.id,
        displayAssetPath: asset.path || asset.meta,
        displayPreviewUrl: asset.previewUrl,
      },
    };
    setNodes((current) => [...current, nextNode]);
    setSelectedNodeId(id);
    return nextNode;
  };

  const importImageIntoNode = useCallback(
    async (nodeId: string, slot: 'display' | 'reference' = 'reference') => {
      if (!window.studio) {
        setMessage('Image import requires the Electron desktop shell');
        return;
      }
      if (!projectPath) {
        setMessage('Create or save a project folder before importing images');
        return;
      }

      const result = await window.studio.importAsset(projectPath);
      if (result.canceled) {
        if (result.reason === 'missing-project-path') {
          setMessage('Create or save a project folder before importing images');
        }
        return;
      }

      const asset = result.asset as StudioAsset;
      setAssets((current) => [...current, asset]);
      if (asset.type !== 'image') {
        setMessage('Only image assets can be attached to an image node');
        return;
      }

      setNodes((current) =>
        current.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  title: node.data.kind === 'input.prompt' ? node.data.title : 'Image',
                  status: node.data.kind === 'input.image' ? 'success' : 'queued',
                  error: undefined,
                  assetId: node.data.kind === 'input.image' ? asset.id : node.data.assetId,
                  assetPath: node.data.kind === 'input.image' ? asset.path || asset.meta : node.data.assetPath,
                  previewUrl: node.data.kind === 'input.image' ? asset.previewUrl : node.data.previewUrl,
                  displayAssetId: node.data.kind === 'image.generate' && slot === 'display' ? asset.id : node.data.displayAssetId,
                  displayAssetPath:
                    node.data.kind === 'image.generate' && slot === 'display' ? asset.path || asset.meta : node.data.displayAssetPath,
                  displayPreviewUrl: node.data.kind === 'image.generate' && slot === 'display' ? asset.previewUrl : node.data.displayPreviewUrl,
                  referenceAssetId: node.data.kind === 'image.generate' && slot === 'reference' ? asset.id : node.data.referenceAssetId,
                  referenceAssetPath:
                    node.data.kind === 'image.generate' && slot === 'reference' ? asset.path || asset.meta : node.data.referenceAssetPath,
                  referencePreviewUrl:
                    node.data.kind === 'image.generate' && slot === 'reference' ? asset.previewUrl : node.data.referencePreviewUrl,
                  generatedPreviewUrl: node.data.kind === 'image.generate' ? undefined : node.data.generatedPreviewUrl,
                  output: node.data.kind === 'image.generate' ? undefined : node.data.output,
                },
              }
            : node,
        ),
      );
      setSelectedNodeId(nodeId);
      setMessage(slot === 'display' ? 'Image imported into display area' : 'Reference image imported');
    },
    [projectPath, setNodes],
  );

  const runImageNode = useCallback(
    async (nodeId: string) => {
      const targetNode = nodes.find((node) => node.id === nodeId && node.data.kind === 'image.generate');
      if (!targetNode) {
        setMessage('Image node not found');
        return;
      }

      const runningNode: Node<WorkflowNodeData> = {
        ...targetNode,
        data: {
          ...targetNode.data,
          status: 'running',
          progress: 4,
          error: undefined,
          output: undefined,
          generatedPreviewUrl: undefined,
        },
      };
      const job: StudioJob = {
        id: `job-${nodeId}`,
        nodeId,
        node: targetNode.data.title,
        provider: targetNode.data.provider,
        status: 'running',
        progress: 35,
      };

      setSelectedNodeId(nodeId);
      setMessage(`Generating image with ${targetNode.data.model}`);
      setNodes((current) => current.map((node) => (node.id === nodeId ? runningNode : node)));
      setJobs((current) => [job, ...current.filter((item) => item.nodeId !== nodeId)]);

      const adapter = getAdapter(targetNode.data.provider);
      const request = { node: runningNode, inputs: [], settings };
      const validation = await adapter.validate(request);
      if (!validation.ok) {
        setNodes((current) =>
          current.map((node) =>
            node.id === nodeId ? { ...node, data: { ...node.data, status: 'failed', progress: 0, error: validation.message } } : node,
          ),
        );
        setJobs((current) =>
          current.map((item) => (item.nodeId === nodeId ? { ...item, status: 'failed', progress: 0, error: validation.message } : item)),
        );
        setMessage(validation.message || 'Image generation failed validation');
        return;
      }

      let animatedProgress = 8;
      setNodes((current) =>
        current.map((node) => (node.id === nodeId ? { ...node, data: { ...node.data, progress: animatedProgress } } : node)),
      );
      const progressTimer = window.setInterval(() => {
        animatedProgress = Math.min(94, animatedProgress + Math.max(2, Math.round((94 - animatedProgress) * 0.18)));
        setNodes((current) =>
          current.map((node) =>
            node.id === nodeId && node.data.status === 'running'
              ? { ...node, data: { ...node.data, progress: animatedProgress } }
              : node,
          ),
        );
      }, 140);

      const result = await adapter.execute(request);
      window.clearInterval(progressTimer);
      if (!result.ok) {
        setNodes((current) =>
          current.map((node) =>
            node.id === nodeId ? { ...node, data: { ...node.data, status: 'failed', progress: 0, error: result.error } } : node,
          ),
        );
        setJobs((current) =>
          current.map((item) => (item.nodeId === nodeId ? { ...item, status: 'failed', progress: 0, error: result.error } : item)),
        );
        setMessage(result.error || 'Image generation failed');
        return;
      }

      const generatedPreviewUrl = generatedImagePreview(targetNode.data, result.output);
      setNodes((current) =>
        current.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                data: {
                  ...node.data,
                  status: 'success',
                  progress: 100,
                  output: result.output,
                  generatedPreviewUrl,
                  error: undefined,
                },
              }
            : node,
        ),
      );
      setJobs((current) => current.map((item) => (item.nodeId === nodeId ? { ...item, status: 'success', progress: 100 } : item)));
      setMessage(`Generated ${targetNode.data.outputCount || 1} image${(targetNode.data.outputCount || 1) === 1 ? '' : 's'}`);
    },
    [nodes, settings, setNodes],
  );

  useEffect(() => {
    const handleImportForNode = (event: Event) => {
      const nodeId = (event as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (nodeId) {
        void importImageIntoNode(nodeId, 'display');
      }
    };
    const handleImportReferenceForNode = (event: Event) => {
      const nodeId = (event as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (nodeId) {
        void importImageIntoNode(nodeId, 'reference');
      }
    };
    const handleNodeUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ nodeId?: string; patch?: Partial<WorkflowNodeData> }>).detail;
      if (!detail?.nodeId || !detail.patch) {
        return;
      }
      const patch = detail.patch;
      setNodes((current) =>
        current.map((node) =>
          node.id === detail.nodeId
            ? (() => {
                const shouldClearOutput = Boolean(
                  patch.prompt !== undefined ||
                    patch.model ||
                    patch.provider ||
                    patch.aspectRatio ||
                    patch.outputCount ||
                    patch.displayAssetId ||
                    patch.referenceAssetId,
                );
                return {
                  ...node,
                  data: {
                    ...node.data,
                    ...patch,
                    status: !node.data.kind.startsWith('input.') ? patch.status || 'queued' : node.data.status,
                    progress: shouldClearOutput ? undefined : node.data.progress,
                    error: patch.error,
                    output: shouldClearOutput ? undefined : node.data.output,
                    generatedPreviewUrl: shouldClearOutput ? undefined : node.data.generatedPreviewUrl,
                  },
                };
              })()
            : node,
        ),
      );
      setSelectedNodeId(detail.nodeId);
    };
    const handleRunImageNode = (event: Event) => {
      const nodeId = (event as CustomEvent<{ nodeId?: string }>).detail?.nodeId;
      if (nodeId) {
        void runImageNode(nodeId);
      }
    };

    window.addEventListener('studio:import-image-for-node', handleImportForNode);
    window.addEventListener('studio:import-reference-for-node', handleImportReferenceForNode);
    window.addEventListener('studio:update-node-data', handleNodeUpdate);
    window.addEventListener('studio:run-image-node', handleRunImageNode);
    return () => {
      window.removeEventListener('studio:import-image-for-node', handleImportForNode);
      window.removeEventListener('studio:import-reference-for-node', handleImportReferenceForNode);
      window.removeEventListener('studio:update-node-data', handleNodeUpdate);
      window.removeEventListener('studio:run-image-node', handleRunImageNode);
    };
  }, [importImageIntoNode, runImageNode, setNodes]);

  const saveProviderKey = async (providerId: string) => {
    if (!window.studio) {
      setMessage('Key storage requires the Electron desktop shell');
      return;
    }
    const status = await window.studio.setSecret(providerId, keyDrafts[providerId] || '');
    setSecretStatus(status);
    setKeyDrafts((current) => ({ ...current, [providerId]: '' }));
    setMessage(`${providerId} key updated`);
    if (providerId === 'openai' || providerId === 'runway' || providerId === 'luma') {
      setSettings((current) => ({
        ...current,
        providers: {
          ...current.providers,
          [providerId]: { configured: Boolean(keyDrafts[providerId]) },
        },
      }));
    }
  };

  const exportTemplate = async () => {
    if (!window.studio) {
      setMessage('Template export requires the Electron desktop shell');
      return;
    }
    const result = await window.studio.exportTemplate(project);
    if (!result.canceled) {
      setMessage(`Exported template ${result.filePath}`);
    }
  };

  const importTemplate = async () => {
    if (!window.studio) {
      setMessage('Template import requires the Electron desktop shell');
      return;
    }
    const result = await window.studio.importTemplate();
    if (!result.canceled) {
      const workflow = result.template.workflow as StudioProject['workflow'];
      const coreWorkflow = onlyCoreWorkflow(workflow.nodes, workflow.edges);
      setNodes(coreWorkflow.nodes.length ? coreWorkflow.nodes : initialNodes);
      setEdges(coreWorkflow.nodes.length ? coreWorkflow.edges : initialEdges);
      setJobs([]);
      setSelectedNodeId((coreWorkflow.nodes.length ? coreWorkflow.nodes : initialNodes)[0]?.id || null);
      setMessage(`Imported template ${result.filePath}`);
    } else if (result.reason) {
      setMessage(`Template import failed: ${result.reason}`);
    }
  };

  const updateSelectedNode = (patch: Partial<WorkflowNodeData>) => {
    if (!selectedNodeId) {
      return;
    }
    const shouldQueue = Boolean(
      patch.provider ||
        patch.model ||
        patch.prompt !== undefined ||
        patch.aspectRatio ||
        patch.outputCount ||
        patch.referenceAssetId,
    );
    setNodes((current) =>
      current.map((node) =>
        node.id === selectedNodeId
          ? {
              ...node,
              data: {
                ...node.data,
                ...patch,
                status: shouldQueue && !node.data.kind.startsWith('input.') ? 'queued' : node.data.status,
                error: shouldQueue ? undefined : node.data.error,
              },
            }
          : node,
      ),
    );
  };

  const addNodeFromLibrary = (template: (typeof nodeLibrary)[number]) => {
    const id = `${template.kind}-${Date.now()}`;
    const nextNode: Node<WorkflowNodeData> = {
      id,
      type: 'studio',
      position: {
        x: 220 + (nodes.length % 4) * 180,
        y: 140 + Math.floor(nodes.length / 4) * 160,
      },
      data: {
        ...createNodeData(template),
      },
    };
    setNodes((current) => [...current, nextNode]);
    setSelectedNodeId(id);
    setMessage(`Added ${template.title}`);
  };

  const getDropPosition = (event: React.DragEvent) => {
    const instance = reactFlowInstance as
      | (ReactFlowInstance<WorkflowNodeData> & {
          screenToFlowPosition?: (position: { x: number; y: number }) => { x: number; y: number };
          project?: (position: { x: number; y: number }) => { x: number; y: number };
        })
      | null;

    if (instance?.screenToFlowPosition) {
      return instance.screenToFlowPosition({ x: event.clientX, y: event.clientY });
    }

    const bounds = canvasRef.current?.getBoundingClientRect();
    const point = {
      x: event.clientX - (bounds?.left || 0),
      y: event.clientY - (bounds?.top || 0) - 48,
    };
    return instance?.project ? instance.project(point) : point;
  };

  const handleCanvasDragOver = (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = 'copy';
  };

  const importDroppedFiles = async (files: File[], position: { x: number; y: number }) => {
    if (!window.studio) {
      setMessage('Dropping images requires the Electron desktop shell');
      return;
    }
    if (!projectPath) {
      setMessage('Create or save a project folder before dropping images');
      return;
    }

    const imageFiles = files.filter(isSupportedImageFile);
    if (imageFiles.length === 0) {
      setMessage('Only image files are supported on the canvas');
      return;
    }

    let payload: Array<{ name: string; type: string; bytes: ArrayBuffer; sourcePath?: string }>;
    try {
      payload = await Promise.all(
        imageFiles.map(async (file) => ({
          name: file.name,
          type: file.type,
          sourcePath: (file as File & { path?: string }).path,
          bytes: await file.arrayBuffer(),
        })),
      );
    } catch {
      setMessage('Could not read the dropped image file');
      return;
    }

    const result = await window.studio.importDroppedAssets(projectPath, payload);
    if (result.canceled) {
      setMessage(
        result.reason === 'unsupported-file-type'
          ? 'Only PNG, JPG, WEBP and GIF are supported'
          : result.reason === 'empty-file'
            ? 'The dropped image could not be read'
            : 'Image drop was cancelled',
      );
      return;
    }

    const importedAssets = result.assets as StudioAsset[];
    setAssets((current) => [...current, ...importedAssets]);
    importedAssets.forEach((asset, index) => {
      createImageNodeFromAsset(asset, { x: position.x + index * 28, y: position.y + index * 28 });
    });
    setMessage(`Imported ${importedAssets.length} image${importedAssets.length === 1 ? '' : 's'} to canvas`);
  };

  const handleCanvasDrop = async (event: React.DragEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const position = getDropPosition(event);
    const assetId = event.dataTransfer.getData('application/x-studio-asset');

    if (assetId) {
      const asset = assets.find((item) => item.id === assetId);
      if (!asset || asset.type !== 'image') {
        setMessage('Only image assets can be dropped on the canvas');
        return;
      }
      createImageNodeFromAsset(asset, position);
      setMessage(`Added ${asset.name} to canvas`);
      return;
    }

    const files = Array.from(event.dataTransfer.items || [])
      .map((item) => (item.kind === 'file' ? item.getAsFile() : null))
      .filter((file): file is File => Boolean(file));
    await importDroppedFiles(files.length ? files : Array.from(event.dataTransfer.files), position);
  };

  const handleAssetDragStart = (event: React.DragEvent, asset: StudioAsset) => {
    event.dataTransfer.setData('application/x-studio-asset', asset.id);
    event.dataTransfer.effectAllowed = 'copy';
  };

  const executeWorkflow = async (runNodes: typeof nodes) => {
    if (isRunning) {
      return;
    }
    cancelRunRef.current = false;
    setIsRunning(true);
    setMessage('Workflow run started');
    await runWorkflow({
      nodes: runNodes,
      edges,
      settings,
      skipCompleted,
      onNodesChange: setNodes,
      onJobsChange: setJobs,
      onMessage: setMessage,
      shouldCancel: () => cancelRunRef.current,
    });
    setIsRunning(false);
  };

  const retryFailed = async () => {
    const nextNodes: Node<WorkflowNodeData>[] = nodes.map((node) =>
      node.data.status === 'failed'
        ? { ...node, data: { ...node.data, status: 'queued' as const, error: undefined } }
        : node,
    );
    setNodes(nextNodes);
    await executeWorkflow(nextNodes);
  };

  const resetWorkflow = () => {
    setNodes((current) =>
      current.map((node) => ({
        ...node,
        data: {
          ...node.data,
          status: node.data.kind.startsWith('input.') ? 'success' : 'queued',
          progress: undefined,
          error: undefined,
          output: undefined,
          generatedPreviewUrl: undefined,
        },
      })),
    );
    setJobs([]);
    setMessage('Workflow state reset');
  };

  const run = async () => {
    await executeWorkflow(nodes);
  };

  const cancelRun = () => {
    cancelRunRef.current = true;
    setMessage('Cancelling workflow run');
  };

  const handleNodeClick = useCallback((_event: React.MouseEvent, node: Node<WorkflowNodeData>) => {
    setSelectedNodeId(node.id);
  }, []);

  return (
    <main className="app-shell">
      <aside className="rail" aria-label="Main navigation">
        <button className="rail-logo" title="AI Creative Studio">
          <Sparkles size={22} />
        </button>
        <button className="rail-button is-active" title="Workspace">
          <Layers3 size={21} />
        </button>
        <button className="rail-button" title="Assets" onClick={() => setActiveTab('assets')}>
          <Archive size={21} />
        </button>
        <button className="rail-button" title="Models" onClick={() => setActiveTab('models')}>
          <Bot size={21} />
        </button>
        <button className="rail-button" title="Templates" onClick={importTemplate}>
          <LayoutTemplate size={21} />
        </button>
        <button className="rail-button rail-bottom" title="Settings">
          <Settings size={21} />
        </button>
      </aside>

      <section className="workspace">
        <header className="topbar">
          <div className="project-strip">
            <div className="project-name">
              <FileJson size={18} />
              <input value={projectName} onChange={(event) => setProjectName(event.target.value)} />
            </div>
            <span className={`save-state ${projectPath ? 'is-saved' : 'is-draft'}`}>{projectPath ? 'Saved folder' : 'Draft'}</span>
          </div>
          <div className="topbar-actions">
            <button className="text-button" onClick={createNewProject}>
              <Plus size={16} />
              New
            </button>
            <button className="text-button" onClick={openProject}>
              <FolderOpen size={16} />
              Open
            </button>
            <button className="text-button" onClick={saveProject}>
              <Save size={16} />
              Save
            </button>
            <button className="text-button" onClick={saveProjectAs}>
              <SquarePen size={16} />
              Save As
            </button>
            <button className="text-button" onClick={importTemplate}>
              <Upload size={16} />
              Import
            </button>
            <button className="text-button" onClick={exportTemplate}>
              <Download size={16} />
              Export
            </button>
            <button className="primary-button" onClick={run} disabled={isRunning}>
              {isRunning ? <Loader2 className="spin" size={16} /> : <Play size={16} />}
              Run
            </button>
            {isRunning ? (
              <button className="danger-button" onClick={cancelRun}>
                <Square size={15} />
                Stop
              </button>
            ) : null}
          </div>
        </header>

        <div className="workbench">
          <section className="resource-panel" aria-label="Resources">
            <div className="panel-title">
              <strong>Resources</strong>
              <span>{assets.length} assets</span>
            </div>
            <div className="resource-tabs">
              <button className={activeTab === 'assets' ? 'is-active' : ''} onClick={() => setActiveTab('assets')}>
                Assets
              </button>
              <button className={activeTab === 'nodes' ? 'is-active' : ''} onClick={() => setActiveTab('nodes')}>
                Nodes
              </button>
              <button className={activeTab === 'models' ? 'is-active' : ''} onClick={() => setActiveTab('models')}>
                Models
              </button>
            </div>

            {activeTab === 'assets' ? (
              <div className="panel-list">
                <button className="drop-zone" onClick={importAsset}>
                  <Upload size={20} />
                  <span>Import asset</span>
                </button>
                {assets.map((asset) => (
                  <article
                    className="asset-row"
                    key={asset.id}
                    draggable={asset.type === 'image'}
                    onDragStart={(event) => handleAssetDragStart(event, asset)}
                  >
                    {asset.previewUrl ? (
                      <img className="asset-thumb" src={asset.previewUrl} alt={asset.name} />
                    ) : (
                      <span className={`asset-swatch tone-${asset.tone}`} />
                    )}
                    <div>
                      <strong>{asset.name}</strong>
                      <span>{asset.path || asset.meta}</span>
                    </div>
                  </article>
                ))}
              </div>
            ) : null}

            {activeTab === 'nodes' ? (
              <div className="panel-list">
                {nodeLibrary.map((template) => (
                  <button className="node-library-row" key={template.kind} onClick={() => addNodeFromLibrary(template)}>
                    <span className="library-icon">{nodeIcon(template.icon)}</span>
                    <span>
                      <strong>{template.title}</strong>
                      <small>{template.provider} / {template.model}</small>
                    </span>
                    <Plus size={15} />
                  </button>
                ))}
              </div>
            ) : null}

            {activeTab === 'models' ? (
              <div className="panel-list">
                {providerRows.map((provider) => (
                  <article className="provider-card" key={provider.id}>
                    <div className="provider-head">
                      <div>
                        <strong>{provider.name}</strong>
                        <span>{provider.role}</span>
                      </div>
                      <span className={`status-pill is-${provider.status}`}>
                        {provider.status === 'ready' ? 'Ready' : 'Key'}
                      </span>
                    </div>
                    {provider.requiresKey ? (
                      <div className="key-row">
                        <input
                          type="password"
                          value={keyDrafts[provider.id] || ''}
                          placeholder={secretStatus[provider.id] ? 'Configured' : 'Paste API key'}
                          onChange={(event) => setKeyDrafts((current) => ({ ...current, [provider.id]: event.target.value }))}
                        />
                        <button onClick={() => saveProviderKey(provider.id)}>Save</button>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>
            ) : null}
          </section>

          <section
            className="canvas-panel"
            aria-label="Workflow canvas"
            ref={canvasRef}
            onDragOver={handleCanvasDragOver}
            onDrop={handleCanvasDrop}
          >
            <div className="canvas-toolbar">
              <div className="toolbar-cluster">
                <span className="toolbar-label">Workflow Canvas</span>
                <button className="tool-chip" onClick={() => setActiveTab('nodes')}>
                  <Plus size={15} />
                  Add node
                </button>
                <button className="tool-chip" onClick={retryFailed} disabled={isRunning || failedJobs === 0}>
                  Retry failed
                </button>
                <button className="tool-chip" onClick={resetWorkflow} disabled={isRunning}>
                  Reset
                </button>
              </div>
              <div className="toolbar-cluster">
                <label className="skip-toggle">
                  <input type="checkbox" checked={skipCompleted} onChange={(event) => setSkipCompleted(event.target.checked)} />
                  Skip done
                </label>
                <div className="cost-chip">
                  <CircleDollarSign size={15} />
                  Mock estimate
                </div>
              </div>
            </div>
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              onNodeClick={handleNodeClick}
              onPaneClick={() => setSelectedNodeId(null)}
              onInit={setReactFlowInstance}
              onDragOver={handleCanvasDragOver}
              onDrop={handleCanvasDrop}
              fitView
              proOptions={{ hideAttribution: true }}
            >
              <Background color="#d6d0c3" gap={22} />
              <MiniMap pannable zoomable nodeStrokeWidth={3} />
              <Controls position="bottom-right" />
            </ReactFlow>
          </section>

          <aside className="inspector-panel" aria-label="Inspector">
            <div className="panel-title">
              <strong>{selectedNode ? 'Inspector' : 'Project'}</strong>
              <span>{selectedNode ? selectedNode.data.status : `${nodes.length} nodes`}</span>
            </div>
            <div className="inspector">
              {selectedNode ? (
                <>
                  <label>
                    Title
                    <input value={selectedNode.data.title} onChange={(event) => updateSelectedNode({ title: event.target.value })} />
                  </label>
                  <label>
                    Provider
                    <select
                      value={selectedNode.data.provider}
                      onChange={(event) => {
                        const provider = baseProviders.find((item) => item.id === event.target.value);
                        const imageModel =
                          selectedNode.data.kind === 'image.generate'
                            ? imageModelOptions.find((option) => option.provider === event.target.value)
                            : undefined;
                        updateSelectedNode({
                          provider: event.target.value as ProviderId,
                          model: imageModel?.model || provider?.models[0] || selectedNode.data.model,
                        });
                      }}
                    >
                      {(selectedNode.data.kind === 'image.generate'
                        ? baseProviders.filter((provider) => imageModelOptions.some((option) => option.provider === provider.id))
                        : baseProviders
                      ).map((provider) => (
                        <option key={provider.id} value={provider.id}>
                          {provider.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Model
                    <select
                      value={selectedNode.data.model}
                      onChange={(event) => {
                        if (selectedNode.data.kind === 'image.generate') {
                          const option = imageModelFor(event.target.value);
                          updateSelectedNode({ provider: option.provider, model: option.model });
                          return;
                        }
                        updateSelectedNode({ model: event.target.value });
                      }}
                    >
                      {(selectedNode.data.kind === 'image.generate'
                        ? imageModelOptions.map((option) => option.model)
                        : selectedProvider?.models || [selectedNode.data.model]
                      ).map((model) => (
                        <option key={model} value={model}>
                          {model}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedNode.data.kind === 'input.prompt' || selectedNode.data.kind === 'image.generate' || selectedNode.data.kind === 'video.generate' ? (
                    <label>
                      Prompt
                      <textarea
                        value={selectedNode.data.prompt || ''}
                        onChange={(event) => updateSelectedNode({ prompt: event.target.value })}
                        placeholder="Write prompt text..."
                      />
                    </label>
                  ) : null}
                  {selectedNode.data.kind === 'image.generate' ? (
                    <>
                      <label>
                        Aspect Ratio
                        <select value={selectedNode.data.aspectRatio || '9:16'} onChange={(event) => updateSelectedNode({ aspectRatio: event.target.value })}>
                          {aspectRatioOptions.map((ratio) => (
                            <option key={ratio} value={ratio}>
                              {ratio}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label>
                        Output Count
                        <select value={selectedNode.data.outputCount || 1} onChange={(event) => updateSelectedNode({ outputCount: Number(event.target.value) })}>
                          {outputCountOptions.map((count) => (
                            <option key={count} value={count}>
                              *{count}
                            </option>
                          ))}
                        </select>
                      </label>
                      <button className="inspector-action" type="button" onClick={() => void importImageIntoNode(selectedNode.id, 'display')}>
                        <Upload size={15} />
                        Upload display image
                      </button>
                      <button className="inspector-action" type="button" onClick={() => void importImageIntoNode(selectedNode.id, 'reference')}>
                        <Upload size={15} />
                        Upload reference image
                      </button>
                    </>
                  ) : null}
                  <div className="inspector-summary">
                    <span>Kind</span>
                    <strong>{selectedNode.data.kind}</strong>
                    {selectedNode.data.kind === 'image.generate' ? (
                      <>
                        <span>Ratio</span>
                        <strong>{selectedNode.data.aspectRatio || '9:16'} / *{selectedNode.data.outputCount || 1}</strong>
                        <span>Display Image</span>
                        <strong>{selectedNode.data.displayAssetPath ? 'Loaded' : 'None'}</strong>
                        <span>Reference Image</span>
                        <strong>{selectedNode.data.referenceAssetPath ? 'Loaded' : 'None'}</strong>
                      </>
                    ) : null}
                    <span>Output</span>
                    <strong>{selectedNode.data.output || 'None'}</strong>
                  </div>
                </>
              ) : (
                <>
                  <label>
                    Folder
                    <input value={projectPath || 'Not saved'} readOnly />
                  </label>
                  <label>
                    Assets
                    <input value={`${assets.length} items`} readOnly />
                  </label>
                  <label>
                    Providers
                    <input value={`${readyProviders}/${providerRows.length} ready`} readOnly />
                  </label>
                  <label>
                    Jobs
                    <input value={`${jobs.length} jobs`} readOnly />
                  </label>
                </>
              )}
            </div>
          </aside>

        </div>

        <footer className="statusbar">
          <span>{message}</span>
          <span>{projectPath || 'No project folder'} | {readyProviders}/{providerRows.length} providers ready | ComfyUI deferred</span>
        </footer>
      </section>
    </main>
  );
}
