'use client'

import { useRef, useState, type ReactNode } from 'react'
import { UploadCloud } from 'lucide-react'

/** Wraps a chat pane: dragging files over any part of it shows "Drop files to send" and hands them on drop. */
export default function DropZone({ onFiles, children, className = '' }: { onFiles: (files: File[]) => void; children: ReactNode; className?: string }) {
  const [over, setOver] = useState(false)
  const depth = useRef(0)
  const hasFiles = (e: React.DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files')
  return (
    <div
      className={`relative ${className}`}
      onDragEnter={e => {
        if (!hasFiles(e)) return
        e.preventDefault()
        depth.current += 1
        setOver(true)
      }}
      onDragOver={e => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={e => {
        if (!hasFiles(e)) return
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setOver(false)
      }}
      onDrop={e => {
        if (!hasFiles(e)) return
        e.preventDefault()
        depth.current = 0
        setOver(false)
        const files = Array.from(e.dataTransfer.files ?? [])
        if (files.length) onFiles(files)
      }}
    >
      {children}
      {over && (
        <div className="pointer-events-none absolute inset-0 z-40 flex items-center justify-center bg-primary-500/10 backdrop-blur-[1px]" aria-hidden>
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary-400 bg-surface-elevated/95 px-8 py-6 text-primary-700 shadow-xl dark:text-primary-300">
            <UploadCloud className="h-8 w-8" />
            <p className="text-sm font-semibold">Drop files to send</p>
          </div>
        </div>
      )}
    </div>
  )
}
