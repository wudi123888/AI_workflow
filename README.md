# AI Creative Studio

Local desktop MVP for an AI visual workflow product:

- Electron desktop shell
- React workspace UI
- React Flow node canvas
- Local project folder save/open bridge
- Asset import that copies files into the project `assets/` folder
- Encrypted provider key storage through the Electron main process
- Mock workflow execution with DAG validation and node/job states
- Node inspector for editing provider/model/cost fields
- Workflow template import/export
- Image asset previews in the resource panel and canvas nodes
- Drag external image files onto the canvas to create image input nodes

## Run

```bash
npm install
npm run dev
```

## Product Direction

The first milestone is a local workflow canvas for creators and small teams. The app keeps project structure, workflow layout, node parameters, generated history, and low-resolution previews locally. AI inference can be routed to cloud APIs through provider adapters. Local ComfyUI integration is intentionally deferred.

## MVP Nodes

- Image input
- Prompt draft
- Prompt enhance
- Image generation
- Image edit
- Image upscale
- Image to video
- Caption overlay
- Export

## Project Folder

The desktop app saves a project as a folder with:

- `project.aistudio.json`
- `assets/`
- `outputs/`
- `cache/`

API keys are stored outside the project folder and are not written to `project.aistudio.json`.

## Next Engineering Steps

- Add real OpenAI image generation behind the existing provider adapter contract.
- Bind generated output images back into the canvas as output nodes.
- Add workflow retry/cancel controls.
- Add Chinese i18n strings after the current ASCII UI stabilizes.
- Revisit ComfyUI integration after the cloud/provider workflow is stable.
