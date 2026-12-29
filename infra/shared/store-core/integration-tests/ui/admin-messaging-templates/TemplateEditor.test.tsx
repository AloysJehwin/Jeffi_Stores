import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'

vi.mock('@/contexts/ToastContext', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('@/contexts/ConfirmContext', () => ({ useConfirm: () => vi.fn(), usePrompt: () => vi.fn() }))
vi.mock('@/components/admin/AIEnrichButton', () => ({ default: () => <button type="button">ai-enrich</button> }))
vi.mock('@/components/admin/ai/AiMediaButton', () => ({ default: () => null }))
vi.mock('@/components/admin/ai/AiVideoButton', () => ({ default: () => null }))
vi.mock('@/components/admin/email-composer/EmailComposer', () => ({ default: () => null }))
vi.mock('@/components/admin/email-composer/EmailBlockBuilder', () => ({ default: () => null }))
vi.mock('@/components/admin/messaging-templates/ScenarioFillDialog', () => ({ default: () => null }))
vi.mock('@/components/admin/messaging-templates/ResetToPlatformDialog', () => ({ default: () => null }))

import TemplateEditor, { type EditorTemplate } from '@/components/admin/messaging-templates/TemplateEditor'

const sms: EditorTemplate = { id: 't1', slug: 'order/shipped', channel: 'sms', name: 'Order shipped', body: 'Shipped', dlt_template_id: '123' }

describe('TemplateEditor readOnly', () => {
  it('keeps every action when editable', () => {
    const onSave = vi.fn(async () => null)
    render(<TemplateEditor value={sms} apiBase="/api/x" onChange={vi.fn()} onSave={onSave} canUseScenarioFill />)
    expect(screen.getByLabelText('DLT template ID')).toBeEnabled()
    expect(screen.getAllByText('ai-enrich').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Publish' }))
    expect(onSave).toHaveBeenCalledWith(true)
    expect(screen.getByRole('button', { name: 'Save as Draft' })).toBeInTheDocument()
  })

  it('disables the fields and drops save, publish and AI actions', () => {
    render(
      <TemplateEditor
        value={sms}
        apiBase="/api/x"
        onChange={vi.fn()}
        onSave={vi.fn(async () => null)}
        canUseScenarioFill
        readOnly
        banner={<p>Managed by Jeffi</p>}
      />
    )
    expect(screen.getByText('Managed by Jeffi')).toBeInTheDocument()
    expect(screen.getByLabelText('DLT template ID')).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Publish' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save as Draft' })).not.toBeInTheDocument()
    expect(screen.queryByText('ai-enrich')).not.toBeInTheDocument()
  })
})
