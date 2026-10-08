import type { MotionResult, StopResult } from './device'

export type LookAction = 'look_left' | 'look_center'
export type CharacterSequence = 'demo' | LookAction
export type OrchestrationOutcome = 'completed' | 'canceled' | 'stopped' | 'failed' | 'unknown' | 'rejected'
export type VisualCue = 'look_left_start' | 'reaction' | 'look_center_start' | 'canceling' | 'terminal'

export interface OrchestrationResult {
  runId: number | null
  outcome: OrchestrationOutcome
  reason: string
  cancelReason: string | null
  motionResult: MotionResult | null
  stopResult: StopResult | null
}

// Main-side state only. It does not duplicate SerialConsole's position truth.
export interface OrchestrationSnapshot {
  status: 'idle' | 'active' | 'canceling' | 'terminal'
  runId: number | null
  revision: number
  sequence: CharacterSequence | null
  stepIndex: number | null
  stepId: number | null
  stage: 'idle' | LookAction | 'reaction_hold' | 'terminal'
  visualCue: VisualCue | null
  cancelRequested: boolean
  cancelReason: string | null
  motionPending: boolean
  motionResult: MotionResult | null
  stopPending: boolean
  stopResult: StopResult | null
  terminal: OrchestrationResult | null
}
