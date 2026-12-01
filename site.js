const model = document.querySelector('#campus');
const status = document.querySelector('#model-status');
const progress = document.querySelector('#progress-value');
const topView = document.querySelector('#top-view');
const resetView = document.querySelector('#reset-view');
const narrowScreen = matchMedia('(max-width: 42rem)');

const initialOrbit = model.getAttribute('camera-orbit');
const initialTarget = model.getAttribute('camera-target');
const initialFieldOfView = model.getAttribute('field-of-view');

// The landscape extends beyond the project strip. These are the bounds of
// the project collection in glTF coordinates after Blender's Y-up export.
const focusLimits = { x: [-12, 263], y: [0, 13], z: [-19, 1] };

function showError(message) {
  status.textContent = message;
  status.hidden = false;
}

function setView(orbit, fieldOfView) {
  model.cameraTarget = initialTarget;
  model.cameraOrbit = orbit;
  model.fieldOfView = fieldOfView;
  model.jumpCameraToGoal();
}

function resetCamera() {
  if (narrowScreen.matches) {
    setView('160deg 48deg 410m', '40deg');
  } else {
    setView(initialOrbit, initialFieldOfView);
  }
}

model.addEventListener('progress', ({ detail }) => {
  progress.style.width = Math.round(detail.totalProgress * 100) + '%';
});

model.addEventListener('load', () => {
  resetCamera();
  status.hidden = true;
  topView.disabled = false;
  resetView.disabled = false;
});

model.addEventListener('error', () => {
  showError('Не удалось загрузить модель. Попробуйте обновить страницу.');
});

model.addEventListener('camera-change', ({ detail }) => {
  if (detail.source !== 'user-interaction') return;
  const target = model.getCameraTarget();
  const coordinates = Object.entries(focusLimits).map(([axis, [min, max]]) => {
    const value = target[axis];
    return { value, bounded: Math.max(min, Math.min(max, value)) };
  });

  if (coordinates.some(({ value, bounded }) => Math.abs(value - bounded) > 0.025)) {
    model.cameraTarget = coordinates.map(({ bounded }) => bounded.toFixed(3) + 'm').join(' ');
    model.jumpCameraToGoal();
  }
});

topView.addEventListener('click', () => {
  setView(narrowScreen.matches ? '180deg 5deg 460m' : '180deg 5deg 365m', '38deg');
});
resetView.addEventListener('click', resetCamera);

import('./vendor/model-viewer.min.js').then(() => {
  const viewerClass = customElements.get('model-viewer');
  viewerClass.dracoDecoderLocation = new URL('./vendor/draco/', import.meta.url).href;
  model.src = model.dataset.src;
}).catch(() => {
  showError('Не удалось запустить 3D-просмотр. Попробуйте обновить страницу.');
});
