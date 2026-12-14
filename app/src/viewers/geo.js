import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { bindHostZoom, element, emitZoomState, enableMiddlePan, hostControls, searchInput } from './dom';

function buildGridLayer(isDark) {
  const Grid = L.GridLayer.extend({
    createTile(coords) {
      const tile = document.createElement('canvas');
      const size = this.getTileSize();
      tile.width = size.x;
      tile.height = size.y;
      const ctx = tile.getContext('2d');
      ctx.strokeStyle = isDark ? 'rgba(135, 154, 181, 0.14)' : 'rgba(76, 104, 229, 0.10)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(size.x, 0);
      ctx.moveTo(0, 0);
      ctx.lineTo(0, size.y);
      ctx.stroke();

      const n = Math.pow(2, coords.z);
      const lng = ((coords.x / n) * 360 - 180).toFixed(2);
      const latRad = Math.atan(Math.sinh(Math.PI * (1 - (2 * coords.y) / n)));
      const lat = ((latRad * 180) / Math.PI).toFixed(2);
      ctx.fillStyle = isDark ? 'rgba(135, 154, 181, 0.45)' : 'rgba(69, 85, 112, 0.45)';
      ctx.font = '10px system-ui, sans-serif';
      ctx.fillText(`${lat}°, ${lng}°`, 6, 14);
      return tile;
    },
  });
  return new Grid();
}

function featureLabel(feature) {
  const props = feature.properties || {};
  const named = props.name || props.title || props.label || props.id;
  if (named) return String(named);
  const first = Object.entries(props).find(([, v]) => v != null && String(v).trim() !== '');
  return first ? `${first[0]}: ${first[1]}` : feature.geometry?.type || 'Feature';
}

export function render({ text, dark, theme }) {
  document.body.classList.add('viewer-bleed');
  let isDark = Boolean(dark);
  let activeTheme = theme || null;
  let listOpen = false;

  const shell = element('div');
  shell.className = 'geo-shell';

  const sidebar = element('aside', null, shell);
  sidebar.className = 'geo-sidebar is-hidden';
  const search = searchInput('Find features', sidebar);
  const summaryEl = element('div', '', sidebar);
  summaryEl.className = 'geo-summary';
  const listEl = element('div', null, sidebar);
  listEl.className = 'geo-list';

  const mapHost = element('div', null, shell);
  mapHost.className = 'geo-canvas';

  const hud = element('div', null, shell);
  hud.className = 'geo-hud';
  const countBadge = element('span', '', hud);
  const fitBtn = element('button', 'Fit', hud);
  fitBtn.setAttribute('aria-label', 'Fit bounds');

  const map = L.map(mapHost, { zoomControl: true, attributionControl: true });
  let gridLayer = buildGridLayer(isDark).addTo(map);

  const items = [];
  const geo = JSON.parse(text);
  const accent = activeTheme?.accent || (isDark ? '#7aa2ff' : '#4c68e5');
  const markerBorder = activeTheme?.ink || (isDark ? '#eaf0fb' : '#ffffff');
  const layer = L.geoJSON(geo, {
    style: () => ({
      color: accent,
      weight: 3,
      opacity: 0.9,
      fillColor: accent,
      fillOpacity: 0.2,
    }),
    pointToLayer: (_, latlng) =>
      L.circleMarker(latlng, {
        radius: 7,
        color: markerBorder,
        weight: 2,
        fillColor: accent,
        fillOpacity: 1,
      }),
    onEachFeature: (feature, part) => {
      const label = featureLabel(feature);
      part.bindTooltip(label, { direction: 'top', offset: [0, -6] });
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(feature.properties || {}, null, 2);
      part.bindPopup(pre);
      items.push({ label, type: feature.geometry?.type || 'Geometry', feature, part });
    },
  }).addTo(map);

  const counts = new Map();
  items.forEach((it) => counts.set(it.type, (counts.get(it.type) || 0) + 1));
  summaryEl.textContent = [...counts.entries()].map(([k, v]) => `${v} ${k}`).join(' · ');

  const count = items.length;
  countBadge.textContent = `${count} ${count === 1 ? 'feature' : 'features'}`;

  function renderFeatureList(term = '') {
    listEl.replaceChildren();
    const q = term.trim().toLowerCase();
    for (const it of items) {
      const hay = `${it.label} ${it.type} ${JSON.stringify(it.feature.properties || {})}`.toLowerCase();
      if (q && !hay.includes(q)) continue;
      const btn = element('button', null, listEl);
      btn.type = 'button';
      btn.className = 'geo-item';
      element('strong', it.label, btn);
      element('span', it.type, btn);
      btn.onclick = () => {
        if (it.part.getBounds) {
          map.fitBounds(it.part.getBounds(), { padding: [48, 48], maxZoom: 16 });
        } else if (it.part.getLatLng) {
          map.setView(it.part.getLatLng(), Math.max(map.getZoom(), 14));
        }
        it.part.openPopup();
      };
    }
  }
  renderFeatureList();
  search.oninput = () => renderFeatureList(search.value);

  let baseZoom = map.getZoom();
  function syncGeoZoom() {
    emitZoomState(Math.pow(2, map.getZoom() - baseZoom), 0.125, 8);
  }
  function fit() {
    if (layer.getBounds().isValid()) map.fitBounds(layer.getBounds(), { padding: [36, 36], maxZoom: 16 });
    else map.setView([0, 0], 1);
    baseZoom = map.getZoom();
    syncGeoZoom();
  }
  fit();
  fitBtn.onclick = fit;
  map.on('zoomend', syncGeoZoom);
  bindHostZoom({
    onRestore: value => map.setZoom(baseZoom + Math.log2(value)),
    onZoomOut: () => map.zoomOut(),
    onZoomIn: () => map.zoomIn(),
    onReset: () => fit(),
  });
  enableMiddlePan(map.getContainer(), (dx, dy) => map.panBy([-dx, -dy], { animate: false }));

  function syncUi() {
    hostControls({
      actions: [
        { id: 'features', label: `Features (${count})`, pressed: listOpen },
        { id: 'fit', label: 'Fit' },
      ],
      onAction: (id) => {
        if (id === 'features') {
          listOpen = !listOpen;
          sidebar.classList.toggle('is-hidden', !listOpen);
          requestAnimationFrame(() => map.invalidateSize());
          syncUi();
        } else if (id === 'fit') {
          fit();
        }
      },
    });
  }
  syncUi();

  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      isDark = Boolean(event.data.dark);
      activeTheme = event.data.theme || null;
      const nextAccent = activeTheme?.accent || (isDark ? '#7aa2ff' : '#4c68e5');
      map.removeLayer(gridLayer);
      gridLayer = buildGridLayer(isDark).addTo(map);
      layer.setStyle({
        color: nextAccent,
        fillColor: nextAccent,
      });
    }
  });
}
