import { stageLinks } from '@/space/stageLink';
import { looks } from '@/space/lighting';
import { lights, modes, shapes, skies } from '@/space/data';
import { color, field, number as num, option, socket, spec, vec3 } from './schema';
import type { Control, Port } from './types';

const scenePort = (id: string, title: string) => socket(id, title, 'space');
const scene = scenePort('space', 'Scene'),
  object = scenePort('space', 'Objects'),
  parent = scenePort('parent', 'Parent'),
  target = scenePort('target', 'Target'),
  pole = scenePort('pole', 'Pole');
const layer = socket('layer', 'Layer', 'layer'),
  image = socket('image', 'Image', 'image'),
  geometry = socket('geometry', 'Path', 'geometry');
const material = socket('surface', 'Material', 'surface');
const time = socket('time', 'Time (s)'),
  value = socket('value', 'Value');
const key = field('key', 'Property', 'property'),
  offset = num('delay', 'Frame offset');
const influence = num('influence', 'Influence %', 100),
  operation = option('mode', 'Operation', ['Replace', 'Add', 'Multiply', 'Minimum', 'Maximum']);
const axis = option('axis', 'Channel', ['Pitch X', 'Yaw Y', 'Roll Z', 'Local X', 'Local Y', 'Local Z']);
const bone = num('bone', 'Bone index'),
  loop = option('loop', 'Playback', ['Loop', 'Once', 'Ping-pong']);
const size = [num('wide3', 'Width', 160), num('high3', 'Height', 160), num('deep3', 'Depth', 160)];
const position = [num('x', 'X'), num('y', 'Y'), num('z', 'Z')],
  angles = [num('rx', 'Pitch X °'), num('ry', 'Yaw Y °'), num('rot', 'Roll Z °')];
const tint = color('color', 'Color', '#ff874a'),
  opacity = num('opacity', 'Opacity %', 100),
  anglesAt = [num('tx3', 'Aim X'), num('ty3', 'Aim Y'), num('tz3', 'Aim Z')];
const count = num('count', 'Copies', 8),
  seed = num('seed', 'Seed', 1),
  rotation = num('angle', 'Angle °');
const plane = option('plane', 'Plane', ['XY', 'XZ', 'YZ']);
const generator = (
  title: string,
  description: string,
  inputs: Port[],
  controls: Control[] = [],
  icon = 'Box',
  outputs: Port[] = [scene]
) => spec('3D Scene', title, description, inputs, outputs, controls, icon);
const rig = (
  title: string,
  description: string,
  inputs: Port[],
  controls: Control[] = [],
  icon = 'Bone',
  outputs: Port[] = [scene]
) => spec('Rig', title, description, inputs, outputs, controls, icon);
const array = (
  title: string,
  description: string,
  inputs: Port[],
  controls: Control[] = [],
  icon = 'Boxes'
) =>
  spec(
    'Vector FX',
    title,
    description,
    [object, ...inputs],
    [scene, socket('count', 'Count')],
    controls,
    icon
  );
export const spaceNodes = {
  get3D: generator(
    'Get 3D Property',
    'Sample an original camera, card, object, material, light, world or rig channel before graph control.',
    [layer, offset],
    [key],
    'SlidersHorizontal',
    [value]
  ),
  set3D: generator(
    'Set 3D Property',
    'Drive a timeline member’s spatial channel. Works with ordinary math, time, the graph editor and Bake.',
    [layer, num('value', 'Value'), influence],
    [key, operation],
    'SlidersHorizontal',
    [value]
  ),
  object3D: generator(
    '3D Primitive',
    'Create a blocking object in centred pixel coordinates. Connect a Material or use the color.',
    [material, tint, ...size, vec3('position', 'Position'), ...position],
    [option('shape', 'Primitive', [...shapes])]
  ),
  member3D: generator(
    '3D Layer',
    'Read a timeline 3D object, imported model, camera, light, rig or card. Flat artwork becomes a card.',
    [layer],
    [],
    'Layers'
  ),
  card3D: generator(
    '2.5D Card',
    'Place a visual member in depth. Its cels, texture and local masks are sampled at the current frame.',
    [layer, num('z', 'Depth Z', 200), num('parallax', 'Parallax %', 100)],
    [
      option('billboard', 'Billboard', ['Off', 'Full', 'Upright']),
      option('size', 'Framing', ['Preserve', 'Actual']),
      option('shading', 'Shading', ['Unlit', 'Standard']),
    ],
    'SquareStack'
  ),
  image3D: generator(
    'Image Card 3D',
    'Turn any connected RGBA image, drawing, video, cloth or render into a textured plane at scene size.',
    [image, vec3('position', 'Position'), ...position, opacity],
    [
      option('billboard', 'Billboard', ['Off', 'Full', 'Upright']),
      option('size', 'Framing', ['Preserve', 'Actual']),
    ],
    'Image'
  ),
  material3D: generator(
    '3D Material',
    'Set tint, roughness, metal, emission and opacity. A connected color can be animated.',
    [
      image,
      tint,
      num('rough', 'Roughness %', 42),
      num('metal', 'Metal %', 18),
      num('glow', 'Emission %'),
      opacity,
    ],
    [option('shading', 'Shading', ['Standard', 'Unlit'])],
    'Palette',
    [material]
  ),
  shade3D: generator(
    'Assign Material',
    'Apply a shared surface to primitives and imported models. Retains texture maps.',
    [object, material],
    [],
    'PaintBucket'
  ),
  camera3D: generator(
    '3D Camera',
    'Compose a free or targeted shot. XYZ are relative to the scene centre. Add a Cut node to switch shots.',
    [
      vec3('position', 'Position'),
      num('x', 'X'),
      num('y', 'Y'),
      num('z', 'Z', -1500),
      num('lens', 'Lens mm', 32),
      num('zoom', 'Zoom %', 100),
      vec3('target', 'Target'),
      ...anglesAt,
      ...angles,
    ],
    [
      option('projection', 'Projection', ['Perspective', 'Orthographic']),
      option('aim', 'Aim', ['Target', 'Free']),
    ],
    'Camera'
  ),
  lens3D: generator(
    'Camera Lens',
    'Set a shot’s framing, camera shake, focus distance and cinematic depth of field.',
    [
      scene,
      num('lens', 'Focal mm', 50),
      num('zoom', 'Zoom %', 100),
      num('focus', 'Focus px', 1600),
      num('dof', 'Blur px', 16),
      num('shake', 'Shake px'),
    ],
    [],
    'Aperture'
  ),
  savedCam3D: generator(
    'Saved Views Camera',
    'Follow the views in Director, in order. Use one as a still or interpolate several. End −1 means the last scene frame. Select Progress as the drive for custom timing.',
    [
      socket('frame', 'Frame'),
      num('first', 'Start F'),
      num('last', 'End F', -1),
      num('progress', 'Progress 0–1'),
    ],
    [
      option('timing', 'Drive', ['Frame', 'Progress']),
      option('path', 'Path', ['Smooth', 'Straight', 'Cuts']),
      option('speed', 'Pacing', ['Continuous', 'Ease ends', 'Ease each']),
      option('order', 'Order', ['Forward', 'Reverse']),
    ],
    'Bookmark'
  ),
  handheld3D: generator(
    'Handheld Camera',
    'Add seeded, continuous handheld drift in camera space after solving aim or a rig. Time is in seconds. Translation and angle are independent.',
    [
      scene,
      time,
      num('rate', 'Speed', 1.6),
      num('pan', 'Travel px', 6),
      num('turn', 'Turn °', 0.36),
      num('roll', 'Roll °', 0.18),
      seed,
      influence,
    ],
    [],
    'Video'
  ),
  rack3D: generator(
    'Rack Focus',
    'Pull focus between two moving subjects in a camera scene. Use object indices or manual depths. Frame and Progress can both be driven. Use Cinematic for blur.',
    [
      scene,
      socket('frame', 'Frame'),
      num('first', 'Start F'),
      num('last', 'End F', 48),
      num('progress', 'Progress 0–1'),
      num('a', 'A index'),
      num('b', 'B index', 1),
      num('near', 'A depth px', 900),
      num('far', 'B depth px', 2200),
      num('dof', 'Blur px', 24),
    ],
    [
      option('source', 'Distances', ['Objects', 'Manual']),
      option('timing', 'Drive', ['Frame', 'Progress']),
      option('curve', 'Curve', ['Smooth', 'Linear']),
    ],
    'Focus'
  ),
  meter3D: generator(
    'Lens Meter',
    'Read a subject pivot after solving the shot. X and Y are screen pixels from the top left. Depth is signed camera depth. Delta is depth minus focus. No subject input? Index the objects in Scene.',
    [scene, target, num('index', 'Subject index')],
    [],
    'ScanEye',
    [
      socket('x', 'Screen X'),
      socket('y', 'Screen Y'),
      socket('position', 'Screen', 'vec2'),
      socket('depth', 'Depth'),
      socket('focus', 'Focus'),
      socket('delta', 'Focus delta'),
      socket('inside', 'In frame', 'boolean'),
      socket('lens', 'Lens mm'),
    ]
  ),
  orbitCam3D: generator(
    'Orbit Camera',
    'Circle a point at a constant radius and focus. Time follows the playhead unless connected.',
    [
      time,
      num('radius', 'Radius', 1450),
      num('height', 'Height', 340),
      rotation,
      num('speed', 'Orbit ° / s', 18),
      num('lens', 'Lens mm', 32),
      vec3('target', 'Target'),
      ...anglesAt,
      num('dof', 'Blur px'),
    ],
    [],
    'Orbit'
  ),
  rail3D: generator(
    'Camera Rail',
    'Travel the first geometry contour by distance. Set a target point or look down the path. Offset the whole rail with XYZ.',
    [
      geometry,
      time,
      num('speed', 'Path % / s', 15),
      num('progress', 'Start %'),
      vec3('position', 'Position'),
      ...position,
      vec3('target', 'Target'),
      ...anglesAt,
      num('lens', 'Lens mm', 32),
    ],
    [
      option('plane', 'Plane', ['XZ', 'XY', 'YZ']),
      option('aim', 'Aim', ['Target', 'Along rail']),
      option('loop', 'Travel', ['Loop', 'Once', 'Ping-pong']),
    ],
    'Route'
  ),
  focus3D: generator(
    'Track Focus',
    'Track the solved depth of an object or controller in Cinematic mode. Optionally follow it with camera aim.',
    [scene, target, num('index', 'Target index'), num('focusBias', 'Offset px'), num('dof', 'Blur px', 26)],
    [option('aim', 'Aim', ['Keep aim', 'Follow'])],
    'Focus'
  ),
  dollyZoom3D: generator(
    'Dolly Zoom',
    'Change focal length and compensate with a dolly along the camera axis to preserve the size of the focus plane.',
    [scene, num('lens', 'New lens mm', 55), num('distance', 'Distance · 0 auto')],
    [],
    'ScanEye'
  ),
  mixCameras3D: generator(
    'Blend Cameras',
    'Interpolate the solved position, orientation, lens and focus of two shots. Drive Mix with work area progress.',
    [scenePort('a', 'Shot A'), scenePort('b', 'Shot B'), num('factor', 'Mix 0–1', 0.5)],
    [],
    'Blend'
  ),
  cut3D: generator(
    'Camera Cut',
    'Choose the first shot before the cut frame, then the second. Chain cuts to edit a sequence.',
    [
      scenePort('a', 'Shot A'),
      scenePort('b', 'Shot B'),
      num('cut', 'Cut frame', 48),
      socket('frame', 'Frame'),
    ],
    [],
    'Clapperboard'
  ),
  light3D: generator(
    '3D Light',
    'Illuminate objects in Lit or Cinematic. Point and spot distance is in scene pixels.',
    [
      color('color', 'Color', '#ffeedc'),
      num('power3', 'Intensity', 3),
      vec3('position', 'Position'),
      num('x', 'X', -550),
      num('y', 'Y', -700),
      num('z', 'Z', -600),
      num('range3', 'Range', 2800),
      num('spot3', 'Cone °', 42),
      vec3('target', 'Target'),
      ...anglesAt,
    ],
    [option('light', 'Light', [...lights]), option('shadow', 'Shadows', ['On', 'Off'])],
    'Lightbulb'
  ),
  world3D: generator(
    '3D Environment',
    'Light a set, grade its sky and control haze, cinematic reflection strength, bloom and exposure.',
    [
      color('color', 'Sky', '#324469'),
      color('ground', 'Fog', '#c9d1e4'),
      num('ambient3', 'Ambient', 1),
      num('skyAngle', 'Rotation °'),
      num('fog3', 'Fog %'),
      num('reflect3', 'Reflections', 0.65),
      num('bloom3', 'Bloom %', 30),
      num('exposure3', 'Exposure', 1),
    ],
    [option('sky', 'Backdrop', ['Sky', ...skies.filter((k) => k !== 'Sky')])],
    'Sunset'
  ),
  kit3D: generator(
    'Studio Lighting',
    'Create key, fill and rim lights with an optional matching environment. Connect to Lights on Render 3D.',
    [rotation, num('power', 'Intensity %', 100)],
    [option('look', 'Look', Object.keys(looks)), option('world', 'Environment', ['Include', 'Lights only'])],
    'Sun'
  ),
  grade3D: generator(
    'Film Grade',
    'Grade the active 3D environment in Cinematic mode. Without a scene input, emits a transparent environment.',
    [
      scene,
      num('contrast3', 'Contrast %', 100),
      num('saturation3', 'Saturation %', 100),
      num('warmth3', 'Warmth %'),
      num('vignette3', 'Vignette %', 24),
      num('exposure3', 'Exposure', 1),
      num('bloom3', 'Bloom %', 30),
    ],
    [],
    'Contrast'
  ),
  slot3D: generator(
    'Material Slot',
    'Change or hide a zero-based material slot on a 3D Layer model. Color, roughness, metal and glow come from a connected material.',
    [object, material, num('slot', 'Slot index')],
    [option('state', 'Visibility', ['Show', 'Hide'])],
    'Palette'
  ),
  stack3D: generator(
    'Multiplane Stack',
    'Space joined artwork cards along depth, with a selectable falloff and framing compensation.',
    [object, num('front', 'Front Z'), num('gap', 'Spacing', 360), num('parallax', 'Parallax %', 100)],
    [
      option('spacing', 'Distribution', ['Even', 'Near', 'Far']),
      option('order', 'Order', ['Front to back', 'Back to front']),
      option('size', 'Framing', ['Preserve', 'Actual']),
    ],
    'Layers3'
  ),
  transform3D: generator(
    '3D Transform',
    'Offset XYZ and Euler rotation. Scale in percent or change the local pivot.',
    [
      object,
      vec3('position', 'Position'),
      ...position,
      ...angles,
      num('sx', 'Scale X %', 100),
      num('sy', 'Scale Y %', 100),
      num('sz', 'Scale Z %', 100),
      num('ax', 'Pivot X'),
      num('ay', 'Pivot Y'),
      num('az', 'Pivot Z'),
    ],
    [option('apply', 'Apply', ['Offset', 'Absolute'])],
    'Move3d'
  ),
  measure3D: generator(
    'Read Transform',
    'Sample a procedural item by its zero-based index. These are local coordinates before constraints.',
    [scene, num('index', 'Index')],
    [],
    'Axis3d',
    [
      { ...socket('x', 'X'), section: 'Position' },
      { ...socket('y', 'Y'), section: 'Position' },
      { ...socket('z', 'Z'), section: 'Position' },
      { ...socket('position', 'Position', 'vec3'), section: 'Position' },
      { ...socket('rx', 'Pitch'), section: 'Rotation' },
      { ...socket('ry', 'Yaw'), section: 'Rotation' },
      { ...socket('rot', 'Roll'), section: 'Rotation' },
      { ...socket('rotation', 'Rotation', 'vec3'), section: 'Rotation' },
      { ...socket('sx', 'Scale X'), section: 'Scale' },
      { ...socket('sy', 'Scale Y'), section: 'Scale' },
      { ...socket('sz', 'Scale Z'), section: 'Scale' },
      { ...socket('scale', 'Scale', 'vec3'), section: 'Scale' },
      socket('count', 'Count'),
    ]
  ),
  merge3D: generator(
    'Join 3D',
    'Combine branches into one depth-tested scene. The first camera and environment take priority.',
    [scenePort('a', 'A'), scenePort('b', 'B'), scenePort('c', 'C'), scenePort('d', 'D')],
    [],
    'Combine'
  ),
  render3D: generator(
    'Render 3D',
    'Composite the render or output its image. Link timeline shots, lights or sky using Stage. Camera from F and Camera through F limit the timeline shots (−1 for no end). Wired inputs remain fallbacks.',
    [
      scene,
      scenePort('camera', 'Camera'),
      scenePort('lights', 'Lights'),
      scenePort('world', 'Environment'),
      opacity,
      num('cameraFrom', 'Camera from F'),
      num('cameraThrough', 'Camera through F', -1),
    ],
    [
      option('route', 'Routing', ['Replace sources', 'Add to scene', 'Image only']),
      option('mode', 'Render', ['Scene settings', ...modes]),
      option('stage', 'Stage', [...stageLinks]),
    ],
    'Clapperboard',
    [image]
  ),
  control3D: rig(
    '3D Controller',
    'Create a non-rendering anchor for parenting, aim, IK, or a pole vector.',
    [vec3('position', 'Position'), ...position, ...angles],
    [],
    'Crosshair'
  ),
  parent3D: rig(
    'Parent 3D',
    'Attach objects in local space to an object or joint by index. Bone −1 uses the parent pivot.',
    [object, parent, num('index', 'Parent index'), num('bone', 'Socket bone', -1)],
    [option('place', 'Position', ['Keep local', 'Snap'])],
    'Link2'
  ),
  constrain3D: rig(
    '3D Constraint',
    'Aim at, follow, or copy a transform. A camera points down its viewing axis, a joint along local X.',
    [object, target, influence],
    [option('constraint', 'Mode', ['Aim', 'Follow', 'Copy transform'])],
    'Focus'
  ),
  chain3D: rig(
    'Bone Chain',
    'Build two FK joints. Connect optional upper and lower parts; use the first two entries as attachment pivots.',
    [
      scenePort('upper', 'Upper part'),
      scenePort('lower', 'Lower part'),
      vec3('position', 'Position'),
      ...position,
      num('a', 'Upper length', 180),
      num('b', 'Lower length', 150),
      num('bend', 'Elbow °', 25),
    ]
  ),
  ik3D: rig(
    'Two Bone IK',
    'Drive a chain or an imported three-joint limb from a target and optional pole. Use the final joint index on imported skeletons.',
    [
      scene,
      target,
      pole,
      num('end', 'End bone', 2),
      num('ikMix', 'IK weight %', 100),
      num('twist', 'Twist °'),
    ]
  ),
  fk3D: rig(
    'FK Pose',
    'Add local bone offsets to an imported skeleton, or select a joint of a generated chain.',
    [scene, bone, ...angles, vec3('position', 'Offset'), ...position]
  ),
  pose3D: rig(
    'Blend FK Pose',
    'Blend toward a pose saved in the 3D Layer model’s FK library. Add another node to mix poses in sequence.',
    [object, num('pose', 'Pose index'), influence],
    [option('mirror', 'Mirror', ['Off', 'Mirror X'])],
    'Bone'
  ),
  clip3D: rig(
    'Animation Clips',
    'Sample imported animation by clip index. Use −1 for none. Key or wire Blend B to crossfade.',
    [
      object,
      time,
      num('a', 'Clip A'),
      num('b', 'Clip B', -1),
      num('clipBlend', 'Blend B %'),
      num('clipRate', 'Speed', 1),
      num('clipOffset', 'Offset s'),
    ],
    [loop],
    'Play'
  ),
  readBone: rig(
    'Get Bone Property',
    'Read a member’s keyed local FK offset before live drivers. Indices are listed under Skeleton.',
    [layer, bone, offset],
    [axis],
    'Bone',
    [value]
  ),
  writeBone: rig(
    'Set Bone Property',
    'Drive and bake a local FK channel on an imported member bone, on top of its animation clips.',
    [layer, bone, num('value', 'Value'), influence],
    [axis, operation],
    'Bone',
    [value]
  ),
  instance3D: array(
    '3D Instances',
    'Duplicate a source or hierarchy with incremental translation, rotation and scale.',
    [
      count,
      vec3('position', 'Step'),
      num('x', 'Step X', 180),
      num('y', 'Step Y'),
      num('z', 'Step Z'),
      rotation,
      num('scale', 'Scale step %'),
    ]
  ),
  grid3D: array(
    '3D Grid',
    'Arrange copies along three axes around the source. A single row makes a floor grid.',
    [
      num('nx', 'Columns', 4),
      num('ny', 'Rows', 1),
      num('nz', 'Depth', 4),
      num('dx', 'Spacing X', 210),
      num('dy', 'Spacing Y', 210),
      num('dz', 'Spacing Z', 210),
    ],
    [],
    'Grid3X3'
  ),
  radial3D: array(
    'Radial Array',
    'Distribute copies along an arc or helix. Control phase, plane, rise, and angular alignment.',
    [count, num('radius', 'Radius', 340), rotation, num('arc', 'Arc °', 360), num('rise', 'Rise')],
    [plane, option('align', 'Orientation', ['Radial', 'Fixed'])],
    'Orbit'
  ),
  scatter3D: array(
    '3D Scatter',
    'Seeded placement and transform variation in a centred box. Stable when scrubbing or exporting.',
    [
      count,
      seed,
      num('w', 'Width', 900),
      num('h', 'Height', 360),
      num('d', 'Depth', 700),
      num('jitter', 'Scale ± %', 32),
      num('turn', 'Yaw ± °', 90),
    ],
    [],
    'SprayCan'
  ),
  path3D: array(
    'Instances on Path',
    'Place copies along the first geometry contour by arc length. Animate Progress or rise off the plane.',
    [geometry, count, num('progress', 'Progress %'), num('rise', 'Rise')],
    [plane, option('align', 'Orientation', ['Tangent', 'Fixed'])],
    'Waypoints'
  ),
  sphere3D: array(
    'Sphere Array',
    'Scatter evenly over a sphere using a golden-angle spiral. Animate the spin or phase.',
    [
      time,
      num('count', 'Copies', 64),
      num('radius', 'Radius', 310),
      rotation,
      num('speed', 'Spin ° / s', 15),
    ],
    [option('align', 'Orientation', ['Fixed', 'Radial'])],
    'CircleDot'
  ),
  gradient3D: array(
    'Color Instances',
    'Distribute a palette across a set of objects. Bands share colors so repeated primitives can still be batched.',
    [
      color('start', 'Start', '#53dcf6'),
      color('end', 'End', '#ff663d'),
      num('bands', 'Color bands', 12),
      num('shift', 'Offset %'),
      num('glow', 'Glow added %'),
      seed,
    ],
    [option('order', 'By', ['Index', 'X', 'Y', 'Z', 'Random'])],
    'Palette'
  ),
  effector3D: array(
    'Radial Effector',
    'Move, grow and twist nearby root instances with a soft spherical field. Drive its center with a controller or XYZ.',
    [
      target,
      vec3('position', 'Position'),
      ...position,
      num('radius', 'Radius', 380),
      num('dx', 'Move X'),
      num('dy', 'Move Y', -130),
      num('dz', 'Move Z'),
      num('scale', 'Scale ± %', 40),
      num('turn', 'Yaw °', 38),
      influence,
    ],
    [option('falloff', 'Falloff', ['Smooth', 'Linear', 'Sharp'])],
    'Radius'
  ),
  reveal3D: array(
    'Reveal Instances',
    'Reveal root objects in sequence by scaling or fading. Use Work Area progress for a complete build.',
    [num('progress', 'Progress 0–1', 0.6), num('soft', 'Overlap %', 15), seed],
    [
      option('order', 'Order', ['Forward', 'Reverse', 'Random']),
      option('effect', 'Transition', ['Scale', 'Opacity']),
    ],
    'Timer'
  ),
  animate3D: array(
    'Animate Instances',
    'Phase-shift motion with the item index. Add waves, spin, scale pulses and a stagger for imported animation.',
    [
      time,
      num('speed', 'Cycles / s', 0.5),
      num('phase', 'Phase °'),
      num('step', 'Delay °', 38),
      vec3('position', 'Wave'),
      num('x', 'Wave X'),
      num('y', 'Wave Y', 70),
      num('z', 'Wave Z'),
      num('spin', 'Spin ° / s', 40),
      num('scale', 'Pulse %', 9),
      num('stagger', 'Clip delay s'),
    ],
    [option('axis', 'Spin axis', ['Y', 'X', 'Z'])],
    'Waves'
  ),
};
