'use client'

import { useCallback, useEffect, useState } from 'react'
import { RefreshCw, Trash2 } from 'lucide-react'
import { useTranslations } from 'next-intl'
import { useCanWrite } from '@/contexts/AdminScopesContext'
import { useConfirm } from '@/contexts/ConfirmContext'
import IconButton from '@/components/ui/IconButton'
import { useActionToast } from '@/components/admin/kit'
import { Badge, Empty, Kpi, Section, Table, api, btnGhost, btnPrimary, count, inputCls } from '@/components/admin/channels/ui'
import { WidgetArea } from '@/components/admin/widgets/WidgetArea'

interface CatalogRef {
  id: string
  name: string
  productCount?: number
}
interface Item {
  retailerId: string
  name: string | null
  price: string | null
  availability: string | null
  imageUrl: string | null
}
interface Data {
  state: 'ready' | 'reconnect' | 'not_connected'
  error?: string
  catalogs: CatalogRef[]
  selected: { id: string; name: string } | null
  summary: CatalogRef | null
  items: Item[]
}
interface Product {
  id: string
  name: string
  sku: string | null
}

export default function Catalog() {
  const t = useTranslations('admin.marketing')
  const tc = useTranslations('common')
  const canWrite = useCanWrite('social')
  const toast = useActionToast()
  const confirm = useConfirm()
  const [d, setD] = useState<Data | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [products, setProducts] = useState<Product[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const load = useCallback(async () => {
    const r = await api<Data>('/api/admin/social/catalog')
    if (r.ok) {
      setD(r.data)
      setError(null)
    } else setError(r.data.error || t('socialPosts.catalog.loadFailed'))
  }, [t])

  useEffect(() => {
    load()
  }, [load])

  async function post(json: Record<string, unknown>, ok: string) {
    setBusy(true)
    const r = await api('/api/admin/social/catalog', { method: 'POST', json })
    setBusy(false)
    toast.result({ ok: r.ok, text: r.ok ? ok : r.data.error || t('socialPosts.catalog.requestFailed') })
    if (r.ok) await load()
    return r.ok
  }

  async function removeItem({ retailerId, name }: Item) {
    if (!(await confirm({ title: t('socialPosts.catalog.removeTitle'), message: t('socialPosts.catalog.removeMessage', { name: name ?? retailerId }), confirmLabel: tc('actions.remove'), variant: 'danger' }))) return
    await post({ action: 'delete', retailerId }, t('socialPosts.catalog.removed'))
  }

  async function openPicker() {
    if (products) return setProducts(null)
    const r = await api<{ products: Product[] }>('/api/admin/social/catalog?products=1')
    if (r.ok) setProducts(r.data.products)
    else toast.result({ ok: false, text: r.data.error || t('socialPosts.catalog.productsFailed') })
  }

  const toggle = (id: string) =>
    setPicked(s => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })

  if (error) return <p className="text-sm text-red-500 [overflow-wrap:anywhere]">{error}</p>
  if (!d) return <p className="text-sm text-foreground-muted">{t('socialPosts.catalog.loading')}</p>
  if (d.state !== 'ready') {
    return (
      <Section title={t('socialPosts.catalog.title')}>
        <p className="text-sm text-foreground-muted">
          {d.state === 'reconnect' ? t('socialPosts.catalog.reconnect') : t('socialPosts.catalog.connect')}
        </p>
      </Section>
    )
  }

  return (
    <div className="space-y-4">
      <Section title={t('socialPosts.catalog.metaTitle')}>
        <div className="flex items-center gap-3 flex-wrap">
          <select
            aria-label={t('socialPosts.catalog.title')}
            // inputCls has py-2; a select needs it off to stay one control high
            className={`${inputCls} h-control !py-0 max-w-xs`}
            value={d.selected?.id ?? ''}
            disabled={!canWrite || busy}
            onChange={e => e.target.value && post({ action: 'select', catalogId: e.target.value }, t('socialPosts.catalog.selected'))}
          >
            <option value="">{d.catalogs.length ? t('socialPosts.catalog.choose') : t('socialPosts.catalog.none')}</option>
            {d.catalogs.map(c => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
          {d.selected && <Badge tone="muted">{d.selected.id}</Badge>}
        </div>
      </Section>

      {d.selected && (
        <>
          <WidgetArea area="social.catalog.kpis">
            <Kpi label={t('socialPosts.catalog.title')} value={d.summary?.name ?? d.selected.name} />
            <Kpi label={t('socialPosts.catalog.productsInCatalog')} value={count(d.summary?.productCount ?? 0)} />
          </WidgetArea>

          {canWrite && (
            <Section title={t('socialPosts.catalog.pushTitle')}>
              <div className="flex items-center gap-2 flex-wrap">
                <button type="button" className={btnPrimary} disabled={busy} onClick={() => post({ action: 'sync' }, t('socialPosts.catalog.activeSent'))}>
                  <RefreshCw className={`w-4 h-4 ${busy ? 'animate-spin' : ''}`} /> {t('socialPosts.catalog.pushAll')}
                </button>
                <button type="button" className={btnGhost} onClick={openPicker}>
                  {products ? t('socialPosts.catalog.hideList') : t('socialPosts.catalog.chooseProducts')}
                </button>
                {products && (
                  <button
                    type="button"
                    className={btnGhost}
                    disabled={busy || picked.size === 0}
                    onClick={() => post({ action: 'sync', productIds: [...picked] }, t('socialPosts.catalog.selectedSent', { count: picked.size }))}
                  >
                    {t('socialPosts.catalog.pushSelected', { count: picked.size })}
                  </button>
                )}
              </div>
              {products && (
                <ul className="mt-3 max-h-64 overflow-auto divide-y divide-border-default rounded-lg border border-border-default">
                  {products.length === 0 && <li className="p-3 text-sm text-foreground-muted">{t('socialPosts.catalog.noActive')}</li>}
                  {products.map(p => (
                    <li key={p.id}>
                      <label className="flex items-center gap-2 px-3 py-2 text-sm cursor-pointer">
                        <input type="checkbox" className="shrink-0" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                        <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
                        <span className="max-w-[45%] shrink-0 truncate text-xs text-foreground-muted" title={p.sku ?? undefined}>{p.sku}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          )}

          <Section title={t('socialPosts.catalog.items')}>
            {d.items.length === 0 ? (
              <Empty msg={t('socialPosts.catalog.empty')} />
            ) : (
              <Table
                rows={d.items}
                rowKey={r => r.retailerId}
                cols={[
                  {
                    key: 'img',
                    label: '',
                    render: r => (r.imageUrl ? <img src={r.imageUrl} alt="" className="h-10 w-10 rounded object-cover" /> : null),
                  },
                  { key: 'id', label: t('socialPosts.catalog.retailerId'), render: r => <span title={r.retailerId} className="block max-w-[200px] truncate">{r.retailerId}</span>, sort: r => r.retailerId },
                  { key: 'name', wrap: true, label: t('socialPosts.catalog.name'), render: r => r.name ?? '-', sort: r => r.name ?? '' },
                  { key: 'price', label: t('socialPosts.catalog.price'), num: true, render: r => r.price ?? '-' },
                  { key: 'av', label: t('socialPosts.catalog.availability'), render: r => r.availability ?? '-', sort: r => r.availability ?? '' },
                  {
                    key: 'rm',
                    label: '',
                    render: r =>
                      canWrite ? (
                        <div className="flex justify-end">
                          <IconButton
                            icon={Trash2}
                            size="sm"
                            variant="danger"
                            label={t('socialPosts.catalog.removeItem', { id: r.retailerId })}
                            disabled={busy}
                            onClick={() => removeItem(r)}
                          />
                        </div>
                      ) : null,
                  },
                ]}
              />
            )}
          </Section>
        </>
      )}
    </div>
  )
}
