const model = document.querySelector('#campus');
const explorer = document.querySelector('.explorer');
const status = document.querySelector('#model-status');
const progress = document.querySelector('#progress-value');
const expand = document.querySelector('#expand-view');
const points = document.querySelector('#route-point');
const viewButtons = [...document.querySelectorAll('[data-view]')];
const zoomButtons = [...document.querySelectorAll('[data-zoom]')];
const outsideExplorer = document.querySelectorAll('.skip, .masthead, .intro, .credits');
const narrowScreen = matchMedia('(max-width: 48rem)');

const initialView = {
  target: model.getAttribute('camera-target'),
  orbit: model.getAttribute('camera-orbit'),
  fov: model.getAttribute('field-of-view'),
};

const views = {
  overview: initialView,
  top: { target: initialView.target, orbit: '180deg 5deg 365m', fov: '38deg' },
  stand: { target: '22.5m 1.6m -3.5m', orbit: '116deg 67deg 20m', fov: '28deg' },
  swings: { target: '65m 1.5m -13m', orbit: '152deg 53deg 77m', fov: '33deg' },
  canopies: { target: '131m 2m -12.5m', orbit: '180deg 28deg 112m', fov: '36deg' },
  quiet: { target: '198m 2m -12m', orbit: '165deg 53deg 62m', fov: '34deg' },
  bikes: { target: '236m 1.5m -13m', orbit: '165deg 54deg 49m', fov: '34deg' },
};

const narrowViews = {
  overview: { orbit: '160deg 48deg 410m', fov: '40deg' },
  top: { orbit: '180deg 5deg 460m', fov: '38deg' },
};

const routePoints = new Set([...points.options].map((option) => option.value).filter(Boolean));

// The project collection bounds in glTF coordinates after Blender's Y-up export.
const focusLimits = { x: [-12, 263], y: [0, 13], z: [-19, 1] };
let activeView = 'overview';
let viewerScrollPosition = 0;

function showStatus(message) {
  status.textContent = message;
  status.hidden = false;
}

function markView(id) {
  activeView = id;
  for (const button of viewButtons) {
    button.setAttribute('aria-pressed', String(button.dataset.view === id));
  }
  points.value = routePoints.has(id) ? id : '';
}

function chooseView(id) {
  const preset = views[id];
  const view = narrowScreen.matches ? { ...preset, ...narrowViews[id] } : preset;
  model.cameraTarget = view.target;
  model.cameraOrbit = view.orbit;
  model.fieldOfView = view.fov;
  model.jumpCameraToGoal();
  markView(id);
}

function setExpanded(open) {
  if (open) viewerScrollPosition = window.scrollY;
  explorer.classList.toggle('is-expanded', open);
  document.body.classList.toggle('show-expanded-view', open);
  for (const element of outsideExplorer) element.inert = open;
  expand.setAttribute('aria-expanded', String(open));
  expand.textContent = open ? 'Свернуть' : 'Развернуть';
  if (!open) window.scrollTo(0, viewerScrollPosition);
}

model.addEventListener('progress', ({ detail }) => {
  progress.style.width = Math.round(detail.totalProgress * 100) + '%';
});

model.addEventListener('load', () => {
  chooseView('overview');
  status.hidden = true;
  for (const control of [...viewButtons, ...zoomButtons, points]) control.disabled = false;
});

model.addEventListener('error', () => {
  showStatus('Не удалось загрузить модель. Попробуйте обновить страницу.');
});

model.addEventListener('camera-change', ({ detail }) => {
  if (detail.source !== 'user-interaction') return;
  if (activeView) markView('');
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

for (const button of viewButtons) {
  button.addEventListener('click', () => chooseView(button.dataset.view));
}
for (const button of zoomButtons) {
  button.addEventListener('click', () => model.zoom(Number(button.dataset.zoom)));
}
points.addEventListener('change', () => chooseView(points.value || 'overview'));
narrowScreen.addEventListener('change', () => {
  if (model.loaded && activeView) chooseView(activeView);
});

expand.addEventListener('click', () => setExpanded(!explorer.classList.contains('is-expanded')));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && explorer.classList.contains('is-expanded')) {
    setExpanded(false);
    expand.focus();
  }
});

showStatus('Загружается 3D-модель…');
import('./vendor/model-viewer.min.js').then(() => {
  const viewerClass = customElements.get('model-viewer');
  viewerClass.dracoDecoderLocation = new URL('./vendor/draco/', import.meta.url).href;
  model.src = model.dataset.src;
}).catch(() => {
  showStatus('Не удалось запустить 3D-просмотр. Попробуйте обновить страницу.');
});
