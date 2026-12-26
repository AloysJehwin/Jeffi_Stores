import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

// Shared auto-save primitives for Site Controls. ToastContext + AdminScopesContext are mocked;
// the PATCH /api/admin/settings call is a mocked global.fetch so we can prove the key/value sent.

const showToast = vi.fn<(...a: any[]) => any>()
vi.mock('@/contexts/ToastContext', () => ({
  useToast: () => ({ showToast }),
  useToastOptional: () => ({ showToast }),
}))

let canWrite = true
vi.mock('@/contexts/AdminScopesContext', () => ({
  useCanWrite: () => canWrite,
  RequireWrite: ({ children }: any) => <>{children}</>,
}))

// next/navigation router.refresh is called by refreshOnSave fields.
const refresh = vi.fn<(...a: any[]) => any>()
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }))

import {
  SectionCard,
  FullSpan,
  TextControl,
  TextAreaControl,
  NumberControl,
  ToggleControl,
  SelectControl,
  KeyboardShortcutControl,
} from '@/components/admin/site-controls/controls'
import AbroadChannels from '@/components/admin/site-controls/AbroadChannels'

function okFetch(ok = true) {
  return vi.fn<(...a: any[]) => any>().mockResolvedValue({ ok, json: async () => ({}) })
}

describe('SectionCard + FullSpan', () => {
  it('renders title, description and children', () => {
    render(
      <SectionCard title="Appearance" description="How the store looks">
        <p>inner</p>
      </SectionCard>
    )
    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeInTheDocument()
    expect(screen.getByText('How the store looks')).toBeInTheDocument()
    expect(screen.getByText('inner')).toBeInTheDocument()
  })

  it('omits the description paragraph when none is given', () => {
    render(
      <SectionCard title="Bare">
        <span>x</span>
      </SectionCard>
    )
    expect(screen.getByRole('heading', { name: 'Bare' })).toBeInTheDocument()
    // Only the heading text, no extra description node.
    expect(screen.queryByText('How the store looks')).not.toBeInTheDocument()
  })

  it('FullSpan wraps its children', () => {
    render(<FullSpan><button>act</button></FullSpan>)
    expect(screen.getByRole('button', { name: 'act' })).toBeInTheDocument()
  })
})

describe('TextControl', () => {
  beforeEach(() => {
    showToast.mockReset()
    refresh.mockReset()
    canWrite = true
  })

  it('renders label, hint and the initial value', () => {
    render(<TextControl settingKey="store_name" label="Store name" hint="Shown in header" initial="Acme" />)
    expect(screen.getByText('Store name')).toBeInTheDocument()
    expect(screen.getByText('Shown in header')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Acme')).toBeInTheDocument()
  })

  it('does not save on blur when the value is unchanged', () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<TextControl settingKey="store_name" label="Store name" initial="Acme" />)
    fireEvent.blur(screen.getByDisplayValue('Acme'))
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('PATCHes the new value on blur and toasts Saved', async () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<TextControl settingKey="store_name" label="Store name" initial="Acme" />)
    const input = screen.getByDisplayValue('Acme')
    fireEvent.change(input, { target: { value: 'Beta' } })
    fireEvent.blur(input)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body).toEqual({ key: 'store_name', value: 'Beta' })
    await waitFor(() => expect(showToast).toHaveBeenCalledWith('Saved', 'success'))
  })

  it('refreshes the router after a save when refreshOnSave is set', async () => {
    vi.stubGlobal('fetch', okFetch())
    render(<TextControl settingKey="store_name" label="Store name" initial="Acme" refreshOnSave />)
    const input = screen.getByDisplayValue('Acme')
    fireEvent.change(input, { target: { value: 'Gamma' } })
    fireEvent.blur(input)
    await waitFor(() => expect(refresh).toHaveBeenCalled())
  })

  it('disables the input when the admin cannot write', () => {
    canWrite = false
    render(<TextControl settingKey="store_name" label="Store name" initial="Acme" />)
    expect(screen.getByDisplayValue('Acme')).toBeDisabled()
  })
})

describe('NumberControl', () => {
  beforeEach(() => {
    showToast.mockReset()
    canWrite = true
  })

  it('renders prefix/suffix and the initial number as a string', () => {
    render(<NumberControl settingKey="min_order" label="Minimum" initial={500} prefix="₹" suffix="only" />)
    expect(screen.getByDisplayValue('500')).toBeInTheDocument()
    expect(screen.getByText('₹')).toBeInTheDocument()
    expect(screen.getByText('only')).toBeInTheDocument()
  })

  it('saves the parsed number on blur', async () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<NumberControl settingKey="min_order" label="Minimum" initial={500} />)
    const input = screen.getByDisplayValue('500')
    fireEvent.change(input, { target: { value: '750' } })
    fireEvent.blur(input)
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body).toEqual({ key: 'min_order', value: '750' })
  })

  it('reverts to the saved value and does not save when emptied', async () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<NumberControl settingKey="min_order" label="Minimum" initial={500} />)
    const input = screen.getByDisplayValue('500') as HTMLInputElement
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.blur(input)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(input.value).toBe('500')
  })
})

describe('ToggleControl', () => {
  beforeEach(() => {
    showToast.mockReset()
    canWrite = true
  })

  it('renders the label, hint and a switch reflecting the initial state', () => {
    render(<ToggleControl settingKey="guest_checkout" label="Guest checkout" hint="Allow buying without login" initial={true} />)
    expect(screen.getByText('Guest checkout')).toBeInTheDocument()
    expect(screen.getByText('Allow buying without login')).toBeInTheDocument()
    expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true')
  })

  it('toggles and PATCHes the boolean as a string', async () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(<ToggleControl settingKey="guest_checkout" label="Guest checkout" initial={false} />)
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body).toEqual({ key: 'guest_checkout', value: 'true' })
    await waitFor(() => expect(screen.getByRole('switch')).toHaveAttribute('aria-checked', 'true'))
  })

  it('shows the locked hint and does not save when locked', () => {
    const fetchMock = okFetch()
    vi.stubGlobal('fetch', fetchMock)
    render(
      <ToggleControl settingKey="guest_checkout" label="Guest checkout" hint="h" locked lockedHint="Upgrade to unlock" initial={false} />
    )
    expect(screen.getByText('Upgrade to unlock')).toBeInTheDocument()
    expect(screen.queryByText('h')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch'))
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe('SelectControl', () => {
  beforeEach(() => {
    showToast.mockReset()
    canWrite = true
  })

  it('renders the label and the current option label', () => {
    render(
      <SelectControl
        settingKey="messaging_provider"
        label="Messaging provider"
        hint="Who sends SMS"
        initial="twilio"
        options={[{ value: 'twilio', label: 'Twilio' }, { value: 'aws', label: 'AWS' }]}
      />
    )
    expect(screen.getByText('Messaging provider')).toBeInTheDocument()
    expect(screen.getByText('Who sends SMS')).toBeInTheDocument()
    // AdminSelect shows the selected option's label on its trigger.
    expect(screen.getByText('Twilio')).toBeInTheDocument()
  })

  it('stands under its label where a form asks for it, and has the page read again what it saved', async () => {
    refresh.mockReset()
    const fetchMock = okFetch()
    global.fetch = fetchMock as any
    const options = ['2025-26', '2026-27', '2027-28'].map(y => ({ value: y, label: y }))
    render(<SelectControl stacked refreshOnSave settingKey="business_lut_year" label="LUT valid for" hint="Until 31 March" initial="2025-26" options={options} />)
    const list = screen.getByRole('combobox', { name: 'LUT valid for' })
    expect(list.closest('[data-anchor="field"]')).toHaveTextContent('LUT valid forUntil 31 March2025-26')
    expect(list.closest('[data-list-card]')).toBeNull()
    fireEvent.click(list)
    fireEvent.click(screen.getByRole('option', { name: '2026-27' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ key: 'business_lut_year', value: '2026-27' })
  })
})

describe('every field is named by its label', () => {
  beforeEach(() => {
    canWrite = true
  })

  it('a screen reader reads the label, and the hint as the field’s description', () => {
    render(
      <>
        <TextControl settingKey="store_name" label="Store name" hint="Shown in header" initial="Acme" />
        <TextAreaControl settingKey="business_hours" label="Opening hours" initial="" />
        <NumberControl settingKey="min_order" label="Minimum" hint="Per order" initial={500} />
        <ToggleControl settingKey="guest_checkout" label="Guest checkout" initial={false} />
        <SelectControl settingKey="messaging_provider" label="Messaging provider" initial="twilio" options={[{ value: 'twilio', label: 'Twilio' }]} />
        <KeyboardShortcutControl settingKey="shortcut_search" label="Search" initial="mod+k" />
      </>
    )
    expect(screen.getByRole('textbox', { name: 'Store name' })).toHaveAccessibleDescription('Shown in header')
    expect(screen.getByLabelText('Store name')).toHaveDisplayValue('Acme')
    expect(screen.getByRole('textbox', { name: 'Opening hours' })).not.toHaveAttribute('aria-describedby')
    expect(screen.getByLabelText('Minimum')).toHaveAccessibleDescription('Per order')
    expect(screen.getByRole('switch', { name: 'Guest checkout' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Messaging provider' })).toBeInTheDocument()
    expect(screen.getByRole('group', { name: 'Search' })).toBeInTheDocument()
  })
})

describe('AbroadChannels', () => {
  const off = { sms: false, whatsapp: false }

  it('a store abroad without a number of its own reads why there is no switch', () => {
    render(<AbroadChannels smsTo={null} whatsapp={false} on={off} locks={{}} />)
    expect(screen.getByText(/reach Indian numbers only/)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
  })

  it('shows a switch for each channel it has a number on, locked while the add-on is missing', async () => {
    vi.stubGlobal('fetch', okFetch())
    const { rerender } = render(<AbroadChannels smsTo="Germany and Austria" whatsapp={false} on={off} locks={{}} />)
    expect(screen.getAllByRole('switch')).toHaveLength(1)
    expect(screen.getByText(/customers in Germany and Austria who choose them/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(JSON.parse(vi.mocked(fetch).mock.calls[0][1]!.body as string)).toEqual({ key: 'feature_sms_enabled', value: 'true' }))
    rerender(<AbroadChannels smsTo="Germany and Austria" whatsapp on={off} locks={{ whatsapp: 'addon' }} />)
    expect(screen.getAllByRole('switch')[1]).toBeDisabled()
    expect(screen.getByText(/Add SMS & WhatsApp in the ecom portal/)).toBeInTheDocument()
  })
})
