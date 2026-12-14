# 3D apartment dollhouse: prototype

Turns photographs of an apartment (one 360° panorama plus a few ordinary photos per room) into an
interactive 3D "dollhouse" you can rotate, zoom, explore room by room, and step into via the 360° view.

This is a **visual prototype**, not a measuring tool. See [What is real and what is not](#what-is-real-and-what-is-not).

## Run it

```bash
npm install
npm run dev            # http://localhost:5173 (also reachable from a phone on the same Wi-Fi)
npm run check-photos   # lists the photos found in apartment/ and checks the panoramas
npm run build          # static site in dist/, can be hosted anywhere
```

## Add your photos

Put them in `apartment/<room-id>/`. Name the 360° image `panorama.jpg`; any other image name goes
into the room gallery. Full instructions: [`apartment/README.md`](apartment/README.md).

## What you can do

- **Dollhouse view**: drag to orbit, scroll or pinch to zoom, right-drag or two fingers to pan.
  Walls nearest the camera lower automatically (the *Cutaway* toggle) so you can see inside.
- **Floor plan**: top-down view with walls cut at 1.2 m, like an architectural plan.
- **Rooms**: click a room (or its label, or the list on the left) to fly to it and open its panel:
  size, photo gallery, and a breakdown of how certain each part of the room is.
- **360° view**: the blue disc on the floor marks where the panorama was taken. Click it, or use
  "Open 360° view", to step inside with the Marzipano viewer. It opens facing the direction you were
  looking in the dollhouse. Tabs switch between rooms.
- **Display modes**:
  - *Photo*: each room's panorama is projected onto its own walls and floor.
  - *Clean*: neutral materials (procedural wood and tiles).
  - *Provenance*: every element is coloured by how certain it is (see below).

## How it works

| Part | Approach |
| --- | --- |
| Layout | `apartment/apartment.json`, written by hand from the photos: room rectangles, doors, windows, furniture |
| Walls | Generated from the room rectangles. Doors and windows cut real openings; wall thickness depends on whether a wall is shared or exterior |
| Wall & floor appearance | The room's equirectangular panorama is **projected** from the capture point onto the room's surfaces (GLSL shader) |
| Furniture | Stylised procedural models (sofa, bed, kitchen units…) placed where items appear in the photos |
| 360° viewer | [Marzipano](https://www.marzipano.net/) |
| Rooms without a panorama | A placeholder 360° view is rendered from the 3D model and clearly labelled as such |
| Realism | Ambient occlusion (GTAO), an indoor HDR environment for lighting and reflections, soft sun shadows, lamp lights, and procedural PBR materials (oak planks, tiles, wood grain, fabric sheen) generated in the browser |
| Architectural detail | Skirting boards, door frames, open door leaves, window sills, mullions and curtains are generated from the openings. Wall-mounted items hide when their wall is cut away |

Stack: Vite + plain JavaScript + Three.js + Marzipano. No backend, database or build server.

**Rendering quality.** By default the app checks the frame rate and turns off ambient occlusion
on slow devices. Force a level with `?quality=high` or `?quality=low` in the URL.

**Credits.** The indoor HDR environment ("apartment") is from [Poly Haven](https://polyhaven.com) (CC0),
loaded via [`@pmndrs/assets`](https://github.com/pmndrs/assets). All other textures are generated in code.

## Take the model with you (3D file)

The **⤓ 3D file** button in the toolbar downloads the whole dollhouse as a standard 3D file. Ready-made
copies are in [`exports/`](exports/):

- **`my-apartment.glb`** (glTF binary, ~20 MB): open it in Windows 3D Viewer, Blender
  (File → Import → glTF), SketchUp, Unity/Unreal, or drag it into an online glTF viewer.
- **`my-apartment.usdz`** (~38 MB): open it on an iPhone, iPad or Mac (Quick Look). On iPhone and iPad,
  tap the AR button to place the apartment on a table or floor.

The file contains all the rooms with full-height walls, doors, windows, curtains, floors and furniture,
with their materials and textures, and the lamps as lights in the `.glb`. Ceilings are left out so you can
look in. Units are metres, Y is up, the floor is at y = 0, and the model is centred on the origin. Each room
is its own named group. Re-export after changing `apartment/` to refresh the files.

## What is real and what is not

A single panorama and a handful of photos **do not contain enough information** to measure an
apartment or to see behind furniture. So:

- **Rooms with a 3D scan** (`scan.glb` in the room folder) take their size, ceiling height, openings
  and furniture positions and sizes from the scan, accurate to a few centimetres. The scan is used to
  measure, never shown, so the dollhouse stays clean with no scanner holes or blur. Colours and
  materials come from the photos.
- **Room sizes and positions** of rooms without a scan are estimates made by eye from the photos
  (expect 10–20 % error) unless you give measurements. How rooms connect is inferred from views through doorways.
- **Projected photo textures** look correct from the spot where the panorama was taken. From other
  angles, anything that is not flat against a wall or floor (furniture, plants, lamps) appears
  stretched onto the surfaces behind it. Hidden surfaces (behind a wardrobe, for example) are not
  reconstructed.
- **Furniture** is a stand-in of the right type, size, colour and position, not a copy of the
  real object.

Every room, opening and furniture item in `apartment.json` carries a `source`, shown in the room
panel and in *Provenance* mode:

| source | meaning |
| --- | --- |
| `scanned` | size and position measured from your 3D scan; drawn as a clean model |
| `measured` | from a real measurement you provided |
| `observed` | clearly visible in the photos; position and size are still estimates |
| `inferred` | not directly visible; a reasoned guess from the photos |
| `placeholder` | temporary geometry, not based on your photos |

## Layout file reference (`apartment/apartment.json`)

All values are in metres. `x` grows to the east (right on the plan) and `z` to the south (down on the plan).

```jsonc
{
  "wallHeight": 2.6,
  "wallThickness": 0.12,
  "rooms": [{
    "id": "living-room",                                   // = photo folder name
    "name": "Living room",
    "rect": { "x": 0, "z": 3.84, "width": 6.32, "depth": 4.4 }, // interior, wall to wall
    "source": "inferred",
    "floor": "oak",                // oak | oak-light | oak-dark | tile-grey | tile-warm | tile-white | concrete
    "wallColor": "#ebe6de",
    "panorama": { "x": 3.2, "z": 6.0, "cameraHeight": 1.5, "heading": 0 },
    //   x/z: where the panorama was taken; heading: compass direction of the image centre
    //   in degrees (0 = north/up on the plan, 90 = east)
    "notes": ["Wall behind the wardrobe is not visible in any photo."],
    "furniture": [
      { "type": "sofa", "x": 2, "z": 6.85, "rotation": 180, "width": 2.3, "color": "#6f7f73", "source": "observed" }
    ]
  }],
  "openings": [
    // axis = the direction the wall runs ("x" = east-west wall, "z" = north-south wall)
    { "type": "door", "axis": "x", "x": 5.1, "z": 3.78, "width": 0.95, "height": 2.1, "source": "observed" },
    { "type": "window", "axis": "z", "x": -0.06, "z": 6, "width": 1.4, "sill": 0.85, "height": 1.45 },
    { "type": "opening", "axis": "z", "x": 6.38, "z": 6.2, "width": 2.4, "height": 2.3 }
  ]
}
```

Furniture types: `sofa` (`pillows`), `armchair`, `coffee-table`, `tv-unit`, `bookshelf`, `dining-table`
(`chairs`, `round`, `top: "marble"`, `base: "tulip"`, `chairType`, `placemat`), `chair`, `rug`, `bed` (`accent`, `frame`), `nightstand`, `wardrobe`, `shoe-cabinet`, `desk`,
`kitchen-counter` (`sink`, `sinkAt`, `hob`, `hobAt`, `wallCabinets`, `top`), `fridge`, `bathtub`, `shower`, `toilet`,
`vanity`, `washing-machine`, `plant` (`scale`, `pot`), `floor-lamp`, `wall-art` (`y`, `width`, `height`, `seed`, `frame`),
`sectional` (L-shaped: `returnLength`, `returnDepth`, `chaise`), `glass-table` (`shelf`, `decor`), `lounge-chair`, `ottoman`,
`arc-lamp` (`reach`, `shade`), `shell-chair`, `chandelier` (`y`, `ceiling`), `christmas-tree`, `sideboard` (`decor`),
`cladding` (full-height wall panelling), `wall-unit` (open niche + tall cabinet), `fireplace-box` (`tray`), `wall-tv`,
`wall-shelf` (`items`: `books` / `frames`), `tall-plant`.

A room scanned with a phone (`scan.glb` in its folder) adds
`"scan": { "file": "scan.glb", "rotationY": 4.67, "offset": [2.75, 0, 1.85] }`: the rotation and offset that
line the scan up with `rect`. The scan is only a measuring reference and is not drawn
(add `?raw-scan=overlay` to the URL to check the alignment). Windows also take `panels` (number of glass panels).

Opening extras: windows take `"curtains": true` or a colour; interior doors take `swingInto` (room id),
`hinge` (`start`/`end`) and `openAngle`. Rotation in degrees: 0 = front faces south,
90 = east, 180 = north, -90 = west.

## Project structure

```
apartment/              your photos + the layout file
src/
  main.js               UI wiring: room list, panel, toolbar, 360° viewer
  data/apartment.js     loads the layout and discovers photos
  scene/Dollhouse.js    renderer, lighting, camera, picking, cutaway, placeholder panoramas
  scene/apartment.js    rooms, floors, walls with openings
  scene/furniture.js    procedural furniture
  scene/materials.js    floor materials, panorama projection shader, provenance colours
  scene/textures.js     procedural PBR textures (colour, roughness, normal maps)
  ui/                   Marzipano viewer, photo lightbox
scripts/check-photos.mjs
```
