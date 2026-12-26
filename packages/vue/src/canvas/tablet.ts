/** In pen mode a tap selects, but a drag navigates without first pressing a layer. */
const TAP_SLOP = 6
const PALM_SIZE = 44
const PALM_GUARD_MS = 250

type Actions = {
  editByTouch: () => boolean
  down: (event: PointerEvent) => void
  move: (event: PointerEvent) => void
  up: () => void
  cancel: () => void
  tap: (event: PointerEvent) => void
  navigate: (dx: number, dy: number, scale: number, x: number, y: number) => void
}

function distance(a: PointerEvent, b: PointerEvent) {
  return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
}

export function createTabletInput(actions: Actions) {
  const fingers = new Map<number, PointerEvent>()
  let pen: number | null = null
  let ignoreUntil = -Infinity
  let editing = false
  let tap: PointerEvent | null = null

  function reset() {
    const active = pen !== null || editing
    pen = null
    fingers.clear()
    editing = false
    tap = null
    if (active) actions.cancel()
  }

  function down(e: PointerEvent) {
    if (e.pointerType === 'pen') {
      if (e.button !== 0 || pen !== null) return
      reset()
      pen = e.pointerId
      actions.down(e)
      return
    }
    if (pen !== null || e.timeStamp < ignoreUntil || fingers.size >= 2) return
    if (Math.max(e.width, e.height) >= PALM_SIZE) return
    fingers.set(e.pointerId, e)
    if (fingers.size === 2) {
      tap = null
      if (editing) {
        editing = false
        actions.cancel()
      }
    } else if (actions.editByTouch()) {
      editing = true
      actions.down(e)
    } else {
      tap = e
    }
  }

  function move(e: PointerEvent) {
    if (e.pointerType === 'pen') {
      if (pen === e.pointerId || (pen === null && !e.buttons && !fingers.size)) actions.move(e)
      return
    }
    const prev = fingers.get(e.pointerId)
    if (!prev) return
    if (Math.max(e.width, e.height) >= PALM_SIZE) {
      finish(e, true)
      return
    }
    if (tap && distance(e, tap) <= TAP_SLOP) return
    tap = null
    fingers.set(e.pointerId, e)
    if (editing) return actions.move(e)
    const dx = e.clientX - prev.clientX
    const dy = e.clientY - prev.clientY
    if (fingers.size === 1) {
      actions.navigate(dx, dy, 1, prev.clientX, prev.clientY)
      return
    }
    for (const other of fingers.values()) {
      if (other.pointerId === e.pointerId) continue
      const before = distance(prev, other)
      const after = distance(e, other)
      actions.navigate(
        dx / 2, dy / 2, Math.min(before, after) > TAP_SLOP ? after / before : 1,
        (prev.clientX + other.clientX) / 2, (prev.clientY + other.clientY) / 2
      )
    }
  }

  function finish(e: PointerEvent, cancelled = false) {
    if (pen === e.pointerId) {
      pen = null
      ignoreUntil = e.timeStamp + PALM_GUARD_MS
      if (cancelled) actions.cancel()
      else actions.up()
    } else if (fingers.delete(e.pointerId)) {
      const press = tap
      tap = null
      if (editing) {
        editing = false
        if (cancelled) actions.cancel()
        else actions.up()
      } else if (press && !cancelled && distance(press, e) <= TAP_SLOP) {
        actions.tap(press)
      }
    }
  }

  return { down, move, finish, reset }
}
