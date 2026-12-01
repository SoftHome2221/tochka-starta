export const EYE_HEIGHT = 1.65;
export const MAX_LIFT = 8.4;

const NO_GROUND = -32768;
const BODY_RADIUS = 0.235;
const CORNER_RADIUS = BODY_RADIUS * Math.SQRT1_2;
const FOOTPRINT = [
  [0, 0],
  [BODY_RADIUS, 0], [-BODY_RADIUS, 0], [0, BODY_RADIUS], [0, -BODY_RADIUS],
  [CORNER_RADIUS, CORNER_RADIUS], [-CORNER_RADIUS, CORNER_RADIUS],
  [CORNER_RADIUS, -CORNER_RADIUS], [-CORNER_RADIUS, -CORNER_RADIUS],
];

export function createNavigation(map) {
  const [width, depth] = map.size;
  const [minX, minZ] = map.origin;
  const heights = new Int16Array(width * depth);
  const obstacles = new Uint32Array(heights.length);
  const bytes = Uint8Array.from(atob(map.cells), (byte) => byte.charCodeAt(0));
  const runs = new DataView(bytes.buffer);
  let index = 0;

  for (let offset = 0; offset < runs.byteLength; offset += 8) {
    const end = index + runs.getUint16(offset + 6, true);
    if (end > heights.length || end <= index) throw new Error('Invalid route map');
    heights.fill(runs.getInt16(offset, true), index, end);
    obstacles.fill(runs.getUint32(offset + 2, true), index, end);
    index = end;
  }
  if (index !== heights.length) throw new Error('Incomplete route map');

  function cellIndex(x, z) {
    const col = Math.floor((x - minX) / map.cell);
    const row = Math.floor((z - minZ) / map.cell);
    return col < 0 || col >= width || row < 0 || row >= depth ? -1 : row * width + col;
  }

  function groundAt(x, z) {
    const cell = cellIndex(x, z);
    return cell < 0 || heights[cell] === NO_GROUND ? null : heights[cell] / 100;
  }

  function canOccupy(x, z, lift) {
    const ground = groundAt(x, z);
    if (ground === null) return false;

    const feet = ground + lift + 0.22;
    const head = ground + lift + EYE_HEIGHT + 0.12;
    const first = Math.max(0, Math.floor((feet - map.bottom) / map.band));
    const last = Math.min(map.levels - 1, Math.floor((head - map.bottom) / map.band));
    const body = first > last ? 0 : (1 << (last + 1)) - (1 << first);

    return FOOTPRINT.every(([dx, dz]) => {
      const cell = cellIndex(x + dx, z + dz);
      return cell >= 0 && heights[cell] !== NO_GROUND
        && Math.abs(heights[cell] / 100 - ground) <= 0.34
        && (obstacles[cell] & body) === 0;
    });
  }

  function move(state, dx, dz) {
    const { x, z, lift } = state;
    if (canOccupy(x + dx, z + dz, lift)) {
      state.x += dx;
      state.z += dz;
    } else if (dx && canOccupy(x + dx, z, lift)) {
      state.x += dx;
    } else if (dz && canOccupy(x, z + dz, lift)) {
      state.z += dz;
    }
    return state.x !== x || state.z !== z;
  }

  function setLift(state, lift) {
    const height = Math.max(0, Math.min(MAX_LIFT, lift));
    if (height === state.lift || !canOccupy(state.x, state.z, height)) return false;
    state.lift = height;
    return true;
  }

  return { groundAt, canOccupy, move, setLift };
}

export function checkpointPose(navigation, checkpoint) {
  const [x, z] = checkpoint.position;
  if (!navigation.canOccupy(x, z, 0)) throw new Error('Checkpoint is outside the route');
  const [lookX, lookZ, lookY] = checkpoint.look;
  const dx = lookX - x;
  const dz = lookZ - z;
  const height = navigation.groundAt(x, z) + EYE_HEIGHT;
  return {
    x, z, lift: 0,
    yaw: Math.atan2(dx, -dz),
    pitch: Math.atan2(lookY - height, Math.hypot(dx, dz)),
  };
}
