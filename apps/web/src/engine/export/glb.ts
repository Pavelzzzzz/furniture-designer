import type { Module } from '@/engine/model/project'
import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

/**
 * Build an export scene from the store modules (mm → m, same layout as the
 * editor: X/Z horizontal, Y elevation of the module bottom).
 */
export function buildExportScene(modules: readonly Module[]): THREE.Scene {
  const scene = new THREE.Scene()
  scene.name = 'furniture'
  for (const mod of modules) {
    const { width, height, depth } = mod.dimensions
    const geo = new THREE.BoxGeometry(
      width / 1000,
      height / 1000,
      depth / 1000,
    )
    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color('#D4A574'),
      roughness: 0.6,
      metalness: 0.1,
    })
    const mesh = new THREE.Mesh(geo, mat)
    mesh.name = mod.name
    mesh.position.set(
      mod.position.x / 1000,
      height / 2000 + mod.position.y / 1000,
      mod.position.z / 1000,
    )
    mesh.rotation.y = THREE.MathUtils.degToRad(mod.rotation?.y ?? 0)
    scene.add(mesh)
  }
  return scene
}

/**
 * Export modules as a binary glTF (.glb) ArrayBuffer — for client viewing
 * and AR (SPEC.md 3.4).
 */
export async function exportGLB(
  modules: readonly Module[],
): Promise<ArrayBuffer> {
  const scene = buildExportScene(modules)
  try {
    const exporter = new GLTFExporter()
    const result = await exporter.parseAsync(scene, { binary: true })
    return result as ArrayBuffer
  } finally {
    scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose()
        const m = obj.material
        if (Array.isArray(m))
          m.forEach(x => x.dispose())
        else m.dispose()
      }
    })
  }
}
