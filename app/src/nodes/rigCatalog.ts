import { spec, color, number as num, option, socket } from './schema';
import type { Control, Port } from './types';
const rig = socket('rig', 'Rig', 'rig'),
  layer = socket('layer', 'Layer', 'layer'),
  shape = socket('geometry', 'Geometry', 'geometry'),
  image = socket('image', 'Image', 'image');
const flag = (id: string, title: string, initial = 0) => ({ ...socket(id, title, 'boolean'), initial });
const joint = num('joint', 'Bone index'),
  tip = num('joint', 'Tip index', 1),
  link = socket('joint', 'Bone index'),
  x = num('x', 'X'),
  y = num('y', 'Y'),
  rotation = num('rotation', 'Angle °'),
  gain = num('gain', 'Strength', 1),
  dx = num('dx', 'Shift X'),
  dy = num('dy', 'Shift Y');
const goal = [num('x', 'Target X', 100), num('y', 'Target Y', 70)];
const size = [num('w', 'Width', 420), num('h', 'Height', 280)];
const limits = [num('low', 'Minimum °', -160), num('high', 'Maximum °', 160)];
const bend = option('bend', 'Bend', ['Auto', 'Clockwise', 'Counterclockwise']);
const rule = option('mode', 'Weld', ['Hard', 'Soft']);
const k = (
  title: string,
  description: string,
  ins: Port[],
  outs: Port[] = [rig],
  config: Control[] = [],
  icon = 'Bone'
) => spec('Rig', title, description, ins, outs, config, icon);
export const rigNodes = {
  rigSource2: k(
    'Rig Input',
    'Read an existing member’s rest rig, animation and surfaces. Connect Rig Output to write changes back.',
    [layer],
    [rig, layer, socket('count', 'Bones')],
    [],
    'ArrowRightToLine'
  ),
  rigPreset2: k(
    'Skeleton',
    'Build a centred humanoid, mechanical arm or chain. Counts affect chains only. Bone indices start at zero.',
    [...size, num('count', 'Links', 5), socket('position', 'Position', 'vec2'), x, y],
    [rig, socket('count', 'Bones')],
    [option('preset', 'Template', ['Chain', 'Humanoid', 'Mechanism'])],
    'GitBranch'
  ),
  rigLink2: k(
    'Bone',
    'Add a bone. Leave Rig unconnected for a new root. Parent −1 makes a root. With Join tip enabled, End is relative to the start.',
    [
      rig,
      num('parent', 'Parent', -1),
      socket('position', 'Start', 'vec2'),
      num('x', 'Start X'),
      num('y', 'Start Y'),
      socket('end', 'End', 'vec2'),
      num('endX', 'End X', 110),
      num('endY', 'End Y'),
      flag('join', 'Join tip', 1),
      num('radius', 'Radius', 54),
    ],
    [rig, link]
  ),
  rigJoint2: k(
    'Joint limits',
    'Clamp local rotations and set the softness of a joint.',
    [rig, joint, ...limits, num('soft', 'Softness')],
    [rig],
    [],
    'Waypoints'
  ),
  rigPivot2: k(
    'Joint pivot',
    'Place the authored pivot and centre relative to the joint’s start.',
    [rig, joint, num('x', 'Pivot X'), num('y', 'Pivot Y'), socket('centre', 'Centre', 'vec2'), num('cx', 'Centre X'), num('cy', 'Centre Y')],
    [rig],
    [option('swing', 'Swing', ['Hard', 'Soft'])],
    'Crosshair'
  ),
  rigTurn2: k(
    'FK pose',
    'Rotate and translate a joint; all its descendants inherit the transform. Use Add to retain original animation.',
    [rig, joint, rotation, dx, dy],
    [rig, socket('angle', 'Angle °')],
    [option('mode', 'Operation', ['Add', 'Set'])],
    'Rotate3d'
  ),
  rigIK2: k(
    'Two-bone IK',
    'Solve the tip’s end in rig space with analytic IK. Uses existing angle limits. A locked target refuses to solve.',
    [rig, tip, socket('position', 'Target', 'vec2'), ...goal, gain, flag('lock', 'Locked')],
    [rig, socket('error', 'Gap')],
    [bend],
    'Target'
  ),
  rigMagnet2: k(
    'Magnet',
    'Move a chain toward a target. Include extra ancestors with Depth. Higher priority contacts go first. Follow −1 uses rig space.',
    [
      rig,
      tip,
      socket('position', 'Target', 'vec2'),
      ...goal,
      num('depth', 'Depth', 2),
      num('follow', 'Follow', -1),
      num('priority', 'Priority', 50),
      gain,
      dx,
      dy,
    ],
    [rig, socket('error', 'Gap')],
    [bend, rule],
    'Magnet'
  ),
  rigWeld2: k(
    'Parent weld',
    'Register a child at the parent tip. A soft weld keeps a custom rest offset.',
    [rig, tip, dx, dy, gain],
    [rig],
    [rule],
    'Link'
  ),
  rigContact2: k(
    'Contact timing',
    'Ease into a plant, hold it, then release. Connect Strength to a Magnet or Two-bone IK.',
    [
      socket('frame', 'Frame'),
      num('start', 'Start'),
      num('end', 'End', 48),
      num('attack', 'Ease in'),
      num('fade', 'Release', 6),
    ],
    [socket('value', 'Strength')],
    [],
    'Timer'
  ),
  rigPose2: k(
    'Pose preset',
    'Mix a named pose from the input rig’s pose library over its current channels.',
    [rig, num('pose', 'Pose index'), gain],
    [rig],
    [],
    'PersonStanding'
  ),
  rigView2: k(
    'Turnaround',
    'Switch captured views with their poses and artwork. Zero uses the shared design.',
    [rig, num('view', 'View', 1)],
    [rig],
    [],
    'Layers'
  ),
  rigFace2: k(
    'Expression',
    'Choose Neutral, Happy, Sad, Angry, Surprised or Blink (0–5). The blink control moves independently.',
    [rig, num('expression', 'Expression'), num('blink', 'Blink')],
    [rig],
    [],
    'ScanFace'
  ),
  rigRead2: k(
    'Joint position',
    'Read solved joint coordinates and the clamped local rotation, without writing to the rig.',
    [rig, joint],
    [
      socket('x', 'Tip X'),
      socket('y', 'Tip Y'),
      socket('ax', 'Start X'),
      socket('ay', 'Start Y'),
      socket('position', 'Tip', 'vec2'),
      socket('anchor', 'Start', 'vec2'),
      socket('angle', 'Angle °'),
    ],
    [],
    'Crosshair'
  ),
  rigMesh2: k(
    'Skin mesh',
    'Build a rest grid or triangulate an input silhouette. Geometry uses even-odd holes. Image alpha is sampled in the monitor’s group plane.',
    [rig, shape, image, ...size, num('steps', 'Steps', 10), num('volume', 'Preserve volume')],
    [rig, socket('vertices', 'Vertices')],
    [option('mode', 'Mesh', ['Grid', 'Silhouette'])],
    'Grid3X3'
  ),
  rigPin2: k(
    'Mesh pin',
    'Pin the mesh vertex nearest this rest point. Zero releases it.',
    [rig, socket('position', 'Position', 'vec2'), x, y, gain],
    [rig, socket('index', 'Vertex')],
    [],
    'Pin'
  ),
  rigWeight2: k(
    'Weight brush',
    'Stamp one non-destructive weight dab. Respects components, alpha and rest-space coverage.',
    [rig, joint, socket('position', 'Centre', 'vec2'), x, y, num('radius', 'Radius', 72), gain, num('replace', 'Value', 0.5)],
    [rig, socket('count', 'Touched')],
    [option('op', 'Brush', ['Add', 'Subtract', 'Replace', 'Smooth'])],
    'Brush'
  ),
  rigFactor2: k(
    'Deformation factor',
    'Remap influence or displacement without rewriting any keys.',
    [rig, gain, num('power', 'Power', 2)],
    [rig],
    [
      option('shape', 'Shape', ['Linear', 'Sine', 'Ease in', 'Ease out', 'Ease in-out', 'Curve', 'Falloff']),
      option('mode', 'Apply to', ['Weights', 'Deformation']),
    ],
    'Activity'
  ),
  rigSkin2: k(
    'Skin artwork',
    'Warp paths or pixels through the posed mesh. Connect Geometry Output or Image Output to use it.',
    [rig, shape, image, gain],
    [shape, image],
    [],
    'Blend'
  ),
  rigCut2: k(
    'Cutout part',
    'Move a vector shape rigidly with one bone, preserving paint and registration.',
    [rig, joint, shape],
    [shape],
    [],
    'Layers'
  ),
  rigDraw2: k(
    'Skeleton drawing',
    'Draw the solved links and joint caps as styled geometry. This stays isolated until connected to an output.',
    [rig, num('width', 'Width', 22), color('color', 'Links', '#6cddd2'), color('cap', 'Joints', '#ff9553')],
    [shape],
    [],
    'PencilRuler'
  ),
  rigOut2: k(
    'Rig Output',
    'Route a rig to a member layer. Only modified channels become graph drivers. Unplug to restore its original skeleton and animation.',
    [rig, layer],
    [socket('count', 'Bones')],
    [],
    'ArrowUpRight'
  ),
};
