import { loadLayout } from './data/apartment.js';
import { Dollhouse } from './scene/Dollhouse.js';
import { PROVENANCE } from './scene/materials.js';
import { PanoramaViewer } from './ui/PanoramaViewer.js';
import { Lightbox } from './ui/Lightbox.js';

const $ = (sel) => document.querySelector(sel);
const { layout, photos, unmatched } = loadLayout();

$('#apt-name').textContent = layout.name ?? 'Apartment';
document.title = `${layout.name ?? 'Apartment'} · 3D dollhouse`;

const lightbox = new Lightbox($('#lightbox'));
const pano = new PanoramaViewer($('#pano'), {
  onClose: () => pano.close(),
  onSwitch: (room) => openPanorama(room),
});

const dollhouse = new Dollhouse($('#viewport'), layout, photos, {
  onSelect: (room) => selectRoom(room),
  onOpenPanorama: (room) => openPanorama(room),
});
window.dollhouse = dollhouse; // handy for poking at the scene from the console

const panoRooms = dollhouse.rooms.filter((r) => r.panoramaPoint);
const placeholderCache = new Map();

// Status chip -----------------------------------------------------------------
const nPanos = dollhouse.rooms.filter((r) => r.hasPanorama()).length;
const nPhotos = dollhouse.rooms.reduce((n, r) => n + r.photos.length, 0);
const chip = $('#status-chip');
const isPlaceholder = layout.status === 'placeholder';
chip.classList.add(isPlaceholder ? 'is-placeholder' : 'is-inferred');
chip.innerHTML = isPlaceholder
  ? `<span class="dot"></span>Placeholder layout · ${nPanos ? `${nPanos} panorama${nPanos > 1 ? 's' : ''} found` : 'awaiting your photos'}`
  : `<span class="dot"></span>Layout inferred from ${nPanos} panorama${nPanos === 1 ? '' : 's'} + ${nPhotos} photo${nPhotos === 1 ? '' : 's'}`;
chip.addEventListener('click', () => ($('#about').hidden = false));
$('#about-close').addEventListener('click', () => ($('#about').hidden = true));
$('#about').addEventListener('click', (e) => e.target.id === 'about' && ($('#about').hidden = true));
$('#about-body').innerHTML = `
  <p>${layout.statusNote ?? ''}</p>
  <p><strong>Geometry.</strong> Rooms are simplified boxes. Their sizes and positions come from the layout file
  <code>apartment/apartment.json</code>, estimated by eye from the photos. Nothing is measured automatically. Expect dimensions to be off by
  10–20&nbsp;% unless you give real measurements.</p>
  <p><strong>Photo mode.</strong> Each room's 360° photo is <em>projected</em> onto that room's walls and floor from the point where it was taken.
  From that point the room looks right. From elsewhere, anything that sticks out of the walls (furniture, plants) is smeared flat onto them.
  This is a known limitation of a single panorama, not a reconstruction of hidden surfaces.</p>
  <p><strong>Furniture.</strong> Furniture uses stylised stand-in models placed where items appear in the photos. Their shapes are generic.</p>
  ${unmatched.length ? `<p class="warn">Found photos in folders that are not in the layout yet: <code>${unmatched.join('</code>, <code>')}</code>.</p>` : ''}
  <h3>Legend</h3>
  <ul class="facts">${Object.values(PROVENANCE).map((p) => `<li><span class="swatch" style="background:${p.color}"></span><b>${p.label}</b>: ${p.help}</li>`).join('')}</ul>`;

// Room list -------------------------------------------------------------------
const list = $('#room-list');
for (const room of dollhouse.rooms) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'room-chip';
  b.dataset.room = room.id;
  b.innerHTML = `<span class="room-chip-name">${room.name}</span>${room.hasPanorama() ? '<span class="room-chip-pano" title="360° photo available">360°</span>' : ''}`;
  b.addEventListener('click', () => selectRoom(dollhouse.selected === room ? null : room));
  b.addEventListener('pointerenter', () => dollhouse.setHover(room));
  b.addEventListener('pointerleave', () => dollhouse.setHover(null));
  list.appendChild(b);
}

// Room panel ------------------------------------------------------------------
function badge(source) {
  const p = PROVENANCE[source] ?? PROVENANCE.placeholder;
  return `<span class="badge" style="--c:${p.color}" title="${p.help}">${p.label}</span>`;
}

function selectRoom(room) {
  dollhouse.select(room);
  for (const el of list.children) el.classList.toggle('is-active', el.dataset.room === room?.id);
  const panel = $('#panel');
  if (!room) {
    panel.hidden = true;
    document.body.classList.remove('panel-open');
    dollhouse.setViewShift(0, 0);
    return;
  }
  panel.hidden = false;
  document.body.classList.add('panel-open');
  const mobile = window.matchMedia('(max-width: 820px)').matches;
  dollhouse.setViewShift(mobile ? 0 : (panel.offsetWidth + 16) / 2, mobile ? panel.offsetHeight / 2 : 0);
  $('#panel-title').textContent = room.name;
  $('#panel-meta').innerHTML = `${room.rect.width.toFixed(2)} × ${room.rect.depth.toFixed(2)} m · ≈ ${room.area.toFixed(1)} m² ${badge(room.source)}`;

  const panoBtn = $('#panel-pano');
  panoBtn.hidden = !room.panoramaPoint;
  $('#panel-pano-label').textContent = room.hasPanorama() ? 'Open 360° view' : 'Preview 360° (placeholder render)';

  const gallery = $('#panel-gallery');
  gallery.innerHTML = '';
  const items = [...(room.panoramaUrl ? [{ url: room.panoramaUrl, name: 'panorama (flat)' }] : []), ...room.photos];
  items.forEach((item, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'thumb';
    b.innerHTML = `<img src="${item.url}" alt="${item.name}" loading="lazy" />`;
    b.addEventListener('click', () => lightbox.open(items, i));
    gallery.appendChild(b);
  });
  if (!items.length) {
    gallery.innerHTML = `<div class="empty">No photos yet. Add them to<br><code>apartment/${room.id}/</code></div>`;
  }

  const counts = {};
  for (const f of room.def.furniture ?? []) counts[f.source ?? 'placeholder'] = (counts[f.source ?? 'placeholder'] ?? 0) + 1;
  const furn = Object.entries(counts).map(([s, n]) => `${n} ${badge(s)}`).join(' ') || 'none';
  $('#panel-facts').innerHTML = `
    <li><b>Room shape &amp; size</b>${badge(room.source)}</li>
    <li><b>Wall &amp; floor appearance</b>${room.hasPanorama() ? '<span class="badge" style="--c:#3c7dd9">Projected from 360° photo</span>' : '<span class="badge" style="--c:#9a9a9a">Generic material</span>'}</li>
    <li><b>Furniture</b><span>${furn}</span></li>
    <li><b>Doors &amp; windows</b>${badge(openingSource(room))}</li>`;
  const notes = room.def.notes ?? [];
  $('#panel-notes').innerHTML = notes.length ? `<h3 class="panel-h">Notes</h3><ul>${notes.map((n) => `<li>${n}</li>`).join('')}</ul>` : '';
}

function openingSource(room) {
  // The least certain source among openings touching this room.
  const order = ['placeholder', 'inferred', 'observed', 'measured'];
  const touching = new Set(room.walls.flatMap((w) => w.openings.map((o) => o.source ?? 'placeholder')));
  return order.find((s) => touching.has(s)) ?? room.source;
}

$('#panel-close').addEventListener('click', () => selectRoom(null));
$('#panel-pano').addEventListener('click', () => dollhouse.selected && openPanorama(dollhouse.selected));

// Panorama --------------------------------------------------------------------
async function openPanorama(room) {
  if (!room?.panoramaPoint) return;
  if (dollhouse.selected !== room) selectRoom(room);
  // Start the 360° view looking the same way the dollhouse camera looks.
  const dir = dollhouse.controls.target.clone().sub(dollhouse.camera.position);
  const yaw = Math.atan2(dir.x, -dir.z) - (room.panoramaHeading * Math.PI) / 180;
  pano.setRooms(panoRooms, room);
  if (room.hasPanorama()) {
    pano.open({ url: room.panoramaUrl, title: room.name, yaw, width: room.panoramaTexture?.image?.width ?? 4096 });
  } else {
    if (!placeholderCache.has(room.id)) placeholderCache.set(room.id, await dollhouse.renderPlaceholderPanorama(room));
    pano.open({ url: placeholderCache.get(room.id), title: `${room.name} (placeholder)`, placeholder: true, yaw, width: 2048 });
  }
}

// Toolbar ---------------------------------------------------------------------
function segmented(id, attr, fn) {
  const seg = $(id);
  seg.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    for (const x of seg.children) x.classList.toggle('is-active', x === b);
    fn(b.dataset[attr]);
  });
}
segmented('#view-seg', 'view', (v) => {
  selectRoom(null);
  v === 'plan' ? dollhouse.showFloorPlan() : dollhouse.showOverview();
});
segmented('#mode-seg', 'mode', (m) => {
  dollhouse.setMode(m);
  renderLegend(m);
});
$('#cutaway').addEventListener('change', (e) => dollhouse.setCutaway(e.target.checked));

function renderLegend(mode) {
  const el = $('#legend');
  el.hidden = mode !== 'provenance';
  el.innerHTML = Object.values(PROVENANCE)
    .map((p) => `<span class="legend-item" title="${p.help}"><span class="swatch" style="background:${p.color}"></span>${p.label}</span>`)
    .join('');
}

window.addEventListener('keydown', (e) => {
  if (pano.isOpen || !$('#lightbox').hidden) return;
  if (e.key === 'Escape') selectRoom(null);
});

// Fade the hint after the first interaction.
$('#viewport').addEventListener('pointerdown', () => $('#hint').classList.add('is-faded'), { once: true });
