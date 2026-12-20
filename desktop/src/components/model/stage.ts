import {
  Box3,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Sphere,
  Texture,
  Vector3,
  WebGLRenderer,
  type InstancedMesh,
  type Material,
  type Mesh,
  type Object3D,
} from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import type { LoadedModel } from "./load-model";

/**
 * The place a model is drawn in: a camera to move around it, and light.
 *
 * It draws when something changed and not otherwise, so an open model costs
 * nothing while nobody touches it. The background is left clear: the page
 * behind it has the theme's color.
 *
 * Making one throws when the system cannot draw in 3D.
 */
export class Stage {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(40, 1, 0.1, 1000);
  private readonly controls: OrbitControls;
  private readonly resized: ResizeObserver;
  private readonly lamp = new DirectionalLight(0xffffff, 1.6);
  private readonly sky = new HemisphereLight(0xffffff, 0x8a8d99, 2);
  /** Around all of the model, and around the part of it that is looked at first. */
  private readonly whole = new Sphere(new Vector3(), 1);
  private readonly focus = new Sphere(new Vector3(), 1);
  private model: Object3D | null = null;
  private front: 1 | -1 = 1;
  private frame = 0;

  constructor(private readonly host: HTMLElement, label: string, onLost: () => void) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    const canvas = this.renderer.domElement;
    canvas.setAttribute("role", "img");
    canvas.setAttribute("aria-label", label);
    canvas.addEventListener("webglcontextlost", onLost);
    host.append(canvas);

    // The light above and to the left of whoever looks, so the side in view is never the dark one.
    this.lamp.position.set(-1, 1.5, 1);
    this.lamp.target.position.set(0, 0, -1);
    this.camera.add(this.lamp, this.lamp.target);
    this.scene.add(this.camera, this.sky);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.addEventListener("change", this.draw);
    this.resized = new ResizeObserver(() => this.fitToHost());
    this.resized.observe(host);
    this.fitToHost();
  }

  show({ object, front, reflects, focus }: Pick<LoadedModel, "object" | "front" | "reflects" | "focus">) {
    this.model = object;
    this.front = front;
    if (reflects) {
      const maker = new PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.scene.environment = maker.fromScene(room, 0.04).texture;
      this.scene.environmentIntensity = 0.55;
      // The room gives light of its own.
      this.lamp.intensity = 1.1;
      this.sky.intensity = 0.4;
      room.dispose();
      maker.dispose();
    }
    this.scene.add(object);
    new Box3().setFromObject(object).getBoundingSphere(this.whole);
    if (focus) focus.getBoundingSphere(this.focus);
    else this.focus.copy(this.whole);
    this.reset();
  }

  /** Back to the first view: from the front and a little from above, with all of the build in it. */
  reset() {
    const { center, radius } = this.focus;
    const half = (this.camera.fov * Math.PI) / 360;
    // In a narrow pane the width is what the model has to fit into.
    const narrow = Math.min(half, Math.atan(Math.tan(half) * this.camera.aspect));
    const away = new Vector3(0.6 * this.front, 0.5, this.front).normalize();
    this.camera.position.copy(center).addScaledVector(away, radius / Math.sin(narrow));
    this.controls.target.copy(center);
    this.controls.minDistance = radius / 100;
    this.controls.maxDistance = this.whole.radius * 20;
    this.controls.update();
    this.draw();
  }

  private fitToHost() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (width === 0 || height === 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.camera.aspect = width / height;
    // At once: a new size clears the picture, and it would flash while a pane is dragged.
    this.render();
  }

  /** Draw once, before the page is shown next. */
  private readonly draw = () => {
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render();
    });
  };

  private render() {
    // How near and how far things are drawn follows the camera: fixed ends
    // would make the sides of a large place flicker through one another.
    const distance = this.camera.position.distanceTo(this.whole.center);
    const radius = this.whole.radius;
    this.camera.near = Math.max(distance - radius * 1.1, this.camera.position.distanceTo(this.controls.target) / 50, radius / 2000);
    this.camera.far = distance + radius * 1.1;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
  }

  /** Give everything back: the graphics card keeps it until told otherwise. */
  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.resized.disconnect();
    this.controls.dispose();
    this.model?.traverse((child) => {
      const mesh = child as Mesh;
      mesh.geometry?.dispose();
      if ((child as InstancedMesh).isInstancedMesh) (child as InstancedMesh).dispose();
      for (const material of mesh.material ? [mesh.material].flat() : []) {
        for (const value of Object.values(material as Material)) if (value instanceof Texture) value.dispose();
        material.dispose();
      }
    });
    this.scene.environment?.dispose();
    this.renderer.dispose();
    // A page may hold only a few of these at a time, and a closed tab should not count as one.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
