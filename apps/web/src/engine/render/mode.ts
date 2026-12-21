export type RenderMode = 'solid' | 'photoreal'

/**
 * Стратегия режима 3D-отрисовки: фон, окружение, постобработка и вид
 * геометрии. `Canvas3D` выбирает стратегию по `props.mode`, не размазывая
 * условия по сцене.
 */
export interface RenderModeStrategy {
  readonly id: RenderMode
  readonly background: number
  readonly useEnvironment: boolean
  readonly environmentIntensity: number
  readonly toneMappingExposure: number
  readonly usePostprocessing: boolean
  readonly usePhysicalMaterials: boolean
  readonly useRoundedPanels: boolean
  readonly showEdges: boolean
  readonly showGrid: boolean
  readonly showAxes: boolean
  readonly showInterior: boolean
  readonly showGround: boolean
}

/** Реестр стратегий режимов рендера (расширяется регистрацией режима). */
export class RenderModeRegistry {
  private readonly strategies = new Map<RenderMode, RenderModeStrategy>()

  register(strategy: RenderModeStrategy): this {
    this.strategies.set(strategy.id, strategy)
    return this
  }

  get(id: RenderMode | string): RenderModeStrategy | undefined {
    return this.strategies.get(id as RenderMode)
  }

  has(id: RenderMode | string): boolean {
    return this.strategies.has(id as RenderMode)
  }

  ids(): RenderMode[] {
    return [...this.strategies.keys()]
  }
}

export const renderModeRegistry = new RenderModeRegistry()

renderModeRegistry.register({
  id: 'solid',
  background: 0xF8FAFC,
  useEnvironment: false,
  environmentIntensity: 0,
  toneMappingExposure: 1.0,
  usePostprocessing: false,
  usePhysicalMaterials: false,
  useRoundedPanels: false,
  showEdges: true,
  showGrid: true,
  showAxes: true,
  showInterior: false,
  showGround: true,
})

renderModeRegistry.register({
  id: 'photoreal',
  background: 0xEEE8DD,
  useEnvironment: true,
  environmentIntensity: 0.65,
  toneMappingExposure: 1.0,
  usePostprocessing: true,
  usePhysicalMaterials: true,
  useRoundedPanels: true,
  showEdges: false,
  showGrid: false,
  showAxes: false,
  showInterior: true,
  showGround: false,
})

/** Стратегия режима; неизвестный режим трактуется как фотореализм. */
export function getRenderModeStrategy(mode: RenderMode | string): RenderModeStrategy {
  return renderModeRegistry.get(mode)
    ?? renderModeRegistry.get('photoreal')!
}
