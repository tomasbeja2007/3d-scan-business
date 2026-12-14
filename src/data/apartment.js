// Loads the layout file and discovers your photographs.
//
// Photos are found automatically: any image inside apartment/<room-id>/ is
// attached to the room whose "id" in apartment.json is <room-id>.
//   panorama.jpg (or anything starting with "panorama" / "pano") -> the 360° photo
//   every other image                                           -> the room gallery
//   scan.glb (any .glb)                                         -> the room's 3D scan

import layout from '../../apartment/apartment.json';

const files = import.meta.glob('/apartment/*/*.{jpg,jpeg,png,webp,JPG,JPEG,PNG,WEBP}', {
  eager: true,
  query: '?url',
  import: 'default',
});

const scans = import.meta.glob('/apartment/*/*.{glb,GLB}', { eager: true, query: '?url', import: 'default' });

const natural = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

export function discoverPhotos() {
  const byRoom = {};
  for (const path of Object.keys(files).sort(natural)) {
    const [, , roomId, file] = path.split('/');
    const entry = (byRoom[roomId] ??= { panorama: null, photos: [], scan: null });
    const isPano = /^pano(rama)?([-_ .]|\.|$)/i.test(file);
    if (isPano && !entry.panorama) entry.panorama = files[path];
    else entry.photos.push({ url: files[path], name: file });
  }
  for (const path of Object.keys(scans).sort(natural)) {
    const [, , roomId, file] = path.split('/');
    const entry = (byRoom[roomId] ??= { panorama: null, photos: [], scan: null });
    (entry.scans ??= {})[file] = scans[path];
    entry.scan ??= scans[path]; // first .glb, unless apartment.json names one ("scan": { "file": ... })
  }
  return byRoom;
}

export function loadLayout() {
  const photos = discoverPhotos();
  const known = new Set(layout.rooms.map((r) => r.id));
  const unmatched = Object.keys(photos).filter((id) => !known.has(id));
  if (unmatched.length) {
    console.warn(`[apartment] Found photos for rooms that are not in apartment.json yet: ${unmatched.join(', ')}`);
  }
  return { layout, photos, unmatched };
}
