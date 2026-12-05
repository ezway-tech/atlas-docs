type Viewer = { extensions: string[]; mime: string; text: boolean; engine: string };
function viewer(engine: string, extensions: string, mime: string, text = true): Viewer {
  return { engine, extensions: extensions.split(' '), mime, text };
}
export const viewerRegistry = [
  viewer('html', 'html htm', 'text/html'),
  viewer('svg', 'svg', 'image/svg+xml'),
  viewer('media', 'mp4', 'video/mp4', false),
  viewer('media', 'webm', 'video/webm', false),
  viewer('media', 'mp3', 'audio/mpeg', false),
  viewer('media', 'wav', 'audio/wav', false),
  viewer('docx', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', false),
  viewer('sheets', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', false),
  viewer('pptx', 'pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', false),
  viewer('sheets', 'csv', 'text/csv'),
  viewer('sheets', 'tsv', 'text/tab-separated-values'),
  viewer('tree', 'json', 'application/json'),
  viewer('tree', 'yaml yml', 'application/yaml'),
  viewer('tree', 'xml', 'application/xml'),
  viewer('sqlite', 'sqlite sqlite3 db', 'application/vnd.sqlite3', false),
  viewer('parquet', 'parquet', 'application/vnd.apache.parquet', false),
  viewer('drawio', 'drawio dio', 'application/xml'),
  viewer('excalidraw', 'excalidraw', 'application/json'),
  viewer('mermaid', 'mermaid mmd', 'text/plain'),
  viewer('plantuml', 'puml plantuml', 'text/plain'),
  viewer('dot', 'dot gv graphviz', 'text/vnd.graphviz'),
  viewer('bpmn', 'bpmn', 'application/xml'),
  viewer('xmind', 'xmind', 'application/x-xmind', false),
  viewer('notebook', 'ipynb', 'application/x-ipynb+json'),
  viewer('vega', 'vega vega-lite vl vg', 'application/json'),
  viewer('geo', 'geojson', 'application/geo+json'),
  viewer('model', 'gltf', 'model/gltf+json'),
  viewer('model', 'glb', 'model/gltf-binary', false),
  viewer('model', 'stl', 'model/stl', false),
];
export function viewerFor(filename: string, source?: string) {
  const ext = filename.toLowerCase().split('.').pop()!;
  const base = viewerRegistry.find((item) => item.extensions.includes(ext));
  if (ext !== 'json' || !source) return base;
  try {
    const data = JSON.parse(source);
    let engine = '';
    if (/^https?:\/\/vega\.github\.io\/schema\/vega(?:-lite)?\//.test(data?.$schema)) engine = 'vega';
    else if (data?.type === 'excalidraw') engine = 'excalidraw';
    else if (
      [
        'Feature',
        'FeatureCollection',
        'GeometryCollection',
        'Point',
        'MultiPoint',
        'LineString',
        'MultiLineString',
        'Polygon',
        'MultiPolygon',
      ].includes(data?.type)
    )
      engine = 'geo';
    return viewerRegistry.find((item) => item.engine === engine) || base;
  } catch {
    return base;
  }
}
