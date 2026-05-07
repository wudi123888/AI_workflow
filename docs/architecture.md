# Architecture

```text
DesktopApp
|-- Electron shell
|   |-- file dialogs
|   |-- local project folder persistence
|   |-- encrypted key storage
|   |-- asset import/copy
|   |-- workflow template import/export
|-- React UI
|   |-- asset/model side panel
|   |-- React Flow workflow canvas
|   |-- queue and node inspector
|-- WorkflowEngine
|   |-- DAG planning
|   |-- task queue state
|   |-- skip completed nodes
|-- ProviderAdapters
|   |-- OpenAI
|   |-- Runway
|   |-- Luma
|   |-- deferred local provider bridge
```

## Local Project File

The MVP saves a project folder with `project.aistudio.json` plus local asset/output folders:

- project metadata
- workflow nodes and edges
- asset index with relative paths
- job state snapshot

Large binary assets are copied into `assets/` and only relative references are kept in the JSON manifest. Workflow templates are saved as standalone JSON files containing only nodes and edges.

## Provider Adapter Contract

Each provider should normalize its model-specific parameters behind one app-level node contract:

```ts
type ProviderAdapter = {
  id: string;
  estimateCost(request: WorkflowRequest): Promise<CostEstimate>;
  validate(request: WorkflowRequest): Promise<ValidationResult>;
  execute(request: WorkflowRequest): Promise<WorkflowResult>;
};
```

The user-facing UI should expose stable modes such as fast, balanced, quality, commerce, cinematic, and character-consistent. The adapter maps those modes to provider-specific options.

The first implementation includes a `MockAdapter` for local workflow validation, local file/export behavior, and cloud-provider placeholders that require stored keys before simulated execution. ComfyUI is deferred and should be added later through the same adapter contract.
