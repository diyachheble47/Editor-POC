import { describe, expect, it } from 'vitest'
import { resolveBlockElement } from './blockControlsHelpers'

describe('resolveBlockElement', () => {
  const root = document.createElement('div')
  root.innerHTML = '<p id="a">one <b id="b">bold</b></p><div id="col"><p id="inner">in a column</p></div>'

  it('returns the top-level block for a click anywhere inside it', () => {
    expect(resolveBlockElement(root, root.querySelector('#b'))?.id).toBe('a')
    expect(resolveBlockElement(root, root.querySelector('#a'))?.id).toBe('a')
  })

  it('maps content inside a column to the column, which is the only draggable unit', () => {
    expect(resolveBlockElement(root, root.querySelector('#inner'))?.id).toBe('col')
  })

  it('returns null for the root itself or a missing target', () => {
    expect(resolveBlockElement(root, root)).toBeNull()
    expect(resolveBlockElement(root, null)).toBeNull()
  })
})
