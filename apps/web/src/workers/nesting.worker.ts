/// <reference lib="webworker" />

import { guillotineNest, freeNest, type Part2D, type Sheet, type NestingResult } from '../engine/nesting/guillotine'

interface NestingRequest {
  id: string
  algorithm: 'guillotine' | 'free'
  parts: Part2D[]
  sheet: Sheet
  kerf: number
}

interface NestingResponse {
  id: string
  result?: NestingResult
  error?: string
}

self.onmessage = (e: MessageEvent<NestingRequest>) => {
  const { id, algorithm, parts, sheet, kerf } = e.data

  try {
    let result: NestingResult
    switch (algorithm) {
      case 'guillotine':
        result = guillotineNest(parts, sheet, kerf)
        break
      case 'free':
        result = freeNest(parts, sheet, kerf)
        break
      default:
        throw new Error(`Unknown algorithm: ${algorithm}`)
    }

    const response: NestingResponse = { id, result }
    self.postMessage(response)
  } catch (err) {
    const response: NestingResponse = {
      id,
      error: err instanceof Error ? err.message : String(err)
    }
    self.postMessage(response)
  }
}

export {}