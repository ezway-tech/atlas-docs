import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bindHostZoom, element, emitZoomState, hostControls } from './dom';

export async function render({ bytes, name, assets, dark }) {
  document.body.classList.add('viewer-bleed');
  const hud = element('div');
  hud.className = 'model-hud';
  const statsSpan = element('span', 'Drag · Scroll', hud);
  const resetBtn = element('button', 'Reset', hud);
  resetBtn.setAttribute('aria-label', 'Reset view');

  const scene = new T.Scene(),
    renderer = new T.WebGLRenderer({ antialias: true });
  document.body.append(renderer.domElement);
  scene.background = new T.Color(dark ? 0x0f1724 : 0xf1f4f8);
  const camera = new T.PerspectiveCamera(45, 1, 0.01, 1000),
    controls = new OrbitControls(camera, renderer.domElement);
  const manager = new T.LoadingManager();
  manager.setURLModifier((url) => (assets[url] ? URL.createObjectURL(new Blob([assets[url]])) : url));
  const model = /\.stl$/i.test(name)
    ? new T.Mesh(new STLLoader().parse(bytes), new T.MeshStandardMaterial({ color: 0x5273a0 }))
    : (await new GLTFLoader(manager).parseAsync(bytes, '')).scene;
  scene.add(model, new T.HemisphereLight(0xffffff, 0x909090, 2));
  const light = new T.DirectionalLight(0xffffff, 2);
  light.position.set(4, 5, 3);
  scene.add(light);

  let meshes = 0;
  let vertices = 0;
  let triangles = 0;
  const materials = [];
  model.traverse((obj) => {
    if (obj.isMesh && obj.geometry) {
      meshes++;
      const pos = obj.geometry.getAttribute('position');
      if (pos) vertices += pos.count;
      const idx = obj.geometry.getIndex();
      triangles += idx ? idx.count / 3 : pos ? pos.count / 3 : 0;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      mats.forEach((m) => m && materials.push(m));
    }
  });
  statsSpan.textContent = `${meshes} mesh · ${Math.round(vertices).toLocaleString()}v · ${Math.round(triangles).toLocaleString()}△`;

  const box = new T.Box3().setFromObject(model);
  const sphere = box.getBoundingSphere(new T.Sphere());
  const r = sphere.radius || 1;

  const gridSize = Math.max(2, Math.ceil(r * 4));
  const gridHelper = new T.GridHelper(gridSize, 12, 0x4c68e5, dark ? 0x2e415e : 0xc5d0e0);
  gridHelper.position.set(sphere.center.x, box.min.y, sphere.center.z);
  gridHelper.visible = false;
  scene.add(gridHelper);

  let wireframe = false;
  let showGrid = false;
  let autoRotate = false;
  let rafId = 0;

  function setCameraPreset(preset) {
    controls.target.copy(sphere.center);
    if (preset === 'front') camera.position.copy(sphere.center).add(new T.Vector3(0, 0, 2.3 * r));
    else if (preset === 'top') camera.position.copy(sphere.center).add(new T.Vector3(0, 2.3 * r, 0.01));
    else camera.position.copy(sphere.center).add(new T.Vector3(r, r, 2 * r));
    camera.near = r / 1000;
    camera.far = r * 100;
    camera.updateProjectionMatrix();
    controls.update();
    renderer.render(scene, camera);
  }
  setCameraPreset('iso');

  resetBtn.onclick = () => setCameraPreset('iso');
  renderer.domElement.ondblclick = () => setCameraPreset('iso');

  function syncUi() {
    hostControls({
      actions: [
        { id: 'iso', label: 'Iso' },
        { id: 'front', label: 'Front' },
        { id: 'top', label: 'Top' },
        { id: 'wire', label: 'Wireframe', pressed: wireframe },
        { id: 'grid', label: 'Grid', pressed: showGrid },
        { id: 'spin', label: 'Spin', pressed: autoRotate },
      ],
      onAction: (id) => {
        if (id === 'iso' || id === 'front' || id === 'top') setCameraPreset(id);
        else if (id === 'wire') {
          wireframe = !wireframe;
          materials.forEach((m) => (m.wireframe = wireframe));
          renderer.render(scene, camera);
          syncUi();
        } else if (id === 'grid') {
          showGrid = !showGrid;
          gridHelper.visible = showGrid;
          renderer.render(scene, camera);
          syncUi();
        } else if (id === 'spin') {
          autoRotate = !autoRotate;
          controls.autoRotate = autoRotate;
          controls.autoRotateSpeed = 2.5;
          if (autoRotate && !rafId) loop();
          syncUi();
        }
      },
    });
  }

  function loop() {
    if (!autoRotate) {
      rafId = 0;
      return;
    }
    controls.update();
    renderer.render(scene, camera);
    rafId = requestAnimationFrame(loop);
  }

  function resize() {
    const w = document.documentElement.clientWidth || innerWidth,
      h = document.documentElement.clientHeight || innerHeight;
    renderer.setSize(w, h);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }
  addEventListener('message', (event) => {
    if (event.source === parent && event.data?.action === 'theme') {
      scene.background = new T.Color(event.data.dark ? 0x0f1724 : 0xf1f4f8);
      renderer.render(scene, camera);
    }
  });
  const baseDistance = Math.max(0.001, Math.hypot(r, r, 2 * r));
  function emitModelZoom() {
    const dist = Math.max(0.001, camera.position.distanceTo(controls.target));
    emitZoomState(baseDistance / dist, 0.25, 4);
  }
  function dollyModel(factor) {
    const offset = camera.position.clone().sub(controls.target).multiplyScalar(factor);
    camera.position.copy(controls.target).add(offset);
    controls.update();
    renderer.render(scene, camera);
    emitModelZoom();
  }
  bindHostZoom({
    onZoomIn: () => dollyModel(1 / 1.2),
    onRestore: value => dollyModel(baseDistance / (value * Math.max(0.001, camera.position.distanceTo(controls.target)))),
    onZoomOut: () => dollyModel(1.2),
    onReset: () => {
      setCameraPreset('iso');
      emitModelZoom();
    },
  });
  controls.addEventListener('change', () => {
    renderer.render(scene, camera);
    emitModelZoom();
  });
  addEventListener('resize', resize);
  resize();
  syncUi();
  emitModelZoom();
}
