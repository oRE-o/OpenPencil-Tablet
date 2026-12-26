import { describe, expect, test } from 'bun:test'

import { createTabletInput } from '#vue/canvas/tablet'

function point(id: number, x: number, type = 'touch', time = 0, width = 2) {
  return {
    pointerType: type, pointerId: id, clientX: x, clientY: 10, width, height: 2,
    button: 0, buttons: 1, timeStamp: time
  } as PointerEvent
}

function setup(edit = false) {
  const calls: unknown[] = []
  const input = createTabletInput({
    editByTouch: () => edit,
    down: () => calls.push('down'),
    move: () => calls.push('move'),
    up: () => calls.push('up'),
    cancel: () => calls.push('cancel'),
    tap: () => calls.push('tap'),
    navigate: (...args) => calls.push(args)
  })
  return { ...input, calls }
}

describe('tablet canvas', () => {
  test('defers selection until a tap ends and pans without touching the layer', () => {
    const t = setup()
    t.down(point(1, 10))
    t.move(point(1, 13))
    expect(t.calls).toEqual([])
    t.finish(point(1, 13))
    t.down(point(2, 10))
    t.move(point(2, 19))
    t.finish(point(2, 19))
    expect(t.calls).toEqual(['tap', [9, 0, 1, 10, 10]])
  })

  test('zooms around the old midpoint, then resumes panning without a jump', () => {
    const t = setup()
    t.down(point(1, 10))
    t.down(point(2, 30))
    t.move(point(2, 50))
    t.finish(point(1, 10))
    t.move(point(2, 52))
    t.finish(point(2, 52))
    expect(t.calls).toEqual([[10, 0, 2, 20, 10], [2, 0, 1, 50, 10]])
  })

  test('ignores a palm and trailing touches while delivering one stylus stroke', () => {
    const t = setup(true)
    t.down(point(1, 0, 'touch', 0, 50))
    t.down(point(2, 10, 'pen'))
    t.down(point(3, 4))
    t.move(point(2, 13, 'pen'))
    t.finish(point(2, 13, 'pen', 8))
    t.finish(point(2, 13, 'pen', 9), true)
    t.down(point(4, 15, 'touch', 100))
    t.down(point(5, 15, 'touch', 300))
    t.finish(point(5, 15, 'touch', 360))
    expect(t.calls).toEqual(['down', 'move', 'up', 'down', 'up'])
  })

  test('a second finger cancels a touch edit before navigating', () => {
    const t = setup(true)
    t.down(point(1, 10))
    t.move(point(1, 20))
    t.down(point(2, 40))
    t.move(point(1, 0))
    t.reset()
    expect(t.calls).toEqual(['down', 'move', 'cancel', [-10, 0, 2, 30, 10]])
  })

  test('pen takes over from a finger and cancellation never commits a drag', () => {
    const t = setup(true)
    t.down(point(1, 10))
    t.down(point(2, 20, 'pen'))
    t.finish(point(1, 10))
    t.finish(point(2, 20, 'pen'), true)
    t.reset()
    expect(t.calls).toEqual(['down', 'cancel', 'down', 'cancel'])
  })
})
