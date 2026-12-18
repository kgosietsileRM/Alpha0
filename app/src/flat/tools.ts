/** Both the compact tool strip and the expanded inspector use the same actions. */
export const rigTools = {
  pose: ['Rotate3d', 'Pose', 'Drag a bone to turn. Shift snaps to 15°.'],
  add: ['Bone', 'Draw', 'Drag to draw. Start on a tip to extend the chain.'],
  rest: ['SplinePointer', 'Rest', 'Drag rest endpoints. Shift snaps to 15°. Alt separates a shared joint.'],
  move: ['Move', 'Move', 'Drag a joint to move its branch.'],
  reach: ['Waypoints', 'IK', 'Drag a tip or diamond. Shift locks an axis. Alt flips a free bend.'],
  bind: ['Link', 'Bind', 'Click a cutout to attach it to this bone.'],
  weights: ['Brush', 'Weights', 'Paint influence. Shift erases painted weights.'],
};
export const rigLabels: Record<string, string> = {
  pose: 'Pose bones',
  add: 'Draw bone chain',
  move: 'Move joint',
  rest: 'Edit rest joints',
  bind: 'Attach a cutout',
  weights: 'Paint skin weights',
  reach: 'Two-bone IK',
};
