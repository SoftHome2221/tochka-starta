import { createLighting } from './walk-lighting.js?v=1';
import { createNavigation, checkpointPose, EYE_HEIGHT, MAX_LIFT } from './walk-navigation.js?v=3';

const explorer = document.querySelector('.explorer');
const stage = document.querySelector('#walk-stage');
const canvas = document.querySelector('#walk-canvas');
const status = document.querySelector('#model-status');
const points = document.querySelector('#route-point');
const checkpointList = document.querySelector('#checkpoints');
const startPoint = document.querySelector('[data-checkpoint="start"]');
const enter = document.querySelector('#walk-start');
const touch = document.querySelector('#walk-touch');
const stick = document.querySelector('#walk-stick');
const liftButtons = [...document.querySelectorAll('[data-lift]')];
const heightIndicator = document.querySelector('#walk-height');
const boundary = document.querySelector('#walk-limit');
const expand = document.querySelector('#expand-view');
const lightButtons = [...document.querySelectorAll('[data-lighting]')];
const outsideExplorer = document.querySelectorAll('.skip, .masthead, .intro, .credits');
const mobileControls = matchMedia('(pointer: coarse), (max-width: 48rem)');
const controls = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight']);

const pressed = new Set();
const touchLift = new Map();
const joystick = { x: 0, y: 0, pointer: null };
let pointerLook = null;
let walk;
let navigation;
let lighting;
let checkpoints;
let selectedCheckpoint = 'start';
let needsRender = true;
let lastTime = 0;
let blockedTime = 0;
let displayedLift = -1;
let viewScrollPosition = 0;
let nativeFullscreen = false;
let fullscreenTransition = false;

const MAX_STEP_TIME = 1 / 90;
const CLAMP_PITCH = Math.PI / 3;
const toNumber = (value) => Number(Boolean(value));
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

function showStatus(message) {
  status.textContent = message;
  status.hidden = false;
}

function enableCheckpointControls(map) {
  checkpoints = new Map(map.checkpoints.map((point) => [point.id, point]));
  for (const point of map.checkpoints) {
    if (point.id === 'start') continue;
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'view-button';
    button.dataset.checkpoint = point.id;
    button.setAttribute('aria-pressed', 'false');
    button.textContent = point.name;
    item.append(button);
    checkpointList.append(item);
    const option = new Option(point.name, point.id);
    points.add(option);
  }
  startPoint.disabled = false;
  points.disabled = false;
}

function markCheckpoint(id) {
  selectedCheckpoint = id;
  for (const button of explorer.querySelectorAll('[data-checkpoint]')) {
    button.setAttribute('aria-pressed', String(button.dataset.checkpoint === id));
  }
  points.value = id === 'start' ? '' : id;
}

function clearInput() {
  pressed.clear();
  touchLift.clear();
  for (const button of liftButtons) button.classList.remove('is-held');
  joystick.pointer = null;
  joystick.x = joystick.y = 0;
  stick.style.removeProperty('--stick-x');
  stick.style.removeProperty('--stick-y');
  pointerLook = null;
}

function checkpointForViewport(checkpoint) {
  if (!mobileControls.matches) return checkpoint;
  const [x, z] = checkpoint.position;
  const dx = x - checkpoint.look[0];
  const dz = z - checkpoint.look[1];
  const distance = Math.hypot(dx, dz);
  if (!distance || distance >= 5.1) return checkpoint;

  const extraDistance = Math.min(1.4, 5.1 - distance);
  for (const fraction of [1, 0.75, 0.5, 0.25]) {
    const scale = extraDistance * fraction / distance;
    const position = [x + dx * scale, z + dz * scale];
    if (navigation.canOccupy(...position, 0)) return { ...checkpoint, position };
  }
  return checkpoint;
}

function goToCheckpoint(id, focusCanvas = false) {
  const checkpoint = checkpoints.get(id);
  if (!checkpoint) return;
  clearInput();
  walk = checkpointPose(navigation, checkpointForViewport(checkpoint));
  blockedTime = 0;
  boundary.hidden = true;
  markCheckpoint(id);
  needsRender = true;
  if (focusCanvas && !mobileControls.matches) canvas.focus({ preventScroll: true });
}

function setExpanded(open) {
  if (open) viewScrollPosition = window.scrollY;
  explorer.classList.toggle('is-expanded', open);
  document.body.classList.toggle('show-expanded-view', open);
  for (const element of outsideExplorer) element.inert = open;
  expand.setAttribute('aria-expanded', String(open));
  expand.textContent = open ? 'Свернуть' : 'Развернуть';
  if (!open) window.scrollTo(0, viewScrollPosition);
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement;
}

function restoreViewer() {
  if (explorer.classList.contains('is-expanded')) setExpanded(false);
  expand.focus({ preventScroll: true });
}

function syncFullscreen() {
  if (fullscreenElement() === explorer) {
    nativeFullscreen = true;
  } else if (nativeFullscreen) {
    nativeFullscreen = false;
    restoreViewer();
  }
}

async function closeViewer() {
  if (fullscreenElement() === explorer) {
    const exit = document.exitFullscreen || document.webkitExitFullscreen;
    try {
      await exit.call(document);
    } catch {
      return;
    }
  }
  restoreViewer();
}

expand.addEventListener('click', async () => {
  if (fullscreenTransition) return;
  fullscreenTransition = true;
  try {
    if (explorer.classList.contains('is-expanded')) {
      await closeViewer();
      return;
    }

    setExpanded(true);
    const request = explorer.requestFullscreen || explorer.webkitRequestFullscreen;
    if (request) {
      try {
        await request.call(explorer);
      } catch {
        // The fixed viewport layout also works when native fullscreen is denied.
      }
    }
    if (walk && !mobileControls.matches) canvas.focus({ preventScroll: true });
  } finally {
    fullscreenTransition = false;
  }
});
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('webkitfullscreenchange', syncFullscreen);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && explorer.classList.contains('is-expanded')) {
    void closeViewer();
  }
});

checkpointList.addEventListener('click', (event) => {
  const button = event.target.closest('[data-checkpoint]');
  if (button) goToCheckpoint(button.dataset.checkpoint, true);
});
startPoint.addEventListener('click', () => goToCheckpoint('start', true));

for (const button of lightButtons) {
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && document.activeElement === canvas) event.preventDefault();
  });
  button.addEventListener('click', () => {
    const mode = button.dataset.lighting;
    if (!lighting || stage.dataset.lighting === mode) return;
    lighting.setMode(mode);
    stage.dataset.lighting = mode;
    for (const option of lightButtons) {
      option.setAttribute('aria-pressed', String(option === button));
    }
    needsRender = true;
  });
}
points.addEventListener('change', () => goToCheckpoint(points.value || 'start'));

enter.addEventListener('click', () => canvas.focus({ preventScroll: true }));
canvas.addEventListener('focus', () => { enter.hidden = true; });
canvas.addEventListener('blur', clearInput);
window.addEventListener('blur', clearInput);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) clearInput();
});

window.addEventListener('keydown', (event) => {
  if (!walk || document.activeElement !== canvas || !controls.has(event.code)
      || event.ctrlKey || event.metaKey || event.altKey) return;
  pressed.add(event.code);
  event.preventDefault();
});
window.addEventListener('keyup', (event) => pressed.delete(event.code));

canvas.addEventListener('pointerdown', (event) => {
  if (!walk || pointerLook || event.button !== 0) return;
  canvas.focus({ preventScroll: true });
  pointerLook = { id: event.pointerId, x: event.clientX, y: event.clientY };
  canvas.setPointerCapture(event.pointerId);
});
canvas.addEventListener('pointermove', (event) => {
  if (pointerLook?.id !== event.pointerId) return;
  walk.yaw += (event.clientX - pointerLook.x) * 0.0039;
  walk.pitch = clamp(walk.pitch - (event.clientY - pointerLook.y) * 0.0038, -CLAMP_PITCH, CLAMP_PITCH);
  pointerLook.x = event.clientX;
  pointerLook.y = event.clientY;
  needsRender = true;
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(name, (event) => {
    if (pointerLook?.id === event.pointerId) pointerLook = null;
  });
}

function updateStick(event) {
  const box = stick.getBoundingClientRect();
  const travel = box.width * 0.33;
  const x = (event.clientX - box.left - box.width / 2) / travel;
  const y = (event.clientY - box.top - box.height / 2) / travel;
  const length = Math.hypot(x, y);
  const reach = Math.min(1, length);
  const input = reach < 0.13 ? 0 : (reach - 0.13) / 0.87;
  joystick.x = length ? input * x / length : 0;
  joystick.y = length ? input * y / length : 0;
  stick.style.setProperty('--stick-x', clamp(x / Math.max(1, length), -1, 1) * travel + 'px');
  stick.style.setProperty('--stick-y', clamp(y / Math.max(1, length), -1, 1) * travel + 'px');
}

stick.addEventListener('pointerdown', (event) => {
  if (joystick.pointer !== null) return;
  event.preventDefault();
  joystick.pointer = event.pointerId;
  stick.setPointerCapture(event.pointerId);
  updateStick(event);
});
stick.addEventListener('pointermove', (event) => {
  if (joystick.pointer === event.pointerId) updateStick(event);
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  stick.addEventListener(name, (event) => {
    if (joystick.pointer !== event.pointerId) return;
    joystick.pointer = null;
    joystick.x = joystick.y = 0;
    stick.style.removeProperty('--stick-x');
    stick.style.removeProperty('--stick-y');
  });
}
for (const button of liftButtons) {
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    button.setPointerCapture(event.pointerId);
    touchLift.set(event.pointerId, Number(button.dataset.lift));
    button.classList.add('is-held');
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(name, (event) => {
      touchLift.delete(event.pointerId);
      button.classList.remove('is-held');
    });
  }
}

function updateMovement(dt) {
  const forward = clamp(toNumber(pressed.has('ArrowUp')) - toNumber(pressed.has('ArrowDown')) - joystick.y, -1, 1);
  const turn = clamp(toNumber(pressed.has('ArrowRight')) - toNumber(pressed.has('ArrowLeft')) + joystick.x, -1, 1);
  const heldLift = [...touchLift.values()];
  const up = pressed.has('Space') || heldLift.includes(1);
  const down = pressed.has('ShiftLeft') || pressed.has('ShiftRight') || heldLift.includes(-1);
  const lift = toNumber(up) - toNumber(down);

  if (turn) {
    walk.yaw += turn * 1.72 * dt;
    needsRender = true;
  }

  let blocked = false;
  if (forward) {
    let moved = false;
    const fromX = walk.x;
    const fromZ = walk.z;
    const count = Math.ceil(dt / MAX_STEP_TIME);
    const step = forward * (forward > 0 ? 3.45 : 2.45) * dt / count;
    const dx = Math.sin(walk.yaw) * step;
    const dz = -Math.cos(walk.yaw) * step;
    for (let i = 0; i < count; i++) moved = navigation.move(walk, dx, dz) || moved;
    if (moved) {
      needsRender = true;
      if (selectedCheckpoint) markCheckpoint('');
    }
    const progress = ((walk.x - fromX) * dx + (walk.z - fromZ) * dz) / (step * step * count);
    blocked = progress < 0.2;
  }

  if (lift) {
    const next = walk.lift + lift * 2.5 * dt;
    const moved = navigation.setLift(walk, next);
    if (moved) needsRender = true;
    if (!moved && next > 0 && next < MAX_LIFT) blocked = true;
  }

  blockedTime = blocked ? blockedTime + dt : 0;
  boundary.hidden = blockedTime < 0.24;
  const liftDecimeters = Math.round(walk.lift * 10);
  if (liftDecimeters !== displayedLift) {
    displayedLift = liftDecimeters;
    heightIndicator.textContent = liftDecimeters < 1
      ? 'Уровень дорожки'
      : 'Подъём ' + (liftDecimeters / 10).toLocaleString('ru-RU', { minimumFractionDigits: 1 }) + ' м';
    heightIndicator.dataset.lift = String(liftDecimeters / 10);
  }
}

async function startWalk() {
  showStatus('Загружается 3D-модель…');
  const [engine, mapResponse] = await Promise.all([
    import('./vendor/walk-engine.min.js?v=2'),
    fetch('./assets/walk-map.json?v=1'),
  ]);
  if (!mapResponse.ok) throw new Error('Route map unavailable');
  const map = await mapResponse.json();
  navigation = createNavigation(map);
  for (const point of map.checkpoints) checkpointPose(navigation, point);

  const renderer = new engine.WebGLRenderer({ canvas, antialias: true, logarithmicDepthBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.65));
  renderer.toneMapping = engine.ACESFilmicToneMapping;
  const scene = new engine.Scene();
  lighting = createLighting(engine, scene, renderer);
  const environment = new engine.RoomEnvironment();
  const pmrem = new engine.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(environment, 0.04).texture;
  environment.dispose();
  pmrem.dispose();

  const camera = new engine.PerspectiveCamera(64, 1, 0.10, 1700);
  const decoder = new engine.DRACOLoader();
  decoder.setDecoderPath(new URL('./vendor/draco/', import.meta.url).href);
  decoder.setWorkerLimit(2);
  const loader = new engine.GLTFLoader().setDRACOLoader(decoder);
  try {
    const result = await loader.loadAsync(stage.dataset.model, ({ loaded, total }) => {
      if (total) {
        const percent = Math.min(100, Math.round(100 * loaded / total));
        showStatus('Загружается 3D-модель… ' + percent + '%');
      }
    });
    scene.add(result.scene);
    lighting.registerModel(result.scene);
  } finally {
    decoder.dispose();
  }

  function sizeCamera() {
    const { clientWidth: width, clientHeight: height } = canvas;
    if (!width || !height) return;
    camera.aspect = width / height;
    const mobileView = mobileControls.matches || width < height;
    const mobileHorizontalHalfAngle = 44 * Math.PI / 180;
    const verticalField = 2 * Math.atan(Math.tan(mobileHorizontalHalfAngle) / camera.aspect) * 180 / Math.PI;
    camera.fov = mobileView ? clamp(verticalField, 55, 112) : 61;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    needsRender = true;
  }

  function frame(now) {
    const elapsed = lastTime ? Math.min((now - lastTime) / 1000, 0.175) : 0;
    lastTime = now;
    if (elapsed > 0) updateMovement(elapsed);
    if (needsRender) {
      const height = navigation.groundAt(walk.x, walk.z) + EYE_HEIGHT + walk.lift;
      const cosPitch = Math.cos(walk.pitch);
      camera.position.set(walk.x, height, walk.z);
      camera.lookAt(
        walk.x + Math.sin(walk.yaw) * cosPitch,
        height + Math.sin(walk.pitch),
        walk.z - Math.cos(walk.yaw) * cosPitch,
      );
      lighting.follow(walk.x, walk.z);
      renderer.render(scene, camera);
      needsRender = false;
    }
    requestAnimationFrame(frame);
  }

  enableCheckpointControls(map);
  goToCheckpoint('start');
  canvas.hidden = false;
  touch.hidden = false;
  heightIndicator.hidden = false;
  stage.dataset.lighting = 'day';
  for (const button of lightButtons) button.disabled = false;
  enter.hidden = false;
  stage.querySelector('.poster').hidden = true;
  status.hidden = true;
  new ResizeObserver(sizeCamera).observe(canvas);
  sizeCamera();
  requestAnimationFrame(frame);
}

startWalk().catch((error) => {
  console.error(error);
  showStatus('Не удалось запустить прогулку. Попробуйте обновить страницу.');
});
