// The Web Animations spec marks a cancelled animation's `finished` rejection as handled; happy-dom doesn't, so every
// animation motion stops mid-flight surfaces as an unhandled AbortError and fails the run.
export function handleCancelledAnimations() {
  const Anim = (globalThis as { window?: { Animation?: { prototype: Animation } } }).window?.Animation
  if (!Anim) return
  const cancel = Anim.prototype.cancel
  Anim.prototype.cancel = function (this: Animation) {
    this.finished?.catch(() => {})
    return cancel.call(this)
  }
}
