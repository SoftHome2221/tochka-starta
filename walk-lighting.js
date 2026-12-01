const DAY = {
  sky: '#c0dbeb', fogNear: 180, fogFar: 850,
  upperLight: '#e4f0ff', lowerLight: '#abb28d', ambient: 1.32,
  keyColor: '#fff0d6', keyPosition: [65, 130, -95], keyIntensity: 2.05,
  reflections: 0.67, exposure: 1.05,
};

const NIGHT = {
  sky: '#0b152d', fogNear: 130, fogFar: 480,
  upperLight: '#90a9e3', lowerLight: '#47506a', ambient: 0.38,
  keyColor: '#acbfff', keyPosition: [30.3, 80.8, -50.5], keyIntensity: 0.31,
  reflections: 0.16, exposure: 1.02,
};

// Positions and cone directions come from the Blender scene in glTF coordinates.
const down = [0, -1, 0];
const trailLanterns = [-5.01,19.8,42.84,65.88,88.92,110.18,135,161.58,188.16,214.74,241.33];
const streetLanterns = [[-59.94,12.87,33.16],[-10.32,12.87,14.87],[39.3,12.87,14.72],[85.37,12.87,14.72],[135,12.87,14.72],[184.62,12.87,14.72],[234.24,12.87,14.72],[283.86,12.87,14.72]];
const crownUplights = [[10.94,-0.33,-4.86],[185.53,-0.33,-11.42],[210.34,-0.33,-11.42]];

const spotSources = [
  ...trailLanterns.map((x) => ({
    position: [x, 6.49, -2.91], direction: down, color: [1, 0.86, 0.7],
    power: 113, range: 37, angle: 1.091, softness: 0.6,
  })),
  ...streetLanterns.map((position) => ({
    position, direction: down, color: [1, 0.8, 0.55],
    power: 215, range: 53, angle: 1.047, softness: 0.6,
  })),
  ...crownUplights.map((position) => ({
    position, direction: [0, 0.94, -0.342], color: [1, 0.85, 0.65],
    power: 14, range: 16, angle: 0.4365, softness: 0.6,
  })),
];

const pointSources = [
  { position: [-7.84,4.36,32.8], color: [1,0.9,0.75], power: 10, range: 18 },
  { position: [7.4,4.01,-14.09], color: [1,0.78,0.55], power: 20, range: 26 },
  { position: [18.03,4.01,-13.21], color: [1,0.78,0.55], power: 20, range: 26 },
  { position: [28.67,4.01,-10.89], color: [1,0.78,0.55], power: 20, range: 26 },
  { position: [51.7,4.72,-10.89], color: [1,0.78,0.55], power: 15, range: 26 },
  { position: [65.88,4.72,-10.89], color: [1,0.78,0.55], power: 15, range: 26 },
  { position: [80.06,4.72,-10.89], color: [1,0.78,0.55], power: 15, range: 26 },
  { position: [235.5,3.12,-14.43], color: [1,0.85,0.65], power: 26, range: 26 },
  { position: [96.92,3.3,-13.01], color: [1,0.8,0.6], power: 14, range: 26 },
  { position: [125.28,3.3,-13.01], color: [1,0.8,0.6], power: 14, range: 26 },
  { position: [153.63,3.3,-13.01], color: [1,0.8,0.6], power: 14, range: 26 },
];

const nightEmission = new Map([
  ['LED-подсветка', 5.2],
  ['LED стенда · тёплый', 4.2],
  ['Светильник', 11],
  ['Экран стенда · сенсорный', 1.05],
]);

function nearestLights(sources, x, z, count) {
  return sources
    .map((source) => ({
      source,
      distance: Math.hypot(source.position[0] - x, source.position[2] - z),
    }))
    .filter(({ source, distance }) => distance < source.range)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}

function lightStrength({ source, distance }) {
  const falloff = Math.max(0, (distance / source.range - 0.71) / 0.29);
  return source.power * (1 - falloff * falloff);
}

export function createLighting(engine, scene, renderer) {
  scene.background = new engine.Color(DAY.sky);
  scene.fog = new engine.Fog(DAY.sky, DAY.fogNear, DAY.fogFar);
  const hemisphere = new engine.HemisphereLight();
  const keyLight = new engine.DirectionalLight();
  const localLights = new engine.Group();
  scene.add(hemisphere, keyLight, localLights);

  const spots = Array.from({ length: 6 }, () => new engine.SpotLight());
  const points = Array.from({ length: 4 }, () => new engine.PointLight());
  for (const light of spots) localLights.add(light, light.target);
  for (const light of points) localLights.add(light);

  const emissives = new Map();
  let night = false;
  let previousLocation;

  function setMode(mode) {
    night = mode === 'night';
    const profile = night ? NIGHT : DAY;
    scene.background.set(profile.sky);
    scene.fog.color.set(profile.sky);
    scene.fog.near = profile.fogNear;
    scene.fog.far = profile.fogFar;
    scene.environmentIntensity = profile.reflections;
    renderer.toneMappingExposure = profile.exposure;
    hemisphere.color.set(profile.upperLight);
    hemisphere.groundColor.set(profile.lowerLight);
    hemisphere.intensity = profile.ambient;
    keyLight.color.set(profile.keyColor);
    keyLight.position.set(...profile.keyPosition);
    keyLight.intensity = profile.keyIntensity;
    localLights.visible = night;
    previousLocation = undefined;
    for (const [material, dayIntensity] of emissives) {
      material.emissiveIntensity = night ? nightEmission.get(material.name) : dayIntensity;
    }
  }

  function registerModel(model) {
    model.traverse((node) => {
      if (!node.isMesh) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (nightEmission.has(material?.name)) emissives.set(material, material.emissiveIntensity);
      }
    });
  }

  function follow(x, z) {
    if (!night || (previousLocation && Math.hypot(previousLocation.x - x, previousLocation.z - z) < 1.2)) return;
    previousLocation = { x, z };
    const nearbySpots = nearestLights(spotSources, x, z, spots.length);
    const nearbyPoints = nearestLights(pointSources, x, z, points.length);

    for (const [pool, nearby] of [[spots, nearbySpots], [points, nearbyPoints]]) {
      for (const [index, light] of pool.entries()) {
        const match = nearby[index];
        light.intensity = match ? lightStrength(match) : 0;
        if (!match) continue;
        const { source } = match;
        light.position.set(...source.position);
        light.color.setRGB(...source.color);
        light.distance = source.range;
        if (light.isSpotLight) {
          light.angle = source.angle;
          light.penumbra = source.softness;
          light.target.position.set(
            source.position[0] + source.direction[0],
            source.position[1] + source.direction[1],
            source.position[2] + source.direction[2],
          );
        }
      }
    }
  }

  setMode('day');
  return { setMode, registerModel, follow };
}
