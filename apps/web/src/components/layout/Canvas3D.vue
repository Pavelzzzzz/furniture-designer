<script setup lang="ts">
import type { VisualRole } from '@/engine/cabinet/visuals'
import type { Module } from '@/stores/project'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { buildModuleVisuals, visualKey } from '@/engine/cabinet/visuals'
import { magnetSnap, toSnapBox } from '@/engine/snap'
import { useProjectStore } from '@/stores/project'

const container = ref<HTMLDivElement | null>(null)
const projectStore = useProjectStore()

let scene: THREE.Scene
let camera: THREE.PerspectiveCamera
let renderer: THREE.WebGLRenderer
let controls: OrbitControls
let animationId = 0

// --- picking / dragging ---
const raycaster = new THREE.Raycaster()
const pointerNdc = new THREE.Vector2()
/** Visual objects per module id (Group holds box mesh + edge lines). */
const moduleObjects = new Map<string, THREE.Group>()
/** Flat list of box meshes used as raycast targets; rebuilt on every sync. */
const moduleMeshes: THREE.Mesh[] = []

/** Floor plane (y = 0) that drag gestures intersect against. */
const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const planeHit = new THREE.Vector3()

let dragModuleId: string | null = null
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
  renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true })
  renderer.setSize(container.value.clientWidth, container.value.clientHeight)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  container.value.appendChild(renderer.domElement)

  // Controls
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.target.set(0, 1, 0)
  controls.update()

  // Lights
  const ambient = new THREE.AmbientLight(0xFFFFFF, 0.6)
  scene.add(ambient)

  const dirLight = new THREE.DirectionalLight(0xFFFFFF, 0.8)
  dirLight.position.set(5, 10, 7)
  dirLight.castShadow = true
  dirLight.shadow.mapSize.width = 2048
  dirLight.shadow.mapSize.height = 2048
  dirLight.shadow.camera.near = 0.5
  dirLight.shadow.camera.far = 50
  dirLight.shadow.camera.left = -10
  dirLight.shadow.camera.right = 10
  dirLight.shadow.camera.top = 10
  dirLight.shadow.camera.bottom = -10
  scene.add(dirLight)

  const fillLight = new THREE.DirectionalLight(0xFFFFFF, 0.3)
  fillLight.position.set(-3, 5, -2)
  scene.add(fillLight)

  // Grid
  const grid = new THREE.GridHelper(20, 40, 0xE2E8F0, 0xF1F5F9)
  grid.position.y = 0
  scene.add(grid)

  // Axes helper
  const axes = new THREE.AxesHelper(1)
  scene.add(axes)

  // Ground plane
  const groundGeo = new THREE.PlaneGeometry(20, 20)
  const groundMat = new THREE.MeshStandardMaterial({
    color: 0xF8FAFC,
    roughness: 0.8,
    metalness: 0.1,
  })
  const ground = new THREE.Mesh(groundGeo, groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.01
  ground.receiveShadow = true
  scene.add(ground)

  animate()
}

function animate() {
  animationId = requestAnimationFrame(animate)
  controls.update()
  renderer.render(scene, camera)
}

const ROLE_COLORS: Record<VisualRole, number> = {
  body: 0xD4A574,
  back: 0xBC8F5E,
  front: 0xE3BE96,
  handle: 0x4B5563,
}
const HIGHLIGHT_COLOR = 0x2563EB

function createMaterial(role: VisualRole): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: ROLE_COLORS[role],
    roughness: 0.75,
    metalness: 0.05,
  })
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

/** Rebuild the module's panel meshes from its type, dimensions and parameters. */
function buildParts(group: THREE.Group, mod: Module) {
  disposeParts(group)
  const materialsByRole = new Map<VisualRole, THREE.MeshStandardMaterial>()
  const materials: THREE.MeshStandardMaterial[] = []
  const parts: THREE.Mesh[] = []
  for (const b of buildModuleVisuals(mod)) {
    let material = materialsByRole.get(b.role)
    if (!material) {
      material = createMaterial(b.role)
      materialsByRole.set(b.role, material)
      materials.push(material)
    }
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(b.width / 1000, b.height / 1000, b.depth / 1000),
      material,
    )
    mesh.position.set(b.x / 1000, b.y / 1000, b.z / 1000)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.moduleId = mod.id
    group.add(mesh)
    parts.push(mesh)
  }
  group.userData.parts = parts
  group.userData.materials = materials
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

/**
 * Reconcile scene objects with the store modules in place:
 * geometries are rebuilt only when dimensions or layout parameters change,
 * transforms are updated every sync (cheap), so drag gestures don't churn
 * GPU resources.
 */
function syncModules() {
  if (!scene)
    return

  const seen = new Set<string>()
  moduleMeshes.length = 0

  projectStore.modules.forEach((mod) => {
    seen.add(mod.id)
    let group = moduleObjects.get(mod.id)
    if (!group) {
      group = new THREE.Group()
      const edges = new THREE.LineSegments()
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

    // Panel meshes only depend on type, dimensions and layout parameters.
    const key = visualKey(mod)
    if (group.userData.visualKey !== key) {
      group.userData.visualKey = key
      buildParts(group, mod)
    }
    for (const part of group.userData.parts as THREE.Mesh[])
      moduleMeshes.push(part)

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
    applyHighlight(group, mod.id === projectStore.currentModuleId)

    // Transform: X/Z are horizontal (mm → m), Y is elevation above the floor.
    group.position.set(
      mod.position.x / 1000,
      dims.height / 2000 + mod.position.y / 1000,
      mod.position.z / 1000,
    )
    group.rotation.y = THREE.MathUtils.degToRad(mod.rotation?.y ?? 0)
  })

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
    // Select immediately and arm the drag; disabling controls here (capture
    // phase, before OrbitControls' bubble handler) suppresses orbiting.
    projectStore.setCurrentModule(id)
    dragModuleId = id
    const mod = projectStore.modules.find(m => m.id === id)
    dragOriginY = mod?.position.y ?? 0
    dragStartX = e.clientX
    dragStartY = e.clientY
    dragMoved = false
    pendingDeselect = false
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
      const dragged = projectStore.modules.find(m => m.id === dragModuleId)
      if (dragged) {
        const others = projectStore.modules
          .filter(m => m.id !== dragModuleId)
          .map(toSnapBox)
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
  if (dragMoved)
    projectStore.saveToStorage()
  dragModuleId = null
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
  camera.aspect = container.value.clientWidth / container.value.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(container.value.clientWidth, container.value.clientHeight)
}

watch(() => projectStore.modules, syncModules, { deep: true })
watch(() => projectStore.currentModuleId, syncModules)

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
  controls?.dispose()
  renderer?.dispose()
})
</script>

<template>
  <div ref="container" class="canvas-container" />
</template>
