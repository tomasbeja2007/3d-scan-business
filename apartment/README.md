# Your photos go here

One folder per room. The folder name is the room's id. Any images you drop in are picked up automatically.

```
apartment/
  apartment.json        <- the layout (rooms, doors, windows, furniture). I maintain this.
  living-room/
    panorama.jpg        <- the 360° photo of the room (exactly this name)
    photo-1.jpg         <- ordinary photos, any number, any names
    photo-2.jpg
  kitchen/
    panorama.jpg
    photo-1.jpg
  bedroom/
    ...
  bathroom/
    ...
```

- **Folder names**: lowercase, words joined with `-` (e.g. `living-room`, `bedroom-2`, `balcony`).
  New folders are fine. `npm run check-photos` lists them, and I'll add them to the layout.
- **Panorama**: name it `panorama.jpg` (`.jpeg`, `.png` and `.webp` also work).
- **Other photos**: everything else in the folder goes into that room's gallery, sorted by name.
- **Formats**: JPG, PNG or WebP. iPhone **HEIC is not supported**: export as JPG
  (Photos app → Share → Options → "Most Compatible", or just AirDrop/email them).

Run `npm run check-photos` to verify what was found.

## The 360° panorama

It must be a **full 360° × 180° equirectangular image**: twice as wide as it is tall (2:1), like
the images produced by a 360° camera (Insta360, Ricoh Theta…) or a "Photo Sphere" app.
A phone's regular **"Pano" mode is not 360°**. It's a partial strip and can't be projected onto
the room properly, though it can still go in the gallery as `photo-x.jpg`.

To get the best result:
1. Stand (or put the tripod) **near the middle of the room**, camera at about **chest height (≈1.5 m)**, level.
2. Open doors between rooms, switch on the lights, open curtains.
3. Keep people and pets out of the shot.
4. Optional but very useful: tell me roughly **where in the room you stood** and which way the
   centre of the panorama faces (e.g. "centre of the image looks at the window").

## Ordinary photos

3–6 per room is plenty. Most useful:
- each **corner** of the room, taken from the opposite corner (shows wall lengths and how walls meet)
- every **door and window**, straight on
- the **view through each doorway** into the next room (this is how I work out how rooms connect)
- main furniture, and anything unusual (sloped ceiling, beams, alcoves, built-in wardrobes)

## A 3D scan (best: one per room)

A scan from a phone LiDAR app (Scaniverse, Polycam, 3D Scanner App…) exported as **`.glb`**
goes in the room's folder too, e.g. `apartment/living-room/scan.glb`.

The scan is **not shown** in the dollhouse: phone scans have holes, blur and smeared glass.
Instead it is used as a measuring tape. I read the room's size, ceiling height, doors, windows,
and where each piece of furniture stands and how big it is. The room is then drawn as a clean
model, styled with the colours and materials from your photos. Those rooms are marked
**From 3D scan** in the provenance view. To compare the model with the raw scan, open the app
with `?raw-scan` (scan only) or `?raw-scan=overlay` (scan on top of the model).

Tips: walk slowly, cover every wall from floor to ceiling, and open the doors.
Glass and mirrors never scan well; the photos fill that in.

## Partial panoramas

A phone "Pano" photo that does not go all the way round (anything not exactly 2:1) still works.
It opens in the viewer as it is, with unphotographed areas left dark, and it is **not** projected
onto the walls. A full 360° render of the model is offered next to it.

## Things that would make the model much more accurate (optional)

- **A floor plan or sketch**: even a hand drawing on paper, photographed. Without it, I infer from
  the photos how the rooms connect, and that is the least reliable part.
- **A few tape measurements**: the width and length of each room. These turn
  "inferred" dimensions into "measured" ones.
