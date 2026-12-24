import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, Color, DoubleSide, InstancedMesh, LineSegments,
  Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, PMREMGenerator, RepeatWrapping, Scene, ShaderMaterial, type Vector3, type WebGLRenderer,
} from "three";

export const NIGHT = 0x05070c;

/** Values every surface shares. The road moves, the car stays where it is */
export const shared = {
  travel: { value: 0 },
  /** 0 is a dark plain, 1 is the lit tunnel */
  tunnel: { value: 0 },
  /** Headlights */
  power: { value: 0 },
  /** Where the car body is: x, yaw */
  body: { value: [0, 0] },
};

const TUNNEL = { height: 4.5, half: 4.3, gap: 11, slant: 0.35 };

/** Light bars as seen in a reflection: follow the ray until it meets the ceiling or a wall */
export const BARS = /* glsl */ `
uniform float travel;
uniform float tunnel;
float bar(vec3 q, float across, float soft) {
  float x = (q.x + travel + q.z * ${TUNNEL.slant}) / ${TUNNEL.gap}.;
  float d = abs(fract(x) - .5) * ${TUNNEL.gap}.;
  return smoothstep(.16 + soft, .05, d) * across * exp(-length(q.xz) * .035) / (1. + soft * 1.6);
}
float bars(vec3 p, vec3 r, float rough) {
  float sum = 0.;
  if (r.y > .01) {
    float t = (${TUNNEL.height} - p.y) / r.y;
    vec3 q = p + r * t;
    sum += bar(q, smoothstep(${TUNNEL.half} + rough * t * .5 + .05, ${TUNNEL.half} - .1, abs(q.z)), rough * t);
  }
  if (abs(r.z) > .01) {
    float t = (sign(r.z) * ${TUNNEL.half} - p.z) / r.z;
    vec3 q = p + r * t;
    sum += bar(q, smoothstep(${TUNNEL.height} + .1, ${TUNNEL.height} - .1, q.y) * smoothstep(-.1, .1, q.y), rough * t);
  }
  return sum * tunnel;
}`;

/** Adds the passing lights to a normal material, so they run over the paint */
export function reflectBars<T extends MeshStandardMaterial>(material: T, strength: number): T {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.travel = shared.travel;
    shader.uniforms.tunnel = shared.tunnel;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 worldAt;")
      .replace("#include <project_vertex>", "#include <project_vertex>\nworldAt = (modelMatrix * vec4(transformed, 1.)).xyz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\nvarying vec3 worldAt;\n${BARS}`)
      .replace("#include <opaque_fragment>", `
        vec3 seen = normalize(worldAt - cameraPosition);
        vec3 out3 = inverseTransformDirection(normal, viewMatrix);
        float rim = .35 + .65 * pow(1. - max(0., dot(-seen, out3)), 3.);
        outgoingLight += vec3(.55, .78, 1.) * bars(worldAt, reflect(seen, out3), .035) * rim * ${strength.toFixed(2)};
        #include <opaque_fragment>`);
  };
  return material;
}

/** The ground: the grid of the BeamNG test map, wet enough to mirror */
export function ground() {
  const material = new ShaderMaterial({
    uniforms: { ...shared, night: { value: new Color(NIGHT) } },
    transparent: true,
    vertexShader: "varying vec3 p; void main(){ vec4 w = modelMatrix * vec4(position, 1.); p = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader: /* glsl */ `
      varying vec3 p;
      uniform float power;
      uniform vec2 body;
      uniform vec3 night;
      ${BARS}
      float line(float x, float every, float wide) {
        float f = fwidth(x);
        float d = abs(fract(x / every + .5) - .5) * every;
        return smoothstep(wide + f, wide, d) * min(1., wide * 2. / max(f, .0001));
      }
      float hash(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
      float cloud(vec2 q) { vec2 i = floor(q), f = fract(q); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
      void main() {
        vec2 g = vec2(p.x + travel, p.z);
        float far = length(p.xz);
        vec3 c = vec3(.0065, .010, .019);
        float lines = line(g.x, 1., .008) * .22 + line(g.y, 1., .008) * .22 + line(g.x, 4., .02) * .8 + line(g.y + 2., 4., .02) * .8;
        // Light of the lamps on the ground, in the direction the car points
        float s = sin(body.y), k = cos(body.y);
        vec2 q = vec2(p.x - body.x, p.z);
        q = vec2(q.x * k - q.y * s, q.x * s + q.y * k);
        float lit = 0.;
        for (int i = 0; i < 2; i++) {
          vec2 d = q - vec2(1.95, i == 0 ? .5 : -.5);
          float a = atan(d.y, d.x) - (i == 0 ? .05 : -.05);
          lit += exp(-a * a * 9.) * smoothstep(.5, 3.4, d.x) * exp(-max(0., d.x) * .13);
        }
        lit *= power;
        float damp = cloud(g * .55) * .6 + cloud(g * 2.3) * .4;
        c += vec3(.010, .035, .115) * lines * (.55 + tunnel * .5);
        c += vec3(.20, .30, .46) * lit * (.32 + lines * .6 + damp * .12);
        // The car keeps the light away below itself
        vec2 b = abs(q) - vec2(1.75, .62);
        float under = length(max(b, 0.)) + min(max(b.x, b.y), 0.);
        c *= mix(.08, 1., smoothstep(-.1, .75, under));
        vec3 seen = normalize(p - cameraPosition);
        vec3 up = normalize(vec3((damp - .5) * .05, 1., (cloud(g * .7 + 9.) - .5) * .05));
        float grazing = .10 + .9 * pow(1. - max(0., -seen.y), 4.);
        vec3 shine = vec3(.30, .58, 1.) * bars(p, reflect(seen, up), .05 + damp * .09) * grazing * 1.5 * smoothstep(-.15, .3, under);
        float fade = smoothstep(46., 9., far);
        float glass = mix(.55, .9, damp);
        gl_FragColor = vec4(mix(night, c, fade) + shine * fade, mix(1., glass, smoothstep(5., 2.5, far)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new PlaneGeometry(220, 120).rotateX(-Math.PI / 2), material);
  mesh.renderOrder = -1;
  return mesh;
}

/** The light bars themselves */
export function tunnel() {
  const { height, half, gap, slant } = TUNNEL;
  const count = 16;
  const material = new MeshBasicMaterial({ color: new Color(0.5, 1.35, 3.4), transparent: true, toneMapped: false });
  const wide = Math.hypot(half * 2, half * 2 * slant);
  const roof = new InstancedMesh(new BoxGeometry(0.09, 0.05, wide), material, count);
  const post = new InstancedMesh(new BoxGeometry(0.06, height, 0.05), material, count * 2);
  roof.frustumCulled = post.frustumCulled = false;
  const at = new Object3D();
  return {
    parts: [roof, post],
    update(eye: Vector3) {
      const power = shared.tunnel.value;
      roof.visible = post.visible = power > 0.01;
      material.opacity = Math.min(1, power * 1.4);
      const start = -((shared.travel.value % gap) + gap) % gap;
      for (let i = 0; i < count; i++) {
        // fract(x) = .5 in the shader is the middle of a bar
        const x = start + (i - 6.5) * gap + gap;
        at.scale.setScalar(1);
        at.position.set(x, height, 0);
        at.rotation.set(0, -Math.atan(slant), 0);
        at.updateMatrix();
        roof.setMatrixAt(i, at.matrix);
        at.rotation.set(0, 0, 0);
        for (const side of [1, -1]) {
          at.position.set(x - side * half * slant, height / 2, side * half);
          // No posts between the camera and the car
          at.scale.setScalar(1 - Math.min(1, Math.max(0, eye.z * side - half + 1.6)));
          at.updateMatrix();
          post.setMatrixAt(i * 2 + (side > 0 ? 0 : 1), at.matrix);
        }
      }
      roof.instanceMatrix.needsUpdate = post.instanceMatrix.needsUpdate = true;
    },
  };
}

/** The concrete block of the crash */
export function block() {
  const mesh = new Mesh(new BoxGeometry(1.5, 0.9, 2.3), new MeshStandardMaterial({ color: 0xc9ccd2, roughness: 0.95, metalness: 0, map: concrete(), envMapIntensity: 0.1 }));
  // Meets the near half of the car
  mesh.position.set(0, 0.45, 0.95);
  return mesh;
}

/** Sparks and glass. The place of every piece follows from the time alone, so it can run backwards */
export function sparks() {
  const count = 420;
  const start = new Float32Array(count * 6);
  const fly = new Float32Array(count * 6);
  const end = new Float32Array(count * 2);
  const tint = new Float32Array(count * 6);
  for (let i = 0; i < count; i++) {
    const r = () => Math.random();
    const glass = i % 3 === 0;
    const from = [1.95 - r() * 0.25, 0.25 + r() * 0.65, -0.35 + r() * 1.2];
    const w = r() * Math.PI * 2;
    const force = 1.5 + r() * r() * 9;
    const way = [-r() * force * 0.75 + (glass ? 0.5 : 0), Math.abs(Math.sin(w)) * force * 0.62 + 0.6, Math.cos(w) * force * 0.8];
    const color = glass ? [0.55, 0.8, 1.2] : [3.2, 1.05 + r() * 0.5, 0.45];
    for (const o of [0, 1]) {
      start.set(from, i * 6 + o * 3);
      fly.set(way, i * 6 + o * 3);
      tint.set(color, i * 6 + o * 3);
      end[i * 2 + o] = o;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(start, 3));
  geometry.setAttribute("fly", new BufferAttribute(fly, 3));
  geometry.setAttribute("tint", new BufferAttribute(tint, 3));
  geometry.setAttribute("end", new BufferAttribute(end, 1));
  const time = { value: 0 };
  const material = new ShaderMaterial({
    uniforms: { time },
    transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec3 fly; attribute vec3 tint; attribute float end; uniform float time; varying vec4 c;
      vec3 at(float t) { t = max(0., t); float k = (1. - exp(-t * 1.6)) / 1.6; vec3 q = position + fly * k; q.y -= 4.9 * t * t; q.y = abs(q.y) * (q.y < 0. ? .28 : 1.) + .012; return q; }
      void main() { vec3 q = at(time - end * .022); c = vec4(tint, smoothstep(0., .01, time) * smoothstep(1., .15, time) * (1. - end * .9)); gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.); }`,
    fragmentShader: "varying vec4 c; void main(){ gl_FragColor = c; }",
  });
  const lines = new LineSegments(geometry, material);
  lines.frustumCulled = false;
  return { lines, time };
}

/** A dark studio with a few long lamps, only seen as reflections on the paint */
export function studio(renderer: WebGLRenderer) {
  const room = new Scene();
  room.background = new Color(0x04060b);
  const lamp = (w: number, h: number, at: [number, number, number], color: number, power: number) => {
    const m = new Mesh(new PlaneGeometry(w, h), new MeshBasicMaterial({ color: new Color(color).multiplyScalar(power), side: DoubleSide }));
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  lamp(9, 0.9, [0, 6, 1.5], 0xcfe4ff, 9);
  // The same light on both sides, because the camera goes all the way round
  for (const s of [1, -1]) {
    lamp(12, 0.6, [-1, 2.2, 8 * s], 0xa9d0ff, 4.5);
    lamp(14, 2.2, [0, 0.4, 9 * s], 0x1c4f9e, 0.9);
    lamp(7, 1.4, [4 * s, 3.4, -7 * s], 0x1257e6, 6);
  }
  lamp(1.2, 5, [-8, 2.5, 3], 0x4da3ff, 6);
  lamp(1, 5, [8, 2.5, -1], 0x4da3ff, 7);
  const maker = new PMREMGenerator(renderer);
  const map = maker.fromScene(room, 0.02).texture;
  maker.dispose();
  return map;
}

function concrete() {
  const c = document.createElement("canvas");
  c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = "#8d8f94";
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    g.fillStyle = `rgb(${Math.random() > 0.5 ? "255 255 255" : "0 0 0"} / ${Math.random() * 0.09})`;
    const s = 1 + Math.random() * 4;
    g.fillRect(Math.random() * 256, Math.random() * 256, s, s);
  }
  // Warning stripes, cut at the angle of the logo
  g.fillStyle = "#dfeaff";
  for (let i = -1; i < 5; i++) {
    g.beginPath();
    g.moveTo(i * 64, 58), g.lineTo(i * 64 + 32, 58), g.lineTo(i * 64 + 52, 20), g.lineTo(i * 64 + 20, 20);
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = "srgb";
  t.wrapS = t.wrapT = RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
