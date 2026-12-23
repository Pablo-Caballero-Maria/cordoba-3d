/** The picture of a whole tree of each species, from the side and from above, for those that are far away. */
import {
  Color,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderTarget,
  type BufferGeometry,
  type Texture,
  type WebGLRenderer,
} from "three";

import { SPAN } from "./shapes";

const SIDE = 256;

export function pictureTrees(
  renderer: WebGLRenderer,
  shapes: readonly BufferGeometry[],
  sheet: Texture,
): WebGLRenderTarget {
  const target = new WebGLRenderTarget(SIDE * shapes.length, SIDE * 2, {
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
    generateMipmaps: true,
    colorSpace: SRGBColorSpace,
  });
  const material = new ShaderMaterial({
    side: 2,
    uniforms: { uSheet: { value: sheet } },
    vertexShader: /* glsl */ `
      attribute vec4 dye;
      varying vec4 vDye;
      varying vec2 vLeaf;
      void main() {
        vDye = dye;
        vLeaf = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uSheet;
      varying vec4 vDye;
      varying vec2 vLeaf;
      void main() {
        vec4 colour = vec4(vDye.rgb, 1.0);
        if (vDye.a > 0.5 && vDye.a < 1.5) {
          vec4 sprig = texture2D(uSheet, vLeaf);
          if (sprig.a < 0.4) discard;
          colour.rgb *= sprig.rgb;
        }
        gl_FragColor = colour;
      }`,
  });
  const scene = new Scene();
  const mesh = new Mesh<BufferGeometry, ShaderMaterial>(shapes[0], material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const eye = new OrthographicCamera(-SPAN / 2, SPAN / 2, SPAN / 2, -SPAN / 2, 0, 4);
  const old = renderer.getRenderTarget();
  const { autoClear } = renderer;
  const clear = renderer.getClearColor(new Color()).clone();
  const alpha = renderer.getClearAlpha();
  // What is empty has the colour of leaves, or the crowns would have a dark rim from afar.
  renderer.setClearColor(new Color(0.1, 0.13, 0.05), 0);
  renderer.autoClear = false;
  target.scissorTest = true;
  shapes.forEach((shape, i) => {
    mesh.geometry = shape;
    for (const row of [0, 1]) {
      // From the side above and from the top below, as `cutout` reads them.
      if (row) {
        eye.position.set(0, 3, 0);
        eye.up.set(0, 0, -1);
        eye.lookAt(0, 0, 0);
      } else {
        eye.position.set(0, SPAN / 2 - 0.02, 2);
        eye.up.set(0, 1, 0);
        eye.lookAt(0, SPAN / 2 - 0.02, 0);
      }
      target.viewport.set(i * SIDE, row ? 0 : SIDE, SIDE, SIDE);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target);
      renderer.clear();
      renderer.render(scene, eye);
    }
  });
  renderer.setRenderTarget(old);
  renderer.autoClear = autoClear;
  renderer.setClearColor(clear, alpha);
  material.dispose();
  return target;
}
