import type { RenderMode } from './mode'
import type { PostprocessorDefinition } from './postprocessing'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { postprocessorRegistry } from './postprocessing'

/**
 * GTAO (ground-truth ambient occlusion) даёт мягкие контактные тени
 * в фотореалистичном режиме; в схематичном не подключён.
 */
export const gtaoPostprocessor: PostprocessorDefinition = {
  id: 'gtao',
  label: 'GTAO ambient occlusion',
  modes: ['photoreal'],
  order: 10,
  create: ({ scene, camera, width, height }) => {
    const gtao = new GTAOPass(scene, camera, width, height)
    gtao.output = GTAOPass.OUTPUT.Default
    gtao.blendIntensity = 0.55
    gtao.updateGtaoMaterial({
      radius: 0.18,
      distanceExponent: 1.5,
      thickness: 1.0,
      scale: 1.0,
      samples: 16,
    })
    gtao.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 4,
      radiusExponent: 1,
      rings: 2,
      samples: 16,
    })
    return gtao
  },
}

postprocessorRegistry.register(gtaoPostprocessor)

export function resolvePostprocessorsForMode(
  mode: RenderMode,
): PostprocessorDefinition[] {
  return postprocessorRegistry.forMode(mode)
}
