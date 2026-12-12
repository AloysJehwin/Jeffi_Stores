'use client'

import { Component, type ReactNode } from 'react'

/** One homepage section's error boundary: a section that throws draws nothing, the rest of the page stays. */
export default class SectionBoundary extends Component<{ children: ReactNode; type?: string }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.error('[home] section failed', this.props.type, error)
  }

  render() {
    return this.state.failed ? null : this.props.children
  }
}
