# PRD Summary

## Positioning

AI Creative Studio is a local AI visual workflow app for creators, ecommerce operators, designers, and small content teams. It combines local asset management, a node workflow canvas, and multi-model routing. Local ComfyUI integration is deferred.

## MVP Scope

- Desktop app for Windows first
- Local project files
- Local project folders
- Asset import that copies media into the project folder
- Node workflow canvas
- Executable mock workflow queue
- Editable node provider/model settings
- Workflow template import/export
- Image preview nodes
- External image drag-and-drop into the canvas
- User-supplied API key model
- Encrypted local API key storage
- OpenAI image generation adapter placeholder

## Not In MVP

- Multi-user collaboration
- Full video timeline editor
- Marketplace
- Plugin runtime
- ComfyUI local integration
- Fully local video generation
- Custom model training

## Acceptance Checks

- User can open the desktop app and see the working canvas.
- User can drag workflow nodes and connect them.
- User can save and reopen a local project file.
- Imported assets are copied into the project `assets/` folder.
- User can view provider status and task queue state.
- User can run the workflow and see node/job state transitions.
- User can edit a node provider/model and retry failed nodes.
- User can import/export workflow templates.
- User can drag PNG/JPG/WEBP/GIF files into the canvas and see preview nodes.
- Provider keys are not written to project JSON.
- Architecture allows adding real providers without rewriting the UI.
