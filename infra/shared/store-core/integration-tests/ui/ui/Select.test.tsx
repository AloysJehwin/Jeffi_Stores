import { describe, it, expect, vi, afterEach } from 'vitest'
import { useState, type FormEvent } from 'react'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import Select, { MultiSelect, type Option, type SelectProps } from '@/components/ui/Select'
import { matching } from '@/components/ui/SelectOptions'

const opts: Option<string>[] = [
  { value: 'a', label: 'Apple' },
  { value: 'b', label: 'Banana' },
  { value: 'c', label: 'Cherry', disabled: true },
]

const places: Option<string>[] = [
  { value: '', label: 'Choose' },
  { value: 'CI', label: 'Côte d’Ivoire', suffix: '+225', search: "CI Côte d'Ivoire" },
  { value: 'DO', label: 'Dominican Republic', suffix: '+1809', search: 'DO Dominican Republic' },
  { value: 'DE', label: 'Germany', suffix: '+49', search: 'DE Germany' },
  { value: 'GB', label: 'United Kingdom', suffix: '+44', search: 'GB United Kingdom UK' },
  { value: 'US', label: 'United States', suffix: '+1', search: 'US United States USA' },
]

/** A labelled field over `places` that keeps what is picked. */
function Places({ start = '', onChange, ...rest }: Partial<SelectProps<string>> & { start?: string }) {
  const [value, setValue] = useState(start)
  return (
    <>
      <label htmlFor="place">Place</label>
      <Select
        id="place"
        {...rest}
        options={places}
        value={value}
        onChange={v => {
          setValue(v)
          onChange?.(v)
        }}
      />
    </>
  )
}
const trigger = () => screen.getByRole('combobox', { name: 'Place' })
const field = () => screen.getByRole('searchbox', { name: 'Search' })
const shown = () => screen.getAllByRole('option').map(o => o.textContent)

describe('Select (render + selection)', () => {
  it('renders the placeholder when nothing matches the value', () => {
    render(<Select value="" onChange={() => {}} options={opts} placeholder="Pick fruit" aria-label="fruit" />)
    expect(screen.getByRole('combobox')).toHaveTextContent('Pick fruit')
  })

  it('puts a prefix before the value in the trigger', () => {
    render(<Select value="b" onChange={() => {}} options={opts} aria-label="fruit" prefix={<b>Fruit</b>} />)
    const trigger = screen.getByRole('combobox')
    expect(trigger.textContent).toBe('FruitBanana')
    expect(trigger.firstElementChild?.textContent).toBe('Fruit')
  })

  it('renders the selected option label', () => {
    render(<Select value="b" onChange={() => {}} options={opts} aria-label="fruit" />)
    expect(screen.getByRole('combobox')).toHaveTextContent('Banana')
  })

  it('opens the listbox on click and shows the options', async () => {
    render(<Select value="" onChange={() => {}} options={opts} aria-label="fruit" />)
    fireEvent.click(screen.getByRole('combobox'))
    await waitFor(() => expect(screen.getByRole('listbox')).toBeInTheDocument())
    expect(screen.getByRole('option', { name: 'Apple' })).toBeInTheDocument()
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-expanded', 'true')
    expect(screen.queryByRole('searchbox')).toBeNull()
  })

  it('fires onChange with the picked value and closes', async () => {
    const onChange = vi.fn()
    render(<Select value="" onChange={onChange} options={opts} aria-label="fruit" />)
    fireEvent.click(screen.getByRole('combobox'))
    await waitFor(() => screen.getByRole('listbox'))
    fireEvent.click(screen.getByRole('option', { name: 'Apple' }))
    expect(onChange).toHaveBeenCalledWith('a')
  })

  it('does not select a disabled option', async () => {
    const onChange = vi.fn()
    render(<Select value="" onChange={onChange} options={opts} aria-label="fruit" />)
    fireEvent.click(screen.getByRole('combobox'))
    await waitFor(() => screen.getByRole('listbox'))
    fireEvent.click(screen.getByRole('option', { name: 'Cherry' }))
    expect(onChange).not.toHaveBeenCalled()
  })

  it('does not open when disabled', () => {
    render(<Select value="" onChange={() => {}} options={opts} aria-label="fruit" disabled />)
    const trigger = screen.getByRole('combobox')
    expect(trigger).toBeDisabled()
    fireEvent.click(trigger)
    expect(screen.queryByRole('listbox')).toBeNull()
  })

  it("takes a form's label and hint, says which option the arrow keys are on, and has the focus again after a pick", () => {
    render(
      <>
        <Places aria-describedby="hint" />
        <p id="hint">Where we send it</p>
      </>
    )
    expect(trigger()).toHaveAccessibleDescription('Where we send it')
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' })
    fireEvent.keyDown(trigger(), { key: 'ArrowDown' })
    expect(trigger()).toHaveAttribute('aria-controls', screen.getByRole('listbox', { name: 'Place' }).id)
    expect(trigger()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: /Ivoire/ }).id)
    fireEvent.click(screen.getByRole('option', { name: 'Germany +49' }))
    expect(screen.queryByRole('listbox')).toBeNull()
    expect(trigger()).toHaveTextContent('Germany +49')
    expect(trigger()).toHaveFocus()
  })
})

describe('Select with a search field', () => {
  const around = vi.fn()
  afterEach(() => {
    vi.restoreAllMocks()
    document.removeEventListener('keydown', around)
    around.mockClear()
  })

  it('opens on the whole list, with the focus in the field', () => {
    render(<Places searchable start="DE" />)
    fireEvent.click(trigger())
    expect(screen.getByRole('dialog', { name: 'Place' })).toContainElement(field())
    expect(field()).toHaveFocus()
    expect(shown()).toHaveLength(places.length)
    expect(screen.getByRole('option', { selected: true })).toHaveTextContent('Germany')
  })

  it('shows what the typed words find, and picks with the arrow keys and Enter', () => {
    const onChange = vi.fn()
    render(<Places searchable onChange={onChange} />)
    fireEvent.click(trigger())
    fireEvent.change(field(), { target: { value: 'united' } })
    expect(shown()).toEqual(['United Kingdom +44', 'United States +1'])
    fireEvent.keyDown(field(), { key: 'ArrowDown' })
    expect(field()).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: 'United States +1' }).id)
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(onChange.mock.calls).toEqual([['US']])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger()).toHaveFocus()
  })

  it('Enter takes the best match, also with the mouse resting on the list', () => {
    const onChange = vi.fn()
    render(<Places searchable onChange={onChange} />)
    fireEvent.click(trigger())
    fireEvent.change(field(), { target: { value: 'united' } })
    fireEvent.mouseEnter(screen.getByRole('option', { name: 'United States +1' }))
    fireEvent.keyDown(field(), { key: 'Enter' })
    expect(onChange.mock.calls).toEqual([['GB']])
  })

  it('says when nothing is found', () => {
    render(<Places searchable />)
    fireEvent.click(trigger())
    fireEvent.change(field(), { target: { value: 'atlantis' } })
    expect(screen.queryAllByRole('option')).toEqual([])
    expect(screen.getByRole('status')).toHaveTextContent('No results found')
  })

  it('leaves the focus on the list on a touch screen, so no keyboard comes up by itself', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({ matches: true } as MediaQueryList)
    const onChange = vi.fn()
    render(<Places searchable start="DO" onChange={onChange} />)
    fireEvent.click(trigger())
    const list = screen.getByRole('listbox', { name: 'Place' })
    expect(list).toHaveFocus()
    fireEvent.keyDown(list, { key: 'ArrowDown' })
    fireEvent.keyDown(list, { key: ' ' })
    expect(onChange).toHaveBeenCalledWith('DE')
  })

  it('opens on a letter typed on the closed field, and looks for it', () => {
    render(<Places searchable />)
    fireEvent.keyDown(trigger(), { key: 'g' })
    expect(field()).toHaveValue('g')
    expect(field()).toHaveFocus()
    expect(shown()).toEqual(['Germany +49', 'United Kingdom +44'])
  })

  it.each([true, false])('closes on Escape without closing a dialog around it (searchable: %s)', async searchable => {
    const { container } = render(<Places searchable={searchable} />)
    // A dialog may listen where React does: the document in the apps, the container here.
    container.addEventListener('keydown', around)
    document.addEventListener('keydown', around)
    trigger().focus()
    fireEvent.click(trigger())
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('listbox')).toBeNull()
    await waitFor(() => expect(trigger()).toHaveFocus())
    expect(around).not.toHaveBeenCalled()
    // Closed, the key is the dialog's.
    fireEvent.keyDown(trigger(), { key: 'Escape' })
    expect(around).toHaveBeenCalledTimes(2)
  })
})

describe('what the search finds', () => {
  const found = (query: string) => matching(places, query).map(o => o.value)

  it('puts beginnings and whole words first, then words that begin so, then the rest', () => {
    expect(found('united')).toEqual(['GB', 'US'])
    expect(found('1')).toEqual(['US', 'DO'])
    expect(found('public')).toEqual(['DO'])
  })

  it('knows codes and other names, whatever the case, the accents or a plus sign', () => {
    expect(found('COTE')).toEqual(['CI'])
    expect(found('+49')).toEqual(['DE'])
    expect(found('uk')).toEqual(['GB'])
  })

  it('puts a code or another name before labels that only begin so, and the label itself before both', () => {
    const near = [{ value: 'UA', label: 'Ukraine', search: 'UA Ukraine' }, { value: 'GQ', label: 'Equatorial Guinea', search: 'GQ Equatorial Guinea' }, { value: 'GN', label: 'Guinea', search: 'GN Guinea' }, ...places]
    expect(matching(near, 'uk').map(o => o.value)).toEqual(['GB', 'UA'])
    expect(matching(near, 'guinea').map(o => o.value)).toEqual(['GN', 'GQ'])
  })

  it('shows all until something is typed, and never finds the empty choice', () => {
    expect(found(' ')).toHaveLength(places.length)
    expect(found('choose')).toEqual([])
  })
})

describe('Select in a form', () => {
  it('is not sent without the required choice, and says so at the field', () => {
    const send = vi.fn((e: FormEvent) => e.preventDefault())
    render(
      <form onSubmit={send}>
        <Places required />
        <button>Send</button>
      </form>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(send).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('This field is required')
    expect(trigger()).toHaveFocus()
    expect(trigger()).toBeInvalid()
    expect(trigger()).toHaveAccessibleDescription('This field is required')

    fireEvent.click(trigger())
    fireEvent.click(screen.getByRole('option', { name: 'Germany +49' }))
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(send).toHaveBeenCalledTimes(1)
  })

  it('takes what the browser fills in: a value, a label, or what fromAutofill makes of it', () => {
    const onChange = vi.fn()
    const { container } = render(<Places autoComplete="country" fromAutofill={text => (text === 'Deutschland' ? 'DE' : null)} onChange={onChange} />)
    const input = container.querySelector<HTMLInputElement>('input[autocomplete="country"]')!
    for (const value of ['US', 'united kingdom', 'Deutschland', 'Atlantis']) fireEvent.change(input, { target: { value } })
    expect(onChange.mock.calls).toEqual([['US'], ['GB'], ['DE']])
    expect(trigger()).toHaveTextContent('Germany')
    // Empty again for the next time, and nobody's to reach by Tab or a screen reader.
    expect(input).toHaveValue('')
    expect(input).toHaveAttribute('tabindex', '-1')
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

describe('MultiSelect (render + toggle)', () => {
  it('renders placeholder with an empty selection', () => {
    render(<MultiSelect value={[]} onChange={() => {}} options={opts} placeholder="Choose" aria-label="fruits" />)
    expect(screen.getByRole('combobox')).toHaveTextContent('Choose')
  })

  it('renders chips for the selected values', () => {
    render(<MultiSelect value={['a', 'b']} onChange={() => {}} options={opts} aria-label="fruits" />)
    const trigger = screen.getByRole('combobox')
    expect(trigger).toHaveTextContent('Apple')
    expect(trigger).toHaveTextContent('Banana')
  })

  it('adds a value on option click (toggle on)', async () => {
    const onChange = vi.fn()
    render(<MultiSelect value={[]} onChange={onChange} options={opts} aria-label="fruits" />)
    fireEvent.click(screen.getByRole('combobox'))
    await waitFor(() => screen.getByRole('listbox'))
    fireEvent.click(screen.getByRole('option', { name: /Apple/ }))
    expect(onChange).toHaveBeenCalledWith(['a'])
  })

  it('removes a value via the chip remove button', () => {
    const onChange = vi.fn()
    render(<MultiSelect value={['a', 'b']} onChange={onChange} options={opts} aria-label="fruits" />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Apple' }))
    expect(onChange).toHaveBeenCalledWith(['b'])
  })
})
