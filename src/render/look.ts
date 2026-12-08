/**
 * Shared pieces of the look: the rim light on people and the ball, the soft
 * contact shadow, and small canvas helpers. Everything is drawn from code;
 * there are no image files.
 *
 * Cost on a phone is kept to what a fragment shader does anyway: the rim is a
 * few instructions on a Lambert or Phong material, and the contact shadows
 * are one instanced quad each with no lighting.
 */
import * as THREE from 'three';

/** Small deterministic generator for textures and scenery placement. */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

/**
 * The rim light's colour, shared by every material made with `addRim`: the
 * sky by day, the floodlights' spill by night. Set by the view when the
 * setting changes; black switches the rim off.
 */
export const RIM = { value: new THREE.Color(0, 0, 0) };

/**
 * Adds a rim light to a Lambert or Phong material: surfaces turning away from
 * the camera pick up a little of the sky's colour, strongest where they face
 * up. It rounds off flat-lit shapes and lifts people off the background.
 */
export function addRim<T extends THREE.Material>(mat: T, strength = 1): T {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.rimColor = RIM;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 rimColor;')
      .replace(
        '#include <opaque_fragment>',
        `{
          float rimF = 1.0 - saturate( dot( normalize( vViewPosition ), normal ) );
          float rimUp = dot( normal, normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) ) * 0.5 + 0.5;
          outgoingLight += rimColor * ( rimF * rimF * rimF * mix( 0.3, 1.0, rimUp ) * ${strength.toFixed(3)} );
        }
        #include <opaque_fragment>`,
      );
  };
  mat.customProgramCacheKey = () => `rim:${strength.toFixed(3)}`;
  return mat;
}

let blobTex: THREE.CanvasTexture | null = null;

/** A soft round spot, white in the middle and black at the edge. */
export function blobTexture(): THREE.CanvasTexture {
  if (blobTex) return blobTex;
  const [c, g] = canvas(64, 64);
  g.fillStyle = '#000000';
  g.fillRect(0, 0, 64, 64);
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 31);
  grd.addColorStop(0, '#ffffff');
  grd.addColorStop(0.35, '#b4b4b4');
  grd.addColorStop(0.7, '#3c3c3c');
  grd.addColorStop(1, '#000000');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  blobTex = new THREE.CanvasTexture(c);
  blobTex.colorSpace = THREE.NoColorSpace;
  return blobTex;
}

/**
 * Material of a contact shadow: darkens what is under it by the spot's
 * brightness times the material's (or the instance's) colour, so strength is
 * set per shadow with a grey. No lighting, no depth write.
 */
export function blobMaterial(): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    map: blobTexture(),
    blending: THREE.SubtractiveBlending,
    premultipliedAlpha: true,
    transparent: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
}

/** A unit quad lying flat on the ground (x–z plane), facing up. */
export function groundQuad(): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  return g;
}
