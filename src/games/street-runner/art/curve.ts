import * as THREE from "three";

/**
 * Visual road curves. The game itself stays on a straight track; every material is bent
 * in the vertex shader so the street ahead sweeps left/right and over gentle rises.
 * Offset grows with distance ahead (z < 0) squared, so the runner (z = 0) never moves and
 * collisions are unaffected. Classic "curved world" trick used by endless runners.
 */
export const bendUniforms = {
  uBend: { value: 0 },
  uHill: { value: 0 },
};

const HEAD = /* glsl */ `
uniform float uBend;
uniform float uHill;
vec4 bendWorld(vec4 wp) {
  float zz = min(wp.z, 0.0);
  wp.x += uBend * zz * zz;
  wp.y += uHill * zz * zz;
  return wp;
}
`;

const PROJECT = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_BATCHING
  mvPosition = batchingMatrix * mvPosition;
#endif
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
mvPosition = viewMatrix * bendWorld( modelMatrix * mvPosition );
gl_Position = projectionMatrix * mvPosition;
`;

const patched = new WeakSet<THREE.Material>();

export function bendMaterial(m: THREE.Material): void {
  if (patched.has(m)) return;
  patched.add(m);
  if (m instanceof THREE.ShaderMaterial) {
    // custom shaders (the ink outlines): rewrite their final projection
    const re = /projectionMatrix\s*\*\s*modelViewMatrix\s*\*\s*(vec4\((?:[^;])*\))\s*;/;
    if (!re.test(m.vertexShader)) return;
    m.uniforms.uBend = bendUniforms.uBend;
    m.uniforms.uHill = bendUniforms.uHill;
    m.vertexShader = HEAD + m.vertexShader.replace(re, "projectionMatrix * viewMatrix * bendWorld(modelMatrix * $1);");
    m.needsUpdate = true;
    return;
  }
  const prev = m.onBeforeCompile;
  const prevKey = prev ? prev.toString() : "";
  m.onBeforeCompile = (shader, renderer) => {
    prev?.call(m, shader, renderer);
    shader.uniforms.uBend = bendUniforms.uBend;
    shader.uniforms.uHill = bendUniforms.uHill;
    shader.vertexShader = HEAD + shader.vertexShader.replace("#include <project_vertex>", PROJECT);
  };
  m.customProgramCacheKey = () => "bend|" + prevKey;
  m.needsUpdate = true;
}

/** Bend every material under an object (call once per newly built object). */
export function bendTree(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    if (o.userData.noBend) return;
    const mat = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    (Array.isArray(mat) ? mat : [mat]).forEach(bendMaterial);
  });
}

/** Slowly varying curve amounts along the street, as a function of distance run. */
export function curveAt(dist: number): { bend: number; hill: number } {
  const bend = 0.0022 * Math.sin(dist / 95) + 0.0012 * Math.sin(dist / 41 + 1.3);
  const hill = -0.0007 + 0.0006 * Math.sin(dist / 73 + 0.4);
  return { bend, hill };
}
