import type { Edge, Node } from 'reactflow';
import type { ProjectSettings, StudioJob, WorkflowNodeData } from './domain';
import { getAdapter } from './providerAdapters';

type RunWorkflowOptions = {
  nodes: Node<WorkflowNodeData>[];
  edges: Edge[];
  settings: ProjectSettings;
  skipCompleted: boolean;
  onNodesChange: (nodes: Node<WorkflowNodeData>[]) => void;
  onJobsChange: (jobs: StudioJob[]) => void;
  onMessage: (message: string) => void;
  shouldCancel?: () => boolean;
};

type GraphPlan = {
  order: Node<WorkflowNodeData>[];
  inputsByNode: Map<string, Node<WorkflowNodeData>[]>;
};

function buildPlan(nodes: Node<WorkflowNodeData>[], edges: Edge[]): GraphPlan {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const indegree = new Map(nodes.map((node) => [node.id, 0]));
  const outputs = new Map<string, string[]>();
  const inputsByNode = new Map<string, Node<WorkflowNodeData>[]>();

  for (const edge of edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target)) {
      throw new Error(`Invalid edge ${edge.id}`);
    }
    indegree.set(edge.target, (indegree.get(edge.target) || 0) + 1);
    outputs.set(edge.source, [...(outputs.get(edge.source) || []), edge.target]);
    inputsByNode.set(edge.target, [...(inputsByNode.get(edge.target) || []), nodeById.get(edge.source)!]);
  }

  const queue = nodes.filter((node) => (indegree.get(node.id) || 0) === 0);
  const order: Node<WorkflowNodeData>[] = [];

  while (queue.length > 0) {
    const node = queue.shift()!;
    order.push(node);

    for (const target of outputs.get(node.id) || []) {
      indegree.set(target, (indegree.get(target) || 0) - 1);
      if (indegree.get(target) === 0) {
        queue.push(nodeById.get(target)!);
      }
    }
  }

  if (order.length !== nodes.length) {
    throw new Error('Workflow contains a cycle');
  }

  return { order, inputsByNode };
}

function updateNode(
  nodes: Node<WorkflowNodeData>[],
  nodeId: string,
  data: Partial<WorkflowNodeData>,
): Node<WorkflowNodeData>[] {
  return nodes.map((node) => (node.id === nodeId ? { ...node, data: { ...node.data, ...data } } : node));
}

function createJobs(nodes: Node<WorkflowNodeData>[]): StudioJob[] {
  return nodes.map((node) => ({
    id: `job-${node.id}`,
    nodeId: node.id,
    node: node.data.title,
    provider: node.data.provider,
    status: node.data.status === 'success' ? 'success' : 'queued',
    progress: node.data.status === 'success' ? 100 : 0,
  }));
}

function updateJob(jobs: StudioJob[], node: Node<WorkflowNodeData>, patch: Partial<StudioJob>): StudioJob[] {
  return jobs.map((job) => (job.nodeId === node.id ? { ...job, ...patch } : job));
}

export async function runWorkflow(options: RunWorkflowOptions) {
  const { settings, skipCompleted, onJobsChange, onMessage } = options;
  let nodes = options.nodes.map((node) => ({
    ...node,
    data:
      node.data.status === 'success' && skipCompleted
        ? node.data
        : { ...node.data, status: node.data.kind.startsWith('input.') ? 'success' : 'queued', progress: undefined, error: undefined },
  })) as Node<WorkflowNodeData>[];
  let jobs = createJobs(nodes);

  options.onNodesChange(nodes);
  onJobsChange(jobs);

  let plan: GraphPlan;
  try {
    plan = buildPlan(nodes, options.edges);
  } catch (error) {
    onMessage(error instanceof Error ? error.message : 'Workflow validation failed');
    return { ok: false };
  }

  for (const planNode of plan.order) {
    if (options.shouldCancel?.()) {
      onMessage('Workflow run cancelled');
      return { ok: false, canceled: true };
    }

    const currentNode = nodes.find((node) => node.id === planNode.id)!;
    if (skipCompleted && currentNode.data.status === 'success') {
      jobs = updateJob(jobs, currentNode, { status: 'skipped', progress: 100 });
      onJobsChange(jobs);
      continue;
    }

    const upstream = plan.inputsByNode.get(currentNode.id) || [];
    const failedInput = upstream.find((input) => {
      const liveInput = nodes.find((node) => node.id === input.id);
      return liveInput?.data.status === 'failed';
    });

    if (failedInput) {
      nodes = updateNode(nodes, currentNode.id, { status: 'failed', progress: 0, error: `Blocked by ${failedInput.data.title}` });
      jobs = updateJob(jobs, currentNode, { status: 'failed', progress: 0, error: `Blocked by ${failedInput.data.title}` });
      options.onNodesChange(nodes);
      onJobsChange(jobs);
      continue;
    }

    nodes = updateNode(nodes, currentNode.id, { status: 'running', progress: 35, error: undefined });
    jobs = updateJob(jobs, currentNode, { status: 'running', progress: 35, error: undefined });
    options.onNodesChange(nodes);
    onJobsChange(jobs);

    const liveNode = nodes.find((node) => node.id === currentNode.id)!;
    const adapter = getAdapter(liveNode.data.provider);
    const request = { node: liveNode, inputs: upstream, settings };
    const validation = await adapter.validate(request);

    if (options.shouldCancel?.()) {
      nodes = updateNode(nodes, liveNode.id, { status: 'queued', progress: undefined, error: undefined });
      jobs = updateJob(jobs, liveNode, { status: 'queued', progress: 0, error: undefined });
      options.onNodesChange(nodes);
      onJobsChange(jobs);
      onMessage('Workflow run cancelled');
      return { ok: false, canceled: true };
    }

    if (!validation.ok) {
      nodes = updateNode(nodes, liveNode.id, { status: 'failed', progress: 0, error: validation.message });
      jobs = updateJob(jobs, liveNode, { status: 'failed', progress: 0, error: validation.message });
      options.onNodesChange(nodes);
      onJobsChange(jobs);
      onMessage(validation.message || `${liveNode.data.title} failed validation`);
      return { ok: false };
    }

    const result = await adapter.execute(request);
    if (options.shouldCancel?.()) {
      nodes = updateNode(nodes, liveNode.id, { status: 'queued', progress: undefined, error: undefined });
      jobs = updateJob(jobs, liveNode, { status: 'queued', progress: 0, error: undefined });
      options.onNodesChange(nodes);
      onJobsChange(jobs);
      onMessage('Workflow run cancelled');
      return { ok: false, canceled: true };
    }
    if (!result.ok) {
      nodes = updateNode(nodes, liveNode.id, { status: 'failed', progress: 0, error: result.error });
      jobs = updateJob(jobs, liveNode, { status: 'failed', progress: 0, error: result.error });
      options.onNodesChange(nodes);
      onJobsChange(jobs);
      onMessage(result.error || `${liveNode.data.title} failed`);
      return { ok: false };
    }

    nodes = updateNode(nodes, liveNode.id, { status: 'success', progress: 100, output: result.output });
    jobs = updateJob(jobs, liveNode, { status: 'success', progress: 100 });
    options.onNodesChange(nodes);
    onJobsChange(jobs);
  }

  onMessage('Workflow run completed');
  return { ok: true };
}
