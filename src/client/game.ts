import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  CAMPAIGN_DAYS,
  DAILY_KILL_QUOTA,
  OXYGEN_SECONDS,
  type CampaignFailure,
  type CampaignSnapshot,
  type CampaignSuccess,
} from '../shared/campaign';

type WallHole = {
  holeW: number;
  holeH: number;
  holeX: number;
  holeY: number;
};

type Shack = {
  group: THREE.Group;
  radius: number;
  x: number;
  z: number;
  width: number;
  depth: number;
  height: number;
  rotationY: number;
  detailVisible: boolean;
  baseColor: number;
};

type ShackConfig = {
  targetShacks: number;
  gridSize: number;
  spacing: number;
  campRadius: number;
};

type CreatedShack = {
  group: THREE.Group;
  boundingRadius: number;
  width: number;
  depth: number;
  height: number;
  baseColor: number;
};

type Zombie = {
  root: THREE.Group;
  mixer: THREE.AnimationMixer;
  alive: boolean;
  alerted: boolean;
  searchAction: THREE.AnimationAction | undefined;
  walkAction: THREE.AnimationAction | undefined;
  runAction: THREE.AnimationAction | undefined;
  currentAction: THREE.AnimationAction | undefined;
  wanderTarget: THREE.Vector3;
  wanderTime: number;
};

// --- Setup Scene, Camera, Renderer ---
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a1a);
scene.fog = new THREE.Fog(0x1a1a1a, 40, 140);

const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.1, 1000);
camera.position.set(30, 22, 40);
camera.lookAt(0, 3, 0);

const renderer = new THREE.WebGLRenderer({
  antialias: window.devicePixelRatio <= 1.5,
});
const MAX_RENDER_PIXEL_RATIO = Math.min(window.devicePixelRatio, 1.5);
const MIN_RENDER_PIXEL_RATIO = Math.min(0.8, MAX_RENDER_PIXEL_RATIO);
let renderPixelRatio = MAX_RENDER_PIXEL_RATIO;
renderer.setPixelRatio(renderPixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.domElement.style.position = 'fixed';
renderer.domElement.style.inset = '0';
renderer.domElement.style.zIndex = '0';
document.body.appendChild(renderer.domElement);

const PLAYER_HEIGHT = 1.55;
const PLAYER_COLLIDER_SIZE = new THREE.Vector3(0.5, PLAYER_HEIGHT, 0.5);
const WALK_SPEED = 3.2;
const RUN_SPEED = 5.2;
const CAMERA_DISTANCE = 0.9;
const BARRICADE_CLEARANCE = 10;
const GRASS_FIELD_RADIUS = 78;
const GRASS_INSTANCE_COUNT = 1200;
const ZOMBIE_COUNT = 24;
const ZOMBIE_SIGHT_RANGE = 7;
const ZOMBIE_ATTACK_RANGE = 1.5;
const ZOMBIE_ATTACK_COOLDOWN = 8;
const GATE_OPEN_HEIGHT = 3.2;
const CAMP_CONFIG: ShackConfig = {
  targetShacks: 40,
  gridSize: 14,
  spacing: 9,
  campRadius: 30,
};
const BARRICADE_COLORS: THREE.ColorRepresentation[] = [
  0x8b4513,
  0x556b2f,
  0x2f4f4f,
  0x8b0000,
  0x6b5b3e,
];
const CAMERA_PITCH_MIN = 0.12;
const CAMERA_PITCH_MAX = 0.7;
const corrugatedTextureLoader = new THREE.TextureLoader();
const corrugatedColorMap = corrugatedTextureLoader.load(
  '/textures/corrugated/rusty_painted_metal_diff_4k (1).png'
);
const corrugatedNormalMap = corrugatedTextureLoader.load(
  '/textures/corrugated/rusty_painted_metal_nor_gl_4k (1).png'
);
const corrugatedArmMap = corrugatedTextureLoader.load(
  '/textures/corrugated/rusty_painted_metal_arm_4k (1).png'
);
for (const texture of [corrugatedColorMap, corrugatedNormalMap, corrugatedArmMap]) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(4, 3);
}
corrugatedColorMap.colorSpace = THREE.SRGBColorSpace;
const concreteTextureLoader = new THREE.TextureLoader();
const concreteColorMap = concreteTextureLoader.load(
  '/textures/concrete/concrete_floor_damaged_01_diff_1k (1).png'
);
const concreteNormalMap = concreteTextureLoader.load(
  '/textures/concrete/concrete_floor_damaged_01_nor_gl_1k (1).png'
);
const concreteArmMap = concreteTextureLoader.load(
  '/textures/concrete/concrete_floor_damaged_01_arm_1k (1).png'
);
for (const texture of [concreteColorMap, concreteNormalMap, concreteArmMap]) {
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(40, 40);
}
concreteColorMap.colorSpace = THREE.SRGBColorSpace;
const ASSET_PATHS = {
  soldier: '/models/soldier1.glb',
  zombie: '/models/rake.glb',
  rifle: '/models/rifle.glb',
  grass: '/models/grass.glb',
  container: '/models/container.glb',
};

const dracoLoader = new DRACOLoader();
dracoLoader.setDecoderPath('/draco/');
const ktx2Loader = new KTX2Loader();
ktx2Loader.setTranscoderPath('/basis/');
ktx2Loader.detectSupport(renderer);
const loader = new GLTFLoader();
loader.setDRACOLoader(dracoLoader);
loader.setKTX2Loader(ktx2Loader);
const playerRoot = new THREE.Group();
playerRoot.name = 'player';
playerRoot.position.set(0, 0, 26);
playerRoot.rotation.y = Math.PI;
scene.add(playerRoot);

let playerMixer: THREE.AnimationMixer | undefined;
let rifleMixer: THREE.AnimationMixer | undefined;
let rifleFireAction: THREE.AnimationAction | undefined;
let playerFireAction: THREE.AnimationAction | undefined;
let idleAction: THREE.AnimationAction | undefined;
let walkAction: THREE.AnimationAction | undefined;
let runAction: THREE.AnimationAction | undefined;
let currentMovementAction: THREE.AnimationAction | undefined;
let cameraPitch = 0.28;
const campCollisionBounds: THREE.Box3[] = [];
const barricadeCollisionBounds: THREE.Box3[] = [];
let containerBarricade: THREE.Group | undefined;
let containerTemplate: THREE.Group | undefined;
let gateLeaves: THREE.Group[] = [];
const gateCollisionBounds: THREE.Box3[] = [];
let gateTargetY = 0;
let zombies: Zombie[] = [];
let zombieAnimations: THREE.AnimationClip[] = [];
let campaign: CampaignSnapshot | undefined;
let oxygenDisplaySeconds = OXYGEN_SECONDS;
let oxygenUpdatedAt = Date.now();
let shotInFlight = false;
let gameReady = false;
let lastHeartbeatAt = 0;
let nextZombieAttackAt = 0;
let grassTemplate: THREE.Mesh | undefined;
const grassSourceMatrix = new THREE.Matrix4();
let grassInstances: THREE.InstancedMesh | undefined;
const pressedKeys = new Set<string>();
let pointerId: number | undefined;
let pointerStartX = 0;
let pointerStartY = 0;
let pointerLastX = 0;
let pointerLastY = 0;
let pointerMoved = false;

// --- Lighting ---
scene.add(new THREE.AmbientLight(0x505065));
scene.add(new THREE.HemisphereLight(0xb8c9dc, 0x40352b, 0.8));

const sunLight = new THREE.DirectionalLight(0xffeedd, 1.2);
sunLight.position.set(25, 35, 15);
sunLight.castShadow = true;
sunLight.receiveShadow = true;
sunLight.shadow.mapSize.width = 512;
sunLight.shadow.mapSize.height = 512;
const d = 60;
sunLight.shadow.camera.left = -d;
sunLight.shadow.camera.right = d;
sunLight.shadow.camera.top = d;
sunLight.shadow.camera.bottom = -d;
sunLight.shadow.camera.near = 1;
sunLight.shadow.camera.far = 100;
sunLight.shadow.bias = -0.0005;
scene.add(sunLight);

const fillLight = new THREE.DirectionalLight(0xccddff, 0.5);
fillLight.position.set(-25, 15, -25);
scene.add(fillLight);

const accentLight = new THREE.PointLight(0xffaa55, 0.4, 60);
accentLight.position.set(8, 10, 8);
scene.add(accentLight);

// --- Ground ---
const ground = new THREE.Mesh(
  new THREE.CircleGeometry(80, 48),
  new THREE.MeshStandardMaterial({
    color: 0xffffff,
    map: concreteColorMap,
    normalMap: concreteNormalMap,
    roughnessMap: concreteArmMap,
    metalnessMap: concreteArmMap,
    roughness: 0.9,
    metalness: 0.1,
  })
);
ground.rotation.x = -Math.PI / 2;
ground.position.y = -0.01;
ground.receiveShadow = true;
scene.add(ground);

// --- MATERIAL HELPERS (plain, flat, no textures) ---
// Walls: single flat color, DoubleSide so plane is visible from both sides
function createWallMaterial(baseColor: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const color = new THREE.Color(baseColor).lerp(new THREE.Color(0xffffff), 0.8);
  return new THREE.MeshStandardMaterial({
    color: color,
    map: corrugatedColorMap,
    normalMap: corrugatedNormalMap,
    roughnessMap: corrugatedArmMap,
    metalnessMap: corrugatedArmMap,
    roughness: 0.8,
    metalness: 0.2,
    side: THREE.DoubleSide,
    flatShading: false,
    polygonOffset: true,            // helps avoid z-fighting between coplanar pieces
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });
}

function createCurtainMaterial(baseColor: THREE.ColorRepresentation): THREE.MeshStandardMaterial {
  const color = new THREE.Color(baseColor);
  color.multiplyScalar(0.7 + Math.random() * 0.3);
  return new THREE.MeshStandardMaterial({
    color: color,
    roughness: 0.95,
    metalness: 0.0,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.85
  });
}

const curtainColors = [
  0xa0502e, 0x8a6a4a, 0x7a4a4a, 0x6a6a7a, 0x9a8a5a, 0x5a6a7a,
  0xb07050, 0x8a7a5a, 0x6a5a4a, 0xa08060
];

// --- Build wall as a single PLANE (or a few planes around a hole). No edges, no thickness. ---
function buildThinWall(
  width: number,
  height: number,
  material: THREE.Material,
  holeConfig: WallHole | null
): THREE.Group {
  const wallGroup = new THREE.Group();

  function addPlane(x: number, y: number, w: number, h: number): void {
    if (w <= 0.005 || h <= 0.005) return;
    const geo = new THREE.PlaneGeometry(w, h);
    const plane = new THREE.Mesh(geo, material);
    plane.castShadow = true;
    plane.receiveShadow = true;
    plane.userData.blocksPlayer = true;
    plane.position.set(x, y + h / 2, 0);
    wallGroup.add(plane);
  }

  if (!holeConfig) {
    addPlane(0, 0, width, height);
    return wallGroup;
  }

  const { holeW, holeH, holeX, holeY } = holeConfig;
  const halfW = width / 2;
  const holeLeft = holeX - holeW / 2;
  const holeRight = holeX + holeW / 2;
  const holeBottom = holeY;
  const holeTop = holeY + holeH;

  const leftWidth = holeLeft - (-halfW);
  if (leftWidth > 0.005) addPlane(-halfW + leftWidth / 2, 0, leftWidth, height);

  const rightWidth = halfW - holeRight;
  if (rightWidth > 0.005) addPlane(holeRight + rightWidth / 2, 0, rightWidth, height);

  if (holeBottom > 0.005) addPlane(holeX, 0, holeW, holeBottom);

  const aboveHeight = height - holeTop;
  if (aboveHeight > 0.005) addPlane(holeX, holeTop, holeW, aboveHeight);

  return wallGroup;
}

// --- Curtain (hanging cloth) ---
function createCurtain(openingW: number, openingH: number): THREE.Group {
  const curtainGroup = new THREE.Group();
  const color = curtainColors[Math.floor(Math.random() * curtainColors.length)];
  if (color === undefined) throw new Error('No curtain colors are configured.');
  const mat = createCurtainMaterial(color);

  const strips = 6;
  const stripW = openingW / strips;
  const gap = 0.01;

  const hangFrom = openingH * 0.02;
  const hangTo = openingH * 0.85;
  const curtainHeight = openingH - hangFrom - (openingH - hangTo);
  const curtainTop = openingH - hangFrom;

  for (let i = 0; i < strips; i++) {
    const stripLen = curtainHeight * (0.9 + Math.random() * 0.15);
    const stripGeo = new THREE.PlaneGeometry(stripW - gap, stripLen);
    const strip = new THREE.Mesh(stripGeo, mat);
    strip.castShadow = true;
    strip.receiveShadow = true;

    const xPos = -openingW / 2 + stripW / 2 + i * stripW;
    const zOffset = Math.sin(i * 1.3) * 0.015 + (Math.random() - 0.5) * 0.01;
    strip.position.set(xPos, curtainTop - stripLen / 2, zOffset);
    strip.rotation.y = (Math.random() - 0.5) * 0.15;
    strip.rotation.z = (Math.random() - 0.5) * 0.05;
    curtainGroup.add(strip);
  }

  const rodGeo = new THREE.CylinderGeometry(0.012, 0.012, openingW + 0.05, 6);
  const rodMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3a, roughness: 0.7, metalness: 0.6 });
  const rod = new THREE.Mesh(rodGeo, rodMat);
  rod.rotation.z = Math.PI / 2;
  rod.position.set(0, curtainTop + 0.02, 0);
  rod.castShadow = true;
  curtainGroup.add(rod);

  return curtainGroup;
}

// --- Create a single shack: pure plane walls, pure plane roof ---
function createShack(
  posX: number,
  posZ: number,
  rotY: number,
  sizeScale: number,
  width: number,
  depth: number
): CreatedShack {
  const group = new THREE.Group();

  const height = (2.8 + Math.random() * 0.5) * sizeScale;

  const metalColors = [0x8a7f70, 0x9e8e7a, 0x7a6e5e, 0xb0a090, 0x6e6a60, 0xa58b6b];
  const baseColor = metalColors[Math.floor(Math.random() * metalColors.length)];
  if (baseColor === undefined) throw new Error('No shack colors are configured.');
  const wallMaterial = createWallMaterial(baseColor);

  // Roof material: flat plane color, DoubleSide
  const roofColor = new THREE.Color(baseColor)
    .lerp(new THREE.Color(0xffffff), 0.8)
    .multiplyScalar(0.95 + Math.random() * 0.1);
  const roofMaterial = new THREE.MeshStandardMaterial({
    color: roofColor,
    map: corrugatedColorMap,
    normalMap: corrugatedNormalMap,
    roughnessMap: corrugatedArmMap,
    metalnessMap: corrugatedArmMap,
    roughness: 0.85,
    metalness: 0.15,
    side: THREE.DoubleSide,
    flatShading: false,
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1
  });

  // ---- FRONT WALL (positive Z) with door hole ----
  const doorW = Math.min(width * 0.75, Math.max(0.9, 0.65 * sizeScale));
  const doorH = Math.min(height, PLAYER_HEIGHT + 0.25);
  const doorX = (Math.random() - 0.5) * (width * 0.25);

  const frontHole = { holeW: doorW, holeH: doorH, holeX: doorX, holeY: 0 };
  const frontWall = buildThinWall(width, height, wallMaterial, frontHole);
  frontWall.position.set(0, 0, depth / 2);
  group.add(frontWall);

  if (Math.random() > 0.45) {
    const doorCurtain = createCurtain(doorW * 0.95, doorH * 0.98);
    doorCurtain.position.set(doorX, 0, depth / 2 - 0.03);
    group.add(doorCurtain);
  }

  // ---- BACK WALL (negative Z) - solid ----
  const backWall = buildThinWall(width, height, wallMaterial, null);
  backWall.position.set(0, 0, -depth / 2);
  group.add(backWall);

  const roomCount = Math.random() < 0.35 ? 1 : Math.random() < 0.6 ? 2 : 3;
  for (let room = 1; room < roomCount; room++) {
    const partitionZ = -depth / 2 + (depth * room) / roomCount;
    const openingW = Math.min(width * 0.45, 1.3 * sizeScale);
    const openingH = Math.min(height, PLAYER_HEIGHT + 0.25);
    const partition = buildThinWall(width, height, wallMaterial, {
      holeW: openingW,
      holeH: openingH,
      holeX: 0,
      holeY: 0,
    });
    partition.position.z = partitionZ;
    group.add(partition);

    const curtain = createCurtain(openingW * 0.95, openingH * 0.98);
    curtain.position.set(0, 0, partitionZ - 0.03);
    group.add(curtain);
  }

  // ---- LEFT WALL (negative X) - optional window hole ----
  const leftHasWindow = Math.random() > 0.45;
  const leftWindowW = 0.42 * sizeScale;
  const leftWindowH = 0.38 * sizeScale;
  const leftWindowX = (Math.random() - 0.5) * (depth * 0.3);
  const leftWindowY = height * 0.45;
  const leftHole = leftHasWindow ? {
    holeW: leftWindowW, holeH: leftWindowH,
    holeX: leftWindowX, holeY: leftWindowY
  } : null;
  const leftWall = buildThinWall(depth, height, wallMaterial, leftHole);
  leftWall.position.set(-width / 2, 0, 0);
  leftWall.rotation.y = -Math.PI / 2;
  group.add(leftWall);

  if (leftHasWindow && Math.random() > 0.4) {
    const leftCurtain = createCurtain(leftWindowW * 0.95, leftWindowH * 0.95);
    leftCurtain.position.set(-width / 2 + 0.03, leftWindowY, leftWindowX);
    leftCurtain.rotation.y = -Math.PI / 2;
    group.add(leftCurtain);
  }

  // ---- RIGHT WALL (positive X) - optional window hole ----
  const rightHasWindow = Math.random() > 0.45;
  const rightWindowW = 0.42 * sizeScale;
  const rightWindowH = 0.38 * sizeScale;
  const rightWindowX = (Math.random() - 0.5) * (depth * 0.3);
  const rightWindowY = height * 0.45;
  const rightHole = rightHasWindow ? {
    holeW: rightWindowW, holeH: rightWindowH,
    holeX: rightWindowX, holeY: rightWindowY
  } : null;
  const rightWall = buildThinWall(depth, height, wallMaterial, rightHole);
  rightWall.position.set(width / 2, 0, 0);
  rightWall.rotation.y = Math.PI / 2;
  group.add(rightWall);

  if (rightHasWindow && Math.random() > 0.4) {
    const rightCurtain = createCurtain(rightWindowW * 0.95, rightWindowH * 0.95);
    rightCurtain.position.set(width / 2 - 0.03, rightWindowY, rightWindowX);
    rightCurtain.rotation.y = Math.PI / 2;
    group.add(rightCurtain);
  }

  // ---- Dark floor (plane) ----
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.04, depth - 0.04),
    new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 1.0, side: THREE.DoubleSide })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.01;
  floor.receiveShadow = true;
  group.add(floor);

  // ---- Roof: single flat PLANE, no bevels, no edges ----
  const roofOverhang = 0.2;
  const roofPlaneGeo = new THREE.PlaneGeometry(width + roofOverhang * 2, depth + roofOverhang * 2);
  const roofPlane = new THREE.Mesh(roofPlaneGeo, roofMaterial);
  roofPlane.rotation.x = -Math.PI / 2;
  roofPlane.position.y = height;
  // tiny random tilt to make it less perfectly flat
  roofPlane.rotation.z = (Math.random() - 0.5) * 0.02;
  roofPlane.rotation.x += (Math.random() - 0.5) * 0.02;
  roofPlane.castShadow = true;
  roofPlane.receiveShadow = true;
  group.add(roofPlane);

  // Optional chimney
  if (Math.random() > 0.75) {
    const chimney = new THREE.Mesh(
      new THREE.CylinderGeometry(0.07 * sizeScale, 0.09 * sizeScale, 0.28 * sizeScale, 6),
      new THREE.MeshStandardMaterial({ color: 0x4a4a4a, roughness: 0.9, metalness: 0.6 })
    );
    chimney.castShadow = true;
    chimney.position.set(
      (Math.random() - 0.5) * width * 0.6,
      height + 0.14 * sizeScale,
      (Math.random() - 0.5) * depth * 0.6
    );
    group.add(chimney);
  }

  group.position.set(posX, 0, posZ);
  group.rotation.y = rotY;

  const boundingRadius = Math.sqrt((width/2)**2 + (depth/2)**2) * 1.05;
  return { group, boundingRadius, width, depth, height, baseColor };
}

// --- State ---
let shacks: Shack[] = [];
let debrisObjects: THREE.Mesh[] = [];
let poleObjects: THREE.Mesh[] = [];
let shackLodBody: THREE.InstancedMesh | undefined;
let shackLodRoof: THREE.InstancedMesh | undefined;

const MIN_DISTANCE_MULTIPLIER = 1.10;
const SHACK_DETAIL_DISTANCE = window.matchMedia('(pointer: coarse)').matches ? 24 : 30;
const SHACK_DETAIL_EXIT_DISTANCE = SHACK_DETAIL_DISTANCE + 5;
const shackLodGeometry = new THREE.BoxGeometry(1, 1, 1);
const shackLodMaterial = new THREE.MeshStandardMaterial({
  color: 0xffffff,
  map: corrugatedColorMap,
  normalMap: corrugatedNormalMap,
  roughnessMap: corrugatedArmMap,
  metalnessMap: corrugatedArmMap,
  roughness: 0.8,
  metalness: 0.2,
});
const shackLodPosition = new THREE.Vector3();
const shackLodRotation = new THREE.Quaternion();
const shackLodScale = new THREE.Vector3();
const shackLodMatrix = new THREE.Matrix4();
const shackLodUp = new THREE.Vector3(0, 1, 0);

function setShackLodMatrix(
  mesh: THREE.InstancedMesh,
  index: number,
  shack: Shack,
  isRoof: boolean,
  visible: boolean
): void {
  const width = visible ? (isRoof ? shack.width + 0.4 : shack.width) : 0;
  const height = visible ? (isRoof ? 0.05 : shack.height) : 0;
  const depth = visible ? (isRoof ? shack.depth + 0.4 : shack.depth) : 0;
  shackLodPosition.set(
    shack.x,
    isRoof ? shack.height + 0.03 : shack.height / 2,
    shack.z
  );
  shackLodRotation.setFromAxisAngle(shackLodUp, shack.rotationY);
  shackLodScale.set(width, height, depth);
  shackLodMatrix.compose(shackLodPosition, shackLodRotation, shackLodScale);
  mesh.setMatrixAt(index, shackLodMatrix);
}

function createShackLod(): void {
  if (shacks.length === 0) return;

  shackLodBody = new THREE.InstancedMesh(
    shackLodGeometry,
    shackLodMaterial,
    shacks.length
  );
  shackLodRoof = new THREE.InstancedMesh(
    shackLodGeometry,
    shackLodMaterial,
    shacks.length
  );
  shackLodBody.name = 'shack-lod-bodies';
  shackLodRoof.name = 'shack-lod-roofs';
  shackLodBody.castShadow = false;
  shackLodRoof.castShadow = false;
  shackLodBody.receiveShadow = false;
  shackLodRoof.receiveShadow = false;

  shacks.forEach((shack, index) => {
    setShackLodMatrix(shackLodBody!, index, shack, false, true);
    setShackLodMatrix(shackLodRoof!, index, shack, true, true);
    const color = new THREE.Color(shack.baseColor).lerp(
      new THREE.Color(0xffffff),
      0.8
    );
    shackLodBody!.setColorAt(index, color);
    shackLodRoof!.setColorAt(index, color);
  });
  shackLodBody.computeBoundingSphere();
  shackLodRoof.computeBoundingSphere();

  shacks.forEach((shack, index) => {
    const isNear =
      camera.position.distanceToSquared(
        shackLodPosition.set(shack.x, shack.height / 2, shack.z)
      ) <= SHACK_DETAIL_DISTANCE * SHACK_DETAIL_DISTANCE;
    shack.detailVisible = isNear;
    shack.group.visible = isNear;
    if (isNear) {
      setShackLodMatrix(shackLodBody!, index, shack, false, false);
      setShackLodMatrix(shackLodRoof!, index, shack, true, false);
    }
  });
  shackLodBody.instanceMatrix.needsUpdate = true;
  shackLodRoof.instanceMatrix.needsUpdate = true;
  scene.add(shackLodBody, shackLodRoof);
}

function updateShackLod(): void {
  if (!shackLodBody || !shackLodRoof) return;
  let changed = false;
  shacks.forEach((shack, index) => {
    const detailDistance = shack.detailVisible
      ? SHACK_DETAIL_EXIT_DISTANCE
      : SHACK_DETAIL_DISTANCE;
    const isNear =
      camera.position.distanceToSquared(
        shackLodPosition.set(shack.x, shack.height / 2, shack.z)
      ) <= detailDistance * detailDistance;
    if (isNear === shack.detailVisible) return;

    shack.detailVisible = isNear;
    shack.group.visible = isNear;
    setShackLodMatrix(shackLodBody!, index, shack, false, !isNear);
    setShackLodMatrix(shackLodRoof!, index, shack, true, !isNear);
    changed = true;
  });
  if (changed) {
    shackLodBody.instanceMatrix.needsUpdate = true;
    shackLodRoof.instanceMatrix.needsUpdate = true;
  }
}

function regenerateGrass(): void {
  if (!grassTemplate) return;
  if (grassInstances) scene.remove(grassInstances);

  grassInstances = new THREE.InstancedMesh(
    grassTemplate.geometry,
    grassTemplate.material,
    GRASS_INSTANCE_COUNT
  );
  grassInstances.name = 'camp-grass';
  grassInstances.castShadow = false;
  grassInstances.receiveShadow = false;

  const position = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  const instanceMatrix = new THREE.Matrix4();
  const placementMatrix = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);

  for (let index = 0; index < GRASS_INSTANCE_COUNT; index++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.sqrt(Math.random()) * GRASS_FIELD_RADIUS;
    position.set(Math.cos(angle) * radius, 0, Math.sin(angle) * radius);
    rotation.setFromAxisAngle(up, Math.random() * Math.PI * 2);
    const size = 0.002 * (0.65 + Math.random() * 1.1);
    scale.setScalar(size);
    placementMatrix.compose(position, rotation, scale);
    instanceMatrix.multiplyMatrices(placementMatrix, grassSourceMatrix);
    grassInstances.setMatrixAt(index, instanceMatrix);
  }

  grassInstances.instanceMatrix.needsUpdate = true;
  grassInstances.computeBoundingSphere();
  scene.add(grassInstances);
}

function isValidPosition(x: number, z: number, radius: number, campRadius: number): boolean {
  const distFromCenter = Math.sqrt(x*x + z*z);
  if (distFromCenter > campRadius) return false;
  for (const s of shacks) {
    const dx = x - s.x, dz = z - s.z;
    const minDist = (radius + s.radius) * MIN_DISTANCE_MULTIPLIER;
    if (dx*dx + dz*dz < minDist*minDist) return false;
  }
  return true;
}

function tryPlaceShack(
  baseX: number,
  baseZ: number,
  rotY: number,
  scale: number,
  campRadius: number,
  maxAttempts = 20
): boolean {
  for (let t = 0; t < maxAttempts; t++) {
    const x = baseX + (Math.random() - 0.5) * 2.0;
    const z = baseZ + (Math.random() - 0.5) * 2.0;
    const width = (4.6 + Math.random() * 1.0) * scale;
    const depth = (5.0 + Math.random() * 1.2) * scale;
    const boundingRadius = Math.sqrt((width / 2) ** 2 + (depth / 2) ** 2) * 1.05;
    if (!isValidPosition(x, z, boundingRadius, campRadius)) continue;

    const created = createShack(x, z, rotY, scale, width, depth);
    scene.add(created.group);
    created.group.updateMatrixWorld(true);
    created.group.traverse((object) => {
      if (object instanceof THREE.Mesh && object.userData.blocksPlayer === true) {
        campCollisionBounds.push(
          new THREE.Box3()
            .setFromObject(object)
            .expandByVector(new THREE.Vector3(0.04, 0, 0.04))
        );
      }
    });
    shacks.push({
      group: created.group,
      radius: created.boundingRadius,
      x,
      z,
      width: created.width,
      depth: created.depth,
      height: created.height,
      rotationY: rotY,
      detailVisible: true,
      baseColor: created.baseColor,
    });
    return true;
  }
  return false;
}

function disposeObjectResources(objectRoot: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  objectRoot.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material)
      ? object.material
      : [object.material]) {
      materials.add(material);
    }
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

function clearCamp(): void {
  for (const s of shacks) {
    scene.remove(s.group);
    disposeObjectResources(s.group);
  }
  if (shackLodBody) {
    scene.remove(shackLodBody);
    shackLodBody.dispose();
  }
  if (shackLodRoof) {
    scene.remove(shackLodRoof);
    shackLodRoof.dispose();
  }
  shackLodBody = undefined;
  shackLodRoof = undefined;
  for (const obj of debrisObjects) {
    scene.remove(obj);
    disposeObjectResources(obj);
  }
  for (const obj of poleObjects) {
    scene.remove(obj);
    disposeObjectResources(obj);
  }
  if (grassInstances) {
    scene.remove(grassInstances);
    grassInstances.dispose();
  }
  grassInstances = undefined;
  campCollisionBounds.length = 0;
  shacks = [];
  debrisObjects = [];
  poleObjects = [];
}

function generateCamp(config: ShackConfig): void {
  clearCamp();
  positionBarricade(config.campRadius);
  const { targetShacks, gridSize, spacing, campRadius } = config;

  for (let i = 0; i < gridSize; i++) {
    for (let j = 0; j < gridSize; j++) {
      if (shacks.length >= targetShacks) break;
      if (Math.random() < 0.2) continue;
      const baseX = (i - gridSize/2) * spacing;
      const baseZ = (j - gridSize/2) * spacing;
      if (Math.sqrt(baseX*baseX + baseZ*baseZ) > campRadius) continue;
      const rotY = (Math.random() > 0.8) ? Math.random() * Math.PI * 2 : (Math.random() - 0.5) * 0.6;
      const scale = 0.8 + Math.random() * 0.6;
      tryPlaceShack(baseX, baseZ, rotY, scale, campRadius, 15);
    }
    if (shacks.length >= targetShacks) break;
  }

  const maxFillAttempts = targetShacks * 3;
  let fillAttempts = 0;
  while (shacks.length < targetShacks && fillAttempts < maxFillAttempts) {
    fillAttempts++;
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * campRadius;
    const baseX = Math.cos(angle) * radius;
    const baseZ = Math.sin(angle) * radius;
    const rotY = Math.random() * Math.PI * 2;
    const scale = 0.7 + Math.random() * 0.7;
    tryPlaceShack(baseX, baseZ, rotY, scale, campRadius, 10);
  }

  createShackLod();

  for (let d = 0; d < 100; d++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * campRadius;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    let collides = false;
    for (const s of shacks) {
      const dx = x - s.x, dz = z - s.z;
      if (dx*dx + dz*dz < (s.radius * 1.1) ** 2) { collides = true; break; }
    }
    if (collides) continue;
    const size = 0.1 + Math.random() * 0.2;
    const debris = new THREE.Mesh(
      new THREE.BoxGeometry(size, size * 0.5, size),
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(0x6a5a4a).multiplyScalar(0.7 + Math.random() * 0.5),
        roughness: 0.9, metalness: 0.2
      })
    );
    debris.position.set(x, size * 0.25, z);
    debris.rotation.set(Math.random() * 0.2, Math.random() * Math.PI, Math.random() * 0.2);
    debris.castShadow = false;
    debris.receiveShadow = false;
    scene.add(debris);
    debrisObjects.push(debris);
  }

  for (let p = 0; p < 20; p++) {
    const angle = Math.random() * Math.PI * 2;
    const radius = Math.random() * campRadius;
    const x = Math.cos(angle) * radius;
    const z = Math.sin(angle) * radius;
    let collides = false;
    for (const s of shacks) {
      const dx = x - s.x, dz = z - s.z;
      if (dx*dx + dz*dz < (s.radius * 1.3) ** 2) { collides = true; break; }
    }
    if (collides) continue;
    const poleHeight = 1.2 + Math.random() * 2.5;
    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, poleHeight, 5),
      new THREE.MeshStandardMaterial({ color: 0x5a5a5a, roughness: 0.8, metalness: 0.6 })
    );
    pole.position.set(x, poleHeight / 2, z);
    pole.castShadow = false;
    pole.receiveShadow = false;
    scene.add(pole);
    poleObjects.push(pole);
  }

  regenerateGrass();
  console.log(`Camp generated: ${shacks.length} shacks (target ${targetShacks})`);
}

function positionBarricade(campRadius: number): void {
  if (!containerBarricade || !containerTemplate) return;
  const template = containerTemplate;
  for (const oldContainer of containerBarricade.children) {
    oldContainer.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      for (const material of materials) material.dispose();
    });
  }
  containerBarricade.clear();
  barricadeCollisionBounds.length = 0;
  gateCollisionBounds.length = 0;
  gateLeaves = [];
  gateTargetY = 0;
  containerBarricade.position.z = campRadius + BARRICADE_CLEARANCE;

  const containerWidth = 2.4;
  const containerHeight = 2.6;
  const containerDepth = 6.1;
  const rows = 3;
  const columns = 2;
  const groupCount = Math.ceil(campRadius * 2 / (containerWidth * columns));
  const openingGroup = Math.floor(groupCount / 2);

  const createContainer = (
    group: number,
    row: number,
    column: number
  ): THREE.Group => {
    const container = template.clone(true);
    const groupX =
      (group - (groupCount - 1) / 2) * (containerWidth * columns);
    const x = groupX + (column === 0 ? -containerWidth / 2 : containerWidth / 2);
    const z = (column - (columns - 1) / 2) * containerDepth;
    container.position.set(x, row * containerHeight, z);
    const colorIndex = (group + row + column) % BARRICADE_COLORS.length;
    const color = BARRICADE_COLORS[colorIndex];
    if (color === undefined) throw new Error('No barricade colors are configured.');
    container.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      const tintMaterial = (material: THREE.Material): THREE.Material => {
        const clone = material.clone();
        if ('color' in clone && clone.color instanceof THREE.Color) {
          clone.color.set(color);
        }
        return clone;
      };
      object.material = Array.isArray(object.material)
        ? object.material.map(tintMaterial)
        : tintMaterial(object.material);
    });
    return container;
  };

  for (let group = 0; group < groupCount; group++) {
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const container = createContainer(group, row, column);
        containerBarricade.add(container);
        if (group === openingGroup && row === 0) {
          gateLeaves.push(container);
        }
      }
    }
  }

  containerBarricade.updateMatrixWorld(true);
  for (const container of containerBarricade.children) {
    if (gateLeaves.some((leaf) => leaf === container)) continue;
    barricadeCollisionBounds.push(
      new THREE.Box3()
        .setFromObject(container)
        .expandByVector(new THREE.Vector3(0.04, 0, 0.04))
    );
  }
  updateGateCollisionBounds();

  playerRoot.position.set(
    0,
    0,
    containerBarricade.position.z +
      containerDepth +
      PLAYER_COLLIDER_SIZE.z / 2 +
      0.6
  );
  playerRoot.rotation.y = Math.PI;
}

function updateGateCollisionBounds(): void {
  containerBarricade?.updateMatrixWorld(true);
  gateCollisionBounds.length = 0;
  for (const leaf of gateLeaves) {
    gateCollisionBounds.push(
      new THREE.Box3()
        .setFromObject(leaf)
        .expandByVector(new THREE.Vector3(0.04, 0, 0.04))
    );
  }
}

function setGateOpen(open: boolean): void {
  gateTargetY = open ? GATE_OPEN_HEIGHT : 0;
}

function updateGateAnimation(delta: number): void {
  let changed = false;
  for (const leaf of gateLeaves) {
    const nextY = THREE.MathUtils.damp(
      leaf.position.y,
      gateTargetY,
      2.4,
      delta
    );
    if (Math.abs(nextY - leaf.position.y) > 0.001) {
      leaf.position.y = nextY;
      changed = true;
    }
  }
  if (changed) updateGateCollisionBounds();
}

function resetPlayerToBase(): void {
  if (!containerBarricade) return;
  playerRoot.position.set(
    0,
    0,
    containerBarricade.position.z + 6.1 + PLAYER_COLLIDER_SIZE.z / 2 + 0.6
  );
  pressedKeys.clear();
}

function readConfig(): ShackConfig {
  return CAMP_CONFIG;
}

function setGameStatus(message: string): void {
  const statusElement = document.getElementById('game-status');
  if (!statusElement) throw new Error('Missing game-status element.');
  statusElement.textContent = message;
}

function requiredElement<T extends HTMLElement>(
  selector: string
): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`Missing required gameplay element: ${selector}`);
  return element;
}

const objectiveElement = requiredElement<HTMLElement>('#objective');
const ammoElement = requiredElement<HTMLElement>('#ammo');
const oxygenTimeElement = requiredElement<HTMLElement>('#oxygen-time');
const oxygenFillElement = requiredElement<HTMLElement>('#oxygen-fill');
const oxygenTrackElement = requiredElement<HTMLElement>('#oxygen-track');
const campaignProgressElement =
  requiredElement<HTMLElement>('#campaign-progress');
const baseOverlay = requiredElement<HTMLElement>('#base-overlay');
const baseDetailsElement = requiredElement<HTMLElement>('#base-details');
const startHuntButton =
  requiredElement<HTMLButtonElement>('#start-hunt');
const returnBaseButton = requiredElement<HTMLButtonElement>('#return-base');
const fireButton = requiredElement<HTMLButtonElement>('#fire-button');

function isCampaignSnapshot(value: unknown): value is CampaignSnapshot {
  return (
    typeof value === 'object' &&
    value !== null &&
    'date' in value &&
    typeof value.date === 'string' &&
    'campaignDay' in value &&
    typeof value.campaignDay === 'number' &&
    'campaignDaysRemaining' in value &&
    typeof value.campaignDaysRemaining === 'number' &&
    'quota' in value &&
    typeof value.quota === 'number' &&
    'quotaRemaining' in value &&
    typeof value.quotaRemaining === 'number' &&
    'ammoRemaining' in value &&
    typeof value.ammoRemaining === 'number' &&
    'oxygenRemaining' in value &&
    typeof value.oxygenRemaining === 'number' &&
    'expeditionActive' in value &&
    typeof value.expeditionActive === 'boolean' &&
    'dayClosed' in value &&
    typeof value.dayClosed === 'boolean' &&
    'totalKills' in value &&
    typeof value.totalKills === 'number' &&
    'totalShots' in value &&
    typeof value.totalShots === 'number' &&
    'streak' in value &&
    typeof value.streak === 'number' &&
    'totalWins' in value &&
    typeof value.totalWins === 'number'
  );
}

function isCampaignSuccess(value: unknown): value is CampaignSuccess {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    value.status === 'ok' &&
    'state' in value &&
    isCampaignSnapshot(value.state)
  );
}

function isCampaignFailure(value: unknown): value is CampaignFailure {
  return (
    typeof value === 'object' &&
    value !== null &&
    'status' in value &&
    value.status === 'error' &&
    'message' in value &&
    typeof value.message === 'string'
  );
}

async function campaignRequest(
  action = '',
  method = 'GET'
): Promise<CampaignSuccess> {
  const response = await fetch(`/api/campaign${action}`, { method });
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    console.error('Campaign API returned invalid JSON:', error);
    throw new Error('Campaign progress could not be read. Please retry.', {
      cause: error,
    });
  }
  if (isCampaignFailure(body)) throw new Error(body.message);
  if (!response.ok || !isCampaignSuccess(body)) {
    throw new Error('Campaign progress could not be read. Please retry.');
  }
  return body;
}

function renderCampaign(snapshot: CampaignSnapshot): void {
  campaign = snapshot;
  oxygenDisplaySeconds = snapshot.oxygenRemaining;
  oxygenUpdatedAt = Date.now();
  objectiveElement.textContent = `Due ${snapshot.quotaRemaining} infected`;
  ammoElement.textContent = `Ammo ${snapshot.ammoRemaining.toLocaleString()}`;
  const minutes = Math.floor(oxygenDisplaySeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (oxygenDisplaySeconds % 60).toString().padStart(2, '0');
  oxygenTimeElement.textContent = `${minutes}:${seconds}`;
  oxygenFillElement.style.transform = `scaleX(${Math.max(
    0,
    oxygenDisplaySeconds / OXYGEN_SECONDS
  )})`;
  oxygenFillElement.style.backgroundColor =
    oxygenDisplaySeconds <= 30 ? '#d94b3d' : '#e58b43';
  oxygenTrackElement.setAttribute(
    'aria-valuenow',
    String(oxygenDisplaySeconds)
  );
  campaignProgressElement.textContent =
    `CAMPAIGN DAY ${snapshot.campaignDay} / ${CAMPAIGN_DAYS} · STREAK ${snapshot.streak}`;
  baseOverlay.hidden = snapshot.expeditionActive;
  returnBaseButton.hidden = !snapshot.expeditionActive;
  setGateOpen(snapshot.expeditionActive);
  startHuntButton.hidden = snapshot.campaignDaysRemaining === 0;
  startHuntButton.disabled =
    !gameReady ||
    snapshot.expeditionActive ||
    snapshot.dayClosed ||
    snapshot.quotaRemaining === 0 ||
    snapshot.ammoRemaining === 0 ||
    snapshot.campaignDaysRemaining === 0;
  const remainingLabel =
    snapshot.quotaRemaining > DAILY_KILL_QUOTA
      ? `${snapshot.quotaRemaining} infected are due, including missed days.`
      : `${snapshot.quotaRemaining} infected are due today.`;
  baseDetailsElement.textContent =
    snapshot.campaignDaysRemaining === 0
      ? 'Your two-year campaign is complete.'
      : snapshot.dayClosed
        ? `${remainingLabel} The camp is closed for today; overdue kills carry forward.`
        : `${remainingLabel} Ammo: two rounds per scheduled kill across two years.`;
  if (snapshot.expeditionActive) {
    if (snapshot.quotaRemaining === 0) {
      setGameStatus('Daily quota complete. Return to the airlock.');
    } else {
      setGameStatus('Hunt active · gunfire alerts nearby infected.');
    }
  }
}

function updateOxygenDisplay(): void {
  if (!campaign?.expeditionActive) return;
  oxygenDisplaySeconds = Math.max(
    0,
    campaign.oxygenRemaining -
      Math.floor((Date.now() - oxygenUpdatedAt) / 1000)
  );
  const minutes = Math.floor(oxygenDisplaySeconds / 60)
    .toString()
    .padStart(2, '0');
  const seconds = (oxygenDisplaySeconds % 60).toString().padStart(2, '0');
  oxygenTimeElement.textContent = `${minutes}:${seconds}`;
  oxygenFillElement.style.transform = `scaleX(${oxygenDisplaySeconds / OXYGEN_SECONDS})`;
  oxygenFillElement.style.backgroundColor =
    oxygenDisplaySeconds <= 30 ? '#d94b3d' : '#e58b43';
  oxygenTrackElement.setAttribute(
    'aria-valuenow',
    String(oxygenDisplaySeconds)
  );
}

async function syncCampaign(): Promise<void> {
  const result = await campaignRequest();
  renderCampaign(result.state);
  if (result.forcedReturn) {
    setGateOpen(false);
    resetPlayerToBase();
    setGameStatus('Oxygen exhausted. You were returned to the airlock.');
  }
}

setGameStatus('Loading campaign and gameplay assets...');

const clock = new THREE.Clock();
const movementCollider = new THREE.Box3();
const movementColliderCenter = new THREE.Vector3();
let frameTimeSample = 0;
let frameSampleCount = 0;

function adaptRenderResolution(delta: number): void {
  frameTimeSample += delta;
  frameSampleCount++;
  if (frameSampleCount < 30) return;

  const averageFrameTime = frameTimeSample / frameSampleCount;
  const targetFrameTime = 1 / 45;
  if (averageFrameTime > targetFrameTime) {
    renderPixelRatio = Math.max(MIN_RENDER_PIXEL_RATIO, renderPixelRatio - 0.1);
  } else if (averageFrameTime < targetFrameTime - 0.005) {
    renderPixelRatio = Math.min(MAX_RENDER_PIXEL_RATIO, renderPixelRatio + 0.05);
  }
  if (Math.abs(renderer.getPixelRatio() - renderPixelRatio) > 0.001) {
    renderer.setPixelRatio(renderPixelRatio);
  }

  frameTimeSample = 0;
  frameSampleCount = 0;
}

function playerCollidesAt(x: number, z: number): boolean {
  movementColliderCenter.set(x, PLAYER_COLLIDER_SIZE.y / 2, z);
  movementCollider.setFromCenterAndSize(movementColliderCenter, PLAYER_COLLIDER_SIZE);
  return campCollisionBounds.some((bounds) => bounds.intersectsBox(movementCollider)) ||
    barricadeCollisionBounds.some((bounds) => bounds.intersectsBox(movementCollider)) ||
    gateCollisionBounds.some((bounds) => bounds.intersectsBox(movementCollider));
}

function transitionPlayerAnimation(
  action: THREE.AnimationAction | undefined
): void {
  if (!action || action === currentMovementAction) return;
  currentMovementAction?.fadeOut(0.2);
  action.reset().fadeIn(0.2).play();
  currentMovementAction = action;
}

async function loadPlayerAssets(): Promise<void> {
  const soldierGltf = await loader.loadAsync(ASSET_PATHS.soldier);
  const soldier = SkeletonUtils.clone(soldierGltf.scene);
  soldier.name = 'player-model';
  playerMixer = new THREE.AnimationMixer(soldier);
  const idleClip = soldierGltf.animations.find((animation) =>
    animation.name.toLowerCase().includes('idle')
  );
  if (idleClip) {
    idleAction = playerMixer.clipAction(idleClip);
    idleAction.play();
    playerMixer.update(0);
  }
  soldier.updateMatrixWorld(true);

  const sourceBounds = new THREE.Box3().setFromObject(soldier);
  const sourceSize = sourceBounds.getSize(new THREE.Vector3());
  if (sourceSize.y <= 0) throw new Error('The soldier model has no height.');
  soldier.scale.setScalar(PLAYER_HEIGHT / sourceSize.y);
  soldier.updateMatrixWorld(true);

  const scaledBounds = new THREE.Box3().setFromObject(soldier);
  soldier.position.y -= scaledBounds.min.y;
  soldier.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });
  playerRoot.add(soldier);

  const findAction = (name: string): THREE.AnimationAction | undefined => {
    const clip = soldierGltf.animations.find((animation) =>
      animation.name.toLowerCase().includes(name)
    );
    return clip ? playerMixer?.clipAction(clip) : undefined;
  };
  idleAction = findAction('idle');
  walkAction = findAction('walk');
  runAction = findAction('run');
  playerFireAction = findAction('firing');
  playerFireAction?.setLoop(THREE.LoopOnce, 1);
  if (playerFireAction) playerFireAction.clampWhenFinished = true;
  transitionPlayerAnimation(idleAction);

  const rifleGltf = await loader.loadAsync(ASSET_PATHS.rifle);
  const rifle = SkeletonUtils.clone(rifleGltf.scene);
  rifle.name = 'player-rifle';
  if (!rifle.getObjectByName('Cube001_mag_0')) {
    throw new Error('The rifle model has no Cube001_mag_0 mesh.');
  }
  rifle.scale.setScalar(0.005);
  rifle.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  const leftHand = soldier.getObjectByName('mixamorig:LeftHand');
  if (!leftHand) throw new Error('The soldier model has no left-hand bone.');
  leftHand.add(rifle);

  if (rifleGltf.animations.length > 0) {
    rifleMixer = new THREE.AnimationMixer(rifle);
    const firingClip = rifleGltf.animations.find((clip) =>
      clip.name.toLowerCase().includes('shoot')
    );
    if (firingClip) {
      rifleFireAction = rifleMixer.clipAction(firingClip);
      rifleFireAction.setLoop(THREE.LoopOnce, 1);
      rifleFireAction.clampWhenFinished = true;
    }
  }
}

function changeZombieAnimation(
  zombie: Zombie,
  nextAction: THREE.AnimationAction | undefined
): void {
  if (!nextAction || nextAction === zombie.currentAction) return;
  zombie.currentAction?.fadeOut(0.25);
  nextAction.reset().fadeIn(0.25).play();
  zombie.currentAction = nextAction;
}

function chooseWanderTarget(): THREE.Vector3 {
  const shack = shacks[Math.floor(Math.random() * shacks.length)];
  if (!shack) return new THREE.Vector3();
  const angle = Math.random() * Math.PI * 2;
  const radius = 2 + Math.random() * 5;
  return new THREE.Vector3(
    THREE.MathUtils.clamp(
      shack.x + Math.cos(angle) * radius,
      -CAMP_CONFIG.campRadius + 2,
      CAMP_CONFIG.campRadius - 2
    ),
    0,
    THREE.MathUtils.clamp(
      shack.z + Math.sin(angle) * radius,
      -CAMP_CONFIG.campRadius + 2,
      CAMP_CONFIG.campRadius - 2
    )
  );
}

async function loadZombieAssets(): Promise<void> {
  const gltf = await loader.loadAsync(ASSET_PATHS.zombie);
  zombieAnimations = gltf.animations;
  const template = SkeletonUtils.clone(gltf.scene);
  const sourceBounds = new THREE.Box3().setFromObject(template);
  const sourceHeight = sourceBounds.getSize(new THREE.Vector3()).y;
  if (sourceHeight <= 0) throw new Error('The Rafe zombie model has no height.');
  const scale = 1.75 / sourceHeight;
  template.scale.setScalar(scale);
  template.position.y -= sourceBounds.min.y * scale;
  template.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = false;
      object.receiveShadow = false;
    }
  });

  for (const oldZombie of zombies) scene.remove(oldZombie.root);
  zombies = [];
  for (let index = 0; index < ZOMBIE_COUNT; index++) {
    const body = SkeletonUtils.clone(template);
    const root = new THREE.Group();
    root.name = `rafe-zombie-${index + 1}`;
    root.userData.isZombie = true;
    root.add(body);
    const spawn = chooseWanderTarget();
    root.position.copy(spawn);
    root.rotation.y = Math.random() * Math.PI * 2;
    scene.add(root);
    const mixer = new THREE.AnimationMixer(body);
    const findAction = (name: string): THREE.AnimationAction | undefined => {
      const clip = zombieAnimations.find((animation) =>
        animation.name.toLowerCase().includes(name)
      );
      return clip ? mixer.clipAction(clip) : undefined;
    };
    const zombie: Zombie = {
      root,
      mixer,
      alive: true,
      alerted: false,
      searchAction: findAction('search') ?? findAction('idle'),
      walkAction: findAction('walk'),
      runAction: findAction('run'),
      currentAction: undefined,
      wanderTarget: spawn.clone(),
      wanderTime: Math.random() * 3,
    };
    if (!zombie.searchAction || !zombie.runAction) {
      throw new Error('The Rafe zombie model is missing search or run animation.');
    }
    changeZombieAnimation(zombie, zombie.searchAction);
    zombies.push(zombie);
  }
}

function alertZombies(): void {
  for (const zombie of zombies) {
    if (!zombie.alive) continue;
    zombie.alerted = true;
    changeZombieAnimation(zombie, zombie.runAction);
  }
}

function applyCampaignResult(result: CampaignSuccess): void {
  renderCampaign(result.state);
  if (result.forcedReturn) {
    setGateOpen(false);
    resetPlayerToBase();
    setGameStatus('Oxygen exhausted. You were returned to the airlock.');
  }
}

async function fireWeapon(): Promise<void> {
  if (!campaign?.expeditionActive || shotInFlight) return;
  shotInFlight = true;
  playerFireAction?.reset().play();
  rifleFireAction?.reset().play();
  try {
    applyCampaignResult(await campaignRequest('/shot', 'POST'));
    alertZombies();
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera);
    const targets = zombies
      .filter((zombie) => zombie.alive)
      .map((zombie) => zombie.root);
    const hit = raycaster
      .intersectObjects(targets, true)
      .map((intersection) => {
        let object: THREE.Object3D | null = intersection.object;
        while (object && object.userData.isZombie !== true) {
          object = object.parent;
        }
        return object instanceof THREE.Group
          ? zombies.find((zombie) => zombie.root === object)
          : undefined;
      })
      .find((zombie) => zombie?.alive);
    if (!hit) {
      setGameStatus('Missed shot. One round spent; nearby infected heard it.');
      return;
    }

    const result = await campaignRequest('/hit', 'POST');
    hit.alive = false;
    scene.remove(hit.root);
    applyCampaignResult(result);
    if (result.state.quotaRemaining === 0) {
      await returnToBase();
    } else {
      setGameStatus(
        `Hit confirmed. ${result.state.quotaRemaining} infected still due.`
      );
    }
  } catch (error) {
    console.error('Unable to complete shot:', error);
    setGameStatus(
      error instanceof Error ? error.message : 'Shot could not be recorded.'
    );
    await syncCampaign().catch((syncError: unknown) => {
      console.error('Unable to refresh campaign after shot failure:', syncError);
    });
  } finally {
    shotInFlight = false;
  }
}

function updateZombies(delta: number): void {
  const playerPosition = playerRoot.position;
  for (const zombie of zombies) {
    zombie.mixer.update(delta);
    if (!zombie.alive) continue;
    const distance = zombie.root.position.distanceTo(playerPosition);
    if (campaign?.expeditionActive && distance <= ZOMBIE_SIGHT_RANGE) {
      zombie.alerted = true;
    }

    if (campaign?.expeditionActive && zombie.alerted) {
      changeZombieAnimation(zombie, zombie.runAction);
      zombie.root.lookAt(playerPosition.x, zombie.root.position.y, playerPosition.z);
      const direction = playerPosition.clone().sub(zombie.root.position);
      direction.y = 0;
      if (distance > 0.75) {
        direction.normalize();
        zombie.root.position.addScaledVector(direction, Math.min(1.7 * delta, distance));
      }
      if (
        distance <= ZOMBIE_ATTACK_RANGE &&
        Date.now() >= nextZombieAttackAt &&
        campaign.expeditionActive
      ) {
        nextZombieAttackAt = Date.now() + ZOMBIE_ATTACK_COOLDOWN * 1000;
        void campaignRequest('/attack', 'POST')
          .then(applyCampaignResult)
          .catch((error: unknown) => {
            console.error('Unable to record zombie attack:', error);
            setGameStatus(
              error instanceof Error
                ? error.message
                : 'Zombie attack could not be recorded.'
            );
          });
      }
      continue;
    }

    zombie.wanderTime -= delta;
    if (zombie.wanderTime <= 0) {
      zombie.wanderTarget.copy(chooseWanderTarget());
      zombie.wanderTime = 3 + Math.random() * 6;
    }
    const direction = zombie.wanderTarget.clone().sub(zombie.root.position);
    direction.y = 0;
    if (direction.length() > 0.6 && campaign?.expeditionActive) {
      changeZombieAnimation(zombie, zombie.walkAction ?? zombie.searchAction);
      direction.normalize();
      zombie.root.lookAt(
        zombie.wanderTarget.x,
        zombie.root.position.y,
        zombie.wanderTarget.z
      );
      zombie.root.position.addScaledVector(direction, Math.min(0.55 * delta, 0.4));
    } else {
      changeZombieAnimation(zombie, zombie.searchAction);
      zombie.root.rotation.y += delta * 0.2;
    }
  }
}

async function loadGrassAssets(): Promise<void> {
  const grassGltf = await loader.loadAsync(ASSET_PATHS.grass);
  grassGltf.scene.updateMatrixWorld(true);
  grassGltf.scene.traverse((object) => {
    if (!grassTemplate && object instanceof THREE.Mesh) {
      grassTemplate = object;
      grassSourceMatrix.copy(object.matrixWorld);
    }
  });
  if (!grassTemplate) throw new Error('The grass model has no mesh.');
  regenerateGrass();
}

async function loadBarricade(): Promise<void> {
  const containerGltf = await loader.loadAsync(ASSET_PATHS.container);
  const containerModel = SkeletonUtils.clone(containerGltf.scene);
  const sourceBounds = new THREE.Box3().setFromObject(containerModel);
  const sourceSize = sourceBounds.getSize(new THREE.Vector3());
  if (sourceSize.x <= 0 || sourceSize.y <= 0 || sourceSize.z <= 0) {
    throw new Error('The container model has invalid dimensions.');
  }

  const targetSize = new THREE.Vector3(2.4, 2.6, 6.1);
  containerModel.scale.set(
    targetSize.x / sourceSize.x,
    targetSize.y / sourceSize.y,
    targetSize.z / sourceSize.z
  );
  containerModel.position.set(0, 0, 0);
  containerModel.updateMatrixWorld(true);
  containerModel.position.sub(
    new THREE.Box3()
      .setFromObject(containerModel)
      .getCenter(new THREE.Vector3())
  );
  containerModel.traverse((object) => {
    if (object instanceof THREE.Mesh) {
      object.castShadow = true;
      object.receiveShadow = true;
    }
  });

  const barrier = new THREE.Group();
  barrier.name = 'idp-camp-container-barricade';
  const template = new THREE.Group();
  template.position.y = targetSize.y / 2;
  template.add(containerModel);

  containerBarricade = barrier;
  containerTemplate = template;
  scene.add(barrier);
  positionBarricade(readConfig().campRadius);
}

function updatePlayerMovement(delta: number): void {
  if (!campaign?.expeditionActive) {
    transitionPlayerAnimation(idleAction);
    return;
  }
  const forward =
    Number(pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) -
    Number(pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown'));
  const strafe =
    Number(pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) -
    Number(pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight'));
  const isMoving = forward !== 0 || strafe !== 0;
  const isRunning =
    isMoving &&
    (pressedKeys.has('ShiftLeft') || pressedKeys.has('ShiftRight'));
  const speed = isRunning ? RUN_SPEED : WALK_SPEED;

  transitionPlayerAnimation(
    isMoving ? (isRunning ? runAction ?? walkAction : walkAction) ?? idleAction : idleAction
  );

  if (!isMoving) return;
  const directionLength = Math.hypot(forward, strafe);
  const yaw = playerRoot.rotation.y;
  const distance = (speed * delta) / directionLength;
  const moveX =
    (Math.sin(yaw) * forward + Math.cos(yaw) * strafe) * distance;
  const moveZ =
    (Math.cos(yaw) * forward - Math.sin(yaw) * strafe) * distance;

  const previousX = playerRoot.position.x;
  playerRoot.position.x += moveX;
  if (playerCollidesAt(playerRoot.position.x, playerRoot.position.z)) {
    playerRoot.position.x = previousX;
  }

  const previousZ = playerRoot.position.z;
  playerRoot.position.z += moveZ;
  if (playerCollidesAt(playerRoot.position.x, playerRoot.position.z)) {
    playerRoot.position.z = previousZ;
  }
}

function updateCamera(delta: number): void {
  const horizontalDistance = Math.cos(cameraPitch) * CAMERA_DISTANCE;
  const yaw = playerRoot.rotation.y;
  const forwardX = Math.sin(yaw);
  const forwardZ = Math.cos(yaw);
  const shoulderOffset = 0.18;
  const desiredPosition = new THREE.Vector3(
    playerRoot.position.x - forwardX * horizontalDistance + Math.cos(yaw) * shoulderOffset,
    playerRoot.position.y + PLAYER_HEIGHT * 0.9 + Math.sin(cameraPitch) * CAMERA_DISTANCE,
    playerRoot.position.z - forwardZ * horizontalDistance - Math.sin(yaw) * shoulderOffset
  );
  camera.position.lerp(desiredPosition, 1 - Math.exp(-8 * delta));
  camera.lookAt(
    playerRoot.position.x + forwardX * 3,
    playerRoot.position.y + PLAYER_HEIGHT * 0.78,
    playerRoot.position.z + forwardZ * 3
  );
}

async function startHunt(): Promise<void> {
  startHuntButton.disabled = true;
  try {
    const result = await campaignRequest('/start', 'POST');
    applyCampaignResult(result);
    nextZombieAttackAt = Date.now() + ZOMBIE_ATTACK_COOLDOWN * 1000;
    for (const zombie of zombies) {
      if (!zombie.alive) continue;
      zombie.alerted = false;
      zombie.wanderTarget.copy(chooseWanderTarget());
    }
    setGateOpen(true);
    setGameStatus('The gate is opening. Enter the camp and hunt.');
  } catch (error) {
    console.error('Unable to start hunt:', error);
    setGameStatus(
      error instanceof Error ? error.message : 'The hunt could not be started.'
    );
    await syncCampaign().catch((syncError: unknown) => {
      console.error('Unable to refresh campaign after start failure:', syncError);
    });
  }
}

async function returnToBase(): Promise<void> {
  if (!campaign?.expeditionActive) return;
  returnBaseButton.disabled = true;
  try {
    const result = await campaignRequest('/return', 'POST');
    resetPlayerToBase();
    setGateOpen(false);
    applyCampaignResult(result);
    setGameStatus(
      result.state.quotaRemaining === 0
        ? 'Quota complete. The camp is secured for today.'
        : 'Returned to the airlock. Remaining kills carry forward.'
    );
  } catch (error) {
    console.error('Unable to return to base:', error);
    setGameStatus(
      error instanceof Error ? error.message : 'Return to base failed.'
    );
  } finally {
    returnBaseButton.disabled = false;
  }
}

startHuntButton.addEventListener('click', () => void startHunt());
returnBaseButton.addEventListener('click', () => void returnToBase());
fireButton.addEventListener('click', () => void fireWeapon());

for (const button of document.querySelectorAll<HTMLButtonElement>(
  '#virtual-controls [data-key]'
)) {
  const key = button.dataset.key;
  if (!key) throw new Error('A touch movement control has no key mapping.');
  button.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    pressedKeys.add(key);
    button.setPointerCapture(event.pointerId);
  });
  const release = (): void => {
    pressedKeys.delete(key);
  };
  button.addEventListener('pointerup', release);
  button.addEventListener('pointercancel', release);
  button.addEventListener('lostpointercapture', release);
}

renderer.domElement.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || pointerId !== undefined) return;
  pointerId = event.pointerId;
  pointerStartX = event.clientX;
  pointerStartY = event.clientY;
  pointerLastX = event.clientX;
  pointerLastY = event.clientY;
  pointerMoved = false;
  renderer.domElement.setPointerCapture(event.pointerId);
});

renderer.domElement.addEventListener('pointermove', (event) => {
  if (event.pointerId !== pointerId) return;
  const deltaX = event.clientX - pointerLastX;
  const deltaY = event.clientY - pointerLastY;
  pointerLastX = event.clientX;
  pointerLastY = event.clientY;
  if (
    Math.hypot(event.clientX - pointerStartX, event.clientY - pointerStartY) > 4
  ) {
    pointerMoved = true;
  }
  playerRoot.rotation.y -= deltaX * 0.005;
  cameraPitch = THREE.MathUtils.clamp(
    cameraPitch + deltaY * 0.003,
    CAMERA_PITCH_MIN,
    CAMERA_PITCH_MAX
  );
});

renderer.domElement.addEventListener('pointerup', (event) => {
  if (event.pointerId !== pointerId) return;
  if (!pointerMoved) {
    void fireWeapon();
  }
  pointerId = undefined;
});

renderer.domElement.addEventListener('pointercancel', () => {
  pointerId = undefined;
});

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement) return;
  if (event.code === 'Space') {
    event.preventDefault();
    void fireWeapon();
  }
  pressedKeys.add(event.code);
  if (
    ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(
      event.code
    )
  ) {
    event.preventDefault();
  }
});

window.addEventListener('keyup', (event) => {
  pressedKeys.delete(event.code);
});

window.addEventListener('blur', () => {
  pressedKeys.clear();
  pointerId = undefined;
});

async function loadGameplayAssets(): Promise<void> {
  const campaignLoad = campaignRequest()
    .then(applyCampaignResult)
    .catch((error: unknown) => {
      console.error('Unable to load campaign:', error);
      setGameStatus(
        error instanceof Error ? error.message : 'Campaign data could not load.'
      );
    });
  const results = await Promise.allSettled([
    loadPlayerAssets(),
    loadBarricade(),
    loadGrassAssets(),
    loadZombieAssets(),
  ]);
  await campaignLoad;
  const failures = results.flatMap((result, index) => {
    if (result.status === 'fulfilled') return [];
    const assetName = ['player/rifle', 'container barricade', 'grass', 'Rafe zombies'][index];
    if (!assetName) throw new Error('Unknown gameplay asset failure.');
    console.error(`Failed to load ${assetName} assets:`, result.reason);
    return [assetName];
  });
  if (failures.length) {
    setGameStatus(`Could not load ${failures.join(' and ')}. Check the console.`);
    return;
  }
  gameReady = true;
  if (campaign) renderCampaign(campaign);
  setGameStatus(
    campaign?.expeditionActive
      ? 'Hunt active · gunfire alerts nearby infected.'
      : 'Open the gate to begin · WASD move · Shift run · drag to aim · click to fire'
  );
}

// --- Initial generation ---
generateCamp(readConfig());
void loadGameplayAssets();

// --- Animation Loop ---
function animate(): void {
  requestAnimationFrame(animate);
  const delta = Math.min(clock.getDelta(), 0.05);
  adaptRenderResolution(delta);
  updatePlayerMovement(delta);
  updateGateAnimation(delta);
  updateZombies(delta);
  updateOxygenDisplay();
  if (
    campaign?.expeditionActive &&
    Date.now() - lastHeartbeatAt >= 5000
  ) {
    lastHeartbeatAt = Date.now();
    void campaignRequest('/heartbeat', 'POST')
      .then(applyCampaignResult)
      .catch((error: unknown) => {
        console.error('Unable to save campaign heartbeat:', error);
        setGameStatus(
          error instanceof Error ? error.message : 'Campaign save failed.'
        );
      });
  }
  playerMixer?.update(delta);
  rifleMixer?.update(delta);
  updateCamera(delta);
  updateShackLod();
  renderer.render(scene, camera);
}
animate();

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
