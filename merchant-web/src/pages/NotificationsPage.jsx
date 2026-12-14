import { useEffect, useMemo, useState } from 'react'
import {
  Activity, Bell, CalendarDays, CreditCard, Gift, Megaphone, MessageCircle,
  RefreshCw, ShoppingBag, Star, Check, X,
} from 'lucide-react'
import { apiRequest, merchantPath, queryString, tokenFor } from '../api'
import { number, relativeTime } from '../format'
import {
  Badge, EmptyState, ErrorBanner, LoadingLine, PageHeading, Pagination, Panel,
  SearchInput, Select, Toolbar,
} from '../components/ui'

const CATEGORIES = [
  { value: '', label: 'Tout' },
  { value: 'orders', label: 'Commandes' },
  { value: 'appointments', label: 'Rendez-vous' },
  { value: 'messages', label: 'Messages' },
  { value: 'reviews', label: 'Avis' },
  { value: 'rewards', label: 'Récompenses' },
  { value: 'campaigns', label: 'Campagnes' },
  { value: 'payments', label: 'Paiements' },
  { value: 'stats', label: 'Statistiques' },
]

const CATEGORY_ICONS = {
  orders: ShoppingBag,
  appointments: CalendarDays,
  messages: MessageCircle,
  reviews: Star,
  rewards: Gift,
  campaigns: Megaphone,
  payments: CreditCard,
  stats: Activity,
}

const CATEGORY_TONES = {
  orders: 'brand',
  appointments: 'info',
  messages: 'neutral',
  reviews: 'warning',
  rewards: 'good',
  campaigns: 'brand',
  payments: 'good',
  stats: 'info',
}

function unwrap(response) {
  const nested = response?.data && !Array.isArray(response.data) ? response.data : null
  const items = Array.isArray(response?.data) ? response.data : Array.isArray(nested?.data) ? nested.data : []
  return {
    items,
    pagination: response?.pagination || nested?.pagination || { page: 1, pages: 1, total: items.length },
    unreadCount: Number(response?.unreadCount ?? nested?.unreadCount ?? 0),
    counts: response?.counts || nested?.counts || {},
  }
}

export default function NotificationsPage({ tokenUser, company }) {
  const [category, setCategory] = useState('')
  const [unread, setUnread] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ items: [], pagination: { page: 1, pages: 1, total: 0 }, unreadCount: 0, counts: {} })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState('')

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(merchantPath(company._id, '/notifications') + queryString({
          category, unread: unread === 'unread' ? '1' : '', q: search.trim(), page, limit: 25,
        }), { token }))
        .then((response) => {
          if (!active) return
          setState(unwrap(response))
          setError('')
        })
        .catch((loadError) => { if (active) setError(loadError.message) })
        .finally(() => { if (active) setLoading(false) })
    }, search ? 250 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [tokenUser, company._id, category, unread, search, page, revision])

  const counts = useMemo(() => state.counts || {}, [state.counts])
  const totalUnread = Number(state.unreadCount || 0)

  async function markRead(keys) {
    if (!keys.length || busy) return
    setBusy('read')
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, '/notifications/read'), { token, method: 'POST', body: { keys } })
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  async function markAllRead() {
    if (busy) return
    setBusy('read-all')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, '/notifications/read-all'), { token, method: 'POST' })
      setNotice('Toutes les notifications sont marquées comme lues.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  async function dismiss(key) {
    if (busy) return
    setBusy(`dismiss:${key}`)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, '/notifications'), { token, method: 'DELETE', body: { keys: [key] } })
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  return <>
    <PageHeading
      eyebrow="CENTRE D’ACTIVITÉ"
      title="Notifications"
      description="Commandes, rendez-vous, messages, avis, récompenses et campagnes. Tout ce qui demande votre attention."
      action={<div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={markAllRead} disabled={Boolean(busy) || totalUnread === 0}>
          <Check size={15} /> Tout marquer comme lu
        </button>
        <button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}>
          <RefreshCw size={15} /> Actualiser
        </button>
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status">{notice}</div>}

    <Panel>
      <div className="segmented" role="tablist" aria-label="Catégories de notifications">
        {CATEGORIES.map((item) => <button
          key={item.value || 'all'}
          type="button"
          role="tab"
          aria-selected={category === item.value}
          className={category === item.value ? 'active' : ''}
          onClick={() => { setCategory(item.value); setPage(1) }}
        >
          {item.label}{item.value && counts[item.value] ? ` · ${number(counts[item.value])}` : ''}
        </button>)}
      </div>

      <Toolbar style={{ marginTop: 12 }}>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Rechercher dans les notifications" label="Rechercher dans les notifications" />
        <Select label="Lecture" value={unread} options={[{ value: '', label: 'Toutes' }, { value: 'unread', label: 'Non lues' }]} onChange={(value) => { setUnread(value); setPage(1) }} />
        <span className="toolbar-spacer" />
        <Badge tone={totalUnread ? 'brand' : 'neutral'}>{totalUnread ? `${number(totalUnread)} non lue${totalUnread > 1 ? 's' : ''}` : 'Aucune non lue'}</Badge>
      </Toolbar>

      {loading ? <LoadingLine label="Chargement des notifications…" /> : state.items.length ? <div className="list" role="list">
        {state.items.map((item) => {
          const Icon = CATEGORY_ICONS[item.category] || Bell
          const isUnread = !item.read
          return <div className="list-row" role="listitem" key={item.key} style={isUnread ? { alignItems: 'flex-start' } : { alignItems: 'flex-start', opacity: 0.78 }}>
            <span className={`metric-icon ${CATEGORY_TONES[item.category] || 'neutral'}`} aria-hidden="true"><Icon size={16} /></span>
            <span className="grow">
              <span className="cell-row" style={{ flexWrap: 'wrap' }}>
                <b>{item.title}</b>
                {isUnread && <Badge tone="brand">Nouveau</Badge>}
                <Badge tone="neutral">{CATEGORIES.find((entry) => entry.value === item.category)?.label || item.category}</Badge>
              </span>
              <small>{item.body}</small>
              <time>{relativeTime(item.createdAt)}</time>
            </span>
            <span className="inline-actions">
              {isUnread && <button type="button" className="secondary-button" disabled={Boolean(busy)} onClick={() => markRead([item.key])}>Marquer lu</button>}
              <button type="button" className="icon-button" aria-label={`Masquer ${item.title}`} disabled={Boolean(busy)} onClick={() => dismiss(item.key)}><X size={15} /></button>
            </span>
          </div>
        })}
      </div> : <EmptyState
        icon={Bell}
        title="Aucune notification"
        text={search || category || unread ? 'Modifiez les filtres pour voir d’autres activités.' : 'L’activité de votre entreprise apparaîtra ici.'}
      />}

      {!loading && state.items.length > 0 && <Pagination page={state.pagination.page || page} pages={state.pagination.pages || 1} total={state.pagination.total || state.items.length} onChange={setPage} />}
    </Panel>
  </>
}
