<script setup lang="ts">
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { useProjectStore } from '@/stores/project'

const container = ref<HTMLDivElement | null>(null)
const projectStore = useProjectStore()

let scene: THREE.Scene
let camera: THREE.PerspectiveCamera
let renderer: THREE.WebGLRenderer
let controls: OrbitControls
let animationId: number

function initScene() {
  if (!container.value)
    return

  // Scene
  scene = new THREE.Scene()
  scene.background = new THREE.Color(0xF8FAFC)

  // Camera
  camera = new THREE.PerspectiveCamera(45, container.value.clientWidth / container.value.clientHeight, 0.1, 10000)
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
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xF8FAFC, roughness: 0.8, metalness: 0.1 })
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

function updateModules() {
  if (!scene)
    return

  // Remove existing module meshes
  const toRemove = scene.children.filter(c => c.userData.isModule)
  toRemove.forEach(c => scene.remove(c))

  // Add module representations
  projectStore.modules.forEach((mod) => {
    const geo = new THREE.BoxGeometry(mod.dimensions.width / 1000, mod.dimensions.height / 1000, mod.dimensions.depth / 1000)
    const mat = new THREE.MeshStandardMaterial({
      color: mod.id === projectStore.currentModuleId ? 0x2563EB : 0xD4A574,
      roughness: 0.7,
      metalness: 0.1,
      transparent: true,
      opacity: mod.id === projectStore.currentModuleId ? 0.9 : 0.6,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.position.set(mod.position.x / 1000, mod.dimensions.height / 2000 + mod.position.y / 1000, mod.position.z / 1000)
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.userData.isModule = true
    mesh.userData.moduleId = mod.id
    scene.add(mesh)

    // Edges
    const edges = new THREE.EdgesGeometry(geo)
    const lineMat = new THREE.LineBasicMaterial({ color: mod.id === projectStore.currentModuleId ? 0x1D4ED8 : 0x92400E })
    const line = new THREE.LineSegments(edges, lineMat)
    line.position.copy(mesh.position)
    line.userData.isModule = true
    scene.add(line)
  })
}

function onResize() {
  if (!container.value || !camera || !renderer)
    return
  camera.aspect = container.value.clientWidth / container.value.clientHeight
  camera.updateProjectionMatrix()
  renderer.setSize(container.value.clientWidth, container.value.clientHeight)
}

watch(() => projectStore.modules, updateModules, { deep: true })
watch(() => projectStore.currentModuleId, updateModules)

onMounted(() => {
  initScene()
  updateModules()
  window.addEventListener('resize', onResize)
})

onUnmounted(() => {
  cancelAnimationFrame(animationId)
  window.removeEventListener('resize', onResize)
  controls?.dispose()
  renderer?.dispose()
})
</script>

<template>
  <div ref="container" class="canvas-container" />
</template>
