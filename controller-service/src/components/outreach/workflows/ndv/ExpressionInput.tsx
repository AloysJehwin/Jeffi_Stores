'use client'

import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Braces, Sparkles } from 'lucide-react'
import { TextArea, TextInput } from '@/components/admin/kit/form'
import { SegmentedControl } from '@/components/admin/kit/segmented'
import IconButton from '@/components/ui/IconButton'
import Popover from '@/components/ui/Popover'
import AIEnrichButton from '@/components/admin/AIEnrichButton'
import { evaluate } from '@controller/lib/outreach/workflows/expr'
import { renderTemplateAsync } from '@controller/lib/outreach/workflows/template'
import { modelExpression, modelValue, type ModelValue } from '../params/model-field'
import { useItemsCtx } from '../items/context'
import ItemsExpressionInput from '../items/ItemsExpressionInput'
import { WORKFLOW_AI_ENDPOINT, type FieldAi } from './field-ai'
import { completionsFor, exprOf, NDV_MIME, NdvContext, spliceAt, tokenFor, wrapExpr } from './data'

const DEBOUNCE_MS = 250

/** null for a value that is nothing (undefined). */
const shownResult = (v: unknown): string | null => {
  if (v === undefined) return null
  const s = typeof v === 'string' ? v : JSON.stringify(v)
  return s.length > 300 ? `${s.slice(0, 299)}…` : s
}

/** The value a fixed field takes back from an expression that is only a literal; anything else clears it. */
function literalOf(expr: string): unknown {
  try {
    const v = JSON.parse(expr)
    return v !== null && typeof v === 'object' ? '' : v
  } catch {
    return ''
  }
}

type Preview = { text: string | null } | { error: string } | null

/**
 * A field that is either Fixed (the control for its kind, or a text box with {{templates}}) or an Expression (stored as
 * `{{= ... }}`). Under it, the value against the run picked in the data panel, or the error. Names drag in from the input
 * tree; in expression mode the scope names, functions and fields complete as you type. Under an agent (`model` given) a third
 * switch leaves the field to the model: it then holds a $fromAI() call and shows its name and what the model is told.
 */
function LegacyExpressionInput({ label, value, onChange, disabled, multiline, placeholder, children, hint, paths, model, ai }: {
  label: string
  value: unknown
  onChange: (v: unknown) => void
  disabled?: boolean
  multiline?: boolean
  placeholder?: string
  /** The fixed-mode control of a number, select or toggle field; text fields leave it out. */
  children?: ReactNode
  /** Under the fixed text box. */
  hint?: ReactNode
  /** What the `{ }` button offers: inputs, the previous node's keys and earlier nodes' outputs. */
  paths?: { label: string; path: string }[]
  /** Offers "Defined by the model": the parameter name and type the switch writes. */
  model?: Pick<ModelValue, 'key' | 'type'>
  ai?: FieldAi
}) {
  const t = useTranslations('controller.workflows')
  const ndv = useContext(NdvContext)
  const byModel = model ? modelValue(value) : null
  const expr = byModel ? null : exprOf(value)
  const isExpr = expr !== null
  const str = typeof value === 'string' ? value : value == null ? '' : String(value)
  const text = isExpr ? expr : str
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const [caret, setCaret] = useState(0)
  const [focused, setFocused] = useState(false)
  const [preview, setPreview] = useState<Preview>(null)
  const [pathsOpen, setPathsOpen] = useState(false)
  const toolRow = useRef<HTMLDivElement>(null)
  const fieldBox = useRef<HTMLDivElement>(null)
  const latest = useRef({ text, isExpr, onChange })
  latest.current = { text, isExpr, onChange }

  const set = (next: string) => onChange(isExpr ? wrapExpr(next) : next)
  const insert = (token: string) => {
    const l = latest.current
    const pos = ref.current ? ref.current.selectionStart : null
    const next = spliceAt(l.text, token, pos)
    l.onChange(l.isExpr ? wrapExpr(next) : next)
  }
  const claim = () => {
    if (ndv.target) ndv.target.current = { expression: latest.current.isExpr, insert }
  }

  useEffect(() => {
    const src = isExpr ? expr! : str
    if (byModel || !ndv.scope || (isExpr ? !src.trim() : !src.includes('{{'))) {
      setPreview(null)
      return
    }
    let live = true
    const timer = setTimeout(async () => {
      try {
        if (isExpr) {
          const v = await evaluate(expr!, ndv.scope)
          if (live) setPreview({ text: shownResult(v) })
        } else {
          let failure: string | null = null
          const out = await renderTemplateAsync(str, ndv.scope, { keep: p => p.startsWith('secrets.'), onError: f => (failure ??= f.message) })
          if (live) setPreview(failure ? { error: failure } : { text: shownResult(out) })
        }
      } catch (e) {
        if (live) setPreview({ error: e instanceof Error ? e.message : String(e) })
      }
    }, DEBOUNCE_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [byModel, isExpr, expr, str, ndv.scope])

  const leaveToModel = () => onChange(byModel ? '' : modelExpression({ key: model!.key, type: model!.type, description: label }))

  const toggle = () => (isExpr ? onChange(literalOf(expr!)) : onChange(wrapExpr(str === '' ? '' : JSON.stringify(str))))

  // A path is `{{a.b}}`. A text field takes it as is; a field with its own control (number, select, toggle) or an expression takes it as `$a.b`.
  const pickPath = (path: string) => {
    setPathsOpen(false)
    const m = /^\{\{\s*([^}]+?)\s*\}\}$/.exec(path)
    const [root, ...segments] = (m ? m[1] : path).split('.')
    if (isExpr) return insert(tokenFor(root, segments, true))
    if (children) return onChange(wrapExpr(tokenFor(root, segments, true)))
    insert(path)
  }

  const onDrop = (e: React.DragEvent) => {
    const raw = e.dataTransfer.getData(NDV_MIME)
    if (!raw || disabled) return
    e.preventDefault()
    try {
      const { root, segments } = JSON.parse(raw) as { root: string; segments: (string | number)[] }
      insert(tokenFor(root, segments, isExpr))
    } catch {
      /* not ours */
    }
  }

  const suggestions = isExpr && focused && !disabled ? completionsFor(text.slice(0, caret), ndv.scope, ndv.nodeKeys) : []
  const apply = (s: string) => {
    const before = text.slice(0, caret)
    const after = text.slice(caret)
    const m = /\$[A-Za-z0-9_.]*$/.exec(before)
    if (!m) return
    const start = s.startsWith('$') ? before.length - m[0].length : before.lastIndexOf('.') + 1
    const next = `${before.slice(0, start)}${s}${after}`
    set(next)
    setCaret(next.length - after.length)
  }

  const common = {
    ref,
    'aria-label': label,
    disabled,
    value: text,
    className: isExpr ? 'font-mono' : '',
    dir: isExpr ? 'ltr' : undefined,
    onFocus: () => {
      setFocused(true)
      claim()
    },
    onBlur: () => setFocused(false),
    onSelect: (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => setCaret((e.target as HTMLInputElement).selectionStart ?? 0),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setCaret(e.target.selectionStart ?? e.target.value.length)
      set(e.target.value)
    },
  }

  return (
    <div className="space-y-1" onDragOver={e => e.dataTransfer.types.includes(NDV_MIME) && !disabled && e.preventDefault()} onDrop={onDrop} data-testid="expression-input">
      <div ref={toolRow} className="relative flex items-center justify-end gap-1.5">
        {paths && paths.length > 0 && !disabled && !byModel && (
          <IconButton icon={Braces} label={t('ndv.insertValue')} onClick={() => setPathsOpen(o => !o)} />
        )}
        {model && !disabled && (
          <IconButton icon={Sparkles} label={byModel ? t('ndv.modelOff') : t('ndv.modelOn')} onClick={leaveToModel} className={byModel ? 'bg-surface-secondary text-accent-500' : ''} />
        )}
        {!byModel && <SegmentedControl ariaLabel={t('ndv.modeLabel', { label })} value={isExpr ? 'Expression' : 'Fixed'} options={[{ value: 'Fixed', label: t('ndv.fixed') }, { value: 'Expression', label: t('ndv.expression') }]} onChange={m => !disabled && (m === 'Expression') !== isExpr && toggle()} />}
        {paths && (
          <Popover as="ul" open={pathsOpen} anchor={toolRow} placement="bottom-end" sameWidth onDismiss={() => setPathsOpen(false)} role="listbox" aria-label={t('ndv.insertValue')} className="max-h-52 min-w-48 overflow-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
            {paths.map(p => (
              <li key={p.path} role="option" aria-selected={false}>
                <button type="button" className="block w-full break-words px-3 py-2 max-md:min-h-control text-start text-sm hover:bg-surface-secondary" onClick={() => pickPath(p.path)}>
                  {p.label}
                  <span className="ms-2 break-all font-mono text-xs text-foreground-muted">{p.path}</span>
                </button>
              </li>
            ))}
          </Popover>
        )}
      </div>
      {byModel ? (
        <div data-testid="model-field" className="space-y-1">
          <p className="flex min-h-8 items-center gap-1.5 text-xs text-foreground-secondary">
            <Sparkles className="h-4 w-4 shrink-0 text-accent-500" aria-hidden />
            <span>{t('ndv.modelChip')}</span>
            <span className="min-w-0 break-all rounded bg-surface-secondary px-1.5 py-0.5 font-mono text-[11px]">{byModel.key}</span>
          </p>
          <TextInput aria-label={t('ndv.modelDescription', { label })} disabled={disabled} value={byModel.description} placeholder={t('ndv.modelDescriptionPlaceholder')} onChange={e => onChange(modelExpression({ ...byModel, description: e.target.value }))} />
        </div>
      ) : !isExpr && children ? (
        <div onFocusCapture={claim}>{children}</div>
      ) : (
        <div ref={fieldBox} className="relative">
          {multiline && !isExpr ? (
            ai && !disabled ? (
              <AIEnrichButton fieldLabel={ai.fieldLabel} value={str} onChange={set} scope="settings:write" endpoint={WORKFLOW_AI_ENDPOINT} context={ai.context} multiline write>
                <TextArea rows={4} {...common} className="pe-8" placeholder={placeholder} />
              </AIEnrichButton>
            ) : (
              <TextArea rows={4} {...common} placeholder={placeholder} />
            )
          ) : (
            <TextInput {...common} placeholder={isExpr ? '$nodes.step.field' : placeholder} />
          )}
          <Popover as="ul" open={suggestions.length > 0} anchor={fieldBox} placement="bottom-start" sameWidth role="listbox" aria-label={t('ndv.suggestions')} className="max-h-40 overflow-auto rounded-lg border border-border-default bg-surface-elevated py-1 shadow-lg">
              {suggestions.map(s => (
                <li key={s} role="option" aria-selected={false}>
                  <button type="button" className="block w-full break-all px-3 py-1 max-md:min-h-control text-start font-mono text-xs hover:bg-surface-secondary" onMouseDown={e => e.preventDefault()} onClick={() => apply(s)}>
                    {s}
                  </button>
                </li>
              ))}
          </Popover>
        </div>
      )}
      {!byModel && !isExpr && !children && hint}
      {preview && ('error' in preview ? (
        <p role="alert" data-testid="expr-error" className="break-words text-[11px] text-red-600 dark:text-red-400">{preview.error}</p>
      ) : (
        <p data-testid="expr-preview" className="break-words text-[11px] text-foreground-muted">
          {t.rich('ndv.result', { value: preview.text ?? t('ndv.nothing'), v: chunks => <span className="font-mono text-foreground-secondary">{chunks}</span> })}
        </p>
      ))}
    </div>
  )
}

/** The legacy `{{path}}` field; inside an items workflow (ItemsProvider above) the n8n one with `=` expressions and the live result. */
export default function ExpressionInput(props: Parameters<typeof LegacyExpressionInput>[0]) {
  const items = useItemsCtx()
  return items && !props.model ? <ItemsExpressionInput {...props} /> : <LegacyExpressionInput {...props} />
}
