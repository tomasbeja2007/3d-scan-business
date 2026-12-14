import { loadLayout } from './data/apartment.js';
import { Dollhouse } from './scene/Dollhouse.js';
import { PROVENANCE } from './scene/materials.js';
import { PanoramaViewer, partialPanoramaToEquirect } from './ui/PanoramaViewer.js';
import { Lightbox } from './ui/Lightbox.js';
import { exportModel, download } from './scene/exportModel.js';

const $ = (sel) => document.querySelector(sel);
const { layout, photos, unmatched } = loadLayout();

$('#apt-name').textContent = layout.name ?? 'Apartment';
document.title = `${layout.name ?? 'Apartment'} · 3D dollhouse`;

const lightbox = new Lightbox($('#lightbox'));
const pano = new PanoramaViewer($('#pano'), {
  onClose: () => pano.close(),
  onSwitch: (room) => openPanorama(room),
});
const refreshPanel = () => dollhouse?.selected && selectRoom(dollhouse.selected, { keepView: true });

const dollhouse = new Dollhouse($('#viewport'), layout, photos, {
  onSelect: (room) => selectRoom(room),
  onOpenPanorama: (room) => openPanorama(room),
  onScanLoaded: () => { renderStatus(); refreshPanel(); },
  onPanoramaInfo: () => refreshPanel(),
});
window.dollhouse = dollhouse; // handy for poking at the scene from the console

const panoRooms = dollhouse.rooms.filter((r) => r.panoramaPoint);
const renderCache = new Map();
const partialCache = new Map();

// Status chip -----------------------------------------------------------------
const nPhotos = dollhouse.rooms.reduce((n, r) => n + r.photos.length, 0);
const chip = $('#status-chip');
function renderStatus() {
  const nPanos = dollhouse.rooms.filter((r) => r.hasPanorama()).length;
  const scanned = dollhouse.rooms.filter((r) => r.source === 'scanned');
  const nPlaceholder = dollhouse.rooms.filter((r) => r.source === 'placeholder').length;
  const isPlaceholder = layout.status === 'placeholder' && !scanned.length;
  chip.classList.toggle('is-placeholder', isPlaceholder);
  chip.classList.toggle('is-inferred', !isPlaceholder);
  if (scanned.length) {
    chip.innerHTML = `<span class="dot"></span>${scanned.map((r) => r.name).join(', ')} modelled from your scan${nPlaceholder ? ` · ${nPlaceholder} placeholder room${nPlaceholder > 1 ? 's' : ''}` : ''}`;
  } else if (isPlaceholder) {
    chip.innerHTML = `<span class="dot"></span>Placeholder layout · ${nPanos ? `${nPanos} panorama${nPanos > 1 ? 's' : ''} found` : 'awaiting your photos'}`;
  } else {
    chip.innerHTML = `<span class="dot"></span>Layout inferred from ${nPanos} panorama${nPanos === 1 ? '' : 's'} + ${nPhotos} photo${nPhotos === 1 ? '' : 's'}`;
  }
}
renderStatus();
chip.addEventListener('click', () => ($('#about').hidden = false));
$('#about-close').addEventListener('click', () => ($('#about').hidden = true));
$('#about').addEventListener('click', (e) => e.target.id === 'about' && ($('#about').hidden = true));
$('#about-body').innerHTML = `
  <p>${layout.statusNote ?? ''}</p>
  ${dollhouse.rooms.some((r) => r.source === 'scanned') ? `<p><strong>Rooms built from a 3D scan</strong> (here: ${dollhouse.rooms.filter((r) => r.source === 'scanned').map((r) => r.name).join(', ')}).
  The scan is used as a measuring tape: room size, ceiling height, doors, windows and the position and size of each piece of furniture
  come from it. The room is then drawn as a clean model with colours and materials taken from your photos, so you never see the scanner's holes or blur.
  The furniture shapes are simplified stand-ins, not copies of the real objects. (Add <code>?raw-scan</code> to the address to see the raw scan instead.)</p>` : ''}
  <p><strong>Box rooms.</strong> Rooms without a scan are simplified boxes. Their sizes and positions come from the layout file
  <code>apartment/apartment.json</code>, estimated by eye from the photos or simply placeholders. Expect dimensions to be off by
  10–20&nbsp;% or more unless you give real measurements.</p>
  <p><strong>Photo mode.</strong> Each room's 360° photo is <em>projected</em> onto that room's walls and floor from the point where it was taken.
  From that point the room looks right. From elsewhere, anything that sticks out of the walls (furniture, plants) is smeared flat onto them.
  This is a known limitation of a single panorama, not a reconstruction of hidden surfaces. Only full 360° (2:1) panoramas are projected;
  a partial phone panorama is shown as it is in the viewer.</p>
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

function selectRoom(room, { keepView = false } = {}) {
  if (!keepView) dollhouse.select(room);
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
  if (!keepView) dollhouse.setViewShift(mobile ? 0 : (panel.offsetWidth + 16) / 2, mobile ? panel.offsetHeight / 2 : 0);
  $('#panel-title').textContent = room.name;
  $('#panel-meta').innerHTML = `${room.rect.width.toFixed(2)} × ${room.rect.depth.toFixed(2)} m · ≈ ${room.area.toFixed(1)} m² ${badge(room.source)}`;

  const panoBtn = $('#panel-pano');
  panoBtn.hidden = !room.panoramaPoint;
  $('#panel-pano-label').textContent = room.hasPanorama()
    ? room.panoramaPartial ? 'Open your panorama (partial)' : 'Open 360° view'
    : room.source === 'scanned' ? 'Open 360° view (rendered from the model)' : 'Preview 360° (placeholder render)';
  $('#panel-scan360').hidden = !room.panoramaPartial;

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
    <li><b>Wall &amp; floor appearance</b>${room.scan ? badge('scanned') : room.source === 'scanned' ? badge('observed') : room.photoMat ? '<span class="badge" style="--c:#3c7dd9">Projected from 360° photo</span>' : '<span class="badge" style="--c:#9a9a9a">Generic material</span>'}</li>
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
$('#panel-scan360').addEventListener('click', () => dollhouse.selected && openPanorama(dollhouse.selected, { render: true }));

// Panorama --------------------------------------------------------------------
async function openPanorama(room, { render = false } = {}) {
  if (!room?.panoramaPoint) return;
  if (dollhouse.selected !== room) selectRoom(room);
  // Start the 360° view looking the same way the dollhouse camera looks.
  const dir = dollhouse.controls.target.clone().sub(dollhouse.camera.position);
  // Both the photo and the renders have the room's panorama "heading" at their centre.
  const yaw = Math.atan2(dir.x, -dir.z) - (room.panoramaHeading * Math.PI) / 180;
  pano.setRooms(panoRooms, room);
  if (room.hasPanorama() && !render) {
    const tex = room.panoramaTexture;
    if (!tex) return; // still loading
    if (!room.panoramaPartial) return pano.open({ url: room.panoramaUrl, title: room.name, yaw, width: tex.image.width });
    const hfov = room.def.panorama?.horizontalFov ?? 240;
    if (!partialCache.has(room.id)) partialCache.set(room.id, await partialPanoramaToEquirect(tex.image, hfov));
    const p = partialCache.get(room.id);
    return pano.open({
      url: p.url, title: `${room.name} · your panorama`, yaw, width: p.width, partial: p, bannerKind: 'info',
      banner: `Your phone panorama covers about ${hfov}° × ${Math.round((p.vfov * 180) / Math.PI)}° (estimated), not the full sphere. The dark areas were not photographed. For a complete 360° view, use “Full 360° of the model”.`,
    });
  }
  const real = room.source !== 'placeholder';
  if (!renderCache.has(room.id)) renderCache.set(room.id, await dollhouse.renderPlaceholderPanorama(room, real ? 4096 : 2048));
  pano.open({
    url: renderCache.get(room.id), yaw, width: real ? 4096 : 2048,
    title: real ? `${room.name} · 360° of the model` : `${room.name} (placeholder)`,
    bannerKind: real ? 'info' : 'warn',
    banner: real
      ? 'A render of the 3D model (built from your scan and photos), not a photograph.'
      : 'Placeholder view: this is a render of the temporary 3D model, not a photograph. Add <code>panorama.jpg</code> to this room\'s folder to see the real room.',
  });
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

// 3D file export -------------------------------------------------------------
const exportBtn = $('#export-btn'), exportMenu = $('#export-menu');
exportBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  exportMenu.hidden = !exportMenu.hidden;
});
document.addEventListener('click', (e) => !exportMenu.contains(e.target) && (exportMenu.hidden = true));
exportMenu.addEventListener('click', async (e) => {
  const format = e.target.closest('button')?.dataset.format;
  if (!format) return;
  exportMenu.hidden = true;
  exportBtn.disabled = true;
  exportBtn.textContent = 'Exporting…';
  try {
    const blob = await exportModel(dollhouse, format);
    const slug = (layout.name ?? 'apartment').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    download(blob, `${slug || 'apartment'}.${format}`);
  } catch (err) {
    console.error(err);
    alert(`Sorry, the export failed: ${err.message}`);
  } finally {
    exportBtn.disabled = false;
    exportBtn.textContent = '⤓ 3D file';
  }
});

window.addEventListener('keydown', (e) => {
  if (pano.isOpen || !$('#lightbox').hidden) return;
  if (e.key === 'Escape') selectRoom(null);
});

// Fade the hint after the first interaction.
$('#viewport').addEventListener('pointerdown', () => $('#hint').classList.add('is-faded'), { once: true });
