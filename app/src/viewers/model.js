import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
export async function render({ bytes, name, assets, dark }) {
  document.body.classList.add('viewer-bleed');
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
  const sphere = new T.Box3().setFromObject(model).getBoundingSphere(new T.Sphere());
  function reset() {
    const r = sphere.radius || 1;
    controls.target.copy(sphere.center);
    camera.position.copy(sphere.center).add(new T.Vector3(r, r, 2 * r));
    camera.near = r / 1000;
    camera.far = r * 100;
    camera.updateProjectionMatrix();
    controls.update();
  }
  reset();
  renderer.domElement.ondblclick = reset;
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
  controls.addEventListener('change', () => renderer.render(scene, camera));
  addEventListener('resize', resize);
  resize();
}
