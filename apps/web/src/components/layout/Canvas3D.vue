<script setup lang="ts">
import type { OpeningSpec } from '@/engine/animation/openings'
import type { SpringState } from '@/engine/animation/spring'
import type { VisualBox, VisualRole } from '@/engine/cabinet/visuals'
import type { Module } from '@/engine/model/project'
import type { RenderMode } from '@/engine/render/mode'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { applyOpening, collectModuleOpenings } from '@/engine/animation/openings'
import { createSpring, stepSpring } from '@/engine/animation/spring'
import { buildCounterRuns, type CounterRun } from '@/engine/cabinet/counterRuns'
import { buildModuleVisuals, visualKey } from '@/engine/cabinet/visuals'
import { getRenderModeStrategy } from '@/engine/render/mode'
import { defaultInteriorTheme, materialForRole, pbrParamsForRole } from '@/engine/render/photoreal'
import { resolvePostprocessorsForMode } from '@/engine/render/postprocessors'
import { makeLdspTexture, makeParquetTexture, makeTileTexture } from '@/engine/render/textures'
import { magnetSnap, toSnapBox } from '@/engine/snap'
import { useAnimationStore } from '@/stores/animation'
import { useProjectStore } from '@/stores/project'

const props = withDefaults(defineProps<{ mode?: RenderMode }>(), {
  mode: 'photoreal',
})

const container = ref<HTMLDivElement | null>(null)
const projectStore = useProjectStore()
const animationStore = useAnimationStore()

let scene: THREE.Scene
let camera: THREE.PerspectiveCamera
let renderer: THREE.WebGLRenderer
let controls: OrbitControls
let animationId = 0
/** Рендерим по требованию: сцена/камера/пружины изменились с прошлого кадра. */
let needsRender = true

// --- анимация открытия (пружины) ---
const clock = new THREE.Clock()
const openingSprings = new Map<string, SpringState>()
let openingsSig = ''

// --- фотореалистичный режим ---
let pmrem: THREE.PMREMGenerator
let envTexture: THREE.Texture | null = null
let interiorGroup: THREE.Group | null = null
let gridHelper: THREE.GridHelper | null = null
let axesHelper: THREE.AxesHelper | null = null
let interiorKey = ''
let composer: EffectComposer | null = null
let useComposer = false
let groundMesh: THREE.Mesh | null = null

// --- picking / dragging ---
const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
/** Visual objects per module id (Group holds box mesh + edge lines). */
const moduleObjects = new Map<string, THREE.Group>()
/** Flat list of box meshes used as raycast targets; rebuilt on every sync. */
const moduleMeshes: THREE.Mesh[] = []
/** Единая плита столешницы на ряд модулей (ключ — id ряда). */
const counterSlabs = new Map<string, THREE.Mesh>()

/** Floor plane (y = 0) that drag gestures intersect against. */
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const planeHit = new THREE.Vector3()

let dragModuleId: string | null = null
/** Начальные позиции всех модулей тащимой группы (групповое перетаскивание). */
let dragGroupOrigins: Array<{ id: string, x: number, y: number, z: number }> = []
let dragOriginY = 0
let dragStartX = 0
let dragStartY = 0
let dragMoved = false
/** Pointer went down on empty space; a click without movement deselects. */
let pendingDeselect = false
const DRAG_THRESHOLD_PX = 4

function snapMm(value: number, fine: boolean): number {
  const step = fine ? 10 : 50
  return Math.round(value / step) * step
}

function initScene() {
  if (!container.value)
    return

  // Scene
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xF8FAFC)

  // Camera
  camera = new THREE.PerspectiveCamera(
    45,
    container.value.clientWidth / container.value.clientHeight,
    0.1,
    10000,
  )
  camera.position.set(3, 2.5, 4)
  camera.lookAt(0, 1, 0)

  // Renderer
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' })
  renderer.setSize(container.value.clientWidth, container.value.clientHeight)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.0
  container.value.appendChild(renderer.domElement)

  // IBL-окружение (RoomEnvironment через PMREM) — reflections на металле/глянце
  pmrem = new THREE.PMREMGenerator(renderer)
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture

  // Controls
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.target.set(0, 1, 0)
  controls.update()

  // Lights — мягкий студийный свет + тёплый контровый
  const ambient = new THREE.AmbientLight(0xFFF7ED, 0.32)
  scene.add(ambient)

  const keyLight = new THREE.DirectionalLight(0xFFF5E6, 1.15)
  keyLight.position.set(4.5, 7.5, 5.5)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.width = 2048
  keyLight.shadow.mapSize.height = 2048
  keyLight.shadow.camera.near = 0.5
  keyLight.shadow.camera.far = 30
  keyLight.shadow.camera.left = -8
  keyLight.shadow.camera.right = 8
  keyLight.shadow.camera.top = 8
  keyLight.shadow.camera.bottom = -8
  keyLight.shadow.bias = -0.00015
  keyLight.shadow.normalBias = 0.02
  scene.add(keyLight)

  // Мягкая заполняющая тень с холодноватым оттенком
  const fillLight = new THREE.DirectionalLight(0xE6F0FF, 0.4)
  fillLight.position.set(-5, 4, -3)
  scene.add(fillLight)

  // Контровой/подсветка фасадов сзади-сбоку
  const rimLight = new THREE.DirectionalLight(0xFFE8CC, 0.35)
  rimLight.position.set(-3, 3, 6)
  scene.add(rimLight)

  // Верхний полусвет для мягкости
  const hemi = new THREE.HemisphereLight(0xFFF6E9, 0xD8CDBA, 0.18)
  hemi.position.set(0, 10, 0)
  scene.add(hemi)

  // Grid
  const grid = new THREE.GridHelper(20, 40, 0xE2E8F0, 0xF1F5F9)
  grid.position.y = 0
  scene.add(grid)
  gridHelper = grid

  // Axes helper
  const axes = new THREE.AxesHelper(1)
  scene.add(axes)
  axesHelper = axes

  // Ground plane (виден только в схематичном режиме)
  const groundGeo = new THREE.PlaneGeometry(20, 20)
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xF8FAFC,
    roughness: 0.85,
    metalness: 0.05,
  })
  const ground = new THREE.Mesh(groundGeo, groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.01
  ground.receiveShadow = true
  scene.add(ground)
  groundMesh = ground

  // Интерьер (пол/стены/окно) — перестраивается под габарит модулей
  interiorGroup = new THREE.Group()
  scene.add(interiorGroup)

  setupPostprocessing()
  applyMode()
  animate()
}

function animate() {
  animationId = requestAnimationFrame(animate)
  let dirty = needsRender
  if (stepOpeningAnimation()) {
    applyOpeningTransforms()
    dirty = true
  }
  // OrbitControls.update() возвращает true, пока камера меняется (damping).
  if (controls.update())
    dirty = true
  if (dirty) {
    renderFrame()
    needsRender = false
  }
}

function renderFrame() {
  if (useComposer && composer)
    composer.render()
  else
    renderer.render(scene, camera)
}

function setupPostprocessing() {
  disposePostprocessing()
  // Постобработчики выбираются реестром по режиму (GTAO — только photoreal).
  // Fallback to direct render if the setup fails (e.g. unsupported context).
  const definitions = resolvePostprocessorsForMode(props.mode)
  if (!definitions.length)
    return
  try {
    const w = container.value?.clientWidth ?? 800
    const h = container.value?.clientHeight ?? 600
    // MSAA-таргет: компоузер по умолчанию рендерит без сглаживания.
    const target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
    })
    const c = new EffectComposer(renderer, target)
    c.setPixelRatio(renderer.getPixelRatio())
    c.setSize(w, h)
    c.addPass(new RenderPass(scene, camera))
    for (const definition of definitions) {
      const pass = definition.create({
        renderer,
        scene,
        camera,
        width: w,
        height: h,
      })
      if (pass)
        c.addPass(pass)
    }
    c.addPass(new OutputPass())
    composer = c
  } catch {
    disposePostprocessing()
  }
}

function disposePostprocessing() {
  composer?.dispose()
  composer = null
}

/**
 * Шаг пружин открытия: цели берём из стора, живые значения туда же и пишем.
 * Возвращает true, если хоть один элемент сдвинулся (нужно обновить меши).
 */
function stepOpeningAnimation(): boolean {
  const rawDt = clock.getDelta()
  const specs = animationStore.specs
  if (!specs.length)
    return false
  // Субшаги: на медленных кадрах (CI/headless, тяжёлый постпроцессинг)
  // симуляция должна идти в реальном времени, а не замедляться из-за clamp dt.
  const dt = Math.min(Math.max(rawDt, 0), 0.1)
  const steps = Math.max(1, Math.ceil(dt / (1 / 60)))
  const stepDt = dt / steps

  if (openingSprings.size) {
    const keys = new Set(specs.map(s => s.key))
    for (const key of openingSprings.keys()) {
      if (!keys.has(key))
        openingSprings.delete(key)
    }
  }

  let changed = false
  for (const spec of specs) {
    let spring = openingSprings.get(spec.key)
    if (!spring) {
      spring = createSpring(animationStore.values[spec.key] ?? 0)
      openingSprings.set(spec.key, spring)
    }
    const target = animationStore.targets[spec.key] ?? 0
    let moved = false
    for (let i = 0; i < steps; i++)
      moved = stepSpring(spring, target, stepDt) || moved
    if (!moved)
      continue
    if (animationStore.values[spec.key] !== spring.value) {
      animationStore.setValue(spec.key, spring.value)
      changed = true
    }
  }
  return changed
}

/** Перенести живые доли открытия на меши подвижных боксов каждого модуля. */
function applyOpeningTransforms() {
  for (const mod of projectStore.modules) {
    const group = moduleObjects.get(mod.id)
    if (!group)
      continue
    const boxes = group.userData.boxes as VisualBox[] | undefined
    const specs = group.userData.openings as OpeningSpec[] | undefined
    const parts = group.userData.parts as THREE.Mesh[] | undefined
    if (!boxes || !specs?.length || !parts)
      continue
    for (const spec of specs) {
      const posed = applyOpening(boxes, spec, animationStore.values[spec.key] ?? 0)
      for (const i of spec.boxIndexes) {
        const mesh = parts[i]
        const b = posed[i]
        if (!mesh || !b)
          continue
        mesh.position.set(b.x / 1000, b.y / 1000, b.z / 1000)
        mesh.rotation.y = b.rotationY ?? 0
      }
    }
  }
}

/** Кэш процедурных текстур по ключу, чтобы не генерировать их на каждый sync. */
const textureCache = new Map<string, THREE.Texture | null>()

function cachedTexture(key: string, make: () => HTMLCanvasElement | null): THREE.Texture | null {
  if (textureCache.has(key))
    return textureCache.get(key)!
  const canvas = make()
  if (!canvas) {
    textureCache.set(key, null)
    return null
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  textureCache.set(key, tex)
  return tex
}

/** Переключение «схема ↔ фотореализм»: фон, IBL, сетка, материалы. */
function applyMode() {
  if (!scene || !renderer)
    return
  const strategy = getRenderModeStrategy(props.mode)
  scene.background = new THREE.Color(strategy.background)
  scene.environment = strategy.useEnvironment ? envTexture : null
  scene.environmentIntensity = strategy.environmentIntensity
  renderer.toneMappingExposure = strategy.toneMappingExposure
  useComposer = strategy.usePostprocessing && composer !== null
  if (gridHelper)
    gridHelper.visible = strategy.showGrid
  if (axesHelper)
    axesHelper.visible = strategy.showAxes
  if (interiorGroup)
    interiorGroup.visible = strategy.showInterior
  if (groundMesh)
    groundMesh.visible = strategy.showGround
  // Перестроить материалы модулей под режим
  for (const group of moduleObjects.values()) {
    group.userData.visualKey = ''
    const edges = group.userData.edges as THREE.LineSegments | undefined
    if (edges)
      edges.visible = strategy.showEdges
  }
  // Плиты рядов: материал зависит от режима — пересоздать целиком.
  for (const mesh of counterSlabs.values()) {
    scene.remove(mesh)
    mesh.geometry?.dispose()
    ;(mesh.material as THREE.Material | undefined)?.dispose()
  }
  counterSlabs.clear()
  syncModules()
}

/**
 * Перестроить интерьер (паркетный пол, две стены, окно) под текущий
 * габарит модулей с отступом 0.8 м. Вызывается из syncModules.
 */
function rebuildInterior() {
  if (!interiorGroup || !getRenderModeStrategy(props.mode).showInterior)
    return
  const modules = projectStore.modules
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  let maxY = 0
  for (const mod of modules) {
    const { width, height, depth } = mod.dimensions
    const rot90 = Math.abs((mod.rotation?.y ?? 0) % 180) === 90
    const w = (rot90 ? depth : width) / 1000
    const d = (rot90 ? width : depth) / 1000
    const cx = mod.position.x / 1000
    const cz = mod.position.z / 1000
    minX = Math.min(minX, cx - w / 2)
    maxX = Math.max(maxX, cx + w / 2)
    minZ = Math.min(minZ, cz - d / 2)
    maxZ = Math.max(maxZ, cz + d / 2)
    maxY = Math.max(maxY, (mod.position.y + height) / 1000)
  }
  if (!modules.length) {
    minX = -2
    minZ = -2
    maxX = 2
    maxZ = 2
    maxY = 2.4
  }
  const key = [minX, minZ, maxX, maxZ].map(v => v.toFixed(2)).join('|')
  if (key === interiorKey)
    return
  interiorKey = key

  // Очистка предыдущего интерьера
  for (const child of [...interiorGroup.children]) {
    interiorGroup.remove(child)
    const mesh = child as THREE.Mesh
    mesh.geometry?.dispose?.()
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat))
      mat.forEach(m => m.dispose())
    else
      mat?.dispose?.()
  }

  const theme = defaultInteriorTheme()
  const margin = 0.8
  const wallH = Math.max(maxY + 0.6, 2.7)
  const backZ = minZ - margin
  const leftX = minX - margin
  const floorW = maxX - minX + margin * 2 + 2
  const floorD = maxZ - minZ + margin * 2 + 2
  const floorCx = (minX + maxX) / 2
  const floorCz = (minZ + maxZ) / 2

  // Пол: паркет
  const parquet = cachedTexture('parquet', () => makeParquetTexture(theme.floor))
  if (parquet) {
    // Один тайл текстуры ≈ 2 м, чтобы планки были правдоподобного масштаба.
    parquet.repeat.set(Math.max(1, floorW / 2), Math.max(1, floorD / 2))
    parquet.anisotropy = renderer.capabilities.getMaxAnisotropy()
  }
  const floorMat = new THREE.MeshPhysicalMaterial({
    color: 0xFFFFFF,
    map: parquet ?? undefined,
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.12,
    clearcoatRoughness: 0.45,
    envMapIntensity: 0.7,
  })
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(floorW, floorD), floorMat)
  floor.rotation.x = -Math.PI / 2
  floor.position.set(floorCx, 0, floorCz)
  floor.receiveShadow = true
  interiorGroup.add(floor)

  // Стены: задняя (вдоль X) и левая (вдоль Z)
  const wallMat = new THREE.MeshStandardMaterial({
    color: theme.wall,
    roughness: 0.92,
    metalness: 0,
  })
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(floorW, wallH), wallMat)
  backWall.position.set(floorCx, wallH / 2, backZ)
  backWall.receiveShadow = true
  interiorGroup.add(backWall)

  const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(floorD, wallH), wallMat)
  leftWall.rotation.y = Math.PI / 2
  leftWall.position.set(leftX, wallH / 2, floorCz)
  leftWall.receiveShadow = true
  interiorGroup.add(leftWall)

  // Плинтусы вдоль стен — тонкая деталь, добавляющая «обжитой» вид.
  const skirtMat = new THREE.MeshStandardMaterial({
    color: 0xFBF8F2,
    roughness: 0.6,
    metalness: 0,
  })
  const skirtH = 0.08
  const skirtD = 0.018
  const backSkirt = new THREE.Mesh(new THREE.BoxGeometry(floorW, skirtH, skirtD), skirtMat)
  backSkirt.position.set(floorCx, skirtH / 2, backZ + skirtD / 2)
  backSkirt.castShadow = true
  backSkirt.receiveShadow = true
  interiorGroup.add(backSkirt)
  const leftSkirt = new THREE.Mesh(new THREE.BoxGeometry(skirtD, skirtH, floorD), skirtMat)
  leftSkirt.position.set(leftX + skirtD / 2, skirtH / 2, floorCz)
  leftSkirt.castShadow = true
  leftSkirt.receiveShadow = true
  interiorGroup.add(leftSkirt)

  // Окно на задней стене: яркий эмиссивный плоский свет + белая рама
  const winW = Math.min(1.4, floorW * 0.3)
  const winH = Math.min(1.5, wallH * 0.5)
  const winY = Math.min(1.5, wallH - winH)
  const winCx = floorCx + (maxX - minX) * 0.2
  const win = new THREE.Mesh(
    new THREE.PlaneGeometry(winW, winH),
    new THREE.MeshBasicMaterial({ color: theme.windowLight }),
  )
  win.position.set(winCx, winY + winH / 2, backZ + 0.01)
  interiorGroup.add(win)

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xFFFFFF,
    roughness: 0.5,
    metalness: 0,
  })
  const frameT = 0.045
  const frameParts: Array<[number, number, number, number]> = [
    [winW + frameT * 2, frameT, winCx, winY + winH + frameT / 2],
    [winW + frameT * 2, frameT, winCx, winY - frameT / 2],
    [frameT, winH, winCx - winW / 2 - frameT / 2, winY + winH / 2],
    [frameT, winH, winCx + winW / 2 + frameT / 2, winY + winH / 2],
  ]
  for (const [fw, fh, fx, fy] of frameParts) {
    const frame = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.03), frameMat)
    frame.position.set(fx, fy, backZ + 0.02)
    frame.castShadow = true
    interiorGroup.add(frame)
  }

  // Фартук: кафель между столешницей (0.85 м) и низом навесных (1.40 м).
  const tiles = cachedTexture('tiles', () => makeTileTexture())
  if (tiles) {
    tiles.repeat.set(6, 1)
    tiles.anisotropy = renderer.capabilities.getMaxAnisotropy()
    const backsplash = new THREE.Mesh(
      new THREE.PlaneGeometry(maxX - minX, 0.55),
      new THREE.MeshPhysicalMaterial({
        map: tiles,
        roughness: 0.15,
        metalness: 0,
        clearcoat: 0.4,
        clearcoatRoughness: 0.2,
      }),
    )
    backsplash.position.set(floorCx, 0.85 + 0.55 / 2, backZ + 0.005)
    interiorGroup.add(backsplash)
  }
}

const ROLE_COLORS: Record<VisualRole, number> = {
  body: 0xD4A574,
  back: 0xBC8F5E,
  front: 0xE3BE96,
  handle: 0x4B5563,
  steel: 0xB8BEC4,
  glass: 0x1A1D21,
  enamel: 0xF2F1EC,
  counter: 0x9CA3AF,
}
const HIGHLIGHT_COLOR = 0x2563EB

function createMaterial(role: VisualRole): THREE.MeshStandardMaterial {
  if (!getRenderModeStrategy(props.mode).usePhysicalMaterials) {
    return new THREE.MeshStandardMaterial({
      color: ROLE_COLORS[role],
      roughness: 0.75,
      metalness: 0.05,
    })
  }
  const material = materialForRole(
    projectStore.project.materials,
    role,
    projectStore.project.settings.defaultMaterialId,
    projectStore.project.settings.countertopMaterialId,
  )
  const params = pbrParamsForRole(role, material)
  const mat = new THREE.MeshPhysicalMaterial({
    color: params.metalness > 0.5 ? 0xFFFFFF : params.color,
    roughness: params.roughness,
    metalness: params.metalness,
    // Глянцевые фасады (акрил/стекло) — выраженный clearcoat, МДФ — лёгкий,
    // матовый ЛДСП — без лакового слоя.
    clearcoat: role === 'front' ? Math.max(0, (0.6 - params.roughness) * 1.1) : 0,
    clearcoatRoughness: 0.18,
    envMapIntensity: params.metalness > 0.5 ? 1.15 : 0.85,
  })
  if (params.textured) {
    const grain = projectStore.project.settings.grainDirection
    const tex = cachedTexture(
      `ldsp-${params.color}-${grain}`,
      () => makeLdspTexture(params.color, grain),
    )
    if (tex) {
      tex.repeat.set(2, 2)
      mat.map = tex
      mat.color.setHex(0xFFFFFF)
    }
  }
  return mat
}

/** Remove and dispose all panel meshes of a module group (keeps the outline edges). */
function disposeParts(group: THREE.Group) {
  const parts = group.userData.parts as THREE.Mesh[] | undefined
  if (parts) {
    for (const mesh of parts) {
      group.remove(mesh)
      mesh.geometry.dispose()
    }
  }
  const materials = group.userData.materials as THREE.Material[] | undefined
  if (materials) {
    for (const mat of materials) mat.dispose()
  }
  group.userData.parts = []
  group.userData.materials = []
}

/**
 * Rebuild the module's panel meshes from its type, dimensions and parameters.
 * `skipCounter` — модуль входит в ряд единой столешницы: пер-модульная плита
 * не рендерится, вместо неё рисуется контур ряда (см. rebuildCounterSlabs).
 */
function buildParts(group: THREE.Group, mod: Module, skipCounter = false) {
  disposeParts(group)
  const strategy = getRenderModeStrategy(props.mode)
  const materialsByRole = new Map<VisualRole, THREE.MeshStandardMaterial>()
  const materials: THREE.MeshStandardMaterial[] = []
  const parts: THREE.Mesh[] = []
  const allBoxes = buildModuleVisuals(mod)
  const boxes = skipCounter ? allBoxes.filter(b => b.role !== 'counter') : allBoxes
  group.userData.boxes = boxes
  for (const b of boxes) {
    let material = materialsByRole.get(b.role)
    if (!material) {
      material = createMaterial(b.role)
      materialsByRole.set(b.role, material)
      materials.push(material)
    }
    // В фотореализме панели имеют скруглённые кромки (как реальный ЛДСП/МДФ),
    // в схематичном режиме — строгий BoxGeometry.
    const w = b.width / 1000
    const h = b.height / 1000
    const d = b.depth / 1000
    const geometry: THREE.BufferGeometry = strategy.useRoundedPanels
      ? roundedBox(w, h, d)
      : new THREE.BoxGeometry(w, h, d)
    const mesh = new THREE.Mesh(geometry, material)
    mesh.position.set(b.x / 1000, b.y / 1000, b.z / 1000)
    mesh.rotation.y = b.rotationY ?? 0
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.moduleId = mod.id
    group.add(mesh)
    parts.push(mesh)
  }
  group.userData.parts = parts
  group.userData.materials = materials
}

/**
 * Единая столешница на ряд модулей: геометрия перестраивается только при
 * изменении габаритов ряда, позиция — каждый sync (перетаскивание модулей).
 */
function rebuildCounterSlabs(runs: CounterRun[]) {
  if (!scene)
    return
  const materialKey = materialSignature()
  const seen = new Set<string>()
  for (const run of runs) {
    seen.add(run.id)
    const boundsKey = [
      run.centerX,
      run.centerZ,
      run.topY,
      run.width,
      run.depth,
      run.thickness,
    ].join('|')
    let mesh = counterSlabs.get(run.id)
    if (!mesh) {
      const geo = new THREE.BoxGeometry(
        run.width / 1000,
        run.thickness / 1000,
        run.depth / 1000,
      )
      mesh = new THREE.Mesh(geo, createMaterial('counter'))
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.boundsKey = ''
      mesh.userData.materialKey = materialKey
      counterSlabs.set(run.id, mesh)
      scene.add(mesh)
    }
    if (mesh.userData.materialKey !== materialKey) {
      mesh.userData.materialKey = materialKey
      ;(mesh.material as THREE.Material | undefined)?.dispose()
      mesh.material = createMaterial('counter')
    }
    if (mesh.userData.boundsKey !== boundsKey) {
      mesh.userData.boundsKey = boundsKey
      mesh.geometry?.dispose()
      mesh.geometry = new THREE.BoxGeometry(
        run.width / 1000,
        run.thickness / 1000,
        run.depth / 1000,
      )
    }
    mesh.position.set(
      run.centerX / 1000,
      (run.topY - run.thickness / 2) / 1000,
      run.centerZ / 1000,
    )
  }
  for (const [id, mesh] of counterSlabs) {
    if (seen.has(id))
      continue
    scene.remove(mesh)
    mesh.geometry?.dispose()
    ;(mesh.material as THREE.Material | undefined)?.dispose()
    counterSlabs.delete(id)
  }
}

/** RoundedBoxGeometry с безопасным радиусом: не больше половины минимальной стороны. */
function roundedBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const radius = Math.min(0.004, Math.min(w, h, d) / 2 - 1e-4)
  if (radius <= 1e-4)
    return new THREE.BoxGeometry(w, h, d)
  return new RoundedBoxGeometry(w, h, d, 2, radius)
}
function applyHighlight(group: THREE.Group, selected: boolean) {
  const materials = group.userData.materials as
    THREE.MeshStandardMaterial[] | undefined
  if (materials) {
    for (const mat of materials) {
      mat.emissive.setHex(selected ? HIGHLIGHT_COLOR : 0x000000)
      mat.emissiveIntensity = selected ? 0.35 : 0
    }
  }
  const edges = group.userData.edges as THREE.LineSegments
  const lineMat = edges.material as THREE.LineBasicMaterial | undefined
  if (lineMat)
    lineMat.color.setHex(selected ? 0x1D4ED8 : 0x92400E)
}

/** Подпись материалов проекта: смена декора/столешницы перестраивает меши. */
function materialSignature(): string {
  const { settings, materials } = projectStore.project
  const list = materials
    .map(m => `${m.id}:${m.type}:${m.color ?? ''}:${m.thickness}`)
    .join(',')
  return [
    settings.defaultMaterialId,
    settings.countertopMaterialId,
    settings.grainDirection,
    list,
  ].join('|')
}

/**
 * Reconcile scene objects with the store modules in place:
 * geometries are rebuilt only when dimensions or layout parameters change,
 * transforms are updated every sync (cheap), so drag gestures don't churn
 * GPU resources.
 */
function syncModules() {
  const materialsKey = materialSignature()
  if (!scene)
    return

  const seen = new Set<string>()
  moduleMeshes.length = 0
  const allSpecs: OpeningSpec[] = []

  // Ряды единой столешницы: модули ряда не рисуют собственную плиту.
  const runs = buildCounterRuns(projectStore.modules)
  const runModuleIds = new Set<string>()
  for (const run of runs) {
    for (const id of run.moduleIds)
      runModuleIds.add(id)
  }

  projectStore.modules.forEach((mod) => {
    seen.add(mod.id)
    let group = moduleObjects.get(mod.id)
    if (!group) {
      group = new THREE.Group()
      const edges = new THREE.LineSegments()
      edges.visible = getRenderModeStrategy(props.mode).showEdges
      group.add(edges)
      group.userData.edges = edges
      group.userData.visualKey = ''
      group.userData.dimsKey = ''
      group.userData.parts = []
      group.userData.materials = []
      moduleObjects.set(mod.id, group)
      scene.add(group)
    }

    const edges = group.userData.edges as THREE.LineSegments

    // Panel meshes depend on type, dimensions, layout parameters,
    // участия в ряду единой столешницы и выбранных материалов проекта.
    const key = `${visualKey(mod)}${runModuleIds.has(mod.id) ? '|run' : ''}|${materialsKey}`
    if (group.userData.visualKey !== key) {
      group.userData.visualKey = key
      buildParts(group, mod, runModuleIds.has(mod.id))
    }
    for (const part of group.userData.parts as THREE.Mesh[])
      moduleMeshes.push(part)

    // Подвижные элементы модуля (двери/створки/ящики) для анимации.
    const specs = collectModuleOpenings(mod)
    group.userData.openings = specs
    allSpecs.push(...specs)

    // Bounding-box outline only depends on dimensions.
    const dims = mod.dimensions
    const dimsKey = `${dims.width}x${dims.height}x${dims.depth}`
    if (group.userData.dimsKey !== dimsKey) {
      group.userData.dimsKey = dimsKey
      const boxGeo = new THREE.BoxGeometry(
        dims.width / 1000,
        dims.height / 1000,
        dims.depth / 1000,
      )
      const edgeGeo = new THREE.EdgesGeometry(boxGeo)
      boxGeo.dispose();
      (edges.geometry as THREE.BufferGeometry | undefined)?.dispose()
      edges.geometry = edgeGeo
    }

    // Selection appearance
    applyHighlight(group, projectStore.selectedModuleIds.includes(mod.id))

    // Transform: X/Z are horizontal (mm → m), Y is elevation above the floor.
    group.position.set(
      mod.position.x / 1000,
      dims.height / 2000 + mod.position.y / 1000,
      mod.position.z / 1000,
    )
    group.rotation.y = THREE.MathUtils.degToRad(mod.rotation?.y ?? 0)
  })

  rebuildCounterSlabs(runs)

  // Drop modules removed from the store
  for (const [id, group] of moduleObjects) {
    if (seen.has(id))
      continue
    scene.remove(group)
    disposeParts(group)
    const edges = group.userData.edges as THREE.LineSegments
    edges.geometry?.dispose();
    (edges.material as THREE.Material | undefined)?.dispose()
    moduleObjects.delete(id)
  }

  // Регистрируем подвижные элементы в сторе только при реальном изменении
  // набора/подписей, чтобы не дёргать реактивность на каждый sync.
  const sig = allSpecs
    .map(s => `${s.key}|${s.moduleName}|${s.label}|${s.maxAngleDeg ?? ''}|${s.travelMm ?? ''}|${s.hingeSide ?? ''}|${s.boxIndexes.join(',')}`)
    .join('\n')
  if (sig !== openingsSig) {
    openingsSig = sig
    animationStore.register(allSpecs)
  }
  applyOpeningTransforms()
  rebuildInterior()
  needsRender = true
}

function updatePointerNdc(e: PointerEvent) {
  const rect = renderer.domElement.getBoundingClientRect()
  pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1
  pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1
}

function pickModule(): string | null {
  raycaster.setFromCamera(pointerNdc, camera)
  const hits = raycaster.intersectObjects(moduleMeshes, false)
  const first = hits[0]
  if (first)
    return first.object.userData.moduleId as string
  return null
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || !renderer)
    return
  updatePointerNdc(e)
  const id = pickModule()
  if (id) {
    const ctrl = e.ctrlKey || e.metaKey
    const inMultiSelection
      = projectStore.selectedModuleIds.includes(id)
        && projectStore.selectedModuleIds.length > 1
    if (ctrl) {
      // Ctrl/Cmd-клик меняет состав выделения; перетаскивание не запускаем.
      projectStore.toggleModuleSelection(id)
      dragModuleId = null
      dragGroupOrigins = []
      pendingDeselect = false
      return
    }
    // Одиночный клик по уже множественно выделенному модулю сохраняет
    // группу (запуск группового перетаскивания), иначе сводит выделение к одному.
    if (!inMultiSelection)
      projectStore.setCurrentModule(id)
    dragModuleId = id
    dragGroupOrigins = projectStore.selectedModuleIds
      .map(sid => projectStore.modules.find(m => m.id === sid))
      .filter((m): m is NonNullable<typeof m> => Boolean(m))
      .map(m => ({ id: m.id, x: m.position.x, y: m.position.y, z: m.position.z }))
    dragOriginY = projectStore.modules.find(m => m.id === id)?.position.y ?? 0
    dragStartX = e.clientX
    dragStartY = e.clientY
    dragMoved = false
    pendingDeselect = false
    // Отключаем контролы здесь (фаза capture, до bubbler'а OrbitControls) —
    // перетаскивание модуля подавляет орбиту камеры.
    controls.enabled = false
    renderer.domElement.style.cursor = 'grabbing'
    renderer.domElement.setPointerCapture(e.pointerId)
  } else {
    pendingDeselect = true
    dragModuleId = null
    dragStartX = e.clientX
    dragStartY = e.clientY
  }
}

function onPointerMove(e: PointerEvent) {
  if (!renderer)
    return

  if (dragModuleId) {
    if (
      !dragMoved
      && Math.abs(e.clientX - dragStartX) + Math.abs(e.clientY - dragStartY)
      < DRAG_THRESHOLD_PX
    ) {
      return
    }
    dragMoved = true
    updatePointerNdc(e)
    raycaster.setFromCamera(pointerNdc, camera)
    if (raycaster.ray.intersectPlane(dragPlane, planeHit)) {
      const x = snapMm(planeHit.x * 1000, e.shiftKey)
      const z = snapMm(planeHit.z * 1000, e.shiftKey)
      // Magnets win over the grid: align edges/centers to neighbours and walls.
      // Магниты игнорируют весь выделенный набор — цель snapping только
      // для невыделенных соседей.
      const others = projectStore.modules
        .filter(m => !projectStore.selectedModuleIds.includes(m.id))
        .map(toSnapBox)
      if (dragGroupOrigins.length > 1) {
        // Групповое перетаскивание: захватчик притягивается магнитами,
        // остальная группа едет на той же дельте одним шагом undo.
        const grabbed = dragGroupOrigins.find(g => g.id === dragModuleId)
        const dragged = projectStore.modules.find(m => m.id === dragModuleId)
        let dx = 0
        let dz = 0
        if (grabbed && dragged && others.length > 0) {
          const mag = magnetSnap(
            toSnapBox({
              position: { ...dragged.position, x, z },
              dimensions: dragged.dimensions,
            }),
            others,
            { axes: { x: true, z: true } },
          )
          dx = mag.x - grabbed.x
          dz = mag.z - grabbed.z
        }
        projectStore.moveModules(
          dragGroupOrigins.map(g => ({
            id: g.id,
            position: { x: g.x + dx, y: g.y, z: g.z + dz },
          })),
          'move-group',
        )
      } else {
        const dragged = projectStore.modules.find(m => m.id === dragModuleId)
        if (dragged) {
          const mag = magnetSnap(
            toSnapBox({
              position: { ...dragged.position, x, z },
              dimensions: dragged.dimensions,
            }),
            others,
            { axes: { x: true, z: true } },
          )
          projectStore.moveModule(dragModuleId, {
            x: mag.x,
            y: dragOriginY,
            z: mag.z,
          })
        } else {
          projectStore.moveModule(dragModuleId, { x, y: dragOriginY, z })
        }
      }
    }
    return
  }

  // Hover cursor feedback
  updatePointerNdc(e)
  renderer.domElement.style.cursor = pickModule() ? 'grab' : ''
}

function finishDrag() {
  if (!dragModuleId)
    return
  renderer.domElement.style.cursor = ''
  controls.enabled = true
  // Autosave to the cloud is debounced inside updateModule — nothing to flush here.
  dragModuleId = null
  dragGroupOrigins = []
  dragMoved = false
}

function onPointerUp(e: PointerEvent) {
  if (dragModuleId) {
    finishDrag()
    return
  }
  // Click on empty space (no orbit movement) deselects.
  if (pendingDeselect) {
    pendingDeselect = false
    const moved
      = Math.abs(e.clientX - dragStartX) + Math.abs(e.clientY - dragStartY)
        >= DRAG_THRESHOLD_PX
    if (!moved && projectStore.currentModuleId)
      projectStore.setCurrentModule(null)
  }
}

function onPointerCancel() {
  if (dragModuleId)
    finishDrag()
  pendingDeselect = false
}

function onResize() {
  if (!container.value || !camera || !renderer)
    return
  const w = container.value.clientWidth
  const h = container.value.clientHeight
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  renderer.setSize(w, h)
  composer?.setSize(w, h)
  needsRender = true
}

watch(() => projectStore.modules, syncModules, { deep: true })
watch(() => [projectStore.project.materials, projectStore.project.settings], syncModules, { deep: true })
watch(() => projectStore.selectedModuleIds, syncModules)
watch(() => props.mode, () => {
  setupPostprocessing()
  applyMode()
})

/** Снимок текущего вида в PNG (data URL) — для кнопки «Снимок» в тулбаре. */
function screenshot(): string | null {
  if (!renderer)
    return null
  renderFrame()
  return renderer.domElement.toDataURL('image/png')
}

defineExpose({ screenshot })

onMounted(() => {
  initScene()
  syncModules()
  window.addEventListener('resize', onResize)
  // Capture phase: run before OrbitControls so a drag on a module suppresses orbiting.
  renderer.domElement.addEventListener('pointerdown', onPointerDown, true)
  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('pointercancel', onPointerCancel)
})

onUnmounted(() => {
  cancelAnimationFrame(animationId)
  window.removeEventListener('resize', onResize)
  if (renderer) {
    renderer.domElement.removeEventListener('pointerdown', onPointerDown, true)
    renderer.domElement.removeEventListener('pointermove', onPointerMove)
    renderer.domElement.removeEventListener('pointerup', onPointerUp)
    renderer.domElement.removeEventListener('pointercancel', onPointerCancel)
  }
  for (const tex of textureCache.values())
    tex?.dispose()
  textureCache.clear()
  disposePostprocessing()
  envTexture?.dispose()
  pmrem?.dispose()
  controls?.dispose()
  renderer?.dispose()
})
</script>

<template>
  <div ref="container" class="canvas-container" />
</template>
