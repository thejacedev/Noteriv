---
title: 3D Viewer
order: 10
---

# 3D Viewer

Open a 3D model or a Roblox file in a tab and look at it from every side. The viewer is in the desktop app since 4.5.0.

Click a model in the file list to open it. The viewer only reads the file and never changes it.

## Files It Opens

| Files | What they are |
|---|---|
| `.glb`, `.gltf` | glTF models, with their materials and textures |
| `.fbx` | FBX models, with their materials and textures |
| `.obj` | OBJ models, with the colors and textures of their `.mtl` file |
| `.stl` | Models for 3D printing |
| `.ply` | Scans and models, also those made of points |
| `.rbxm`, `.rbxmx` | Roblox models |
| `.rbxl`, `.rbxlx` | Roblox places |

A file can be up to 256 MB.

## Moving Around

| To | Do this |
|---|---|
| Turn the model | Drag with the left mouse button |
| Zoom | Turn the mouse wheel |
| Move sideways | Drag with the right mouse button |
| Go back to the first view | Click **Reset view** |

The corner of the view says how many triangles or parts the model has, and how large it is. Roblox sizes are in studs.

## Roblox Files

Parts are drawn with their shape, size, color and transparency: blocks, balls, cylinders, wedges and corner wedges. Parts made of neon are drawn in their full color.

Of a place, only what is in its Workspace is shown, as in the game. Many games build their world with a script when they start. There is nothing to draw in such a place, and the viewer says so.

Click **Contents** to list everything in the file, as Studio's Explorer does. The list only shows names and classes: scripts and properties cannot be read in it.

Some things are not in a Roblox file, or are not drawn:

- **Meshes and unions** (`MeshPart`, `UnionOperation` and parts with a file mesh). The file only names them, and their shape is on Roblox's servers. Noteriv does not download it, and shows a see-through box of the right size and color. The corner of the view says how many there are.
- **Textures, decals and materials** other than neon.
- **Terrain**, lights, effects and user interfaces.
- **Fully transparent parts**. The corner of the view counts them.

## Textures

A `.gltf`, `.obj` or `.fbx` model can keep its textures in files of their own. Keep them where the model expects them, in the vault: usually beside it. The viewer names the ones it cannot find, and shows the model in plain colors.

Nothing is loaded from the internet. A web address inside a model is ignored.

## What It Cannot Do

- Animations are not played. The model is shown as it stands.
- `.glb` and `.gltf` files packed with Draco, or with KTX2 textures, do not open. Export the model without them.
- Faces with more than four corners in a `.ply` file are left out. Export it with triangles to see all of it.
- A model is not shown inside a note. `![[Model.glb]]` is a link that opens it.
- The mobile app does not open 3D files.

Folder sync and WebDAV sync leave 3D files on the device: see [What Syncs](../sync/what-syncs.md#what-never-syncs).
