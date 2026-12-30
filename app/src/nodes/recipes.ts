import { enclose } from './network';
import { uid } from '@/model/math';
import type { Layer, Scene } from '@/model/types';
import type { NodeKind } from './catalog';
import { blankGraph, connect, createNode, starterGraph } from './graph';
import type { GraphNode } from './types';

export const recipes = {
  petals: [
    'Pulse petals',
    'Flower2',
    'A tone envelope changes the strength of a traveling wave on a contour. Follow the blue diamond sockets from Index to Set Position. No audio output is connected.',
  ],
  opal: [
    'Opal study',
    'Orbit',
    'Animated UVs feed a per-pixel marble pattern. Its color and normals shade a lit sphere. Select Principled Surface to open the material editor.',
  ],
  globe3: [
    'Aurora globe',
    'Orbit',
    'A golden-angle sphere of glowing cubes with a traveling color gradient, scale pulses and an orbiting camera.',
  ],
  pulse3: [
    'Ripple tiles',
    'Grid3X3',
    'An oscillator sweeps a soft radial effector through a field of lit tiles.',
  ],
  rail3: [
    'Lantern rail',
    'Route',
    'Ride a closed elliptical camera path around a ring of lanterns. Change the rail or animate focus.',
  ],
  rise3: [
    'Building reveal',
    'Clapperboard',
    'Reveal a colored colonnade over the work area while blending two camera shots.',
  ],
  relay3: [
    'Focus relay',
    'Focus',
    'Two shots, a moving subject and a smooth focus pull. Try Cinematic for blur. Trim the cut or record the cameras from Director.',
  ],
  orrery: [
    'Orbital array',
    'Orbit',
    'Light a ring of metallic spheres and phase their motion around a camera.',
  ],
  blocks3: [
    'Wave grid',
    'Grid3X3',
    'Animate columns in a 3D grid and render with a target camera and a directional light.',
  ],
  cables3: [
    'Path lights',
    'Waypoints',
    'Distribute glowing instances along an editable geometry path in space.',
  ],
  rig3: ['IK crane', 'Bone', 'Drive two rigid links with a moving controller, an IK solver and a pole.'],
  woods3: [
    'Seeded grove',
    'Boxes',
    'Scatter simple blocking shapes in depth, with fixed randomness and a cinematic sky.',
  ],

  soundDesign: [
    'Generative sound bed',
    'AudioWaveform',
    'Two low-level oscillators with slow frequency and level modulation, routed to the scene audio output. Adjust the waveforms and rates in the nodes.',
  ],
  photoDevelop: [
    'Photo develop',
    'SlidersHorizontal',
    'Non-destructive brightness, contrast and saturation chain for a visual member. The output replaces its source in the graph.',
  ],
  vectorMotion: [
    'Vector motion',
    'Shapes',
    'Read a selected shape or drawing, or generate a star, then repeat, rotate and style its paths.',
  ],
  starter: [
    'Property offset',
    'SlidersHorizontal',
    'Start with the original animation and add a numeric offset.',
  ],
  floating: ['Floating motion', 'Waves', 'Add a gentle vertical oscillation to a member.'],
  reactive: ['Sound to scale', 'AudioLines', 'Drive both scale axes from an audio layer’s peaks.'],
  tracingArm: [
    'Drawing arm',
    'Bone',
    'A two-link mechanism follows a moving magnetic target. Geometry Output displays the solved links; unplug to isolate.',
  ],
  comet: [
    'Comet trail',
    'Paintbrush',
    'Turn a star with Scene Time and paint a tapered stroke along a moving Pen path. The marquee masks the brush; one Image Output connects the result to the scene.',
  ],
  styled: [
    'Styled geometry',
    'SlidersHorizontal',
    'Style a spinning star with rounded corners and a dashed outline. Geometry Output preserves the result as is.',
  ],
  geometry: ['Orbiting stars', 'Star', 'Generate a rotating ring of stars on this group.'],
  filter: ['Image treatment', 'Blend', 'Color a video or image while keeping the original intact.'],
  mix: ['Audio crossfade', 'Volume2', 'Crossfade two audio tracks over the work area.'],
  sparks: [
    'Spark fountain',
    'SprayCan',
    'Send particles through wind and turbulence. Style their heads and trails independently.',
  ],
  bounce: [
    'Bouncing body',
    'Atom',
    'Bounce a member inside invisible walls using X and Y offsets. With no visual member, draw a bouncing ball.',
  ],
  fabric: [
    'Wind-blown cloth',
    'Grid3X3',
    'Pin a cloth panel and draw both its silhouette and the moving mesh.',
  ],
  contour: [
    'Contour cloth',
    'Pin',
    'Cut fabric from a star, pin it in the viewport and drape it over a collider. The first visual member supplies the artwork, if available.',
  ],
  fireflies: [
    'Firefly enclosure',
    'SprayCan',
    'Emit from a ring and keep the particles inside a hexagonal boundary.',
  ],
  smoke: [
    'Shaped smoke',
    'CloudFog',
    'Feed a strip of smoke around a solid diamond. Both the emitter and obstacle are editable paths.',
  ],
  vortex: [
    'Ink vortex',
    'Tornado',
    'Swirl a jet of ink in a 2D fluid simulation. Scrub the playhead to see the dye move.',
  ],
  sea: ['Ocean foam', 'Waves', 'Generate an animated water surface with bubbles following its crest.'],
  lens: ['Liquid lens', 'WavesLadder', 'Use a swirling current to bend a member image or video.'],
  clouds: [
    'Drifting clouds',
    'Cloud',
    'Light a moving 3D cloud. Change its profile for a fog bank or smoke plume.',
  ],
  plume: ['Ember plume', 'Flame', 'Lift fluid dye into a glowing smoke volume.'],
  fade: [
    'Volume fade',
    'AudioWaveform',
    'Set a member’s volume and fade the sound in and out over the current work area.',
  ],
} as const;
export type Recipe = keyof typeof recipes;
export function recipe(kind: Recipe, list: Layer[], selection: string, sc?: Scene) {
  const visual = list.filter((l) => l.type !== 'audio' && l.type !== 'camera');
  const target = visual.find((l) => l.id === selection) ?? visual[0];
  const audio = list.filter((l) => l.type === 'audio' || l.type === 'video');
  const g = blankGraph();
  function node(k: NodeKind, x: number, y: number, config: GraphNode['values'] = {}) {
    const n = createNode(k, x, y);
    Object.assign(n.values, config);
    // Keep calculated distances legible at any document aspect ratio.
    if (k.endsWith('3D'))
      for (const [id, value] of Object.entries(config))
        if (typeof value === 'number') n.values[id] = Number(value.toFixed(3));
    g.nodes.push(n);
    return n;
  }
  function link(start: GraphNode, output: string, end: GraphNode, input: string) {
    const issue = connect(g, { from: start.id, output, to: end.id, input });
    if (issue) throw Error(issue);
  }
  function draw(
    source: GraphNode,
    port: string,
    x: number,
    y: number,
    label: string,
    color: string,
    opacity = 100,
    width = 0
  ) {
    const paint = node('geometryOut', x, y, {
      style: width ? 'Stroke' : 'Fill',
      color,
      stroke: color,
      opacity,
      width: width || 2,
    });
    paint.label = label;
    link(source, port, paint, 'geometry');
  }
  switch (kind) {
    case 'petals': {
      const h = Math.min(sc?.w ?? 1920, sc?.h ?? 816),
        r = h * 0.268;
      const path = node('ellipse', 935, 0, { rx: r, ry: r, segments: 224 });
      const index = node('indexField', 0, 0),
        phase = node('calcField', 284, 0, { op: 'Multiply', b: Math.PI * 14 });
      const clock = node('time', 285, 224),
        scroll = node('calcField', 575, 0, { op: 'Add' }),
        wave = node('calcField', 575, 225, { op: 'Sine' });
      phase.label = 'Seven crests · 7 × τ';
      scroll.label = 'Travel with time';
      wave.label = 'Petal profile';
      link(index, 'factor', phase, 'a');
      link(phase, 'field', scroll, 'a');
      link(clock, 'time', scroll, 'b');
      link(scroll, 'field', wave, 'a');
      const beat = node('wave', 0, 580, { frequency: 0.68, base: -9, amplitude: 8 }),
        tone = node('tone', 287, 583, { frequency: 196 }),
        level = node('envelope', 578, 592);
      beat.label = 'Pulse · dB';
      tone.label = 'Control tone · silent';
      link(beat, 'value', tone, 'gain');
      link(tone, 'audio', level, 'audio');
      const offset = node('calcField', 936, 204, { op: 'Multiply' }),
        weight = node('rangeField', 935, 469, {
          fromLo: -r,
          fromHi: r,
          toLo: 0.32,
          toHi: 1,
          curve: 'Smooth',
        });
      const pos = node('positionField', 650, 839),
        move = node('setPosition', 1254, 28, { factor: h * 0.114 });
      weight.label = 'Weight · left to right';
      link(wave, 'field', offset, 'a');
      link(level, 'value', offset, 'b');
      link(pos, 'x', weight, 'field');
      link(path, 'geometry', move, 'geometry');
      link(offset, 'field', move, 'normal');
      link(weight, 'field', move, 'selection');
      const out = node('geometryOut', 1529, 23, {
        style: 'Fill & stroke',
        color: '#122840',
        stroke: '#83f8df',
        width: Math.max(3, h * 0.009),
        fillOpacity: 91,
      });
      link(move, 'geometry', out, 'geometry');
      enclose(
        g,
        [index, phase, clock, scroll, wave].map((n) => n.id),
        '01    Traveling field',
        '#7e9def'
      );
      enclose(
        g,
        [beat, tone, level].map((n) => n.id),
        '02    Audio envelope',
        '#58c0ce'
      );
      enclose(
        g,
        [path, offset, weight, move, out].map((n) => n.id),
        '03    Shape & selection',
        '#45c99f'
      );
      g.notes = [
        {
          id: uid(),
          x: 35,
          y: 881,
          width: 390,
          text: 'The tone drives the shape, not your speakers. Adjust Pulse or replace Tone with a clip’s audio.',
          color: '#94d6ef',
        },
      ];
      g.guides = [{ id: uid(), title: 'Contour', axis: 'XY', x: 1315, y: 195, color: '#6fdfc9' }];
      break;
    }
    case 'opal': {
      const h = sc?.h ?? 816,
        w = sc?.w ?? 1920,
        diameter = 0.72 * Math.min(w, h);
      const uv = node('uvField', 0, 0),
        swirl = node('wave', 0, 220, { amplitude: 33, frequency: 0.09 });
      const map = node('mappingField', 275, 22),
        pattern = node('tileField', 559, 40, { pattern: 'Marble', density: 6, seed: 11 });
      const ramp = node('rampMap', 867, 0, {
        low: '#1b1236',
        mid: '#178ca5',
        high: '#ffe8a5',
        stop: 0.6,
        resolution: 320,
      });
      const normal = node('normalMap', 867, 469, { resolution: 320, strength: 0.41 });
      const finish = node('pbrSurface', 1156, 39, { metallic: 14, roughness: 31, coat: 64, polish: 16 });
      const obj = node('object3D', 1471, 69, {
        shape: 'Sphere',
        wide3: diameter,
        high3: diameter,
        deep3: diameter,
      });
      const cam = node('camera3D', 1468, 480, { z: -w * 1.15, lens: 42 });
      const lamps = node('kit3D', 1753, 472, { look: 'Softbox', power: 97 }),
        out = node('render3D', 1750, 51, { mode: 'Lit', route: 'Add to scene' });
      for (const axis of ['u', 'v']) {
        link(uv, axis, map, axis);
        link(map, axis, pattern, axis);
      }
      link(swirl, 'value', map, 'angle');
      link(pattern, 'field', ramp, 'field');
      link(pattern, 'field', normal, 'field');
      link(ramp, 'image', finish, 'base');
      link(normal, 'image', finish, 'normal');
      link(finish, 'surface', obj, 'surface');
      link(obj, 'space', out, 'space');
      link(lamps, 'space', out, 'lights');
      link(cam, 'space', out, 'camera');
      enclose(
        g,
        [uv, swirl, map, pattern].map((n) => n.id),
        '01    Texture space',
        '#799ce7'
      );
      enclose(
        g,
        [ramp, normal, finish].map((n) => n.id),
        '02    Lacquer',
        '#ca92e7'
      );
      enclose(
        g,
        [obj, lamps, out, cam].map((n) => n.id),
        '03    Lit stage',
        '#e3a462'
      );
      g.guides = [
        { id: uid(), title: 'Finish', axis: 'X', x: 1240, y: 184, color: '#cda5ed' },
        { id: uid(), title: 'Lights', axis: 'Y', x: 1905, y: 550, color: '#e5ae62' },
      ];
      g.notes = [
        {
          id: uid(),
          x: 81,
          y: 590,
          width: 395,
          color: '#a5dcca',
          text: 'Change Pattern or edit the ramp colors. The same field feeds the bump map. Ctrl Shift click previews a socket.',
        },
      ];
      break;
    }
    case 'relay3': {
      const h = sc?.h || 816,
        w = sc?.w || 1920,
        n = sc?.n || 144;
      const lens = Math.min(34, (55 * h) / w);
      const ring = node('object3D', 0, 0, {
        shape: 'Torus',
        wide3: h * 0.43,
        high3: h * 0.43,
        deep3: h * 0.11,
        x: -0.26 * h,
        z: -0.25 * h,
      });
      const brass = node('material3D', 0, 376, { color: '#ff941f', metal: 44, rough: 24, glow: 42 });
      link(brass, 'surface', ring, 'surface');
      const orb = node('object3D', 275, 0, {
        shape: 'Sphere',
        wide3: h * 0.405,
        high3: h * 0.405,
        deep3: h * 0.405,
        x: 0.31 * h,
        z: 0.35 * h,
      });
      link(
        node('material3D', 275, 376, { color: '#13bcea', metal: 59, rough: 14, glow: 28 }),
        'surface',
        orb,
        'surface'
      );
      const wave = node('wave', 275, 724, { frequency: 0.31, amplitude: 0.08 * h });
      link(wave, 'value', orb, 'y');
      const join = node('merge3D', 820, 0);
      const a = node('orbitCam3D', 0, 732, {
        radius: 1.36 * h,
        height: 0.12 * h,
        angle: -8,
        speed: 1.3,
        lens,
      });
      const b = node('orbitCam3D', 550, 732, {
        radius: 1.48 * h,
        height: 0.72 * h,
        angle: 41,
        speed: -1.75,
        lens: lens * 1.08,
      });
      a.label = 'Low angle';
      b.label = 'Overhead';
      ring.label = 'Solar ring';
      orb.label = 'Blue planet';
      const cut = node('cut3D', 820, 794, { cut: Math.max(1, Math.round(n * 0.5)) });
      link(a, 'space', cut, 'a');
      link(b, 'space', cut, 'b');
      const drift = node('handheld3D', 820, 349, { pan: h * 0.009, rate: 0.45, turn: 0.48, roll: 0.26 });
      link(cut, 'space', drift, 'space');
      const base = node('object3D', 550, 0, {
        shape: 'Cylinder',
        color: '#304371',
        wide3: h * 1.92,
        high3: 0.087 * h,
        deep3: h * 1.92,
        y: 0.34 * h,
      });
      link(ring, 'space', join, 'a');
      link(orb, 'space', join, 'b');
      link(base, 'space', join, 'c');
      link(drift, 'space', join, 'd');
      const rack = node('rack3D', 1090, 0, {
        first: Math.floor(n * 0.11),
        last: Math.max(1, Math.round(n * 0.44)),
        dof: 48,
      });
      link(join, 'space', rack, 'space');
      const meter = node('meter3D', 1090, 594, { index: 1 });
      link(rack, 'space', meter, 'space');
      const lights = node('kit3D', 1360, 505, { look: 'Neon split', power: 94 });
      const output = node('render3D', 1360, 0, { mode: 'Cinematic' });
      link(lights, 'space', output, 'lights');
      link(rack, 'space', output, 'space');
      break;
    }
    case 'globe3':
    case 'pulse3':
    case 'rail3':
    case 'rise3': {
      const h = sc?.h || 816,
        w = sc?.w || 1920,
        lens = Math.min(46, (56 * h) / w),
        globe = kind === 'globe3',
        pulse = kind === 'pulse3',
        rail = kind === 'rail3';
      const material = node('material3D', 0, 0, {
        rough: 25,
        metal: globe ? 44 : 26,
        glow: rail ? 86 : globe ? 43 : 12,
      });
      const size = (globe ? 0.052 : pulse ? 0.115 : rail ? 0.07 : 0.09) * h;
      const obj = node('object3D', 265, 0, {
        shape: rail ? 'Capsule' : 'Box',
        wide3: size,
        high3: globe ? size : pulse ? h * 0.07 : rail ? h * 0.21 : h * 0.37,
        deep3: size,
      });
      link(material, 'surface', obj, 'surface');
      const instances = globe
        ? node('sphere3D', 530, 0, { radius: h * 0.343, count: 108, speed: 9, align: 'Radial' })
        : pulse
          ? node('grid3D', 530, 0, { nx: 11, nz: 8, dx: h * 0.13, dz: h * 0.13 })
          : node('radial3D', 530, 0, {
              plane: 'XZ',
              count: rail ? 22 : 19,
              radius: h * (rail ? 0.48 : 0.54),
              arc: rail ? 360 : 275,
              angle: 206,
            });
      link(obj, 'space', instances, 'space');
      const paint = node('gradient3D', 795, 0, {
        start: globe ? '#3be8d2' : rail ? '#ff7476' : '#39d6e2',
        end: globe ? '#d34aff' : rail ? '#ffdc75' : '#ff8956',
        bands: pulse ? 11 : 14,
        order: pulse ? 'X' : 'Index',
      });
      link(instances, 'space', paint, 'space');
      const kit = node('kit3D', 1060, pulse ? 580 : 495, {
        look: rail ? 'Moonlight' : globe ? 'Moonlight' : pulse ? 'Softbox' : 'Golden hour',
        power: globe ? 78 : 105,
      });
      const grade = node('grade3D', 1325, 470, {
        contrast3: 104,
        saturation3: 112,
        exposure3: 0.94,
        vignette3: 35,
        bloom3: globe || rail ? 47 : 19,
      });
      link(kit, 'space', grade, 'space');
      const output = node('render3D', 1325, 0);
      link(grade, 'space', output, 'lights');
      if (globe || pulse) {
        const wave = node('wave', 535, 412, { frequency: 0.21, amplitude: pulse ? h * 0.65 : 42, base: 0 });
        const motion = globe
          ? node('animate3D', 1060, 0, { speed: 0.56, step: 29, y: 0, scale: 31, spin: 40 })
          : node('effector3D', 1060, 0, { radius: h * 0.55, dy: -h * 0.28, scale: 2, turn: 35 });
        link(paint, 'space', motion, 'space');
        link(wave, 'value', globe ? paint : motion, globe ? 'shift' : 'x');
        link(motion, 'space', output, 'space');
        const cam = node('orbitCam3D', 795, 465, {
          radius: (pulse ? 2.1 : 1.54) * h,
          height: (pulse ? 1.2 : 0.26) * h,
          angle: 28,
          speed: pulse ? 4 : -10,
          lens: pulse ? lens * 0.93 : lens,
          ty3: pulse ? -h * 0.09 : 0,
        });
        link(cam, 'space', output, 'camera');
      } else if (rail) {
        const path = node('ellipse', 0, 447, { rx: 1.8 * h, ry: 1.34 * h, segments: 124 });
        const cam = node('rail3D', 265, 451, { y: -0.5 * h, lens: lens * 0.91, speed: 13.5 });
        link(path, 'geometry', cam, 'geometry');
        const beacon = node('object3D', 530, 418, {
          shape: 'Sphere',
          wide3: h * 0.3,
          high3: h * 0.3,
          deep3: h * 0.3,
          color: '#57ceda',
        });
        const focus = node('focus3D', 795, 488, { dof: 22, aim: 'Follow' });
        link(cam, 'space', focus, 'space');
        link(beacon, 'space', focus, 'target');
        link(focus, 'space', output, 'camera');
        const motion = node('animate3D', 1060, 0, { y: h * 0.085, spin: 0, step: 32, scale: 5 });
        link(paint, 'space', motion, 'space');
        link(motion, 'space', output, 'space');
      } else {
        const progress = node('work', 530, 470),
          ramp = node('map', 793, 698, { c: 0.18, d: 1 }),
          reveal = node('reveal3D', 1060, 0, { soft: 28 });
        link(progress, 'progress', ramp, 'value');
        link(ramp, 'value', reveal, 'progress');
        link(paint, 'space', reveal, 'space');
        link(reveal, 'space', output, 'space');
        const a = node('camera3D', 0, 448, { x: -h * 0.84, y: -h * 0.62, z: -h * 1.98, lens: lens * 0.84 }),
          b = node('camera3D', 264, 448, { x: h * 0.87, y: -h * 1.62, z: -h * 1.81, lens: lens * 0.84 });
        const blend = node('mixCameras3D', 795, 447);
        link(a, 'space', blend, 'a');
        link(b, 'space', blend, 'b');
        link(progress, 'progress', blend, 'factor');
        link(blend, 'space', output, 'camera');
      }
      break;
    }
    case 'orrery':
    case 'blocks3':
    case 'cables3':
    case 'woods3': {
      const grid = kind === 'blocks3',
        path = kind === 'cables3',
        grove = kind === 'woods3';
      const h = sc?.h || 816,
        wide = sc?.w || 1920;
      const finish = node('material3D', 0, 10, {
        color: grove ? '#65ad99' : grid ? '#70bce8' : path ? '#ffc76d' : '#ffa154',
        rough: 24,
        metal: 45,
        glow: path ? 140 : grove ? 8 : 25,
      });
      const ball = node('object3D', 254, 0, {
        shape: grove ? 'Cone' : grid ? 'Box' : 'Sphere',
        wide3: h * (path ? 0.055 : 0.13),
        high3: h * (grid ? 0.33 : grove ? 0.45 : path ? 0.055 : 0.13),
        deep3: h * (path ? 0.055 : 0.13),
      });
      link(finish, 'surface', ball, 'surface');
      const array = grid
        ? node('grid3D', 520, 0, { nx: 7, nz: 6, dx: h * 0.172, dz: h * 0.172 })
        : grove
          ? node('scatter3D', 520, 0, { count: 65, w: h * 2, h: h * 0.1, d: h * 1.7, seed: 42 })
          : path
            ? node('path3D', 520, 0, { count: 48 })
            : node('radial3D', 520, 0, { count: 15, radius: h * 0.42, plane: 'XZ' });
      link(ball, 'space', array, 'space');
      if (path) {
        const star = node('polygon', 250, 390, { sides: 5, radius: h * 0.42, inner: 50 });
        link(star, 'geometry', array, 'geometry');
      }
      const anim = node('animate3D', 790, 0, {
        y: grove ? 0 : path ? h * 0.03 : h * 0.11,
        z: path ? h * 0.14 : 0,
        step: path ? 18 : grid ? 52 : 24,
        spin: grove ? 10 : grid ? 12 : 40,
        scale: grove ? 0 : 14,
      });
      link(array, 'space', anim, 'space');
      const cam = node('camera3D', 790, 490, {
        x: path ? 0 : -(grid ? 0.83 : 0.4) * h,
        y: path ? 0 : -(grid ? 1.14 : grove ? 0.99 : 0.62) * h,
        z: -h * (grove ? 2.13 : grid ? 1.94 : 1.42),
        lens: Math.min(grove ? 26 : 49, ((grove ? 35 : 46) * h) / wide),
      });
      const lamp = node('light3D', 1060, 450, { power3: 2.3 });
      const output = node('render3D', 1060, 0);
      link(anim, 'space', output, 'space');
      link(cam, 'space', output, 'camera');
      link(lamp, 'space', output, 'lights');
      if (grove) {
        const sky = node('world3D', 1325, 420, { sky: 'Sunset', fog3: 33 });
        link(sky, 'space', output, 'world');
      }
      break;
    }
    case 'rig3': {
      const h = sc?.h || 816,
        len = Math.min(h * 0.29, (sc?.w || 1920) * 0.435);
      const part = node('object3D', 0, 0, {
        wide3: len,
        high3: h * 0.068,
        deep3: h * 0.075,
        color: '#ff895c',
        x: len / 2,
      });
      const second = node('object3D', 0, 370, {
        wide3: len,
        high3: h * 0.069,
        deep3: h * 0.076,
        color: '#65caff',
        x: len / 2,
      });
      const chain = node('chain3D', 272, 14, { a: len, b: len, x: -len });
      link(part, 'space', chain, 'upper');
      link(second, 'space', chain, 'lower');
      const wave = node('wave', 275, 390, { amplitude: Math.min(h * 0.18, len * 0.63), frequency: 0.4 });
      const goal = node('control3D', 550, 338, { x: len * 0.52 });
      link(wave, 'value', goal, 'y');
      const pole = node('control3D', 550, 650, { y: -h * 0.45, z: -h * 0.1 });
      const ik = node('ik3D', 810, 0);
      link(chain, 'space', ik, 'space');
      link(goal, 'space', ik, 'target');
      link(pole, 'space', ik, 'pole');
      const end = node('render3D', 1070, 0);
      link(ik, 'space', end, 'space');
      break;
    }

    case 'starter':
      return starterGraph(list.find((l) => l.id === selection)?.id ?? list[0]?.id);
    case 'floating': {
      const clock = node('time', 0, 22);
      const wave = node('wave', 284, 0, { amplitude: 35, frequency: 0.5 });
      const set = node('set', 568, 0, { layer: target?.id ?? '', key: 'y', mode: 'Add' });
      link(clock, 'time', wave, 'time');
      link(wave, 'value', set, 'value');
      break;
    }
    case 'reactive': {
      const src = node('ref', 0, 0, { layer: audio[0]?.id ?? '' });
      const amp = node('envelope', 285, 72, { gain: 6 });
      const map = node('map', 565, 31, { d: 30 });
      link(src, 'audio', amp, 'audio');
      link(amp, 'value', map, 'value');
      for (const [i, key] of ['sx', 'sy'].entries()) {
        const set = node('set', 845, i * 234 - 74, { layer: target?.id ?? '', key, mode: 'Add' });
        link(map, 'value', set, 'value');
      }
      break;
    }
    case 'tracingArm': {
      const scale = Math.min((sc?.w ?? 800) / 800, (sc?.h ?? 480) / 480),
        px = (n: number) => Math.round(n * scale * 100) / 100;
      const skeleton = node('rigPreset2', 0, 0, { preset: 'Mechanism', w: px(720), h: px(390) });
      const clock = node('time', 0, 327);
      const wave = node('wave', 262, 325, { base: px(-38), frequency: 0.5, amplitude: px(105) });
      const move = node('rigIK2', 529, 0, { joint: 1, x: px(161), y: px(-8), bend: 'Clockwise' });
      const draw = node('rigDraw2', 794, 0, { width: px(42) });
      const output = node('geometryOut', 1056, 0);
      link(clock, 'time', wave, 'time');
      link(wave, 'value', move, 'y');
      link(skeleton, 'rig', move, 'rig');
      link(move, 'rig', draw, 'rig');
      link(draw, 'geometry', output, 'geometry');
      break;
    }
    case 'comet': {
      // An ordinary set of individual nodes, with no dependency on a member
      // layer, tool presets or hidden animation. Unlink Output to isolate it.
      const scale = Math.min((sc?.w ?? 720) / 720, (sc?.h ?? 420) / 420);
      const px = (x: number) => Math.round(x * scale * 10) / 10;
      const clock = node('time', 0, 35);
      const star = node('drawStar', 265, 0, {
        radius: px(148),
        inner: 47,
        style: 'Fill & stroke',
        stroke: '#362046',
        weight: px(3),
      });
      const gradient = node('drawGradient', 535, 0, {
        color: '#ffe49d',
        secondary: '#f45278',
        x: px(-106),
        y: px(-93),
        endX: px(110),
        endY: px(93),
      });
      const wave = node('wave', 266, 419, { amplitude: px(87), frequency: 0.38, base: px(-219) });
      const curve = node('drawPen', 535, 412, {
        x: px(-312),
        y: px(54),
        ax: px(-97),
        ay: px(-250),
        bx: px(115),
        by: px(243),
        endX: px(312),
        endY: px(-71),
      });
      const mask = node('drawOvalSelect', 802, 615, {
        width: px(575),
        height: px(278),
        feather: Math.min(100, px(14)),
      });
      const brush = node('drawPxBrush', 1078, 108, {
        color: '#fff3cb',
        size: Math.min(500, Math.max(1, px(27))),
        hard: 91,
        pressure: 10,
        endPressure: 100,
      });
      const output = node('imageOut', 1346, 311);
      link(clock, 'frame', star, 'rotation');
      link(star, 'geometry', gradient, 'geometry');
      link(clock, 'time', wave, 'time');
      link(wave, 'value', curve, 'ay');
      link(gradient, 'image', brush, 'image');
      link(curve, 'geometry', brush, 'geometry');
      link(mask, 'mask', brush, 'mask');
      link(brush, 'image', output, 'image');
      break;
    }
    case 'styled': {
      const clock = node('time', 0, 48);
      const star = node('polygon', 272, 60, { sides: 6, radius: 182, inner: 60 });
      const look = node('geometryProperties', 544, 0, {
        color: '#1a2e5d',
        fillOpacity: 82,
        stroke: '#7effdc',
        width: 10,
        dash: 23,
        gap: 15,
        round: 21,
      });
      const out = node('geometryOut', 816, 93);
      link(clock, 'frame', star, 'rotation');
      link(star, 'geometry', look, 'geometry');
      link(look, 'geometry', out, 'geometry');
      break;
    }
    case 'geometry': {
      const star = node('polygon', 0, 0, { radius: 26 });
      const move = node('transform', 270, 0, { x: 172 });
      const ring = node('array', 539, 0, { count: 12, x: 0, rotation: 30 });
      const clock = node('time', 266, 240);
      const rotate = node('transform', 814, 98);
      const output = node('geometryOut', 1092, 91, { style: 'Fill', color: '#ffd477' });
      link(star, 'geometry', move, 'geometry');
      link(move, 'geometry', ring, 'geometry');
      link(ring, 'geometry', rotate, 'geometry');
      link(clock, 'frame', rotate, 'rotation');
      link(rotate, 'geometry', output, 'geometry');
      break;
    }
    case 'sparks': {
      const wind = node('wind', 0, 0, { angle: 164, strength: 162, gust: 52, frequency: 0.44 });
      const noise = node('turbulence', 280, 84, { strength: 365 });
      const emitter = node('particles', 560, 0, {
        count: 106,
        life: 1.82,
        gravity: 566,
        radius: 6,
        speed: 528,
        spread: 112,
      });
      link(wind, 'force', noise, 'force');
      link(noise, 'force', emitter, 'force');
      draw(emitter, 'trails', 842, 240, 'Spark trails', '#ffa540', 76, 3.8);
      draw(emitter, 'geometry', 842, 12, 'Sparks', '#fff6be');
      break;
    }
    case 'bounce': {
      const wall = node('collider', 0, 28, {
        shape: 'Bounds',
        y: 0,
        width: 620,
        height: 326,
        bounce: 0.87,
        friction: 0.035,
      });
      const ball = node('rigid', 296, 0, { x: -180, y: -78, vx: 242, vy: -170, radius: 37, gravity: 532 });
      link(wall, 'force', ball, 'force');
      if (target) {
        for (const [i, key] of ['x', 'y'].entries()) {
          const set = node('set', 590, 16 + i * 236, { layer: target.id, key, mode: 'Add' });
          link(ball, key, set, 'value');
        }
      } else draw(ball, 'geometry', 590, 154, 'Bouncing ball', '#94fff0');
      break;
    }
    case 'fabric': {
      const wind = node('wind', 0, 0, { strength: 410, angle: -24, frequency: 0.65, gust: 100 });
      const gusts = node('turbulence', 278, 78, { strength: 610, size: 145, rate: 1.9 });
      const panel = node('rectangle', 278, -104, { width: 500, height: 268 });
      const cloth = node('cloth', 556, -104, {
        damping: 1.1,
        stiffness: 0.52,
        pin: 'Top corners',
      });
      link(wind, 'force', gusts, 'force');
      link(gusts, 'force', cloth, 'force');
      link(panel, 'geometry', cloth, 'geometry');
      draw(cloth, 'outline', 839, 259, 'Fabric', '#30369d', 80);
      draw(cloth, 'geometry', 839, 0, 'Threads', '#94fff0', 98, 3);
      break;
    }
    case 'contour': {
      const shape = node('polygon', 0, 0, { sides: 6, radius: 233, inner: 63, rotation: 30 });
      const look = node('geometryProperties', 265, 0, {
        round: 14,
        color: '#2d3975',
        stroke: '#bbf4ff',
        width: 5,
        scaleX: 123,
      });
      const wind = node('wind', 0, 219, { angle: -18, strength: 275, gust: 95, frequency: 0.58 });
      const stop = node('collider', 265, 395, {
        shape: 'Circle',
        x: 69,
        y: 248,
        width: 137,
        friction: 0.14,
        bounce: 0.25,
      });
      const cloth = node('cloth', 538, 0, {
        columns: 16,
        rows: 12,
        stiffness: 0.75,
        shear: 0.58,
        gravity: 330,
        damping: 1.55,
      });
      const artwork =
        visual.find(
          (l) => l.id === target?.id && !['bone', 'adjust', 'null', 'group', 'guide'].includes(l.type)
        ) ?? visual.find((l) => !['bone', 'adjust', 'null', 'group', 'guide'].includes(l.type));
      if (artwork) {
        const ref = node('ref', 0, 455, { layer: artwork.id });
        link(ref, 'layer', cloth, 'layer');
      }
      link(shape, 'geometry', look, 'geometry');
      link(look, 'geometry', cloth, 'geometry');
      link(stop, 'force', cloth, 'collider');
      link(wind, 'force', cloth, 'force');
      draw(stop, 'geometry', 810, 514, 'Obstacle', '#fdb479', 78, 5);
      const output = node('imageOut', 810, 0);
      link(cloth, 'image', output, 'image');
      draw(
        cloth,
        artwork ? 'outline' : 'geometry',
        810,
        218,
        artwork ? 'Cut edge' : 'Weave',
        '#98fff0',
        artwork ? 95 : 55,
        artwork ? 4 : 2
      );
      break;
    }
    case 'fireflies': {
      const ring = node('ellipse', 0, 8, { rx: 128, ry: 83 });
      const boundary = node('polygon', 0, 209, { radius: 293, inner: 100, sides: 6, rotation: 30 });
      const sparks = node('particles', 272, 0, {
        emitFrom: 'Outline',
        collision: 'Boundary',
        life: 2.1,
        gravity: 135,
        angle: -80,
        spread: 342,
        speed: 319,
        count: 106,
        radius: 6,
      });
      link(ring, 'geometry', sparks, 'geometry');
      link(boundary, 'geometry', sparks, 'collider');
      draw(boundary, 'geometry', 551, 439, 'Enclosure', '#8ee6ff', 96, 4);
      draw(sparks, 'trails', 551, 206, 'Trails', '#ffaa32', 85, 3);
      draw(sparks, 'geometry', 551, -20, 'Fireflies', '#fffca9');
      break;
    }
    case 'smoke': {
      const strip = node('rectangle', 0, 0, { width: 173, height: 30 });
      const place = node('transform', 265, 0, { y: 175 });
      const obstacle = node('polygon', 265, 246, { sides: 4, inner: 100, radius: 71 });
      const cloud = node('cloud', 535, 0, {
        mode: 'Smoke plume',
        width: 750,
        height: 540,
        depth: 317,
        cover: 0.75,
        detail: 42,
      });
      const light = node('scatter', 803, 0, {
        light: '#ffefe3',
        shadow: '#5c5098',
        angle: -136,
        strength: 1.25,
      });
      const output = node('volumeOut', 1070, 14, { exposure: 1.25, density: 6 });
      link(strip, 'geometry', place, 'geometry');
      link(place, 'geometry', cloud, 'geometry');
      link(obstacle, 'geometry', cloud, 'collider');
      link(cloud, 'volume', light, 'volume');
      link(light, 'volume', output, 'volume');
      draw(obstacle, 'geometry', 804, 254, 'Deflector', '#7be1ff', 100, 5);
      break;
    }
    case 'vortex': {
      const input = node('inflow', 0, 0, {
        x: -126,
        y: -45,
        radius: 51,
        vy: 146,
        vx: 180,
        rate: 16,
        mode: 'Pulse',
      });
      const spin = node('fluidVortex', 276, 80, { x: -5, radius: 255, spin: 1340 });
      const solve = node('fluidSolver', 552, 20, { decay: 0.44, viscosity: 0.05, swirl: 11, speed: 1.07 });
      const output = node('fluidOut', 828, 8, { core: '#86fff5', edge: '#2843cd', strength: 1.5 });
      link(input, 'fluid', spin, 'fluid');
      link(spin, 'fluid', solve, 'fluid');
      link(solve, 'fluid', output, 'fluid');
      break;
    }
    case 'sea': {
      const wave = node('ocean', 0, 0, {
        width: Math.max(2000, (sc?.w ?? 1920) + 80),
        depth: Math.max(480, sc?.h ?? 480),
        chop: 0.64,
      });
      const paint = node('paint', 295, -28, { color: '#125093', stroke: '#57e5f8', width: 7 });
      const out = node('imageOut', 572, 24, { opacity: 80 });
      const foam = node('foam', 295, 350, { radius: 8, rise: 25, count: 126 });
      link(wave, 'geometry', paint, 'geometry');
      link(paint, 'image', out, 'image');
      link(wave, 'crest', foam, 'geometry');
      draw(foam, 'geometry', 572, 356, 'Bubbles', '#edffff', 98);
      break;
    }
    case 'lens': {
      const ref = node('ref', 275, 237, { layer: target?.id ?? '' });
      const domain = node('inflow', 0, 0, { mode: 'Pulse', x: -137, y: 45, vx: 145, vy: -56, radius: 44 });
      const spin = node('fluidVortex', 275, 0, { radius: 215, spin: 398 });
      const warp = node('fluidWarp', 553, 116, { amount: 0.36 });
      const out = node('imageOut', 830, 147);
      link(domain, 'fluid', spin, 'fluid');
      link(spin, 'fluid', warp, 'fluid');
      link(ref, 'image', warp, 'image');
      link(warp, 'image', out, 'image');
      break;
    }
    case 'clouds': {
      const cloud = node('cloud', 0, 0, {
        width: 820,
        height: 430,
        depth: 466,
        cover: 0.696,
        rate: 0.47,
        detail: 46,
        seed: 13,
      });
      const light = node('scatter', 286, 64, {
        light: '#fff5db',
        shadow: '#59548e',
        angle: -128,
        strength: 1.28,
      });
      const out = node('volumeOut', 572, 26, { density: 8.5 });
      link(cloud, 'volume', light, 'volume');
      link(light, 'volume', out, 'volume');
      break;
    }
    case 'plume': {
      const dye = node('inflow', 0, 0, { x: 0, y: 145, radius: 58, vx: -15, vy: -182, rate: 9 });
      const lift = node('buoyancy', 262, 109, { lift: 140, drift: 112 });
      const smoke = node('fluidVolume', 524, 52, { detail: 44, depth: 352, rough: 0.8 });
      const glow = node('emission', 786, 95, { color: '#ff4308', threshold: 0.36, strength: 1.8 });
      const output = node('volumeOut', 1048, 43, { density: 4.5, exposure: 0.66 });
      link(dye, 'fluid', lift, 'fluid');
      link(lift, 'fluid', smoke, 'fluid');
      link(smoke, 'volume', glow, 'volume');
      link(glow, 'volume', output, 'volume');
      break;
    }
    case 'soundDesign': {
      const pitch = node('wave', 0, 0, { frequency: 0.17, amplitude: 28, base: 220 });
      pitch.label = 'Pitch drift';
      const level = node('wave', 0, 220, { frequency: 0.11, amplitude: 4, base: -25 });
      level.label = 'Slow level movement';
      const lead = node('tone', 290, 0, { frequency: 220, gain: -25, wave: 'Sine' });
      lead.label = 'Oscillator A';
      const pad = node('tone', 290, 270, { frequency: 110, gain: -31, wave: 'Triangle' });
      pad.label = 'Oscillator B';
      const mixer = node('mixer', 580, 100, { mode: 'Sum' });
      const envelope = node('fadeAudio', 870, 100, {
        start: 0,
        end: sc ? sc.n / sc.fps : 3600,
        attack: 0.05,
        release: 0.3,
      });
      envelope.label = 'Timeline envelope';
      const out = node('audioOut', 1160, 100, { route: 'Add to scene', gain: 0 });
      link(pitch, 'value', lead, 'frequency');
      link(level, 'value', lead, 'gain');
      link(lead, 'audio', mixer, 'a');
      link(pad, 'audio', mixer, 'b');
      link(mixer, 'audio', envelope, 'audio');
      link(envelope, 'audio', out, 'audio');
      break;
    }
    case 'photoDevelop': {
      const src = node('ref', 0, 70, { layer: target?.id ?? '' });
      const light = node('filter', 280, 0, { filter: 'Brightness (%)', amount: 100 });
      light.label = 'Light';
      const contrast = node('filter', 560, 0, { filter: 'Contrast (%)', amount: 100 });
      contrast.label = 'Contrast';
      const color = node('filter', 840, 0, { filter: 'Saturation (%)', amount: 100 });
      color.label = 'Colour';
      const mask = node('drawOvalSelect', 1120, 0, { width: 400, height: 300, feather: 16 });
      mask.label = 'Selective mask';
      const combine = node('composite', 1400, 70, { factor: 1 });
      combine.label = 'Masked adjustment';
      const out = node('imageOut', 1680, 70, { route: 'Replace sources' });
      link(src, 'image', light, 'image');
      link(light, 'image', contrast, 'image');
      link(contrast, 'image', color, 'image');
      link(color, 'image', mask, 'image');
      link(src, 'image', combine, 'a');
      link(mask, 'image', combine, 'b');
      link(combine, 'image', out, 'image');
      break;
    }
    case 'vectorMotion': {
      const shape =
        target && ['shape', 'drawing'].includes(target.type)
          ? node('layerPath', 0, 80, {
              layer: target.id,
              source: target.type === 'shape' ? 'Shape' : 'Drawing',
            })
          : node('polygon', 0, 80, { sides: 6, radius: 70, inner: 55 });
      shape.label = target && ['shape', 'drawing'].includes(target.type) ? 'Source paths' : 'Starter star';
      const noise = node('noiseField', 0, 330, { scale: 0.01, detail: 2 });
      noise.label = 'Surface noise';
      const amount = node('calcField', 280, 330, { op: 'Multiply', b: 30 });
      amount.label = 'Deformation amount';
      const deform = node('setPosition', 280, 80, { factor: 1 });
      deform.label = 'Displace paths';
      const move = node('transform', 560, 80, { x: 120 });
      const repeats = node('array', 840, 80, { count: 8, x: 0, rotation: 45 });
      const clock = node('time', 840, 320);
      const rotate = node('transform', 1120, 80);
      const look = node('geometryProperties', 1400, 10, {
        color: '#49bda9',
        fillOpacity: 75,
        stroke: '#c2fff1',
        width: 3,
      });
      const out = node('geometryOut', 1680, 80, { style: 'As is' });
      link(noise, 'field', amount, 'a');
      link(amount, 'field', deform, 'normal');
      link(shape, 'geometry', deform, 'geometry');
      link(deform, 'geometry', move, 'geometry');
      link(move, 'geometry', repeats, 'geometry');
      link(repeats, 'geometry', rotate, 'geometry');
      link(clock, 'frame', rotate, 'rotation');
      link(rotate, 'geometry', look, 'geometry');
      link(look, 'geometry', out, 'geometry');
      break;
    }
    case 'fade': {
      const start = sc ? sc.work[0] / sc.fps : 0,
        end = sc ? sc.work[1] / sc.fps : 6;
      const src = node('ref', 0, 4, { layer: audio[0]?.id ?? '' });
      const level = node('fader', 270, 95, { level: 80 });
      const fade = node('fadeAudio', 540, 0, {
        start,
        end,
        attack: Math.min(0.5, (end - start) / 3),
        release: Math.min(1, (end - start) / 3),
      });
      const out = node('audioOut', 810, 111);
      link(src, 'audio', level, 'audio');
      link(level, 'audio', fade, 'audio');
      link(fade, 'audio', out, 'audio');
      break;
    }
    case 'filter': {
      const src = node('ref', 0, 0, { layer: target?.id ?? '' });
      const filter = node('filter', 285, 38, { amount: 145, filter: 'Hue (°)' });
      const out = node('imageOut', 570, 38);
      link(src, 'image', filter, 'image');
      link(filter, 'image', out, 'image');
      break;
    }
    case 'mix': {
      const a = node('ref', 0, 0, { layer: audio[0]?.id ?? '' }),
        b = node('ref', 0, 238, { layer: audio[1]?.id ?? '' });
      const clock = node('work', 340, 354),
        mixer = node('mixer', 630, 45),
        out = node('audioOut', 895, 71);
      link(a, 'audio', mixer, 'a');
      link(b, 'audio', mixer, 'b');
      link(clock, 'progress', mixer, 'factor');
      link(mixer, 'audio', out, 'audio');
      break;
    }
  }
  return g;
}
