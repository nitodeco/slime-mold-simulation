struct Dimensions {
  previous: vec2u,
  next: vec2u,
}

@group(0) @binding(0) var<uniform> dimensions: Dimensions;
@group(0) @binding(1) var<storage, read> oldX: array<f32>;
@group(0) @binding(2) var<storage, read> oldY: array<f32>;
@group(0) @binding(3) var<storage, read> oldAngles: array<f32>;
@group(0) @binding(4) var<storage, read> oldSpecies: array<u32>;
@group(0) @binding(5) var<storage, read_write> nextX: array<f32>;
@group(0) @binding(6) var<storage, read_write> nextY: array<f32>;
@group(0) @binding(7) var<storage, read_write> nextAngles: array<f32>;
@group(0) @binding(8) var<storage, read_write> nextSpecies: array<u32>;
@group(0) @binding(9) var<storage, read> oldGrid: array<vec4u>;
@group(0) @binding(10) var<storage, read_write> nextGrid: array<vec4u>;

@compute @workgroup_size(256)
fn agents(@builtin(global_invocation_id) id: vec3u) {
  let count = arrayLength(&nextX);
  if (id.x >= count) { return; }
  let sourceCount = arrayLength(&oldX);
  let index = min(u32((f32(id.x) + 0.5) * f32(sourceCount) / f32(count)), sourceCount - 1u);
  let scale = vec2f(dimensions.next) / vec2f(dimensions.previous);
  nextX[id.x] = oldX[index] * scale.x;
  nextY[id.x] = oldY[index] * scale.y;
  nextAngles[id.x] = oldAngles[index];
  nextSpecies[id.x] = oldSpecies[index];
}

@compute @workgroup_size(16, 16)
fn grid(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= dimensions.next)) { return; }
  let cell = ((id.xy * 2u + 1u) * dimensions.previous) / (dimensions.next * 2u);
  nextGrid[id.y * dimensions.next.x + id.x] = oldGrid[cell.y * dimensions.previous.x + cell.x];
}
