/// <reference lib="webworker" />

import type { NestingResult } from '../engine/nesting'
import type { NestingAlgorithm } from '../engine/nesting/algorithms'
import type { Part } from '@/engine/model/project'
import { nestParts } from '../engine/nesting'

interface NestingRequest {
  id: string
  parts: Part[]
  sheetWidth: number
  sheetHeight: number
  kerf: number
  algorithm?: NestingAlgorithm
  allowRotation?: boolean
}

interface NestingResponse {
  id: string
  result?: NestingResult
  error?: string
}

const ctx = globalThis as unknown as {
  onmessage: ((e: MessageEvent<NestingRequest>) => void) | null
  postMessage: (msg: NestingResponse) => void
}

ctx.onmessage = (e: MessageEvent<NestingRequest>) => {
  const { id, parts, sheetWidth, sheetHeight, kerf, algorithm = 'guillotine', allowRotation = false } = e.data

  try {
    const result = nestParts(parts, sheetWidth, sheetHeight, kerf, algorithm, allowRotation)
    ctx.postMessage({ id, result })
  } catch (err) {
    ctx.postMessage({
      id,
      error: err instanceof Error ? err.message : String(err),
    })
  }
}

export {}
