import { describe, expect, it } from 'vitest'
import { formatTime } from '../src/lib/formatTime'
import { DEFAULT_PERSONALITY, getPersonality, PERSONALITY_LIST } from '../src/lib/personalities'

// Some versions of Node put a narrow no-break space before AM and PM.
const shown = (v: Parameters<typeof formatTime>[0]) => formatTime(v).replace(/\s/g, ' ')

describe('formatTime', () => {
  it('shows a saved time on the local clock', () => {
    expect(shown(Date.UTC(2026, 2, 5, 7, 15))).toBe('8:15 AM')
    expect(shown('2026-07-05T18:05:00Z')).toBe('8:05 PM')
  })
  it('leaves an already formatted time alone', () => expect(shown('8:15 AM')).toBe('8:15 AM'))
  it.each([undefined, null, 'soon', NaN])('shows nothing for %s', (v) => expect(formatTime(v)).toBe(''))
})

describe('personalities', () => {
  it('falls back to the default for a missing or unknown one', () => {
    for (const key of [undefined, null, '', 'feral']) expect(getPersonality(key).key).toBe(DEFAULT_PERSONALITY)
  })
  it('finds each one by its own key', () => {
    for (const p of PERSONALITY_LIST) expect(getPersonality(p.key)).toBe(p)
  })
})
