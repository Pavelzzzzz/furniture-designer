<script setup lang="ts">
import type { OpeningSpec } from '@/engine/animation/openings'
import type { SpringState } from '@/engine/animation/spring'
import type { VisualBox, VisualRole } from '@/engine/cabinet/visuals'
import type { DecorItem, Module } from '@/engine/model/project'
import type { RenderMode } from '@/engine/render/mode'
import type { PlanPoint, RoomConfig, RoomOpening } from '@/engine/room/room'
import type { ToneMappingOption } from '@/stores/renderPrefs'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { applyOpening, collectModuleOpenings } from '@/engine/animation/openings'
import { createSpring, stepSpring } from '@/engine/animation/spring'
import { buildCounterRuns, type CounterRun } from '@/engine/cabinet/counterRuns'
import { buildModuleVisuals, visualKey } from '@/engine/cabinet/visuals'
import { decorModel } from '@/engine/decor/catalog'
import { getRenderModeStrategy } from '@/engine/render/mode'
import { defaultInteriorTheme, materialForRole, pbrParamsForRole } from '@/engine/render/photoreal'
import { resolvePostprocessorsForMode } from '@/engine/render/postprocessors'
import { makeLdspTexture, makeParquetTexture, makeTileTexture } from '@/engine/render/textures'
import { edgeSegment, lightingRig } from '@/engine/room/room'
import { magnetSnap, toSnapBox } from '@/engine/snap'
import { t } from '@/i18n'
import { useAnimationStore } from '@/stores/animation'
import { useProjectStore } from '@/stores/project'
import { useRenderPrefsStore } from '@/stores/renderPrefs'

const props = withDefaults(defineProps<{ mode?: RenderMode }>(), {
  mode: 'photoreal',
})

const emit = defineEmits<{
  (e: 'ruler', distanceMm: number): void
}>()

const container = ref<HTMLDivElement | null>(null)
const projectStore = useProjectStore()
const animationStore = useAnimationStore()
const renderPrefsStore = useRenderPrefsStore()
const rulerLabel = ref('')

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

// --- студийный свет (интенсивности меняются сценарием освещения комнаты) ---
const studioLights = {
  ambient: null as THREE.AmbientLight | null,
  key: null as THREE.DirectionalLight | null,
  fill: null as THREE.DirectionalLight | null,
  rim: null as THREE.DirectionalLight | null,
  hemi: null as THREE.HemisphereLight | null,
}

// --- декор сцены ---
let decorGroup: THREE.Group | null = null
let decorKey = ''

// --- навигация: орбита / полёт от первого лица ---
type NavigationMode = 'orbit' | 'walk'
let navigationMode: NavigationMode = 'orbit'
let walkYaw = 0
let walkPitch = 0
let walkDragging = false
let lastWalkX = 0
let lastWalkY = 0
let lastWalkTime = 0
const walkKeys = new Set<string>()
let walkInputForward = 0
let walkInputStrafe = 0
const WALK_EYE_HEIGHT = 1.6
const WALK_SPEED = 2.4

// --- линейка (два клика по сцене) ---
let rulerActive = false
const rulerPoints: THREE.Vector3[] = []
let rulerGroup: THREE.Group | null = null

// --- picking / dragging ---
const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
/** Visual objects per module id (Group holds box mesh + edge lines). */
const moduleObjects = new Map<string, THREE.Group>()
/** Flat list of box meshes used as raycast targets; rebuilt on every sync. */
const moduleMeshes: THREE.Mesh[] = []
/** Единая плита столешницы на ряд модулей (ключ — id ряда). */
const counterSlabs = new Map<string, THREE.Mesh>()

/** Floor plane (y = 0) that ruler pick gestures intersect against. */
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)

let dragModuleId: string | null = null
/** Начальные позиции всех модулей тащимой группы (групповое перетаскивание). */
let dragGroupOrigins: Array<{ id: string, x: number, y: number, z: number }> = []
let dragOriginY = 0
let dragStartX = 0
/** Перевод пикселей курсора в горизонтальное перемещение на глубине модуля. */
const dragMoveForward = new THREE.Vector3(0, 0, -1)
const dragMoveRight = new THREE.Vector3(1, 0, 0)
let dragWorldPerPx = 0.005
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
  renderer.domElement.style.touchAction = 'none'
  container.value.appendChild(renderer.domElement)

  // IBL-окружение (RoomEnvironment через PMREM) — reflections на металле/глянце
  pmrem = new THREE.PMREMGenerator(renderer)
  envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture

  // Controls
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  // Тач: один палец — вращение, два — масштаб/панорама.
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
  controls.target.set(0, 1, 0)
  controls.update()

  // Lights — мягкий студийный свет + тёплый контровый
  const ambient = new THREE.AmbientLight(0xFFF7ED, 0.32)
  scene.add(ambient)
  studioLights.ambient = ambient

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
  studioLights.key = keyLight

  // Мягкая заполняющая тень с холодноватым оттенком
  const fillLight = new THREE.DirectionalLight(0xE6F0FF, 0.4)
  fillLight.position.set(-5, 4, -3)
  scene.add(fillLight)
  studioLights.fill = fillLight

  // Контровой/подсветка фасадов сзади-сбоку
  const rimLight = new THREE.DirectionalLight(0xFFE8CC, 0.35)
  rimLight.position.set(-3, 3, 6)
  scene.add(rimLight)
  studioLights.rim = rimLight

  // Верхний полусвет для мягкости
  const hemi = new THREE.HemisphereLight(0xFFF6E9, 0xD8CDBA, 0.18)
  hemi.position.set(0, 10, 0)
  scene.add(hemi)
  studioLights.hemi = hemi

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

  // Декор сцены (растения, посуда) — отдельный визуальный слой
  decorGroup = new THREE.Group()
  scene.add(decorGroup)

  // Линейка
  rulerGroup = new THREE.Group()
  scene.add(rulerGroup)

  setupPostprocessing()
  applyMode()
  applyRenderSettings()
  animate()
}

function animate() {
  animationId = requestAnimationFrame(animate)
  let dirty = needsRender
  if (stepOpeningAnimation()) {
    applyOpeningTransforms()
    dirty = true
  }
  if (navigationMode === 'walk') {
    if (stepWalk())
      dirty = true
  } else if (controls.update()) {
    // OrbitControls.update() возвращает true, пока камера меняется (damping).
    dirty = true
  }
  if (dirty) {
    renderFrame()
    needsRender = false
  }
}

function clampWalkPosition() {
  if (!camera)
    return
  camera.position.y = WALK_EYE_HEIGHT
  const room = projectStore.project.room
  if (room.enabled) {
    const mx = room.width / 2000 - 0.25
    const mz = room.depth / 2000 - 0.25
    camera.position.x = Math.min(Math.max(camera.position.x, -mx), mx)
    camera.position.z = Math.min(Math.max(camera.position.z, -mz), mz)
  }
}

/** Шаг режима «Полёт»: WASD/стрелки + обзор перетаскиванием. */
function stepWalk(): boolean {
  if (!camera)
    return false
  const now = performance.now()
  const dt = lastWalkTime ? Math.min((now - lastWalkTime) / 1000, 0.1) : 0
  lastWalkTime = now
  const forward = (walkKeys.has('w') || walkKeys.has('arrowup') ? 1 : 0)
    - (walkKeys.has('s') || walkKeys.has('arrowdown') ? 1 : 0)
    + walkInputForward
  const strafe = (walkKeys.has('d') || walkKeys.has('arrowright') ? 1 : 0)
    - (walkKeys.has('a') || walkKeys.has('arrowleft') ? 1 : 0)
    + walkInputStrafe
  camera.rotation.order = 'YXZ'
  camera.rotation.y = walkYaw
  camera.rotation.x = walkPitch
  camera.rotation.z = 0
  if (!forward && !strafe)
    return walkDragging
  const speed = WALK_SPEED * (walkKeys.has('shift') ? 1.8 : 1) * dt
  if (speed <= 0)
    return true
  const sin = Math.sin(walkYaw)
  const cos = Math.cos(walkYaw)
  // Камера смотрит вдоль -Z, повёрнутого на yaw.
  const dirX = -sin
  const dirZ = -cos
  const rightX = cos
  const rightZ = -sin
  camera.position.x += (dirX * forward + rightX * strafe) * speed
  camera.position.z += (dirZ * forward + rightZ * strafe) * speed
  clampWalkPosition()
  return true
}

function onWalkKeyDown(e: KeyboardEvent) {
  if (navigationMode !== 'walk')
    return
  const el = e.target as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable))
    return
  const key = e.key.toLowerCase() === 'shift' ? 'shift' : e.key.toLowerCase()
  if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(key)) {
    walkKeys.add(key)
    if (key.startsWith('arrow'))
      e.preventDefault()
    needsRender = true
  }
}

function onWalkKeyUp(e: KeyboardEvent) {
  const key = e.key.toLowerCase() === 'shift' ? 'shift' : e.key.toLowerCase()
  walkKeys.delete(key)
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
    if (renderPrefsStore.prefs.bloom && props.mode === 'photoreal') {
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(w, h),
        0.35,
        0.45,
        0.85,
      )
      c.addPass(bloom)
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
    gridHelper.visible = strategy.showGrid && renderPrefsStore.prefs.showGrid
  if (axesHelper)
    axesHelper.visible = strategy.showAxes
  if (interiorGroup)
    interiorGroup.visible = strategy.showInterior && renderPrefsStore.prefs.showRoom
  if (decorGroup)
    decorGroup.visible = renderPrefsStore.prefs.showDecor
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
  applyRoomLighting()
  syncModules()
  applyRenderSettings()
}

const TONE_MAPPING_BY_PREF: Record<ToneMappingOption, THREE.ToneMapping> = {
  aces: THREE.ACESFilmicToneMapping,
  reinhard: THREE.ReinhardToneMapping,
  linear: THREE.LinearToneMapping,
  none: THREE.NoToneMapping,
}

/** Настройки качества/тоносъёмки/слоёв (панель «Рендер»). */
function applyRenderSettings() {
  if (!scene || !renderer)
    return
  const strategy = getRenderModeStrategy(props.mode)
  const prefs = renderPrefsStore.prefs

  renderer.toneMapping = TONE_MAPPING_BY_PREF[prefs.toneMapping]
  renderer.toneMappingExposure = strategy.toneMappingExposure

  const wantedRatio = prefs.resolution === '1x'
    ? 1
    : prefs.resolution === '2x'
      ? 2
      : Math.min(window.devicePixelRatio, 2)
  if (Math.abs(renderer.getPixelRatio() - wantedRatio) > 0.01) {
    renderer.setPixelRatio(wantedRatio)
    composer?.setPixelRatio(wantedRatio)
    onResize()
  }

  if (gridHelper)
    gridHelper.visible = strategy.showGrid && prefs.showGrid
  if (interiorGroup)
    interiorGroup.visible = strategy.showInterior && prefs.showRoom
  if (decorGroup)
    decorGroup.visible = prefs.showDecor
  if (groundMesh)
    groundMesh.visible = strategy.showGround

  for (const [id, group] of moduleObjects) {
    const mod = projectStore.modules.find(m => m.id === id)
    group.visible = prefs.showAppliances || mod?.type !== 'appliance'
    const materials = group.userData.materials as THREE.MeshStandardMaterial[] | undefined
    if (materials) {
      for (const mat of materials)
        mat.wireframe = prefs.wireframe
    }
    const edges = group.userData.edges as THREE.LineSegments | undefined
    if (edges)
      edges.visible = strategy.showEdges
  }
  for (const mesh of counterSlabs.values()) {
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined
    if (mat)
      mat.wireframe = prefs.wireframe
  }
  needsRender = true
}

/** Перестроить слой декора (растения, посуда) по project.decor. */
function syncDecor() {
  if (!decorGroup)
    return
  const decor = projectStore.project.decor
  const key = `${props.mode}|${JSON.stringify(decor)}`
  if (key === decorKey)
    return
  decorKey = key
  disposeGroupChildren(decorGroup)
  for (const item of decor)
    decorGroup.add(buildDecorMesh(item))
  decorGroup.visible = renderPrefsStore.prefs.showDecor
}

function buildDecorMesh(item: DecorItem): THREE.Object3D {
  const model = decorModel(item.kind)
  const group = new THREE.Group()
  const standard = (color: number, roughness = 0.7, metalness = 0) =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness })
  switch (item.kind) {
    case 'plant': {
      const pot = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.09, 0.22, 16),
        standard(0xB86B4B, 0.8),
      )
      pot.position.y = 0.11
      group.add(pot)
      const leaves = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.2, 1),
        standard(0x4E7A4A, 0.85),
      )
      leaves.position.y = 0.4
      group.add(leaves)
      const leaves2 = new THREE.Mesh(
        new THREE.IcosahedronGeometry(0.13, 0),
        standard(0x5E8C55, 0.85),
      )
      leaves2.position.set(0.1, 0.52, 0.05)
      group.add(leaves2)
      break
    }
    case 'vase': {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.05, 0.085, 0.3, 18),
        standard(0x7C9A92, 0.3, 0.1),
      )
      body.position.y = 0.15
      group.add(body)
      const neck = new THREE.Mesh(
        new THREE.CylinderGeometry(0.035, 0.05, 0.06, 16),
        standard(0x7C9A92, 0.3, 0.1),
      )
      neck.position.y = 0.33
      group.add(neck)
      break
    }
    case 'board': {
      const shape = new THREE.Mesh(
        new THREE.BoxGeometry(0.38, 0.025, 0.26),
        standard(0xA97C50, 0.65),
      )
      shape.position.y = 0.0125
      group.add(shape)
      break
    }
    case 'kettle': {
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.09, 0.1, 0.2, 20),
        standard(0xB8BEC4, 0.25, 0.9),
      )
      body.position.y = 0.1
      group.add(body)
      const lid = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2),
        standard(0x2F3437, 0.4),
      )
      lid.position.y = 0.2
      group.add(lid)
      const spout = new THREE.Mesh(
        new THREE.CylinderGeometry(0.02, 0.035, 0.12, 10),
        standard(0xB8BEC4, 0.25, 0.9),
      )
      spout.position.set(0.1, 0.14, 0)
      spout.rotation.z = -0.7
      group.add(spout)
      break
    }
    case 'bowl': {
      const bowl = new THREE.Mesh(
        new THREE.CylinderGeometry(0.15, 0.1, 0.1, 20),
        standard(0xE7E2DA, 0.4),
      )
      bowl.position.y = 0.05
      group.add(bowl)
      const fruits: Array<[number, number, number, number]> = [
        [-0.05, 0.13, 0.02, 0xD9822B],
        [0.06, 0.12, -0.03, 0x9AAE3B],
        [0.0, 0.15, -0.07, 0xC0392B],
      ]
      for (const [fx, fy, fz, color] of fruits) {
        const fruit = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 10), standard(color, 0.6))
        fruit.position.set(fx, fy, fz)
        group.add(fruit)
      }
      break
    }
    default:
      break
  }
  group.position.set(item.x / 1000, item.y / 1000, item.z / 1000)
  group.rotation.y = THREE.MathUtils.degToRad(item.rotationY)
  if (model)
    group.userData.size = model.size
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.receiveShadow = true
      child.castShadow = false
    }
  })
  return group
}

function hexColor(value: string, fallback: number): number {
  const parsed = Number.parseInt(value.replace('#', ''), 16)
  return Number.isFinite(parsed) ? parsed : fallback
}

function disposeGroupChildren(group: THREE.Group) {
  for (const child of [...group.children]) {
    group.remove(child)
    const mesh = child as THREE.Mesh
    mesh.geometry?.dispose?.()
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
    if (Array.isArray(mat))
      mat.forEach(m => m.dispose())
    else
      mat?.dispose?.()
  }
}

/** Стена комнаты с проёмами: прямоугольник shape с вырезами под окна и двери. */
function wallShapeGeometry(length: number, height: number, openings: RoomOpening[]): THREE.ShapeGeometry {
  const shape = new THREE.Shape()
  shape.moveTo(0, 0)
  shape.lineTo(length, 0)
  shape.lineTo(length, height)
  shape.lineTo(0, height)
  shape.closePath()
  for (const o of openings) {
    const x0 = Math.min(Math.max(o.offset / 1000, 0), length)
    const x1 = Math.min(Math.max((o.offset + o.width) / 1000, x0 + 0.01), length)
    const y0 = Math.min(Math.max(o.sill / 1000, 0), height)
    const y1 = Math.min(Math.max((o.sill + o.height) / 1000, y0 + 0.01), height)
    if (x1 - x0 <= 0.01 || y1 - y0 <= 0.01)
      continue
    const hole = new THREE.Path()
    hole.moveTo(x0, y0)
    hole.lineTo(x1, y0)
    hole.lineTo(x1, y1)
    hole.lineTo(x0, y1)
    hole.closePath()
    shape.holes.push(hole)
  }
  return new THREE.ShapeGeometry(shape)
}

/** Плоскость пола/потолка по произвольному контуру (мм → м). */
function outlineShape(points: readonly PlanPoint[], flipZ: boolean): THREE.Shape {
  const shape = new THREE.Shape()
  points.forEach((p, i) => {
    const x = p.x / 1000
    const y = (flipZ ? -p.z : p.z) / 1000
    if (i === 0)
      shape.moveTo(x, y)
    else
      shape.lineTo(x, y)
  })
  shape.closePath()
  return shape
}

/** Плоскость проёма (стекло окна или полотно двери) в координатах комнаты. */
function addWallOpening(group: THREE.Group, room: RoomConfig, opening: RoomOpening, isDoor: boolean, windowLight: number) {
  const W = room.width / 1000
  const D = room.depth / 1000
  const w = opening.width / 1000
  const h = opening.height / 1000
  const off = opening.offset / 1000
  const y = opening.sill / 1000 + h / 2
  const seg = room.outline && room.outline.length >= 3
    ? edgeSegment(room.outline, opening.edge ?? 0)
    : null
  let x = 0
  let z = 0
  let rotY = 0
  let offsetDir = 1
  if (seg) {
    const dx = seg.x2 - seg.x1
    const dz = seg.z2 - seg.z1
    const len = Math.hypot(dx, dz)
    if (len < 1)
      return
    const t = (opening.offset + opening.width / 2) / len
    const nx = -dz / len
    const nz = dx / len
    // Смещаем плоскость проёма внутрь контура (к его центру).
    const inward = (-((seg.x1 + dx * t) / 1000) * nx - ((seg.z1 + dz * t) / 1000) * nz) >= 0 ? 1 : -1
    x = (seg.x1 + dx * t) / 1000 + inward * nx * 0.014
    z = (seg.z1 + dz * t) / 1000 + inward * nz * 0.014
    rotY = Math.atan2(-dz, dx)
    offsetDir = (Math.sin(rotY) * nx + Math.cos(rotY) * nz) * inward >= 0 ? 1 : -1
  } else {
    switch (opening.wall) {
      case 'back':
        x = -W / 2 + off + w / 2
        z = -D / 2 + 0.014
        break
      case 'front':
        x = -W / 2 + off + w / 2
        z = D / 2 - 0.014
        break
      case 'left':
        x = -W / 2 + 0.014
        z = -D / 2 + off + w / 2
        rotY = Math.PI / 2
        break
      case 'right':
        x = W / 2 - 0.014
        z = -D / 2 + off + w / 2
        rotY = Math.PI / 2
        break
    }
  }

  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xFFFFFF,
    roughness: 0.5,
    metalness: 0,
    side: THREE.DoubleSide,
  })
  const frame = new THREE.Mesh(new THREE.PlaneGeometry(w + 0.09, h + 0.09), frameMat)
  frame.position.set(x, y, z)
  frame.rotation.y = rotY
  const offset = 0.006 * offsetDir
  group.add(frame)

  if (isDoor) {
    const leafMat = new THREE.MeshStandardMaterial({
      color: 0xC7AD8A,
      roughness: 0.62,
      metalness: 0,
      side: THREE.DoubleSide,
    })
    const leaf = new THREE.Mesh(new THREE.PlaneGeometry(w, h), leafMat)
    leaf.position.set(x, y, z)
    leaf.rotation.y = rotY
    leaf.translateZ(offset + 0.004 * offsetDir)
    group.add(leaf)
    // Ручка двери — небольшой тёмный брусок у края полотна.
    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.14, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x4B5563, roughness: 0.3, metalness: 0.8 }),
    )
    handle.position.set(x, 1.05, z)
    handle.rotation.y = rotY
    handle.translateX(w * 0.36)
    handle.translateZ(offset + 0.03 * offsetDir)
    group.add(handle)
    return
  }

  const glassMat = new THREE.MeshBasicMaterial({
    color: windowLight,
    side: THREE.DoubleSide,
  })
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), glassMat)
  glass.position.set(x, y, z)
  glass.rotation.y = rotY
  glass.translateZ(offset + 0.004 * offsetDir)
  group.add(glass)

  // Перекладина рамы (вертикальная и горизонтальная) — читаемый «оконный» силуэт.
  const barMat = new THREE.MeshStandardMaterial({
    color: 0xF8FAFC,
    roughness: 0.5,
    metalness: 0,
    side: THREE.DoubleSide,
  })
  const barV = new THREE.Mesh(new THREE.PlaneGeometry(0.04, h), barMat)
  barV.position.set(x, y, z)
  barV.rotation.y = rotY
  barV.translateZ(offset + 0.008 * offsetDir)
  group.add(barV)
  const barH = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.04), barMat)
  barH.position.set(x, y, z)
  barH.rotation.y = rotY
  barH.translateZ(offset + 0.008 * offsetDir)
  group.add(barH)
}

/** Интерьер по параметрам комнаты проекта (стены, пол, окна, двери, светильники). */
function buildRoomInterior(room: RoomConfig) {
  if (!interiorGroup)
    return
  disposeGroupChildren(interiorGroup)
  const W = room.width / 1000
  const D = room.depth / 1000
  const H = room.height / 1000
  const outline = room.outline && room.outline.length >= 3 ? room.outline : null
  const rig = lightingRig(room.lighting)
  const wallColor = hexColor(room.wallColor, 0xF1EDE4)
  const floorColor = hexColor(room.floorColor, 0xB08968)

  // Пол: паркет / плитка / бетон
  let floorMat: THREE.Material
  if (room.floorStyle === 'parquet') {
    const parquet = cachedTexture(`parquet-${room.floorColor}`, () => makeParquetTexture(floorColor))
    if (parquet) {
      parquet.repeat.set(Math.max(1, W / 2), Math.max(1, D / 2))
      parquet.anisotropy = renderer.capabilities.getMaxAnisotropy()
    }
    floorMat = new THREE.MeshPhysicalMaterial({
      color: 0xFFFFFF,
      map: parquet ?? undefined,
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.12,
      clearcoatRoughness: 0.45,
      envMapIntensity: 0.7,
    })
  } else if (room.floorStyle === 'tile') {
    const tiles = cachedTexture(`tile-${room.floorColor}`, () => makeTileTexture(floorColor))
    if (tiles) {
      tiles.repeat.set(Math.max(1, W / 0.6), Math.max(1, D / 0.6))
      tiles.anisotropy = renderer.capabilities.getMaxAnisotropy()
    }
    floorMat = new THREE.MeshPhysicalMaterial({
      color: 0xFFFFFF,
      map: tiles ?? undefined,
      roughness: 0.2,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.2,
      envMapIntensity: 0.8,
    })
  } else {
    floorMat = new THREE.MeshStandardMaterial({
      color: floorColor,
      roughness: 0.9,
      metalness: 0,
    })
  }
  const floor = new THREE.Mesh(
    outline
      ? new THREE.ShapeGeometry(outlineShape(outline, true))
      : new THREE.PlaneGeometry(W, D),
    floorMat,
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  interiorGroup.add(floor)

  // Стены с вырезами под окна и двери
  const wallMat = new THREE.MeshStandardMaterial({
    color: wallColor,
    roughness: 0.92,
    metalness: 0,
    side: THREE.DoubleSide,
  })
  const allOpenings = [...room.windows, ...room.doors]
  if (outline) {
    for (let i = 0; i < outline.length; i++) {
      const seg = edgeSegment(outline, i)!
      const dx = (seg.x2 - seg.x1) / 1000
      const dz = (seg.z2 - seg.z1) / 1000
      const len = Math.hypot(dx, dz)
      if (len < 0.05)
        continue
      const wall = new THREE.Mesh(
        wallShapeGeometry(len, H, allOpenings.filter(o => (o.edge ?? 0) === i)),
        wallMat,
      )
      wall.position.set((seg.x1 + seg.x2) / 2000, 0, (seg.z1 + seg.z2) / 2000)
      wall.rotation.y = Math.atan2(-dz, dx)
      wall.receiveShadow = true
      interiorGroup.add(wall)
    }
  } else {
    const openingsOn = (wall: RoomOpening['wall']) => allOpenings.filter(o => o.wall === wall)
    const wallDefs: Array<{ openings: RoomOpening[], len: number, pos: [number, number, number], rotY: number }> = [
      { openings: openingsOn('back'), len: W, pos: [-W / 2, 0, -D / 2], rotY: 0 },
      { openings: openingsOn('front'), len: W, pos: [-W / 2, 0, D / 2], rotY: 0 },
      { openings: openingsOn('left'), len: D, pos: [-W / 2, 0, -D / 2], rotY: -Math.PI / 2 },
      { openings: openingsOn('right'), len: D, pos: [W / 2, 0, -D / 2], rotY: -Math.PI / 2 },
    ]
    for (const def of wallDefs) {
      const wall = new THREE.Mesh(wallShapeGeometry(def.len, H, def.openings), wallMat)
      wall.position.set(...def.pos)
      wall.rotation.y = def.rotY
      wall.receiveShadow = true
      interiorGroup.add(wall)
    }
  }

  // Потолок (опционально)
  if (room.showCeiling) {
    const ceiling = new THREE.Mesh(
      outline
        ? new THREE.ShapeGeometry(outlineShape(outline, false))
        : new THREE.PlaneGeometry(W, D),
      new THREE.MeshStandardMaterial({
        color: wallColor,
        roughness: 0.95,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
    )
    ceiling.rotation.x = Math.PI / 2
    ceiling.position.y = H
    interiorGroup.add(ceiling)
  }

  // Проёмы: стёкла окон и полотна дверей
  for (const w of room.windows)
    addWallOpening(interiorGroup, room, w, false, rig.windowColor)
  for (const d of room.doors)
    addWallOpening(interiorGroup, room, d, true, rig.windowColor)

  // Светильники: светящийся корпус + точечный источник по сценарию освещения
  const lit = room.lighting === 'evening'
  const fixtureColor = lit ? 0xFFF2CC : 0xE7E3DA
  for (const light of room.lights) {
    const x = light.x / 1000
    const y = light.y / 1000
    const z = light.z / 1000
    if (light.kind === 'led') {
      const strip = new THREE.Mesh(
        new THREE.BoxGeometry(0.9, 0.025, 0.06),
        new THREE.MeshBasicMaterial({ color: fixtureColor }),
      )
      strip.position.set(x, y, z)
      interiorGroup.add(strip)
    } else {
      const radius = light.kind === 'spot' ? 0.07 : 0.16
      const fixture = new THREE.Mesh(
        new THREE.CylinderGeometry(radius, radius * 0.9, 0.04, 20),
        new THREE.MeshBasicMaterial({ color: fixtureColor }),
      )
      fixture.position.set(x, y - 0.03, z)
      interiorGroup.add(fixture)
    }
    const base = light.kind === 'ceiling' ? 10 : light.kind === 'spot' ? 7 : 4
    const point = new THREE.PointLight(
      0xFFE4BC,
      base * light.intensity * rig.roomLightScale,
      14,
      2,
    )
    point.position.set(
      x,
      Math.max(0.2, y - (light.kind === 'led' ? 0.05 : 0.25)),
      z,
    )
    interiorGroup.add(point)
  }
}

/** Legacy-интерьер (комната отключена): пол/две стены/окно по габариту мебели. */
function buildAutoInterior() {
  if (!interiorGroup)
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
  const key = `auto|${[minX, minZ, maxX, maxZ].map(v => v.toFixed(2)).join('|')}`
  if (key === interiorKey)
    return
  interiorKey = key
  disposeGroupChildren(interiorGroup)

  const theme = defaultInteriorTheme()
  const margin = 0.8
  const wallH = Math.max(maxY + 0.6, 2.7)
  const backZ = minZ - margin
  const leftX = minX - margin
  const floorW = maxX - minX + margin * 2 + 2
  const floorD = maxZ - minZ + margin * 2 + 2
  const floorCx = (minX + maxX) / 2
  const floorCz = (minZ + maxZ) / 2

  const parquet = cachedTexture('parquet', () => makeParquetTexture(theme.floor))
  if (parquet) {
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
}

/** Применить сценарий освещения комнаты к студийным источникам света. */
function applyRoomLighting() {
  if (!scene)
    return
  const room = projectStore.project.room
  const rig = props.mode === 'photoreal' && room.enabled
    ? lightingRig(room.lighting)
    : lightingRig('day')
  if (studioLights.ambient)
    studioLights.ambient.intensity = rig.ambient
  if (studioLights.key)
    studioLights.key.intensity = rig.key
  if (studioLights.fill)
    studioLights.fill.intensity = rig.fill
  if (studioLights.rim)
    studioLights.rim.intensity = rig.rim
  if (studioLights.hemi)
    studioLights.hemi.intensity = rig.hemi
}

/**
 * Перестроить интерьер: по параметрам комнаты проекта (стены, пол, окна,
 * двери, светильники) или legacy-автоинтерьер, если комната отключена.
 * Вызывается из syncModules.
 */
function rebuildInterior() {
  if (!interiorGroup || !getRenderModeStrategy(props.mode).showInterior)
    return
  const room = projectStore.project.room
  if (room.enabled) {
    const key = `room|${JSON.stringify(room)}`
    if (key === interiorKey)
      return
    interiorKey = key
    buildRoomInterior(room)
    return
  }
  buildAutoInterior()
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
  syncDecor()
  applyRenderSettings()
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

/**
 * Пересчитать масштаб «пиксель→мм» и горизонтальный базис по текущей камере.
 * Вызывается и на pointerdown, и на каждом move: если камера изменилась
 * во время перетаскивания (зум/ресайз), модуль всё равно идёт за курсором.
 */
function updateDragScale(origin: { x: number, y: number, z: number }, heightMm: number) {
  if (!camera || !renderer)
    return
  const camForward = new THREE.Vector3()
  camera.getWorldDirection(camForward)
  const center = new THREE.Vector3(
    origin.x / 1000,
    (origin.y + heightMm / 2) / 1000,
    origin.z / 1000,
  )
  const depth = Math.max(center.sub(camera.position).dot(camForward), 0.1)
  dragWorldPerPx
    = (2 * depth * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2))
      / Math.max(renderer.domElement.clientHeight, 1)
  dragMoveForward.set(camForward.x, 0, camForward.z)
  if (dragMoveForward.lengthSq() < 1e-6)
    dragMoveForward.set(0, 0, -1)
  dragMoveForward.normalize()
  dragMoveRight.crossVectors(dragMoveForward, camera.up).normalize()
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || !e.isPrimary || !renderer)
    return
  if (navigationMode === 'walk') {
    walkDragging = true
    lastWalkX = e.clientX
    lastWalkY = e.clientY
    renderer.domElement.setPointerCapture(e.pointerId)
    return
  }
  if (rulerActive) {
    updatePointerNdc(e)
    addRulerPoint()
    return
  }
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
    const dragged = projectStore.modules.find(m => m.id === id)
    dragOriginY = dragged?.position.y ?? 0
    // Экранное смещение курсора переводим в горизонтальное перемещение по
    // полу на глубине модуля (а не в точку пересечения луча с полом): иначе
    // при клике по верху высокого шкафа модуль «улетает» на десятки метров.
    updateDragScale(
      { x: dragged?.position.x ?? 0, y: dragged?.position.y ?? 0, z: dragged?.position.z ?? 0 },
      dragged?.dimensions.height ?? 0,
    )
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

  if (navigationMode === 'walk') {
    if (walkDragging) {
      walkYaw -= (e.clientX - lastWalkX) * 0.004
      walkPitch = Math.max(
        -1.2,
        Math.min(1.2, walkPitch - (e.clientY - lastWalkY) * 0.004),
      )
      lastWalkX = e.clientX
      lastWalkY = e.clientY
      needsRender = true
    }
    return
  }

  if (dragModuleId) {
    if (
      !dragMoved
      && Math.abs(e.clientX - dragStartX) + Math.abs(e.clientY - dragStartY)
      < DRAG_THRESHOLD_PX
    ) {
      return
    }
    dragMoved = true
    const grabbedOrigin = dragGroupOrigins.find(g => g.id === dragModuleId)
    if (!grabbedOrigin)
      return
    const dragged = projectStore.modules.find(m => m.id === dragModuleId)
    if (!dragged)
      return
    updateDragScale(grabbedOrigin, dragged.dimensions.height)
    const dxPx = e.clientX - dragStartX
    const dyPx = e.clientY - dragStartY
    // Вниз по экрану — к камере (против горизонтального forward камеры).
    const moveX = (dragMoveRight.x * dxPx - dragMoveForward.x * dyPx) * dragWorldPerPx * 1000
    const moveZ = (dragMoveRight.z * dxPx - dragMoveForward.z * dyPx) * dragWorldPerPx * 1000
    const x = snapMm(grabbedOrigin.x + moveX, e.shiftKey)
    const z = snapMm(grabbedOrigin.z + moveZ, e.shiftKey)
    // Magnets win over the grid: align edges/centers to neighbours and walls.
    // Магниты игнорируют весь выделенный набор — цель snapping только
    // для невыделенных соседей.
    const others = projectStore.modules
      .filter(m => !projectStore.selectedModuleIds.includes(m.id))
      .map(toSnapBox)
    if (dragGroupOrigins.length > 1) {
      // Групповое перетаскивание: захватчик притягивается магнитами,
      // остальная группа едет на той же дельте одним шагом undo.
      if (dragged) {
        // Магниты работают и при пустом списке соседей: цель — стены x/z=0.
        const mag = magnetSnap(
          toSnapBox({
            position: { ...dragged.position, x, z },
            dimensions: dragged.dimensions,
          }),
          others,
          { axes: { x: true, z: true } },
        )
        const dx = mag.x - grabbedOrigin.x
        const dz = mag.z - grabbedOrigin.z
        projectStore.moveModules(
          dragGroupOrigins.map(g => ({
            id: g.id,
            position: { x: g.x + dx, y: g.y, z: g.z + dz },
          })),
          'move-group',
        )
      }
    } else {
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
  if (navigationMode === 'walk') {
    walkDragging = false
    return
  }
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
  walkDragging = false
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
watch(() => projectStore.project.room, () => {
  applyRoomLighting()
  syncModules()
}, { deep: true })
watch(() => projectStore.project.decor, () => {
  syncDecor()
  applyRenderSettings()
}, { deep: true })
watch(() => projectStore.selectedModuleIds, syncModules)
watch(() => props.mode, () => {
  setupPostprocessing()
  applyMode()
})
watch(() => renderPrefsStore.prefs, (value, old) => {
  if (value.bloom !== old?.bloom)
    setupPostprocessing()
  applyRenderSettings()
  applyRoomLighting()
}, { deep: true })

/** Снимок текущего вида в PNG (data URL) — для кнопки «Снимок» в тулбаре. */
function screenshot(): string | null {
  if (!renderer)
    return null
  renderFrame()
  return renderer.domElement.toDataURL('image/png')
}

/** Переключение навигации: орбита или «полёт» от первого лица (WASD + обзор). */
function setNavigation(mode: NavigationMode) {
  if (!camera || !controls || mode === navigationMode)
    return
  if (mode === 'walk') {
    navigationMode = 'walk'
    controls.enabled = false
    const dir = new THREE.Vector3()
    camera.getWorldDirection(dir)
    walkYaw = Math.atan2(-dir.x, -dir.z)
    walkPitch = Math.asin(Math.max(-1, Math.min(1, dir.y)))
    camera.position.y = WALK_EYE_HEIGHT
    clampWalkPosition()
    camera.rotation.order = 'YXZ'
    camera.rotation.y = walkYaw
    camera.rotation.x = walkPitch
    camera.rotation.z = 0
    lastWalkTime = 0
  } else {
    navigationMode = 'orbit'
    walkDragging = false
    walkKeys.clear()
    walkInputForward = 0
    walkInputStrafe = 0
    controls.enabled = true
    const dir = new THREE.Vector3()
    camera.getWorldDirection(dir)
    controls.target.set(
      camera.position.x + dir.x * 2,
      Math.min(Math.max(camera.position.y + dir.y * 2, 0.4), 2),
      camera.position.z + dir.z * 2,
    )
    controls.update()
  }
  needsRender = true
}

/** Тач-джойстик режима «Полёт»: forward/strafe в диапазоне -1..1. */
function setWalkMove(forward: number, strafe: number) {
  walkInputForward = Math.max(-1, Math.min(1, forward))
  walkInputStrafe = Math.max(-1, Math.min(1, strafe))
  if (navigationMode === 'walk')
    needsRender = true
}

function setRulerActive(active: boolean) {
  rulerActive = active
  if (!active) {
    rulerPoints.length = 0
    clearRulerVisuals()
    rulerLabel.value = ''
  } else {
    rulerLabel.value = t('canvas.rulerFirst')
  }
  needsRender = true
}

function clearRulerVisuals() {
  if (rulerGroup)
    disposeGroupChildren(rulerGroup)
}

function rebuildRulerVisuals() {
  if (!rulerGroup)
    return
  clearRulerVisuals()
  const markerMat = new THREE.MeshBasicMaterial({ color: 0xDC2626 })
  for (const p of rulerPoints) {
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), markerMat)
    marker.position.copy(p)
    rulerGroup.add(marker)
  }
  if (rulerPoints.length === 2) {
    const geo = new THREE.BufferGeometry().setFromPoints(rulerPoints)
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xDC2626 }))
    rulerGroup.add(line)
  }
}

function addRulerPoint() {
  if (!camera)
    return
  raycaster.setFromCamera(pointerNdc, camera)
  const point = new THREE.Vector3()
  const hits = raycaster.intersectObjects(moduleMeshes, false)
  if (hits.length > 0) {
    point.copy(hits[0]!.point)
  } else if (!raycaster.ray.intersectPlane(dragPlane, point)) {
    return
  }
  if (rulerPoints.length >= 2)
    rulerPoints.length = 0
  rulerPoints.push(point.clone())
  rebuildRulerVisuals()
  if (rulerPoints.length === 2) {
    const distance = Math.round(rulerPoints[0]!.distanceTo(rulerPoints[1]!) * 1000)
    rulerLabel.value = t('canvas.rulerDistance', { distance })
    emit('ruler', distance)
  } else {
    rulerLabel.value = t('canvas.rulerSecond')
  }
  needsRender = true
}

/**
 * Панорама 360°: кубическая съёмка из текущей позиции камеры + развёртка
 * в equirectangular PNG (2:1, 2048×1024).
 */
function panorama(): string | null {
  if (!renderer || !scene || !camera)
    return null
  try {
    const cubeRenderTarget = new THREE.WebGLCubeRenderTarget(512, {
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
    })
    const cubeCamera = new THREE.CubeCamera(0.1, 1000, cubeRenderTarget)
    cubeCamera.position.copy(camera.position)
    cubeCamera.update(renderer, scene)

    const width = 2048
    const height = 1024
    const quadScene = new THREE.Scene()
    const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1)
    const material = new THREE.ShaderMaterial({
      uniforms: { envMap: { value: cubeRenderTarget.texture } },
      vertexShader: `varying vec2 vUv;
        void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: `uniform samplerCube envMap;
        varying vec2 vUv;
        const float PI = 3.14159265359;
        void main() {
          float lon = (vUv.x - 0.5) * 2.0 * PI;
          float lat = (vUv.y - 0.5) * PI;
          vec3 dir = vec3(cos(lat) * sin(lon), sin(lat), cos(lat) * cos(lon));
          vec3 color = textureCube(envMap, dir).rgb;
          gl_FragColor = vec4(pow(color, vec3(1.0 / 2.2)), 1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    })
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
    quadScene.add(quad)

    const target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.UnsignedByteType,
    })
    const prevTarget = renderer.getRenderTarget()
    renderer.setRenderTarget(target)
    renderer.render(quadScene, quadCamera)
    const pixels = new Uint8Array(width * height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels)
    renderer.setRenderTarget(prevTarget)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      target.dispose()
      quad.geometry.dispose()
      material.dispose()
      cubeRenderTarget.dispose()
      return null
    }
    const image = ctx.createImageData(width, height)
    for (let y = 0; y < height; y++) {
      // readRenderTargetPixels отдаёт строки снизу вверх — переворачиваем.
      const src = (height - 1 - y) * width * 4
      image.data.set(pixels.subarray(src, src + width * 4), y * width * 4)
    }
    ctx.putImageData(image, 0, 0)

    target.dispose()
    quad.geometry.dispose()
    material.dispose()
    cubeRenderTarget.dispose()
    needsRender = true
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

/**
 * Видео-облёт: запись canvas в WebM (MediaRecorder) с плавным вращением
 * камеры вокруг цели орбиты в течение `seconds` секунд.
 */
function recordVideo(seconds = 5): Promise<string | null> {
  if (!renderer || !camera || !controls || typeof MediaRecorder === 'undefined')
    return Promise.resolve(null)
  const canvas = renderer.domElement
  if (typeof canvas.captureStream !== 'function')
    return Promise.resolve(null)
  try {
    const stream = canvas.captureStream(30)
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
      .find(m => MediaRecorder.isTypeSupported(m))
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined)
    const chunks: Blob[] = []
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0)
        chunks.push(ev.data)
    }
    return new Promise((resolve) => {
      const started = performance.now()
      const offset = new THREE.Vector3()
        .copy(camera.position)
        .sub(controls.target)
      const radius = Math.max(Math.hypot(offset.x, offset.z), 1.2)
      const baseAngle = Math.atan2(offset.z, offset.x)
      const height = camera.position.y
      recorder.onstop = () => {
        camera.position.set(
          controls.target.x + Math.cos(baseAngle) * radius,
          height,
          controls.target.z + Math.sin(baseAngle) * radius,
        )
        controls.update()
        needsRender = true
        const blob = new Blob(chunks, { type: mime ?? 'video/webm' })
        resolve(URL.createObjectURL(blob))
      }
      recorder.start()
      const step = () => {
        const t = Math.min((performance.now() - started) / 1000 / seconds, 1)
        const angle = baseAngle + t * Math.PI * 1.5
        camera.position.set(
          controls.target.x + Math.cos(angle) * radius,
          height,
          controls.target.z + Math.sin(angle) * radius,
        )
        camera.lookAt(controls.target)
        renderFrame()
        if (t < 1)
          requestAnimationFrame(step)
        else
          recorder.stop()
      }
      requestAnimationFrame(step)
    })
  } catch {
    return Promise.resolve(null)
  }
}

defineExpose({
  screenshot,
  panorama,
  recordVideo,
  setNavigation,
  setWalkMove,
  setRulerActive,
})

onMounted(() => {
  initScene()
  syncModules()
  window.addEventListener('resize', onResize)
  window.addEventListener('keydown', onWalkKeyDown)
  window.addEventListener('keyup', onWalkKeyUp)
  // Capture phase: run before OrbitControls so a drag on a module suppresses orbiting.
  renderer.domElement.addEventListener('pointerdown', onPointerDown, true)
  renderer.domElement.addEventListener('pointermove', onPointerMove)
  renderer.domElement.addEventListener('pointerup', onPointerUp)
  renderer.domElement.addEventListener('pointercancel', onPointerCancel)
})

onUnmounted(() => {
  cancelAnimationFrame(animationId)
  window.removeEventListener('resize', onResize)
  window.removeEventListener('keydown', onWalkKeyDown)
  window.removeEventListener('keyup', onWalkKeyUp)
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
  <div ref="container" class="canvas-container">
    <div v-if="rulerLabel" class="ruler-label" data-testid="ruler-label">
      {{ rulerLabel }}
    </div>
  </div>
</template>

<style scoped>
.canvas-container {
  position: relative;
}
.ruler-label {
  position: absolute;
  top: 12px;
  left: 12px;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgb(220 38 38 / 90%);
  color: #fff;
  font-size: 13px;
  pointer-events: none;
  z-index: 5;
}
</style>
