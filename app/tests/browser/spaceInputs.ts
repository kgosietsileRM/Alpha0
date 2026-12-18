// Small original local fixtures. No external model or network is required.
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAGklEQVR4nGP8HxzMAAPsKRPgbCYGHGBwSgAAA0UCsE6x3JAAAAAASUVORK5CYII=',
  'base64'
);
const file = (name: string, buffer: string | Buffer, mimeType = 'application/octet-stream') => ({
  name,
  mimeType,
  buffer: Buffer.from(buffer),
});
export const texture = file('colors.png', png, 'image/png');
export function ribbon(binary = true) {
  const views: { buffer: number; byteOffset: number; byteLength: number }[] = [],
    accessors: Record<string, unknown>[] = [];
  let data = Buffer.alloc(0);
  function append(buf: Buffer) {
    views.push({ buffer: 0, byteOffset: data.length, byteLength: buf.length });
    data = Buffer.concat([data, buf, Buffer.alloc((4 - (buf.length % 4)) % 4)]);
    return views.length - 1;
  }
  function attribute(type: string, values: number[], size: number, bounds: object = {}, short = false) {
    const bytes = short ? new Uint16Array(values) : new Float32Array(values);
    const view = append(Buffer.from(bytes.buffer));
    accessors.push({
      bufferView: view,
      componentType: short ? 5123 : 5126,
      type,
      count: values.length / size,
      ...bounds,
    });
    return accessors.length - 1;
  }
  const attributes = {
    POSITION: attribute(
      'VEC3',
      [-1, 0.22, 0, -1, -0.22, 0, 0, 0.22, 0, 0, -0.22, 0, 1, 0.22, 0, 1, -0.22, 0],
      3,
      { min: [-1, -0.22, 0], max: [1, 0.22, 0] }
    ),
    NORMAL: attribute('VEC3', Array(6).fill([0, 0, 1]).flat(), 3),
    TEXCOORD_0: attribute('VEC2', [0, 0, 0, 1, 0.5, 0, 0.5, 1, 1, 0, 1, 1], 2),
    JOINTS_0: attribute(
      'VEC4',
      [0, 0, 1, 1, 2, 2].flatMap((i) => [i, 0, 0, 0]),
      4,
      {},
      true
    ),
    WEIGHTS_0: attribute('VEC4', Array(6).fill([1, 0, 0, 0]).flat(), 4),
  };
  const indices = attribute('SCALAR', [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4], 1, {}, true);
  const inverseBindMatrices = attribute(
    'MAT4',
    [1, 0, -1].flatMap((dx) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, dx, 0, 0, 1]),
    16
  );
  const input = attribute('SCALAR', [0, 0.5, 1], 1, { min: [0], max: [1] });
  const animations = [1, -1].map((sign, i) => ({
    name: i ? 'Fall' : 'Rise',
    channels: [{ sampler: 0, target: { node: 2, path: 'rotation' } }],
    samplers: [
      {
        input,
        output: attribute(
          'VEC4',
          [0, sign * 0.62, 0].flatMap((a) => [0, 0, Math.sin(a), Math.cos(a)]),
          4
        ),
        interpolation: 'LINEAR',
      },
    ],
  }));
  const images = [binary ? { bufferView: append(png), mimeType: 'image/png' } : { uri: 'tex/colors.png' }];
  const model = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0, 1] }],
    nodes: [
      { name: 'Band', mesh: 0, skin: 0 },
      { name: 'Root', children: [2], translation: [-1, 0, 0] },
      { name: 'Elbow', children: [3], translation: [1, 0, 0] },
      { name: 'Hand', translation: [1, 0, 0] },
    ],
    skins: [{ inverseBindMatrices, joints: [1, 2, 3], skeleton: 1 }],
    meshes: [{ primitives: [{ attributes, indices, material: 0 }] }],
    materials: [
      {
        doubleSided: true,
        pbrMetallicRoughness: { baseColorTexture: { index: 0 }, roughnessFactor: 0.75, metallicFactor: 0 },
      },
    ],
    images,
    textures: [{ source: 0 }],
    animations,
    accessors,
    bufferViews: views,
    buffers: [{ byteLength: data.length, uri: binary ? undefined : 'buffers/band.bin' }],
  };
  const text = JSON.stringify(model);
  if (!binary) return [file('band.gltf', text, 'model/gltf+json'), file('band.bin', data), texture];
  const json = Buffer.from(text + ' '.repeat((4 - (text.length % 4)) % 4));
  const total = 12 + 8 + json.length + 8 + data.length;
  const header = Buffer.from(new Uint32Array([0x46546c67, 2, total, json.length, 0x4e4f534a]).buffer);
  return [
    file(
      'ribbon.glb',
      Buffer.concat([header, json, Buffer.from(new Uint32Array([data.length, 0x004e4942]).buffer), data]),
      'model/gltf-binary'
    ),
  ];
}
export const obj = [
  file(
    'prop.obj',
    `mtllib paint.mtl
o Tile
v -1 -1 0
v 1 -1 0
v 1 1 0
v -1 1 0
vt 0 0
vt 1 0
vt 1 1
vt 0 1
usemtl Paint
f 1/1 2/2 3/3 4/4
`
  ),
  file('paint.mtl', 'newmtl Paint\nKd 1 1 1\nmap_Kd tex/colors.png\n'),
  texture,
];
export const fbx = [
  file(
    'triangle.fbx',
    `; FBX 7.4.0 project file
FBXHeaderExtension:  {
\tFBXHeaderVersion: 1003
\tFBXVersion: 7400
}
Objects:  {
\tGeometry: 1, "Geometry::Triangle", "Mesh" {
\t\tVertices: *9 {
\t\t\ta: -1,-1,0,1,-1,0,0,1,0
\t\t}
\t\tPolygonVertexIndex: *3 {
\t\t\ta: 0,1,-3
\t\t}
\t}
\tModel: 2, "Model::Triangle", "Mesh" {
\t\tVersion: 232
\t}
}
Connections:  {
\tC: "OO",1,2
\tC: "OO",2,0
}
`
  ),
];
