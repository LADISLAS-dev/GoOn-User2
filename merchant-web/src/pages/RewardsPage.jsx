import { useEffect, useMemo, useState } from 'react'
import {
  Archive, Copy, Gift, Pencil, Plus, RefreshCw, Ticket, TrendingUp, Clock3,
} from 'lucide-react'
import { apiRequest, merchantPath, queryString, tokenFor } from '../api'
import { dateTime, money, number, percent, shortDate } from '../format'
import {
  Badge, EmptyState, ErrorBanner, Field, LoadingLine, Modal, PageHeading, Pagination,
  Panel, ProgressBar, SearchInput, Select, StatCard, Toolbar,
} from '../components/ui'

const STATUS_OPTIONS = [
  { value: '', label: 'Toutes les récompenses' },
  { value: 'active', label: 'Publiées' },
  { value: 'draft', label: 'Brouillons' },
  { value: 'archived', label: 'Suspendues' },
]

const FORM_STATUS = [
  { value: 'draft', label: 'Brouillon' },
  { value: 'active', label: 'Publiée' },
  { value: 'archived', label: 'Suspendue' },
]

const EMPTY_FORM = {
  title: '', description: '', pointsCost: '', quantityLimit: '', status: 'draft',
  startsAt: '', expiresAt: '', conditions: '',
}

function toLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const offset = date.getTimezoneOffset() * 60000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

function fromLocalInput(value) {
  return value ? new Date(value).toISOString() : null
}

function statusBadge(status) {
  if (status === 'active') return <Badge tone="good">Publiée</Badge>
  if (status === 'archived') return <Badge tone="warning">Suspendue</Badge>
  return <Badge>Brouillon</Badge>
}

export default function RewardsPage({ tokenUser, company }) {
  const [status, setStatus] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ data: [], pagination: { page: 1, pages: 1, total: 0 } })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [modal, setModal] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState('')

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(merchantPath(company._id, '/reward-offers') + queryString({ status, q: search.trim(), page, limit: 25 }), { token }))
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
  }, [tokenUser, company._id, status, search, page, revision])

  const rows = result.data
  const totals = useMemo(() => rows.reduce((accumulator, row) => ({
    active: accumulator.active + (row.status === 'active' ? 1 : 0),
    redemptions: accumulator.redemptions + Number(row.stats?.redemptions || row.redeemedQuantity || 0),
    expirations: accumulator.expirations + Number(row.stats?.expired || 0),
    revenueMinor: accumulator.revenueMinor + Number(row.stats?.estimatedRevenueMinor || 0),
  }), { active: 0, redemptions: 0, expirations: 0, revenueMinor: 0 }), [rows])

  function openCreate() {
    setForm(EMPTY_FORM)
    setFormError('')
    setModal({ mode: 'create' })
  }

  function openEdit(offer) {
    setForm({
      title: offer.title || '',
      description: offer.description || '',
      pointsCost: offer.pointsCost ?? '',
      quantityLimit: offer.quantityLimit ?? '',
      status: offer.status || 'draft',
      startsAt: toLocalInput(offer.startsAt),
      expiresAt: toLocalInput(offer.expiresAt),
      conditions: offer.conditions || '',
    })
    setFormError('')
    setModal({ mode: 'edit', offer })
  }

  async function saveOffer(event) {
    event.preventDefault()
    if (saving) return
    const pointsCost = Number(form.pointsCost)
    if (!Number.isSafeInteger(pointsCost) || pointsCost < 1) { setFormError('Le coût doit être un nombre entier supérieur à 0.'); return }
    if (form.quantityLimit !== '' && (!Number.isSafeInteger(Number(form.quantityLimit)) || Number(form.quantityLimit) < 1)) { setFormError('La limite doit être un nombre entier supérieur à 0.'); return }
    if (form.startsAt && form.expiresAt && new Date(form.startsAt) >= new Date(form.expiresAt)) { setFormError('La date de fin doit être postérieure à la date de début.'); return }
    const body = {
      title: form.title.trim(),
      description: form.description.trim(),
      pointsCost,
      quantityLimit: form.quantityLimit === '' ? null : Number(form.quantityLimit),
      status: form.status,
      startsAt: fromLocalInput(form.startsAt),
      expiresAt: fromLocalInput(form.expiresAt),
      conditions: form.conditions.trim(),
    }
    setSaving(true)
    setFormError('')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      if (modal.mode === 'edit') {
        await apiRequest(`/rewards/company/${encodeURIComponent(company._id)}/offers/${encodeURIComponent(modal.offer._id)}`, { token, method: 'PATCH', body })
        setNotice('Récompense mise à jour.')
      } else {
        await apiRequest(`/rewards/company/${encodeURIComponent(company._id)}/offers`, { token, method: 'POST', body })
        setNotice('Récompense créée.')
      }
      setModal(null)
      setRevision((value) => value + 1)
    } catch (saveError) {
      setFormError(saveError.message)
    } finally {
      setSaving(false)
    }
  }

  async function quickAction(offer, action) {
    if (busyId) return
    const labels = { duplicate: 'dupliquer', suspend: 'suspendre', activate: 'publier' }
    if (!window.confirm(`Confirmer : ${labels[action]} « ${offer.title} » ?`)) return
    setBusyId(offer._id)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      if (action === 'duplicate') {
        await apiRequest(merchantPath(company._id, `/reward-offers/${encodeURIComponent(offer._id)}/duplicate`), { token, method: 'POST' })
        setNotice('Récompense dupliquée en brouillon.')
      } else if (action === 'suspend') {
        await apiRequest(merchantPath(company._id, `/reward-offers/${encodeURIComponent(offer._id)}/suspend`), { token, method: 'POST' })
        setNotice('Récompense suspendue.')
      } else {
        await apiRequest(`/rewards/company/${encodeURIComponent(company._id)}/offers/${encodeURIComponent(offer._id)}`, { token, method: 'PATCH', body: { status: 'active' } })
        setNotice('Récompense publiée.')
      }
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusyId('')
    }
  }

  return <>
    <PageHeading
      eyebrow="FIDÉLITÉ"
      title="Récompenses"
      description="Créez, programmez et mesurez les récompenses échangées avec vos points."
      action={<div className="page-heading-actions">
        <button type="button" className="primary-button" onClick={openCreate}><Plus size={15} /> Nouvelle récompense</button>
        <button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status">{notice}</div>}

    <div className="metric-grid">
      <StatCard label="Récompenses publiées" value={number(totals.active)} note="Visibles par les clients" icon={Gift} tone="brand" />
      <StatCard label="Utilisations" value={number(totals.redemptions)} note="Sur la page affichée" icon={Ticket} tone="good" />
      <StatCard label="Expirations" value={number(totals.expirations)} note="Réservations non retirées" icon={Clock3} tone="warning" />
      <StatCard label="Revenu estimé" value={money(totals.revenueMinor, company.currency || 'USD')} note="Commandes dans les 7 jours suivant l’usage" icon={TrendingUp} tone="info" />
    </div>

    <Panel>
      <Toolbar>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Rechercher une récompense" label="Rechercher une récompense" />
        <Select label="Statut de la récompense" value={status} options={STATUS_OPTIONS} onChange={(value) => { setStatus(value); setPage(1) }} />
        <span className="toolbar-spacer" />
        <span className="table-subtle">{number(result.pagination.total || rows.length)} récompense{Number(result.pagination.total || rows.length) > 1 ? 's' : ''}</span>
      </Toolbar>

      {loading ? <LoadingLine label="Chargement des récompenses…" /> : rows.length ? <div className="table-wrap">
        <table className="responsive">
          <thead><tr><th>Récompense</th><th>Statut</th><th className="num">Coût</th><th className="num">Stock</th><th>Utilisation</th><th className="num">Utilisations</th><th className="num">Revenu estimé</th><th>Période</th><th /></tr></thead>
          <tbody>
            {rows.map((offer) => {
              const stockLimit = offer.quantityLimit == null ? null : Number(offer.quantityLimit)
              const used = Number(offer.redeemedQuantity || offer.stats?.redemptions || 0)
              const usageRate = Number(offer.stats?.usageRate ?? (stockLimit ? (used / stockLimit) * 100 : 0))
              return <tr key={offer._id}>
                <td data-label="Récompense"><span className="cell-primary"><b>{offer.title}</b><small>{offer.description || 'Sans description'}</small></span></td>
                <td data-label="Statut">{statusBadge(offer.status)}</td>
                <td data-label="Coût" className="num">{number(offer.pointsCost)} pts</td>
                <td data-label="Stock" className="num">{stockLimit == null ? 'Illimité' : `${number(Math.max(0, stockLimit - used - Number(offer.reservedQuantity || 0)))} restants`}</td>
                <td data-label="Utilisation"><ProgressBar value={usageRate} max={100} tone="brand" label={`Utilisation de ${offer.title}`} /><small className="table-subtle">{percent(usageRate)}</small></td>
                <td data-label="Utilisations" className="num">{number(used)}</td>
                <td data-label="Revenu estimé" className="num">{money(offer.stats?.estimatedRevenueMinor || 0, offer.stats?.currency || company.currency || 'USD')}</td>
                <td data-label="Période">{offer.startsAt || offer.expiresAt ? `${offer.startsAt ? shortDate(offer.startsAt) : 'Maintenant'} → ${offer.expiresAt ? shortDate(offer.expiresAt) : 'Sans fin'}` : 'Permanente'}</td>
                <td data-label="">
                  <div className="inline-actions">
                    <button type="button" className="icon-button" aria-label={`Modifier ${offer.title}`} onClick={() => openEdit(offer)}><Pencil size={15} /></button>
                    <button type="button" className="icon-button" aria-label={`Dupliquer ${offer.title}`} disabled={busyId === offer._id} onClick={() => quickAction(offer, 'duplicate')}><Copy size={15} /></button>
                    {offer.status === 'active'
                      ? <button type="button" className="icon-button" aria-label={`Suspendre ${offer.title}`} disabled={busyId === offer._id} onClick={() => quickAction(offer, 'suspend')}><Archive size={15} /></button>
                      : <button type="button" className="secondary-button" disabled={busyId === offer._id} onClick={() => quickAction(offer, 'activate')}>Publier</button>}
                  </div>
                </td>
              </tr>
            })}
          </tbody>
        </table>
      </div> : <EmptyState
        icon={Gift}
        title="Aucune récompense"
        text={search || status ? 'Modifiez les filtres pour retrouver vos récompenses.' : 'Créez une première récompense pour fidéliser vos clients.'}
        action={<button type="button" className="primary-button" onClick={openCreate}><Plus size={15} /> Créer une récompense</button>}
      />}

      {!loading && rows.length > 0 && <Pagination page={result.pagination.page || page} pages={result.pagination.pages || 1} total={result.pagination.total || rows.length} onChange={setPage} />}
    </Panel>

    <Modal
      open={Boolean(modal)}
      title={modal?.mode === 'edit' ? 'Modifier la récompense' : 'Nouvelle récompense'}
      description="Les points sont définis par vous. Le client ne choisit jamais le montant de ses points."
      onClose={() => { if (!saving) setModal(null) }}
      footer={<>
        <button type="button" className="secondary-button" onClick={() => setModal(null)} disabled={saving}>Annuler</button>
        <button type="submit" form="reward-form" className="primary-button" disabled={saving}>{saving ? 'Enregistrement…' : 'Enregistrer'}</button>
      </>}
    >
      <form id="reward-form" onSubmit={saveOffer} className="form-grid">
        <Field label="Titre" required htmlFor="reward-title"><input id="reward-title" required minLength={2} maxLength={120} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></Field>
        <Field label="Statut" htmlFor="reward-status"><select id="reward-status" value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value })}>{FORM_STATUS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field>
        <Field label="Coût en points" required htmlFor="reward-points"><input id="reward-points" type="number" min="1" step="1" required value={form.pointsCost} onChange={(event) => setForm({ ...form, pointsCost: event.target.value })} /></Field>
        <Field label="Limite de stock" hint="Vide = illimité" htmlFor="reward-limit"><input id="reward-limit" type="number" min="1" step="1" value={form.quantityLimit} onChange={(event) => setForm({ ...form, quantityLimit: event.target.value })} /></Field>
        <Field label="Début de publication" htmlFor="reward-start"><input id="reward-start" type="datetime-local" value={form.startsAt} onChange={(event) => setForm({ ...form, startsAt: event.target.value })} /></Field>
        <Field label="Fin de publication" htmlFor="reward-end"><input id="reward-end" type="datetime-local" value={form.expiresAt} onChange={(event) => setForm({ ...form, expiresAt: event.target.value })} /></Field>
        <div style={{ gridColumn: '1 / -1' }}>
          <Field label="Description" htmlFor="reward-description"><textarea id="reward-description" maxLength={1000} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></Field>
        </div>
        <div style={{ gridColumn: '1 / -1' }}>
          <Field label="Conditions" hint="500 caractères maximum." htmlFor="reward-conditions"><textarea id="reward-conditions" maxLength={500} value={form.conditions} onChange={(event) => setForm({ ...form, conditions: event.target.value })} /></Field>
        </div>
        {formError && <div className="error-banner" role="alert" style={{ gridColumn: '1 / -1' }}>{formError}</div>}
      </form>
    </Modal>

    {modal?.mode === 'edit' && modal.offer?.startsAt && <p className="table-subtle">Dernière modification : {dateTime(modal.offer.updatedAt)}</p>}
  </>
}
