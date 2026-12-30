import { color, number as n, option, socket as s, spec } from './schema';

// Field sockets can be chained. Each modifier keeps its input immutable, so a
// single wind, domain or density field can drive several independent branches.
const time = s('time', 'Time (s)'),
  frame = s('frame', 'Frame'),
  layer = s('layer', 'Layer', 'layer');
const force = s('force', 'Forces', 'force'),
  fluid = s('fluid', 'Fluid', 'fluid'),
  volume = s('volume', 'Volume', 'volume');
const geometry = s('geometry', 'Geometry', 'geometry'),
  image = s('image', 'Image', 'image'),
  audio = s('audio', 'Audio', 'audio');
const sourceLayer = { ...layer, title: 'Source layer', optional: true };
const shapeLayer = { ...sourceLayer, title: 'Shape layer' };
const source = s('geometry', 'Source geometry', 'geometry');
const collider = s('collider', 'Collider', 'collider');
const interaction = option('collision', 'Collision', ['Obstacle', 'Boundary']);
const emitFrom = option('emitFrom', 'Emit from', ['Interior', 'Outline']);
const x = n('x', 'X'),
  y = n('y', 'Y'),
  z = n('z', 'Z'),
  seed = n('seed', 'Seed', 17),
  angle = n('angle', 'Angle °');
const density = n('density', 'Density', 1),
  detail = n('detail', 'Grid size', 40),
  opacity = n('opacity', 'Opacity %', 100);
const gravity = n('gravity', 'Gravity', 360),
  damping = n('damping', 'Damping', 1.6);
const xOut = s('x', 'X'),
  yOut = s('y', 'Y'),
  vx = s('vx', 'Velocity X'),
  vy = s('vy', 'Velocity Y'),
  speed = s('speed', 'Speed'),
  angleOut = s('angle', 'Angle °');
const densityOut = s('density', 'Density'),
  active = s('hit', 'Contact', 'boolean');
const dest = option('route', 'Destination', ['Timeline + image', 'Image only']);
const repeat = option('mode', 'After duration', ['Loop', 'Hold', 'Ping-pong']);
const intensity = n('strength', 'Strength', 1),
  frequency = n('frequency', 'Frequency', 1),
  scale = n('scale', 'Scale', 1);
const edge = color('edge', 'Edge', '#1978be'),
  core = color('core', 'Core', '#6cfff0');

export const physicsNodes = {
  wind: spec(
    'Simulate',
    'Wind',
    'Add directional force and periodic gusts. Zero degrees points right.',
    [force, angle, n('strength', 'Strength', 190), n('gust', 'Gust %', 25), frequency],
    [force],
    [],
    'Wind'
  ),
  dragField: spec(
    'Simulate',
    'Drag & Friction',
    'Slow motion with proportional air resistance and constant sliding friction.',
    [force, n('drag', 'Air drag', 1.2), n('friction', 'Friction', 15)],
    [force],
    [],
    'Gauge'
  ),
  attractor: spec(
    'Simulate',
    'Attractor',
    'Pull toward a point, or use a negative strength to repel. Fades at the radius.',
    [force, s('position', 'Centre', 'vec2'), x, y, n('radius', 'Radius', 360), n('strength', 'Strength', 640)],
    [force],
    [],
    'Magnet'
  ),
  vortex: spec(
    'Simulate',
    'Vortex',
    'Swirl around a center. Pull controls how tightly motion spirals inward.',
    [force, s('position', 'Centre', 'vec2'), x, y, n('radius', 'Radius', 320), n('strength', 'Spin', 640), n('pull', 'Pull', 180)],
    [force],
    [],
    'Tornado'
  ),
  turbulence: spec(
    'Simulate',
    'Turbulence',
    'Seeded, spatially coherent gusts. Feed particles, cloth, a body or a fluid.',
    [force, n('strength', 'Strength', 280), n('size', 'Eddy size', 90), n('rate', 'Rate', 1.5), seed],
    [force],
    [],
    'AirVent'
  ),
  collider: spec(
    'Simulate',
    'Collider',
    'Use a primitive, geometry or member outline. Bounds keeps objects inside; other shapes keep them out. Feed Forces into a solver or its Collider input.',
    [
      force,
      geometry,
      shapeLayer,
      s('position', 'Centre', 'vec2'),
      x,
      n('y', 'Y', 180),
      n('width', 'Width', 440),
      n('height', 'Height', 300),
      n('bounce', 'Restitution', 0.7),
      n('friction', 'Friction', 0.12),
    ],
    [force, geometry],
    [option('shape', 'Shape', ['Floor', 'Circle', 'Box', 'Bounds'])],
    'SquareDashed'
  ),
  sampleForce: spec(
    'Simulate',
    'Sample Force',
    'Read net force, direction and contact at a moving point. Connect the numbers to Set Property.',
    [force, time, s('position', 'Position', 'vec2'), x, y, n('vx', 'Velocity X'), n('vy', 'Velocity Y')],
    [
      s('ax', 'Force X'),
      s('ay', 'Force Y'),
      s('acceleration', 'Acceleration', 'vec2'),
      s('value', 'Magnitude'),
      angleOut,
      active,
    ],
    [],
    'Target'
  ),
  rigid: spec(
    'Simulate',
    'Rigid Body',
    'Move a shape or member outline from its center, or start a disc at X / Y. Radius sets the collision proxy. Connect a path, layer or Physics Collider.',
    [
      force,
      geometry,
      sourceLayer,
      collider,
      time,
      s('position', 'Position', 'vec2'),
      x,
      n('y', 'Start Y', -140),
      n('vx', 'Velocity X', 95),
      n('vy', 'Velocity Y', -40),
      gravity,
      n('mass', 'Mass', 1),
      n('radius', 'Radius', 24),
    ],
    [
      geometry,
      xOut,
      yOut,
      vx,
      vy,
      speed,
      active,
      s('position', 'Position', 'vec2'),
      s('velocity', 'Velocity', 'vec2'),
    ],
    [interaction],
    'Atom'
  ),
  particles: spec(
    'Simulate',
    'Particle Emitter',
    'Emit particles inside or along a shape or member. A separate Collider accepts geometry, a Layer Ref or a Physics Collider. Output discs and trails.',
    [
      force,
      source,
      sourceLayer,
      collider,
      time,
      n('count', 'Count', 52),
      n('life', 'Lifetime (s)', 2.4),
      n('angle', 'Heading °', -90),
      n('spread', 'Spread °', 65),
      n('speed', 'Launch speed', 460),
      gravity,
      n('radius', 'Radius', 4),
      seed,
    ],
    [geometry, s('trails', 'Trails', 'geometry'), s('count', 'Alive')],
    [option('mode', 'Emission', ['Continuous', 'Burst']), emitFrom, interaction],
    'SprayCan'
  ),
  rope: spec(
    'Simulate',
    'Rope',
    'Hang a chain from one or two ends. Supply a path or member for its rest shape and an optional collider to deflect the chain.',
    [
      force,
      geometry,
      sourceLayer,
      collider,
      time,
      n('length', 'Length', 300),
      n('count', 'Segments', 18),
      n('angle', 'Start angle °', 55),
      gravity,
      damping,
    ],
    [geometry, xOut, yOut, s('position', 'End', 'vec2')],
    [option('pin', 'Anchor', ['One end', 'Both ends']), interaction],
    'Spline'
  ),
  cloth: spec(
    'Simulate',
    'Cloth',
    'Connect a closed contour or use a member’s shape. Pick pins on the rest mesh in the viewport. Send the deformed artwork to Image Output, or draw the Mesh and Outline. Set Under tension to Tear and lower the strength to let seams part under load. The texture stays attached. A separate Collider accepts geometry, a Layer Ref or a Physics Collider.',
    [
      geometry,
      { ...sourceLayer, title: 'Layer artwork' },
      { ...image, title: 'Texture image' },
      collider,
      force,
      time,
      n('columns', 'Mesh columns', 13),
      n('rows', 'Mesh rows', 8),
      n('iterations', 'Solver iterations', 3),
      n('shear', 'Shear', 0.28),
      n('strength', 'Tear strength · % strain', 12),
      n('stiffness', 'Stiffness', 0.92),
      gravity,
      damping,
    ],
    [
      s('geometry', 'Mesh', 'geometry'),
      s('outline', 'Outline', 'geometry'),
      image,
      xOut,
      yOut,
      s('position', 'Probe', 'vec2'),
      s('tears', 'Torn seams'),
    ],
    [
      option('pin', 'Anchor', ['Top corners', 'Top edge', 'Left edge', 'Custom', 'Free']),
      interaction,
      option('mapping', 'Artwork', ['Fit to mesh', 'In place']),
      option('tearing', 'Under tension', ['Stretch', 'Tear']),
    ],
    'Grid3X3'
  ),
  softBody: spec(
    'Simulate',
    'Soft Body',
    'Deform a ring or a closed member contour with internal springs. Add a collider to squash it on impact.',
    [
      force,
      geometry,
      sourceLayer,
      collider,
      time,
      s('position', 'Centre', 'vec2'),
      x,
      n('y', 'Start Y', -140),
      n('radius', 'Radius', 64),
      n('stiffness', 'Stiffness', 0.56),
      gravity,
      damping,
    ],
    [geometry, xOut, yOut, s('position', 'Position', 'vec2')],
    [interaction],
    'Hexagon'
  ),
  follow: spec(
    'Simulate',
    'Inertial Follow',
    'Follow a layer’s keyed position with a damped spring. Outputs absolute positions and lag offsets.',
    [
      layer,
      frame,
      n('frequency', 'Response Hz', 2),
      n('damping', 'Damping ratio', 0.56),
      n('delay', 'Delay frames', 0),
    ],
    [
      xOut,
      yOut,
      s('dx', 'Offset X'),
      s('dy', 'Offset Y'),
      s('position', 'Position', 'vec2'),
      s('offset', 'Offset', 'vec2'),
    ],
    [],
    'History'
  ),
  velocity: spec(
    'Simulate',
    'Layer Velocity',
    'Estimate velocity, heading and acceleration from the original animation in pixels per second.',
    [layer, frame, n('window', 'Window (f)', 1)],
    [
      vx,
      vy,
      speed,
      angleOut,
      s('ax', 'Accel X'),
      s('ay', 'Accel Y'),
      s('velocity', 'Velocity', 'vec2'),
      s('acceleration', 'Acceleration', 'vec2'),
    ],
    [],
    'Activity'
  ),
};

export const fluidNodes = {
  fluidDomain: spec(
    'Simulate',
    'Fluid Domain',
    'Set the 2D grid and clock. Optionally confine the fluid to a closed shape or member inside the grid. Add an inflow to fill it.',
    [
      geometry,
      { ...shapeLayer, title: 'Boundary layer' },
      time,
      n('width', 'Width', 720),
      n('height', 'Height', 432),
      n('resolution', 'Grid side', 88),
    ],
    [fluid],
    [option('boundary', 'Boundary', ['Closed', 'Open'])],
    'Grid2X2'
  ),
  inflow: spec(
    'Simulate',
    'Fluid Inflow',
    'Emit or drain dye inside a shape or layer, or along its outline. With no shape, X, Y and Radius place a circular nozzle. An empty Fluid input starts a default domain.',
    [
      fluid,
      source,
      sourceLayer,
      collider,
      s('position', 'Position', 'vec2'),
      n('x', 'X', -215),
      y,
      n('radius', 'Radius', 42),
      n('vx', 'Velocity X', 250),
      n('vy', 'Velocity Y', -35),
      n('rate', 'Dye rate', 6),
    ],
    [fluid],
    [option('mode', 'Emission', ['Continuous', 'Pulse', 'Burst', 'Drain']), emitFrom, interaction],
    'Droplet'
  ),
  fluidObstacle: spec(
    'Simulate',
    'Fluid Obstacle',
    'Block fluid or smoke with a primitive, shape or member. Bounds keeps flow inside the contour, Circle and Box keep it outside.',
    [fluid, geometry, shapeLayer, s('position', 'Centre', 'vec2'), x, y, n('width', 'Width', 100), n('height', 'Height', 140)],
    [fluid, geometry],
    [option('shape', 'Shape', ['Circle', 'Box', 'Bounds'])],
    'SquareDashed'
  ),
  fluidVortex: spec(
    'Simulate',
    'Fluid Vortex',
    'Add a rotating current in a local region. Negative spin reverses direction.',
    [fluid, s('position', 'Centre', 'vec2'), x, y, n('radius', 'Radius', 230), n('spin', 'Spin', 640)],
    [fluid],
    [],
    'Tornado'
  ),
  buoyancy: spec(
    'Simulate',
    'Buoyancy',
    'Lift denser dye like smoke. Negative lift makes the dye sink instead.',
    [fluid, n('lift', 'Lift', 210), n('drift', 'Drift X', 0)],
    [fluid],
    [],
    'ArrowUp'
  ),
  flowForce: spec(
    'Simulate',
    'Fluid Forces',
    'Apply a Physics force chain to the grid, including wind, drag, turbulence and colliders.',
    [fluid, force],
    [fluid],
    [],
    'Wind'
  ),
  fluidSolver: spec(
    'Simulate',
    'Fluid Solver',
    'Control viscosity, decay and pressure. A separate Collider accepts geometry, a Layer Ref or a Physics Collider.',
    [
      fluid,
      collider,
      n('speed', 'Time scale', 1),
      n('duration', 'Duration (s)', 8),
      n('viscosity', 'Viscosity', 0.09),
      n('decay', 'Dye decay', 0.45),
      n('swirl', 'Curl', 14),
      n('pressure', 'Pressure steps', 8),
    ],
    [fluid],
    [repeat, interaction],
    'Waves'
  ),
  flowSample: spec(
    'Simulate',
    'Sample Fluid',
    'Sample density and velocity at local X/Y. Use these values to drive layer channels.',
    [fluid, s('position', 'Position', 'vec2'), x, y],
    [densityOut, vx, vy, speed, angleOut, s('velocity', 'Velocity', 'vec2')],
    [],
    'Target'
  ),
  streamlines: spec(
    'Simulate',
    'Flow Lines',
    'Trace curves through the instantaneous velocity field. Feed Geometry Output in Stroke mode.',
    [fluid, n('count', 'Lines', 60), n('steps', 'Steps', 32), n('step', 'Step px', 7), seed],
    [geometry],
    [],
    'Waypoints'
  ),
  fluidWarp: spec(
    'Simulate',
    'Fluid Displace',
    'Distort an image or video with a fluid’s velocity field. Send the result to Image Output.',
    [fluid, image, n('amount', 'Displacement', 0.22)],
    [image],
    [],
    'WavesLadder'
  ),
  fluidVolume: spec(
    'Simulate',
    'Fluid to Volume',
    'Lift density into 3D smoke. Shape the source at Fluid Inflow and connect a collider here to reroute the smoke before lifting.',
    [fluid, collider, n('depth', 'Depth', 230), n('rough', 'Roughness', 0.45), detail, seed],
    [volume],
    [interaction],
    'CloudFog'
  ),
  fluidOut: spec(
    'Simulate',
    'Fluid Output',
    'Render dye, water or velocity to the timeline and an image socket. Choose Image only for further processing.',
    [fluid, edge, core, n('strength', 'Contrast', 1.2), opacity],
    [image],
    [option('style', 'Style', ['Ink', 'Water', 'Mist', 'Velocity']), dest],
    'Droplets'
  ),
  ocean: spec(
    'Simulate',
    'Ocean Waves',
    'Generate a travelling water surface and a separate crest. Sample the height and slope to float a member.',
    [
      time,
      n('width', 'Width', 2000),
      n('depth', 'Depth', 350),
      n('amplitude', 'Wave height', 36),
      n('length', 'Wavelength', 450),
      n('speed', 'Speed', 140),
      n('chop', 'Choppiness', 0.44),
      n('x', 'Sample X'),
    ],
    [
      s('geometry', 'Water', 'geometry'),
      s('crest', 'Crest', 'geometry'),
      s('y', 'Height'),
      s('angle', 'Slope °'),
    ],
    [],
    'Waves'
  ),
  ripples: spec(
    'Simulate',
    'Ripples',
    'Create expanding elliptical rings and sample their displacement at a distance.',
    [
      time,
      n('radius', 'Radius', 285),
      n('count', 'Rings', 5),
      n('speed', 'Speed', 75),
      n('aspect', 'Aspect', 0.34),
      n('distance', 'Distance', 90),
    ],
    [geometry, s('value', 'Height')],
    [],
    'Disc'
  ),
  splash: spec(
    'Simulate',
    'Splash',
    'Simulate a periodic water impact with gravity-driven droplets and expanding rings.',
    [
      time,
      n('count', 'Droplets', 36),
      n('speed', 'Speed', 300),
      n('gravity', 'Gravity', 550),
      n('duration', 'Period (s)', 1.7),
      n('radius', 'Drop radius', 5),
      seed,
    ],
    [geometry, s('rings', 'Rings', 'geometry'), s('pulse', 'Impact', 'boolean')],
    [],
    'SprayCan'
  ),
  foam: spec(
    'Simulate',
    'Foam',
    'Float seeded bubbles along the first input path. Try connecting the Crest from Ocean Waves.',
    [
      geometry,
      sourceLayer,
      time,
      n('count', 'Bubbles', 95),
      n('radius', 'Max radius', 6),
      n('rise', 'Rise', 16),
      n('speed', 'Speed', 0.6),
      seed,
    ],
    [geometry],
    [],
    'CircleDotDashed'
  ),
};

export const volumeNodes = {
  volumeSphere: spec(
    'Simulate',
    'Volume Sphere',
    'Create a three-dimensional density sphere with a feathered edge.',
    [n('radius', 'Radius', 165), density, n('soft', 'Softness', 0.38), detail],
    [volume],
    [],
    'Circle'
  ),
  volumeBox: spec(
    'Simulate',
    'Volume Cube',
    'Create a box of fog with independent width, height and depth in local pixels.',
    [
      n('width', 'Width', 350),
      n('height', 'Height', 235),
      n('depth', 'Depth', 240),
      density,
      n('soft', 'Softness', 0.2),
      detail,
    ],
    [volume],
    [],
    'Box'
  ),
  cloud: spec(
    'Simulate',
    'Cloud Volume',
    'Animate cloud, fog or smoke. Connect a shape or layer to emit into a flow field, and a separate collider to redirect it. Width and height set the domain.',
    [
      source,
      sourceLayer,
      collider,
      time,
      n('width', 'Width', 670),
      n('height', 'Height', 360),
      n('depth', 'Depth', 400),
      density,
      n('cover', 'Coverage', 0.57),
      n('rate', 'Drift', 0.3),
      seed,
      detail,
    ],
    [volume],
    [option('mode', 'Profile', ['Cloud', 'Fog bank', 'Smoke plume']), emitFrom, interaction],
    'Cloud'
  ),
  pointsVolume: spec(
    'Simulate',
    'Points to Volume',
    'Turn path vertices into soft, overlapping spheres of density. Useful with particle trails.',
    [geometry, sourceLayer, n('radius', 'Radius', 28), density, detail],
    [volume],
    [],
    'Boxes'
  ),
  extrudeVolume: spec(
    'Simulate',
    'Shape to Volume',
    'Extrude closed geometry, a mask or a shape outline into the Z axis.',
    [geometry, sourceLayer, n('depth', 'Depth', 110), n('soft', 'Softness', 0.32), density, detail],
    [volume],
    [],
    'Layers'
  ),
  volumeTransform: spec(
    'Simulate',
    'Transform Volume',
    'Translate, tilt, turn and scale voxels around their center, updating the field bounds.',
    [volume, s('position', 'Position', 'vec3'), x, y, z, n('rx', 'Tilt X °'), n('ry', 'Turn Y °'), n('rz', 'Roll Z °'), scale],
    [volume],
    [],
    'Move3d'
  ),
  volumeMix: spec(
    'Simulate',
    'Mix Volumes',
    'Combine two density grids in world space with the first material. Subtract carves one volume from another.',
    [s('a', 'A', 'volume'), s('b', 'B', 'volume'), n('factor', 'Factor', 1)],
    [volume],
    [option('op', 'Operation', ['Add', 'Subtract', 'Maximum', 'Minimum', 'Multiply', 'Mix'])],
    'Blend'
  ),
  volumeDensity: spec(
    'Simulate',
    'Volume Density',
    'Shape the density curve using gain, a cutoff and contrast. Zero remains empty.',
    [volume, n('gain', 'Gain', 1.5), n('cutoff', 'Cutoff', 0.05), n('power', 'Power', 1)],
    [volume],
    [],
    'Contrast'
  ),
  volumeBlur: spec(
    'Simulate',
    'Volume Blur',
    'Diffuse a volume in three dimensions. The radius is in voxels.',
    [volume, n('radius', 'Radius', 2)],
    [volume],
    [],
    'CloudFog'
  ),
  volumeNoise: spec(
    'Simulate',
    'Volume Noise',
    'Carve density or displace voxels with animated fractal noise.',
    [
      volume,
      time,
      n('size', 'Noise size', 90),
      n('strength', 'Strength', 0.65),
      n('rate', 'Rate', 0.42),
      seed,
    ],
    [volume],
    [option('mode', 'Effect', ['Erode', 'Displace'])],
    'Tornado'
  ),
  sampleVolume: spec(
    'Simulate',
    'Sample Volume',
    'Trilinear density and gradient at a local X/Y/Z position. Use the numbers to animate a member.',
    [volume, s('position', 'Position', 'vec3'), x, y, z],
    [
      densityOut,
      s('dx', 'Gradient X'),
      s('dy', 'Gradient Y'),
      s('dz', 'Gradient Z'),
      s('gradient', 'Gradient', 'vec3'),
    ],
    [],
    'Target'
  ),
  volumeSlice: spec(
    'Simulate',
    'Volume Slice',
    'Cut a cross-section through the voxel grid. Outputs an image and threshold contours as paths.',
    [volume, n('slice', 'Depth %', 50), n('threshold', 'Threshold', 0.3), color('color', 'Tint', '#d3bfff')],
    [image, s('geometry', 'Contours', 'geometry')],
    [option('axis', 'Plane', ['XY', 'XZ', 'YZ'])],
    'Layers2'
  ),
  volumePoints: spec(
    'Simulate',
    'Volume to Points',
    'Scatter seeded point discs inside occupied voxels, projected into the timeline plane.',
    [volume, n('count', 'Count', 100), n('radius', 'Radius', 3), n('threshold', 'Threshold', 0.15), seed],
    [geometry],
    [],
    'Grip'
  ),
  scatter: spec(
    'Simulate',
    'Volume Scatter',
    'Light the volume with directional scattering. Set the highlight, shadow color and light direction.',
    [
      volume,
      color('light', 'Light', '#fff1d4'),
      color('shadow', 'Shadow', '#54456f'),
      n('angle', 'Light angle °', -130),
      n('strength', 'Light power', 1.15),
    ],
    [volume],
    [],
    'Sunrise'
  ),
  absorption: spec(
    'Simulate',
    'Volume Absorption',
    'Attenuate transmitted light by depth with a colored absorption medium.',
    [volume, color('tint', 'Tint', '#4cabd6'), intensity],
    [volume],
    [],
    'Droplet'
  ),
  emission: spec(
    'Simulate',
    'Volume Emission',
    'Add luminous fire or a soft glow to dense regions above a threshold.',
    [
      volume,
      color('color', 'Emission', '#ff6723'),
      n('strength', 'Strength', 2.6),
      n('threshold', 'Threshold', 0.32),
    ],
    [volume],
    [],
    'Flame'
  ),
  volumeOut: spec(
    'Simulate',
    'Volume Output',
    'Project a shaded 3D density grid onto the timeline or send the rendered image to another node.',
    [volume, n('density', 'Extinction', 5), n('exposure', 'Exposure', 1), opacity],
    [image],
    [dest],
    'Box'
  ),
};

export const audioNodes = {
  fader: spec(
    'Audio',
    'Volume Fader',
    'Set linear audio volume. 100% is unity and 0% fully mutes the bus.',
    [audio, n('level', 'Volume %', 75)],
    [audio, s('gain', 'Gain')],
    [],
    'Volume2'
  ),
  fadeAudio: spec(
    'Audio',
    'Volume Envelope',
    'Fade the bus in and out between two timeline times, in seconds.',
    [
      audio,
      time,
      n('start', 'Start (s)'),
      n('end', 'End (s)', 6),
      n('attack', 'Fade in (s)', 0.5),
      n('release', 'Fade out (s)', 1),
    ],
    [audio, s('gain', 'Gain')],
    [option('curve', 'Fade curve', ['Smooth', 'Linear', 'Equal power'])],
    'AudioWaveform'
  ),
  duck: spec(
    'Audio',
    'Sidechain Duck',
    'Lower a bus from the peak level of another bus. Also outputs reduction in decibels.',
    [
      audio,
      s('key', 'Sidechain', 'audio'),
      n('threshold', 'Threshold dB', -24),
      n('ratio', 'Ratio', 4),
      n('max', 'Max cut dB', 15),
      n('window', 'Window (f)', 3),
    ],
    [audio, s('db', 'Reduction dB')],
    [],
    'Volume'
  ),
  decibel: spec(
    'Audio',
    'Decibels',
    'Convert between a linear volume multiplier and decibels.',
    [n('value', 'Value', 0.5)],
    [s('value', 'Result')],
    [option('direction', 'Direction', ['Gain to dB', 'dB to gain'])],
    'Gauge'
  ),
};
