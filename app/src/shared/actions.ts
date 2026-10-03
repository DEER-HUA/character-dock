export type CharacterAction =
  | { type: 'look_left' }
  | { type: 'look_center' }
  | { type: 'stop' }

export function isCharacterAction(value: unknown): value is CharacterAction {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = Object.keys(value)
  if (keys.length !== 1 || keys[0] !== 'type') return false
  const type = (value as { type?: unknown }).type
  return type === 'look_left' || type === 'look_center' || type === 'stop'
}
