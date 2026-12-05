import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
export function render({ text }) {
  document.body.classList.add('viewer-bleed');
  const map = L.map(document.body);
  const layer = L.geoJSON(JSON.parse(text), {
    pointToLayer: (_, latlng) => L.circleMarker(latlng),
    onEachFeature: (feature, part) => {
      const pre = document.createElement('pre');
      pre.textContent = JSON.stringify(feature.properties, null, 2);
      part.bindPopup(pre);
    },
  }).addTo(map);
  if (layer.getBounds().isValid()) map.fitBounds(layer.getBounds(), { maxZoom: 16 });
  else map.setView([0, 0], 1);
}
