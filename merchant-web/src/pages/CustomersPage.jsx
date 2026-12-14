import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  Download, Heart, Mail, Phone, RefreshCw, Search, ShoppingBag, Star, Users,
  CalendarDays, Gift, ArrowLeft,
} from 'lucide-react'
import { API_BASE, apiRequest, merchantPath, queryString, tokenFor } from '../api'
import { dateTime, money, number, percent, shortDate } from '../format'
import {
  Avatar, Badge, EmptyState, ErrorBanner, Field, LoadingLine, Modal, PageHeading,
  Pagination, Panel, SearchInput, Select, StatCard, Toolbar,
} from '../components/ui'

const STATUS_OPTIONS = [
  { value: '', label: 'Tous les statuts' },
  { value: 'active', label: 'Actifs' },
  { value: 'lead', label: 'Prospects' },
  { value: 'inactive', label: 'Inactifs' },
]

const SORT_OPTIONS = [
  { value: 'recent', label: 'Dernière activité' },
  { value: 'spend', label: 'Dépenses' },
  { value: 'orders', label: 'Commandes' },
  { value: 'points', label: 'Points' },
  { value: 'name', label: 'Nom' },
]

const LEVEL_TONE = { Bronze: 'neutral', Silver: 'info', Gold: 'warning', Platinum: 'brand' }

export default function CustomersPage({ tokenUser, company }) {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('')
  const [favorite, setFavorite] = useState('')
  const [sort, setSort] = useState('recent')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ data: [], pagination: { page: 1, pages: 1, total: 0 } })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [selectedId, setSelectedId] = useState('')
  const [profile, setProfile] = useState(null)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [busyId, setBusyId] = useState('')
  const [exporting, setExporting] = useState(false)

  const query = useMemo(() => ({
    q: search.trim(),
    status,
    favorite: favorite === 'favorites' ? '1' : '',
    sort,
    page,
    limit: 25,
  }), [search, status, favorite, sort, page])

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(merchantPath(company._id, '/customers') + queryString(query), { token }))
        .then((response) => {
          if (!active) return
          setResult({
            data: Array.isArray(response.data) ? response.data : [],
            pagination: response.pagination || { page, pages: 1, total: 0 },
          })
          setError('')
        })
        .catch((loadError) => { if (active) setError(loadError.message) })
        .finally(() => { if (active) setLoading(false) })
    }, search ? 250 : 0)
    return () => { active = false; window.clearTimeout(timer) }
  }, [tokenUser, company._id, query, page, revision])

  useEffect(() => {
    if (!selectedId) { setProfile(null); return undefined }
    let active = true
    setProfileLoading(true)
    setProfileError('')
    tokenFor(tokenUser)
      .then((token) => apiRequest(merchantPath(company._id, `/customers/${encodeURIComponent(selectedId)}`), { token }))
      .then((response) => { if (active) setProfile(response.data || null) })
      .catch((loadError) => { if (active) setProfileError(loadError.message) })
      .finally(() => { if (active) setProfileLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, selectedId, revision])

  const rows = result.data
  const totals = useMemo(() => ({
    spendMinor: rows.reduce((sum, row) => sum + Number(row.spendMinor || 0), 0),
    points: rows.reduce((sum, row) => sum + Number(row.points || 0), 0),
    favorites: rows.filter((row) => row.isFavorite).length,
    repeat: rows.filter((row) => Number(row.ordersCount || 0) + Number(row.appointmentsCount || 0) > 1).length,
  }), [rows])

  const toggleFavorite = useCallback(async (customer) => {
    if (!customer?._id || busyId) return
    setBusyId(customer._id)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const next = !customer.isFavorite
      await apiRequest(merchantPath(company._id, `/customers/${encodeURIComponent(customer._id)}/favorite`), {
        token,
        method: 'PATCH',
        body: { favorite: next },
      })
      setResult((current) => ({
        ...current,
        data: current.data.map((row) => (row._id === customer._id ? { ...row, isFavorite: next } : row)),
      }))
      setProfile((current) => (current && current._id === customer._id ? { ...current, isFavorite: next } : current))
      setNotice(next ? 'Client ajouté aux favoris.' : 'Client retiré des favoris.')
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusyId('')
    }
  }, [busyId, company._id, tokenUser])

  async function exportCsv() {
    if (exporting) return
    setExporting(true)
    setError('')
    try {
      const token = await tokenFor(tokenUser)
      const response = await fetch(`${API_BASE}${merchantPath(company._id, '/customers/export')}`, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!response.ok) {
        const payload = await response.json().catch(() => ({}))
        throw new Error(payload.error || `Export impossible (${response.status})`)
      }
      const blob = await response.blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `clients-${String(company.name || 'goon').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setNotice('Export CSV téléchargé.')
    } catch (exportError) {
      setError(exportError.message)
    } finally {
      setExporting(false)
    }
  }

  return <>
    <PageHeading
      eyebrow="RELATION CLIENT"
      title="Clients"
      description="Consultez chaque client, ses dépenses, ses points et son historique complet."
      action={<div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={exportCsv} disabled={exporting}>
          <Download size={15} /> {exporting ? 'Export…' : 'Exporter CSV'}
        </button>
        <button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}>
          <RefreshCw size={15} /> Actualiser
        </button>
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status">{notice}</div>}

    <div className="metric-grid">
      <StatCard label="Clients affichés" value={number(result.pagination.total || rows.length)} note="Selon les filtres actifs" icon={Users} tone="brand" />
      <StatCard label="Dépenses cumulées" value={money(totals.spendMinor, rows[0]?.currency || company.currency || 'USD')} note="Sur la page affichée" icon={ShoppingBag} tone="good" />
      <StatCard label="Points fidélité" value={number(totals.points)} note="Sur la page affichée" icon={Gift} tone="info" />
      <StatCard label="Clients fidèles" value={number(totals.repeat)} note={`${number(totals.favorites)} favori${totals.favorites > 1 ? 's' : ''}`} icon={Heart} tone="warning" />
    </div>

    <Panel>
      <Toolbar>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Nom, e-mail ou téléphone" label="Rechercher un client" />
        <Select label="Statut du client" value={status} options={STATUS_OPTIONS} onChange={(value) => { setStatus(value); setPage(1) }} />
        <Select label="Favoris" value={favorite} options={[{ value: '', label: 'Tous les clients' }, { value: 'favorites', label: 'Favoris uniquement' }]} onChange={(value) => { setFavorite(value); setPage(1) }} />
        <Select label="Trier par" value={sort} options={SORT_OPTIONS} onChange={(value) => { setSort(value); setPage(1) }} />
        <span className="toolbar-spacer" />
        <span className="table-subtle">{number(result.pagination.total || 0)} client{Number(result.pagination.total || 0) > 1 ? 's' : ''}</span>
      </Toolbar>

      {loading ? <LoadingLine label="Chargement des clients…" /> : rows.length ? <div className="table-wrap">
        <table className="responsive">
          <thead>
            <tr>
              <th>Client</th><th>Statut</th><th className="num">Commandes</th><th className="num">Rendez-vous</th>
              <th className="num">Dépenses</th><th className="num">Points</th><th>Niveau</th><th>Dernière visite</th><th />
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => <tr key={row._id}>
              <td data-label="Client">
                <button type="button" className="cell-row link-row" style={{ background: 'transparent', border: 0, padding: 0, textAlign: 'left', color: 'inherit' }} onClick={() => setSelectedId(row._id)}>
                  <Avatar name={row.name} src={row.photo} size={32} />
                  <span className="cell-primary"><b>{row.name || 'Client'}</b><small>{row.email || row.phone || 'Sans contact'}</small></span>
                </button>
              </td>
              <td data-label="Statut"><Badge tone={row.status === 'active' ? 'good' : row.status === 'lead' ? 'info' : 'neutral'}>{row.status === 'active' ? 'Actif' : row.status === 'lead' ? 'Prospect' : 'Inactif'}</Badge></td>
              <td data-label="Commandes" className="num">{number(row.ordersCount)}</td>
              <td data-label="Rendez-vous" className="num">{number(row.appointmentsCount)}</td>
              <td data-label="Dépenses" className="num">{money(row.spendMinor, row.currency || 'USD')}</td>
              <td data-label="Points" className="num">{number(row.points)}</td>
              <td data-label="Niveau"><Badge tone={LEVEL_TONE[row.level] || 'neutral'}>{row.level || 'Bronze'}</Badge></td>
              <td data-label="Dernière visite">{row.lastVisitAt ? shortDate(row.lastVisitAt) : '—'}</td>
              <td data-label="">
                <div className="inline-actions">
                  <button type="button" className="icon-button" aria-label={`${row.isFavorite ? 'Retirer' : 'Ajouter'} ${row.name} ${row.isFavorite ? 'des' : 'aux'} favoris`} aria-pressed={Boolean(row.isFavorite)} disabled={busyId === row._id} onClick={() => toggleFavorite(row)}>
                    <Heart size={15} fill={row.isFavorite ? 'currentColor' : 'none'} />
                  </button>
                  <button type="button" className="secondary-button" onClick={() => setSelectedId(row._id)}>Fiche</button>
                </div>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div> : <EmptyState
        icon={Users}
        title="Aucun client trouvé"
        text={search || status || favorite ? 'Modifiez la recherche ou les filtres.' : 'Les clients apparaissent dès une commande, un rendez-vous ou une fiche créée.'}
      />}

      {!loading && rows.length > 0 && <Pagination page={result.pagination.page || page} pages={result.pagination.pages || 1} total={result.pagination.total || rows.length} onChange={(next) => setPage(next)} />}
    </Panel>

    <Modal
      open={Boolean(selectedId)}
      title={profile?.name || 'Fiche client'}
      description={profile ? `${profile.email || 'Sans e-mail'}${profile.phone ? ` · ${profile.phone}` : ''}` : undefined}
      onClose={() => { setSelectedId(''); setProfile(null); setProfileError('') }}
      footer={<>
        <button type="button" className="secondary-button" onClick={() => { setSelectedId(''); setProfile(null) }}><ArrowLeft size={15} /> Fermer</button>
        {profile && <button type="button" className="primary-button" onClick={() => toggleFavorite(profile)} disabled={busyId === profile._id}>
          <Heart size={15} fill={profile.isFavorite ? 'currentColor' : 'none'} /> {profile.isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
        </button>}
      </>}
    >
      {profileLoading && <LoadingLine label="Chargement de la fiche…" />}
      {profileError && <ErrorBanner message={profileError} />}
      {profile && !profileLoading && <>
        <div className="detail-grid">
          <div className="detail-item"><small>Dépenses</small><b>{money(profile.spendMinor, profile.currency || 'USD')}</b></div>
          <div className="detail-item"><small>Points</small><b>{number(profile.points)}</b></div>
          <div className="detail-item"><small>Niveau</small><b>{profile.level || 'Bronze'}</b></div>
          <div className="detail-item"><small>Commandes</small><b>{number(profile.ordersCount)}</b></div>
          <div className="detail-item"><small>Rendez-vous</small><b>{number(profile.appointmentsCount)}</b></div>
          <div className="detail-item"><small>Récompenses utilisées</small><b>{number(profile.rewardsUsed)}</b></div>
          <div className="detail-item"><small>Avis laissés</small><b>{number(profile.reviewsCount)}</b></div>
          <div className="detail-item"><small>Dernière visite</small><b>{profile.lastVisitAt ? shortDate(profile.lastVisitAt) : '—'}</b></div>
        </div>

        <div className="two-col" style={{ marginTop: 18 }}>
          <section>
            <div className="panel-head"><div><span className="eyebrow">HISTORIQUE</span><h2><ShoppingBag size={14} /> Commandes</h2></div></div>
            {Array.isArray(profile.history?.orders) && profile.history.orders.length ? <div className="list">
              {profile.history.orders.map((order) => <div className="list-row" key={order._id || order.orderNumber}>
                <span className="grow"><b>{order.orderNumber || 'Commande'}</b><small>{order.status || '—'} · {shortDate(order.createdAt)}</small></span>
                <b>{money(order.totalMinor, order.currency || profile.currency || 'USD')}</b>
              </div>)}
            </div> : <p className="table-subtle">Aucune commande enregistrée.</p>}
          </section>
          <section>
            <div className="panel-head"><div><span className="eyebrow">HISTORIQUE</span><h2><CalendarDays size={14} /> Rendez-vous</h2></div></div>
            {Array.isArray(profile.history?.appointments) && profile.history.appointments.length ? <div className="list">
              {profile.history.appointments.map((appointment) => <div className="list-row" key={appointment._id}>
                <span className="grow"><b>{appointment.date || shortDate(appointment.createdAt)}</b><small>{appointment.status || '—'}</small></span>
                <b>{money(appointment.totalMinor, appointment.currency || profile.currency || 'USD')}</b>
              </div>)}
            </div> : <p className="table-subtle">Aucun rendez-vous enregistré.</p>}
          </section>
        </div>

        <div className="two-col" style={{ marginTop: 18 }}>
          <section>
            <div className="panel-head"><div><span className="eyebrow">HISTORIQUE</span><h2><Star size={14} /> Avis</h2></div></div>
            {Array.isArray(profile.history?.reviews) && profile.history.reviews.length ? <div className="list">
              {profile.history.reviews.map((review) => <div className="list-row" key={review._id}>
                <span className="grow"><b>{review.rating ? `${review.rating}/5` : 'Avis'}</b><small>{review.comment || 'Sans commentaire'}</small></span>
                <time>{shortDate(review.createdAt)}</time>
              </div>)}
            </div> : <p className="table-subtle">Aucun avis enregistré.</p>}
          </section>
          <section>
            <div className="panel-head"><div><span className="eyebrow">HISTORIQUE</span><h2><Gift size={14} /> Récompenses</h2></div></div>
            {Array.isArray(profile.history?.rewards) && profile.history.rewards.length ? <div className="list">
              {profile.history.rewards.map((reward) => <div className="list-row" key={reward._id}>
                <span className="grow"><b>{reward.title || 'Récompense'}</b><small>{reward.status || '—'} · {number(reward.pointsCost)} points</small></span>
                <time>{shortDate(reward.createdAt)}</time>
              </div>)}
            </div> : <p className="table-subtle">Aucune récompense utilisée.</p>}
          </section>
        </div>

        {(profile.email || profile.phone) && <div className="inline-actions" style={{ marginTop: 16 }}>
          {profile.email && <a className="secondary-button" href={`mailto:${profile.email}`}><Mail size={15} /> {profile.email}</a>}
          {profile.phone && <a className="secondary-button" href={`tel:${profile.phone}`}><Phone size={15} /> {profile.phone}</a>}
        </div>}
      </>}
    </Modal>
  </>
}
