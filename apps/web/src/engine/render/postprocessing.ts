import type { PerspectiveCamera, Scene, WebGLRenderer } from 'three'
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js'
import type { RenderMode } from './mode'

export interface PostprocessorContext {
  renderer: WebGLRenderer
  scene: Scene
  camera: PerspectiveCamera
  width: number
  height: number
}

/**
 * Постобработчик кадра: регистрируется в реестре и подключается в
 * `EffectComposer` для перечисленных режимов в порядке `order`.
 */
export interface PostprocessorDefinition {
  id: string
  label: string
  modes: readonly RenderMode[]
  order: number
  create: (context: PostprocessorContext) => Pass | null
}

/** Реестр постобработчиков (Strategy + Registry для пайплайна рендера). */
export class PostprocessorRegistry {
  private readonly definitions = new Map<string, PostprocessorDefinition>()

  register(definition: PostprocessorDefinition): this {
    this.definitions.set(definition.id, definition)
    return this
  }

  forMode(mode: RenderMode): PostprocessorDefinition[] {
    return [...this.definitions.values()]
      .filter(def => def.modes.includes(mode))
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
  }

  idsForMode(mode: RenderMode): string[] {
    return this.forMode(mode).map(def => def.id)
  }

  has(id: string): boolean {
    return this.definitions.has(id)
  }
}

export const postprocessorRegistry = new PostprocessorRegistry()
