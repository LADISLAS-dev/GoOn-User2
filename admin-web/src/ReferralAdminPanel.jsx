import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, ArrowUpRight, Check, Clock3, CreditCard, Download, Eye, Gift, RefreshCw, Search, SlidersHorizontal, Users, X } from 'lucide-react'
import { apiRequest, downloadApiFile } from './api'
import { formatMoneyMinor } from './growthFormat'

const REFERRAL_STATUS_LABELS = {
  pending: 'En attente',
  qualified: 'En attente d’utilisation',
  rewarded: 'Récompensé',
  rejected: 'Refusé',
}
const REFERRAL_STATUS_TONE = {
  rewarded: 'good',
  pending: 'warning',
  qualified: '',
  rejected: 'attention',
}
const PAYOUT_METHOD_LABELS = {
  paypal: 'PayPal',
  stripe: 'Stripe',
  bank_transfer: 'Virement bancaire',
  mobile_money: 'Mobile money',
  cash: 'Espèces',
  other: 'Autre',
}
const PAYOUT_STATUS_LABELS = { pending: 'En attente', paid: 'Payé', cancelled: 'Annulé' }
const PAYOUT_STATUS_TONE = { paid: 'good', pending: 'warning', cancelled: 'attention' }
const PAYOUT_REQUEST_STATUS_LABELS = { pending: 'En attente', approved: 'Acceptée', rejected: 'Refusée', cancelled: 'Annulée', paid: 'Payée' }
const PAYOUT_REQUEST_STATUS_TONE = { pending: 'warning', approved: '', rejected: 'attention', cancelled: 'attention', paid: 'good' }
const TRANSACTION_SOURCE_LABELS = {
  referral_reward: 'Récompense parrainage',
  admin_adjustment: 'Ajustement admin',
  payout: 'Paiement',
  payout_refund: 'Remboursement paiement',
}

function dateLabel(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

function fullDateLabel(value) {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('fr-FR', {
    weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function countryLabel(code, name) {
  if (name) return name
  const clean = String(code || '').trim().toUpperCase()
  if (!clean) return '—'
  try {
    return new Intl.DisplayNames(['fr'], { type: 'region' }).of(clean) || clean
  } catch (_) {
    return clean
  }
}

function userLabel(user) {
  if (!user) return '—'
  return user.name || user.email || '—'
}

function Metric({ label, value, note }) {
  return <article className="metric-card"><span className="metric-label">{label}</span><strong className="metric-value">{value}</strong><span className="metric-note">{note}</span></article>
}

export default function ReferralAdminPanel({ tokenUser }) {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [saving, setSaving] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState('all')
  const [payoutForm, setPayoutForm] = useState({
    userId: '', amount: '', method: 'paypal', destination: '', reference: '', note: '', markPaid: true,
  })
  const [adjustForm, setAdjustForm] = useState({ userId: '', direction: 'credit', amount: '', reason: '' })
  const [settingsForm, setSettingsForm] = useState({
    rewardAmount: '5.00', minPayoutAmount: '10.00', maxInvitesPerDay: '20', requireVerifiedAccount: true, autoPayoutEnabled: false,
  })
  const [detailUserId, setDetailUserId] = useState('')
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    tokenUser.getIdToken()
      .then((token) => apiRequest('/growth/admin/referrals', { token }))
      .then((result) => { if (active) setData(result.data || null) })
      .catch((loadError) => { if (active) setError(String(loadError.message || 'Impossible de charger les parrainages.')) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, reloadKey])

  useEffect(() => {
    if (!data?.settings) return
    setSettingsForm({
      rewardAmount: (Number(data.settings.rewardAmountMinor || 0) / 100).toFixed(2),
      minPayoutAmount: (Number(data.settings.minPayoutMinor || 0) / 100).toFixed(2),
      maxInvitesPerDay: String(data.settings.maxInvitesPerDay ?? 20),
      requireVerifiedAccount: data.settings.requireVerifiedAccount !== false,
      autoPayoutEnabled: Boolean(data.settings.autoPayoutEnabled),
    })
  }, [data?.settings])

  async function runAction(key, action, successMessage) {
    if (saving) return null
    setSaving(key)
    setError('')
    setNotice('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await action(token)
      setNotice(typeof successMessage === 'function' ? successMessage(result) : successMessage)
      setReloadKey((value) => value + 1)
      return result
    } catch (actionError) {
      setError(String(actionError.message || 'L’action a échoué.'))
      return null
    } finally {
      setSaving('')
    }
  }

  const referrals = useMemo(() => {
    const rows = Array.isArray(data?.referrals) ? data.referrals : []
    const needle = search.trim().toLowerCase()
    return rows.filter((row) => {
      if (statusFilter !== 'all' && row.status !== statusFilter) return false
      if (!needle) return true
      return [
        row.code, row.inviter?.name, row.inviter?.email, row.invitee?.name, row.invitee?.email,
        row.countryCode, row.countryName, row.countryName || countryLabel(row.countryCode),
      ].filter(Boolean).join(' ').toLowerCase().includes(needle)
    })
  }, [data?.referrals, search, statusFilter])

  const wallets = Array.isArray(data?.wallets) ? data.wallets : []
  const payouts = Array.isArray(data?.payouts) ? data.payouts : []
  const payoutRequests = Array.isArray(data?.payoutRequests) ? data.payoutRequests : []
  const transactions = Array.isArray(data?.transactions) ? data.transactions : []
  const summary = data?.summary || {}
  const currency = data?.currency || 'USD'
  const rewardAmountMinor = Number(data?.rewardAmountMinor || 500)
  const autoPayout = data?.autoPayout || { enabled: false, providers: {} }
  const providers = autoPayout.providers || {}
  const pendingPayoutRequests = Number(summary.pendingPayoutRequests || payoutRequests.filter((item) => item.status === 'pending').length)
  const totalReferrals = Number(summary.totalReferrals || 0)
  const usedReferrals = Number(summary.usedReferrals || 0)
  const usageRate = totalReferrals > 0 ? Math.round((usedReferrals / totalReferrals) * 100) : 0

  function preparePayout(wallet) {
    setPayoutForm((current) => ({
      ...current,
      userId: String(wallet.userId || wallet.user?._id || ''),
      amount: (Number(wallet.availableMinor || 0) / 100).toFixed(2),
    }))
    setNotice(`Paiement préparé pour ${userLabel(wallet.user)}.`)
  }

  function prepareAdjust(wallet) {
    setAdjustForm((current) => ({ ...current, userId: String(wallet.userId || wallet.user?._id || '') }))
    setNotice(`Ajustement préparé pour ${userLabel(wallet.user)}.`)
  }

  function openDetail(userId) {
    if (!userId) return
    setDetailUserId(String(userId))
    setDetail(null)
    setDetailLoading(true)
    setError('')
    tokenUser.getIdToken()
      .then((token) => apiRequest(`/growth/admin/referrals/users/${encodeURIComponent(userId)}`, { token }))
      .then((result) => setDetail(result.data || null))
      .catch((detailError) => { setError(String(detailError.message || 'Impossible de charger la fiche.')); setDetailUserId('') })
      .finally(() => setDetailLoading(false))
  }

  async function exportCsv(type) {
    setError('')
    try {
      const token = await tokenUser.getIdToken()
      const result = await downloadApiFile(`/growth/admin/referrals/export?type=${encodeURIComponent(type)}`, { token })
      const objectUrl = URL.createObjectURL(result.blob)
      const link = document.createElement('a')
      link.href = objectUrl
      link.download = `goon-parrainage-${type}-${new Date().toISOString().slice(0, 10)}.csv`
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60000)
      setNotice('Export CSV téléchargé.')
    } catch (exportError) {
      setError(String(exportError.message || 'Impossible de télécharger l’export.'))
    }
  }

  async function saveSettings(event) {
    event.preventDefault()
    const rewardAmount = Number(settingsForm.rewardAmount)
    const minPayoutAmount = Number(settingsForm.minPayoutAmount)
    const maxInvitesPerDay = Number(settingsForm.maxInvitesPerDay)
    if (!Number.isFinite(rewardAmount) || rewardAmount <= 0) return setError('Indique une récompense valide supérieure à 0 $.')
    if (!Number.isFinite(minPayoutAmount) || minPayoutAmount <= 0) return setError('Indique un seuil de paiement valide supérieur à 0 $.')
    if (!Number.isSafeInteger(maxInvitesPerDay) || maxInvitesPerDay < 1) return setError('Indique une limite quotidienne entière supérieure ou égale à 1.')
    await runAction('settings', (token) => apiRequest('/growth/admin/referrals/settings', {
      token,
      method: 'PATCH',
      body: {
        rewardAmount,
        minPayoutAmount,
        maxInvitesPerDay,
        requireVerifiedAccount: Boolean(settingsForm.requireVerifiedAccount),
        autoPayoutEnabled: Boolean(settingsForm.autoPayoutEnabled),
        reason: 'Mise à jour des réglages de parrainage depuis l’administration',
      },
    }), 'Réglages de parrainage enregistrés.')
  }

  async function approvePayoutRequestRow(request) {
    if (!window.confirm(`Valider la demande de ${formatMoneyMinor(request.amountMinor, request.currency || currency)} de ${userLabel(request.user)} ?`)) return
    const result = await runAction(`request-approve:${request._id}`, (token) => apiRequest(`/growth/admin/referrals/payout-requests/${encodeURIComponent(request._id)}/approve`, { token, method: 'POST', body: {} }), (response) => {
      const dataValue = response?.data
      if (dataValue?.autoPayout?.status === 'failed') return `Demande acceptée, mais paiement automatique échoué : ${dataValue.autoPayout.error || 'erreur inconnue'}`
      if (dataValue?.autoPayout?.status === 'paid') return 'Demande acceptée et payée automatiquement.'
      return 'Demande acceptée. Le paiement est en attente.'
    })
    return result
  }

  async function rejectPayoutRequestRow(request) {
    const reason = window.prompt('Motif du refus de la demande de paiement (8 caractères minimum) :')
    if (!reason) return
    await runAction(`request-reject:${request._id}`, (token) => apiRequest(`/growth/admin/referrals/payout-requests/${encodeURIComponent(request._id)}/reject`, { token, method: 'POST', body: { reason } }), 'Demande de paiement refusée.')
  }

  async function retryAutoPayout(payout) {
    if (!window.confirm(`Lancer le paiement automatique de ${formatMoneyMinor(payout.amountMinor, payout.currency || currency)} via ${PAYOUT_METHOD_LABELS[payout.method] || payout.method} ?`)) return
    await runAction(`auto-pay:${payout._id}`, (token) => apiRequest(`/growth/admin/referrals/payouts/${encodeURIComponent(payout._id)}/auto-pay`, { token, method: 'POST', body: {} }), 'Paiement automatique envoyé.')
  }

  async function backfillQualified() {
    if (!window.confirm('Créditer les anciens parrainages qualifiés et les parrainages actifs dont le crédit a échoué ? Les nouveaux filleuls qui n’ont pas encore utilisé l’app ne seront pas crédités.')) return
    await runAction('backfill', (token) => apiRequest('/growth/admin/referrals/backfill-qualified', { token, method: 'POST', body: {} }), (response) => {
      const value = response?.data || {}
      return `${Number(value.processed || 0)} parrainage(s) traité(s), ${Number(value.credited || 0)} crédité(s), ${Number(value.failed || 0)} échec(s).`
    })
  }

  async function approveReferralRow(referral) {
    if (!window.confirm(`Valider le parrainage ${referral.code} et créditer ${formatMoneyMinor(rewardAmountMinor, currency)} au parrain ?`)) return
    await runAction(`approve:${referral._id}`, (token) => apiRequest(`/growth/admin/referrals/${encodeURIComponent(referral._id)}/approve`, { token, method: 'POST', body: {} }), 'Parrainage validé et récompense créditée.')
  }

  async function rejectReferralRow(referral) {
    const reason = window.prompt('Motif du refus du parrainage (8 caractères minimum) :')
    if (!reason) return
    await runAction(`reject:${referral._id}`, (token) => apiRequest(`/growth/admin/referrals/${encodeURIComponent(referral._id)}/reject`, { token, method: 'POST', body: { reason } }), 'Parrainage refusé.')
  }

  async function submitPayout(event) {
    event.preventDefault()
    const amountMinor = Math.round(Number(payoutForm.amount) * 100)
    if (!payoutForm.userId) return setError('Sélectionne un utilisateur à payer.')
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return setError('Indique un montant valide supérieur à 0 $.')
    if (payoutForm.destination.trim().length < 2) return setError('Indique la destination du paiement (PayPal, IBAN, numéro mobile, etc.).')
    await runAction('payout', async (token) => {
      const response = await apiRequest('/growth/admin/referrals/payouts', {
        token,
        method: 'POST',
        body: {
          userId: payoutForm.userId,
          amountMinor,
          method: payoutForm.method,
          destination: payoutForm.destination.trim(),
          reference: payoutForm.reference.trim(),
          note: payoutForm.note.trim(),
          markPaid: payoutForm.markPaid,
        },
      })
      setPayoutForm({ userId: '', amount: '', method: 'paypal', destination: '', reference: '', note: '', markPaid: true })
      return response
    }, (response) => {
      const auto = response?.data?.autoPayout
      if (auto?.status === 'failed') return `Paiement enregistré, mais paiement automatique échoué : ${auto.error || 'erreur inconnue'}`
      if (auto?.status === 'paid') return 'Paiement enregistré et envoyé automatiquement.'
      return 'Paiement enregistré.'
    })
  }

  async function submitAdjust(event) {
    event.preventDefault()
    const absoluteMinor = Math.round(Number(adjustForm.amount) * 100)
    if (!adjustForm.userId) return setError('Sélectionne un utilisateur.')
    if (!Number.isSafeInteger(absoluteMinor) || absoluteMinor <= 0) return setError('Indique un montant valide supérieur à 0 $.')
    if (adjustForm.reason.trim().length < 8) return setError('Le motif doit contenir au moins 8 caractères.')
    const amountMinor = adjustForm.direction === 'debit' ? -absoluteMinor : absoluteMinor
    await runAction('adjust', async (token) => {
      await apiRequest(`/growth/admin/referrals/wallets/${encodeURIComponent(adjustForm.userId)}/adjust`, {
        token,
        method: 'POST',
        body: { userId: adjustForm.userId, amountMinor, reason: adjustForm.reason.trim(), direction: adjustForm.direction },
      })
      setAdjustForm({ userId: '', direction: 'credit', amount: '', reason: '' })
    }, 'Solde ajusté et mouvement enregistré.')
  }

  async function markPayoutPaid(payout) {
    if (!window.confirm(`Marquer le paiement de ${formatMoneyMinor(payout.amountMinor, payout.currency || currency)} à ${userLabel(payout.user)} comme payé ?`)) return
    await runAction(`paid:${payout._id}`, (token) => apiRequest(`/growth/admin/referrals/payouts/${encodeURIComponent(payout._id)}/paid`, { token, method: 'PATCH', body: {} }), 'Paiement marqué comme payé.')
  }

  async function cancelPayout(payout) {
    const reason = window.prompt('Motif d’annulation du paiement (8 caractères minimum) :')
    if (!reason) return
    await runAction(`cancel:${payout._id}`, (token) => apiRequest(`/growth/admin/referrals/payouts/${encodeURIComponent(payout._id)}/cancel`, { token, method: 'POST', body: { reason } }), 'Paiement annulé et montant remboursé au solde.')
  }

  return <div className="growth-page referral-admin-page">
    <div className="page-heading">
      <div>
        <div className="eyebrow">REFERRALS & PAYOUTS</div>
        <h1>Parrainage & paiements</h1>
        <p>Suivez les parrainages, les pays, l’activité des filleuls et gérez les fonds de {formatMoneyMinor(rewardAmountMinor, currency)} par parrainage accepté.</p>
      </div>
      <div className="page-heading-actions">
        <button type="button" className="secondary-button" onClick={() => exportCsv('referrals')} disabled={loading || !data}><Download size={15} /> CSV parrainages</button>
        <button type="button" className="secondary-button" onClick={() => exportCsv('payouts')} disabled={loading || !data}><Download size={15} /> CSV paiements</button>
        <button type="button" className="secondary-button" onClick={backfillQualified} disabled={loading || Boolean(saving)}><RefreshCw size={15} /> Créditer les anciens</button>
        <button type="button" className="secondary-button" onClick={() => setReloadKey((value) => value + 1)} disabled={loading || Boolean(saving)}><RefreshCw size={15} /> Actualiser</button>
      </div>
    </div>

    {error && <div className="error-banner" role="alert"><AlertTriangle size={15} /><span>{error}</span><button type="button" onClick={() => setError('')}><X size={14} /> Fermer</button></div>}
    {notice && <div className="success-notice" role="status"><Check size={14} /> {notice}</div>}
    {loading && !data && <div className="loading-line" role="status"><span className="spinner" /> Chargement des parrainages…</div>}

    {data && <>
      <div className="metrics-grid growth-metrics">
        <Metric label="Parrainages" value={totalReferrals.toLocaleString('fr-FR')} note={`${Number(summary.rewardedReferrals || 0)} récompensé(s) · ${Number(summary.pendingReferrals || 0)} en attente`} />
        <Metric label="Filleuls utilisés" value={`${usedReferrals} / ${totalReferrals}`} note={`${usageRate} % ont utilisé l’app · ${Number(summary.connectedReferrals || 0)} connecté(s)`} />
        <Metric label="Récompenses versées" value={formatMoneyMinor(summary.totalRewardMinor || 0, currency)} note={`${formatMoneyMinor(rewardAmountMinor, currency)} par parrainage accepté`} />
        <Metric label="Soldes disponibles" value={formatMoneyMinor(summary.totalWalletAvailableMinor || 0, currency)} note={`${Number(summary.usersWithBalance || 0)} utilisateur(s) avec un solde`} />
        <Metric label="Total déjà payé" value={formatMoneyMinor(summary.totalWalletPaidMinor || 0, currency)} note={`${Number(summary.totalPayouts || 0)} paiement(s) enregistré(s)`} />
        <Metric label="Total gagné" value={formatMoneyMinor(summary.totalWalletEarnedMinor || 0, currency)} note="Toutes récompenses de parrainage confondues" />
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">DEMANDES DE PAIEMENT</span><h2>Demandes de retrait des utilisateurs</h2></div>
          <span className="panel-meta"><Clock3 size={13} /> {pendingPayoutRequests} en attente · {payoutRequests.length} au total</span>
        </div>
        <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact">
          <table>
            <thead><tr><th>DATE</th><th>UTILISATEUR</th><th>MONTANT</th><th>MÉTHODE</th><th>DESTINATION</th><th>STATUT</th><th>ACTIONS</th></tr></thead>
            <tbody>
              {payoutRequests.map((request) => <tr key={String(request._id)}>
                <td className="referral-admin-nowrap">{dateLabel(request.createdAt)}</td>
                <td><div className="referral-admin-person"><b>{userLabel(request.user)}</b><small>{request.user?.email || '—'}</small></div></td>
                <td><b>{formatMoneyMinor(request.amountMinor, request.currency || currency)}</b></td>
                <td>{PAYOUT_METHOD_LABELS[request.method] || request.method}</td>
                <td>{request.destination || '—'}{request.note ? <small className="referral-admin-sub">{request.note}</small> : null}</td>
                <td><span className={`status-tag ${PAYOUT_REQUEST_STATUS_TONE[request.status] || ''}`}>{PAYOUT_REQUEST_STATUS_LABELS[request.status] || request.status}</span>{request.reviewedAt ? <small className="referral-admin-sub">Traité le {dateLabel(request.reviewedAt)}</small> : null}{request.rejectionReason ? <small className="referral-admin-sub">{request.rejectionReason}</small> : null}</td>
                <td>{request.status === 'pending' ? <div className="referral-admin-actions">
                  <button type="button" className="primary-button referral-admin-small-button" disabled={Boolean(saving)} onClick={() => approvePayoutRequestRow(request)}><Check size={13} /> {saving === `request-approve:${request._id}` ? 'Validation…' : (autoPayout.enabled && ['paypal', 'stripe'].includes(request.method) && providers[request.method] ? 'Valider + auto' : 'Valider')}</button>
                  <button type="button" className="secondary-button referral-admin-small-button" disabled={Boolean(saving)} onClick={() => rejectPayoutRequestRow(request)}><X size={13} /> Refuser</button>
                </div> : <span className="table-subtle">—</span>}</td>
              </tr>)}
              {!payoutRequests.length && <tr><td colSpan={7}><div className="empty-state"><b>Aucune demande de paiement</b><p>Les demandes de retrait envoyées depuis l’application apparaîtront ici.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">RÉGLAGES</span><h2>Récompense, seuil de retrait et règles</h2></div>
          <span className="panel-meta"><SlidersHorizontal size={13} /> Configuration actuelle</span>
        </div>
        <form className="growth-form referral-admin-settings-form" onSubmit={saveSettings}>
          <div className="referral-admin-form-row referral-admin-form-row-3">
            <label>Récompense par parrainage ($)
              <input type="number" min="0.01" step="0.01" value={settingsForm.rewardAmount} onChange={(event) => setSettingsForm({ ...settingsForm, rewardAmount: event.target.value })} required />
            </label>
            <label>Seuil minimum de retrait ($)
              <input type="number" min="0.01" step="0.01" value={settingsForm.minPayoutAmount} onChange={(event) => setSettingsForm({ ...settingsForm, minPayoutAmount: event.target.value })} required />
            </label>
            <label>Parrainages maximum par jour
              <input type="number" min="1" step="1" value={settingsForm.maxInvitesPerDay} onChange={(event) => setSettingsForm({ ...settingsForm, maxInvitesPerDay: event.target.value })} required />
            </label>
          </div>
          <div className="referral-admin-settings-checks">
            <label className="catalog-active-toggle referral-admin-check"><input type="checkbox" checked={settingsForm.requireVerifiedAccount} onChange={(event) => setSettingsForm({ ...settingsForm, requireVerifiedAccount: event.target.checked })} /> Exiger un compte vérifié (email ou téléphone) avant de créditer</label>
            <label className="catalog-active-toggle referral-admin-check"><input type="checkbox" checked={settingsForm.autoPayoutEnabled} onChange={(event) => setSettingsForm({ ...settingsForm, autoPayoutEnabled: event.target.checked })} /> Activer le paiement automatique PayPal / Stripe</label>
          </div>
          <div className="referral-admin-provider-row">
            <span className={`status-tag ${providers.paypal ? 'good' : ''}`}>PayPal Payouts : {providers.paypal ? 'configuré' : 'non configuré'}</span>
            <span className={`status-tag ${providers.stripe ? 'good' : ''}`}>Stripe : {providers.stripe ? 'configuré' : 'non configuré'}</span>
            <small className="referral-admin-sub">Variables serveur : PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET et STRIPE_SECRET_KEY. Pour Stripe, la destination doit être un compte connecté (acct_...).</small>
          </div>
          <button type="submit" className="primary-button" disabled={Boolean(saving)}><SlidersHorizontal size={15} /> {saving === 'settings' ? 'Enregistrement…' : 'Enregistrer les réglages'}</button>
        </form>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">PARRAINAGES</span><h2>Qui a parrainé qui, pays, heure et activité</h2></div>
          <span className="panel-meta"><Users size={13} /> {referrals.length} / {totalReferrals} ligne(s)</span>
        </div>
        <div className="referral-admin-toolbar">
          <label className="module-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un parrain, un filleul, un code ou un pays" /></label>
          <select className="growth-rollout-select referral-admin-filter" value={statusFilter} aria-label="Filtrer par statut" onChange={(event) => setStatusFilter(event.target.value)}>
            <option value="all">Tous les statuts</option>
            <option value="rewarded">Récompensés</option>
            <option value="pending">En attente</option>
            <option value="qualified">Qualifiés</option>
            <option value="rejected">Refusés</option>
          </select>
        </div>
        <div className="table-scroll growth-table referral-admin-table">
          <table>
            <thead><tr><th>DATE & HEURE</th><th>PARRAIN</th><th>FILLEUL</th><th>PAYS / FUSEAU</th><th>CONNEXION</th><th>UTILISATION APP</th><th>CODE</th><th>RÉCOMPENSE</th><th>STATUT</th><th>ACTIONS</th></tr></thead>
            <tbody>
              {referrals.map((row) => <tr key={String(row._id)}>
                <td className="referral-admin-nowrap"><span title={fullDateLabel(row.createdAt)}>{dateLabel(row.createdAt)}</span><small>{row.timezone || '—'}</small></td>
                <td><div className="referral-admin-person"><b>{userLabel(row.inviter)}</b><small>{row.inviter?.email || '—'}</small><small>{countryLabel(row.inviter?.country, row.inviter?.countryName)}</small><button type="button" className="referral-admin-link" onClick={() => openDetail(row.inviter?._id || row.inviterId)}><Eye size={11} /> Voir la fiche</button></div></td>
                <td><div className="referral-admin-person"><b>{userLabel(row.invitee)}</b><small>{row.invitee?.email || '—'}</small><small>{countryLabel(row.invitee?.country, row.invitee?.countryName)}</small></div></td>
                <td><div className="referral-admin-person"><b>{countryLabel(row.countryCode, row.countryName)}</b><small>{row.countryCode || '—'} · {row.timezone || '—'}</small>{row.metadata?.ip ? <small>IP : {row.metadata.ip}</small> : null}{row.deviceIdHash ? <small>Appareil : {String(row.deviceIdHash).slice(0, 12)}…</small> : null}</div></td>
                <td><span className={`status-tag ${row.inviteeConnected ? 'good' : ''}`}>{row.inviteeConnected ? 'Connecté' : 'Jamais connecté'}</span><small className="referral-admin-sub">{row.invitee?.lastActiveAt ? `Dernière activité : ${dateLabel(row.invitee.lastActiveAt)}` : 'Aucune activité enregistrée'}</small></td>
                <td><span className={`status-tag ${row.inviteeUsedApp ? 'good' : 'warning'}`}>{row.inviteeUsedApp ? 'A utilisé l’app' : 'Pas encore utilisé'}</span><small className="referral-admin-sub">{row.inviteeFirstUsedAt ? `1re utilisation : ${dateLabel(row.inviteeFirstUsedAt)}` : 'Aucune utilisation'}{row.inviteeUsageCount ? ` · ${row.inviteeUsageCount} activité(s)` : ''}</small></td>
                <td><b>{row.code}</b></td>
                <td className="referral-admin-nowrap"><b>{formatMoneyMinor(row.rewardAmountMinor, row.currency || currency)}</b><small className="referral-admin-sub">{row.rewardedAt ? `Crédité le ${dateLabel(row.rewardedAt)}` : 'Non crédité'}</small></td>
                <td><span className={`status-tag ${REFERRAL_STATUS_TONE[row.status] || ''}`}>{REFERRAL_STATUS_LABELS[row.status] || row.status}</span>{row.rejectionReason ? <small className="referral-admin-sub">{row.rejectionReason}</small> : null}{row.fraudFlags?.length ? <small className="referral-admin-sub">Alertes : {row.fraudFlags.join(', ')}</small> : null}</td>
                <td>{row.status === 'pending' ? <div className="referral-admin-actions">
                  <button type="button" className="primary-button referral-admin-small-button" disabled={Boolean(saving)} onClick={() => approveReferralRow(row)}><Check size={13} /> {saving === `approve:${row._id}` ? 'Validation…' : `Valider + ${formatMoneyMinor(row.rewardAmountMinor || rewardAmountMinor, row.currency || currency)}`}</button>
                  <button type="button" className="secondary-button referral-admin-small-button" disabled={Boolean(saving)} onClick={() => rejectReferralRow(row)}><X size={13} /> Refuser</button>
                </div> : <span className="table-subtle">—</span>}</td>
              </tr>)}
              {!referrals.length && <tr><td colSpan={10}><div className="empty-state"><b>Aucun parrainage</b><p>Les codes acceptés par les utilisateurs apparaîtront ici avec leur pays et leur activité.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">FONDS DE PARRAINAGE</span><h2>Soldes des utilisateurs</h2></div>
          <span className="panel-meta"><CreditCard size={13} /> {wallets.length} portefeuille(s)</span>
        </div>
        <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact">
          <table>
            <thead><tr><th>UTILISATEUR</th><th>PAYS</th><th>PARRAINAGES</th><th>SOLDE DISPONIBLE</th><th>TOTAL GAGNÉ</th><th>TOTAL VERSÉ</th><th>DERNIER MOUVEMENT</th><th>ACTIONS</th></tr></thead>
            <tbody>
              {wallets.map((wallet) => <tr key={String(wallet._id || wallet.userId)}>
                <td><div className="referral-admin-person"><b>{userLabel(wallet.user)}</b><small>{wallet.user?.email || '—'}</small></div></td>
                <td>{countryLabel(wallet.user?.country, wallet.user?.countryName)}</td>
                <td>{Number(wallet.referralCount || 0).toLocaleString('fr-FR')}</td>
                <td><b>{formatMoneyMinor(wallet.availableMinor, wallet.currency || currency)}</b></td>
                <td>{formatMoneyMinor(wallet.lifetimeEarnedMinor, wallet.currency || currency)}</td>
                <td>{formatMoneyMinor(wallet.lifetimePaidMinor, wallet.currency || currency)}</td>
                <td>{dateLabel(wallet.lastMovementAt)}</td>
                <td><div className="referral-admin-actions">
                  <button type="button" className="primary-button referral-admin-small-button" disabled={Number(wallet.availableMinor || 0) <= 0} onClick={() => preparePayout(wallet)}><ArrowUpRight size={13} /> Payer</button>
                  <button type="button" className="secondary-button referral-admin-small-button" onClick={() => prepareAdjust(wallet)}><Gift size={13} /> Ajuster</button>
                  <button type="button" className="secondary-button referral-admin-small-button" onClick={() => openDetail(wallet.userId || wallet.user?._id)}><Eye size={13} /> Fiche</button>
                </div></td>
              </tr>)}
              {!wallets.length && <tr><td colSpan={8}><div className="empty-state"><b>Aucun portefeuille</b><p>Les soldes de parrainage apparaîtront dès le premier parrainage récompensé.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <div className="growth-grid referral-admin-forms">
        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">PAIEMENT</span><h2>Payer un utilisateur</h2></div></div>
          <p className="ai-note">Le montant est débité du solde disponible. Coche « paiement déjà effectué » si tu as déjà envoyé l’argent ; sinon le paiement reste en attente et pourra être marqué payé ou annulé.</p>
          <form className="growth-form" onSubmit={submitPayout}>
            <label>Utilisateur
              <select value={payoutForm.userId} onChange={(event) => setPayoutForm({ ...payoutForm, userId: event.target.value })} required>
                <option value="">Sélectionner un utilisateur</option>
                {wallets.map((wallet) => <option key={String(wallet.userId)} value={String(wallet.userId)}>{userLabel(wallet.user)} — {formatMoneyMinor(wallet.availableMinor, wallet.currency || currency)} disponible</option>)}
              </select>
            </label>
            <div className="referral-admin-form-row">
              <label>Montant ($)
                <input type="number" min="0.01" step="0.01" value={payoutForm.amount} onChange={(event) => setPayoutForm({ ...payoutForm, amount: event.target.value })} placeholder="5.00" required />
              </label>
              <label>Méthode
                <select value={payoutForm.method} onChange={(event) => setPayoutForm({ ...payoutForm, method: event.target.value })}>
                  {Object.entries(PAYOUT_METHOD_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
            </div>
            <label>Destination du paiement
              <input value={payoutForm.destination} onChange={(event) => setPayoutForm({ ...payoutForm, destination: event.target.value })} placeholder="Email PayPal, IBAN, numéro mobile ou référence de compte" maxLength={300} required />
            </label>
            <label>Référence de la transaction
              <input value={payoutForm.reference} onChange={(event) => setPayoutForm({ ...payoutForm, reference: event.target.value })} placeholder="ID PayPal, référence de virement, etc." maxLength={160} />
            </label>
            <label>Note interne
              <textarea value={payoutForm.note} onChange={(event) => setPayoutForm({ ...payoutForm, note: event.target.value })} placeholder="Détails du paiement ou commentaire" rows={2} maxLength={500} />
            </label>
            <label className="catalog-active-toggle referral-admin-check"><input type="checkbox" checked={payoutForm.markPaid} onChange={(event) => setPayoutForm({ ...payoutForm, markPaid: event.target.checked })} /> Paiement déjà effectué (marquer comme payé)</label>
            <button type="submit" className="primary-button" disabled={Boolean(saving)}><CreditCard size={15} /> {saving === 'payout' ? 'Enregistrement…' : 'Enregistrer le paiement'}</button>
          </form>
        </section>

        <section className="panel">
          <div className="panel-heading"><div><span className="eyebrow">AJUSTEMENT</span><h2>Créditer ou débiter un solde</h2></div></div>
          <p className="ai-note">Chaque ajustement crée un mouvement dans le portefeuille et une entrée dans le journal d’audit. Un débit ne peut pas dépasser le solde disponible.</p>
          <form className="growth-form" onSubmit={submitAdjust}>
            <label>Utilisateur
              <select value={adjustForm.userId} onChange={(event) => setAdjustForm({ ...adjustForm, userId: event.target.value })} required>
                <option value="">Sélectionner un utilisateur</option>
                {wallets.map((wallet) => <option key={String(wallet.userId)} value={String(wallet.userId)}>{userLabel(wallet.user)} — {formatMoneyMinor(wallet.availableMinor, wallet.currency || currency)} disponible</option>)}
              </select>
            </label>
            <div className="referral-admin-form-row">
              <label>Sens
                <select value={adjustForm.direction} onChange={(event) => setAdjustForm({ ...adjustForm, direction: event.target.value })}>
                  <option value="credit">Créditer (+)</option>
                  <option value="debit">Débiter (−)</option>
                </select>
              </label>
              <label>Montant ($)
                <input type="number" min="0.01" step="0.01" value={adjustForm.amount} onChange={(event) => setAdjustForm({ ...adjustForm, amount: event.target.value })} placeholder="5.00" required />
              </label>
            </div>
            <label>Motif (8 caractères minimum)
              <textarea value={adjustForm.reason} onChange={(event) => setAdjustForm({ ...adjustForm, reason: event.target.value })} placeholder="Ex. Prime manuelle, correction de solde, remboursement…" rows={3} minLength={8} maxLength={500} required />
            </label>
            <button type="submit" className="secondary-button" disabled={Boolean(saving)}><Gift size={15} /> {saving === 'adjust' ? 'Ajustement…' : 'Ajuster le solde'}</button>
          </form>
        </section>
      </div>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">PAIEMENTS</span><h2>Historique des paiements</h2></div>
          <span className="panel-meta"><Clock3 size={13} /> {payouts.length} paiement(s)</span>
        </div>
        <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact">
          <table>
            <thead><tr><th>DATE</th><th>UTILISATEUR</th><th>MONTANT</th><th>MÉTHODE</th><th>DESTINATION / RÉFÉRENCE</th><th>STATUT</th><th>ACTIONS</th></tr></thead>
            <tbody>
              {payouts.map((payout) => <tr key={String(payout._id)}>
                <td className="referral-admin-nowrap">{dateLabel(payout.createdAt)}</td>
                <td><div className="referral-admin-person"><b>{userLabel(payout.user)}</b><small>{payout.user?.email || '—'}</small></div></td>
                <td><b>{formatMoneyMinor(payout.amountMinor, payout.currency || currency)}</b></td>
                <td>{PAYOUT_METHOD_LABELS[payout.method] || payout.method}</td>
                <td><div className="referral-admin-person"><b>{payout.destination || '—'}</b><small>{payout.reference || '—'}</small>{payout.note ? <small>{payout.note}</small> : null}<small>Source : {payout.source === 'request' ? 'demande utilisateur' : 'admin'}</small></div></td>
                <td><span className={`status-tag ${PAYOUT_STATUS_TONE[payout.status] || ''}`}>{PAYOUT_STATUS_LABELS[payout.status] || payout.status}</span>{payout.paidAt ? <small className="referral-admin-sub">Payé le {dateLabel(payout.paidAt)}</small> : null}{payout.cancelReason ? <small className="referral-admin-sub">{payout.cancelReason}</small> : null}{payout.provider && payout.provider !== 'manual' ? <small className="referral-admin-sub">Auto : {payout.provider}{payout.providerPayoutId ? ` · ${payout.providerPayoutId}` : ''}{payout.providerStatus ? ` (${payout.providerStatus})` : ''}</small> : null}{payout.autoPayoutError ? <small className="referral-admin-sub referral-admin-error-text">{payout.autoPayoutError}</small> : null}</td>
                <td>{payout.status === 'pending' ? <div className="referral-admin-actions">
                  <button type="button" className="primary-button referral-admin-small-button" disabled={Boolean(saving)} onClick={() => markPayoutPaid(payout)}><Check size={13} /> Marquer payé</button>
                  {['paypal', 'stripe'].includes(payout.method) && autoPayout.enabled ? <button type="button" className="secondary-button referral-admin-small-button" disabled={Boolean(saving) || !providers[payout.method]} onClick={() => retryAutoPayout(payout)}><RefreshCw size={13} /> Paiement auto</button> : null}
                  <button type="button" className="secondary-button referral-admin-small-button" disabled={Boolean(saving)} onClick={() => cancelPayout(payout)}><X size={13} /> Annuler</button>
                </div> : <span className="table-subtle">—</span>}</td>
              </tr>)}
              {!payouts.length && <tr><td colSpan={7}><div className="empty-state"><b>Aucun paiement</b><p>Les paiements de parrainage enregistrés apparaîtront ici.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel">
        <div className="panel-heading">
          <div><span className="eyebrow">MOUVEMENTS</span><h2>Derniers mouvements de fonds</h2></div>
          <span className="panel-meta">{transactions.length} mouvement(s)</span>
        </div>
        <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact">
          <table>
            <thead><tr><th>DATE</th><th>UTILISATEUR</th><th>TYPE</th><th>MONTANT</th><th>SOLDE APRÈS</th><th>SOURCE</th><th>DESCRIPTION</th></tr></thead>
            <tbody>
              {transactions.map((tx) => <tr key={String(tx._id)}>
                <td className="referral-admin-nowrap">{dateLabel(tx.createdAt)}</td>
                <td><div className="referral-admin-person"><b>{userLabel(tx.user)}</b><small>{tx.user?.email || '—'}</small></div></td>
                <td><span className={`status-tag ${tx.type === 'credit' ? 'good' : 'attention'}`}>{tx.type === 'credit' ? 'Crédit' : 'Débit'}</span></td>
                <td><b>{tx.type === 'credit' ? '+' : '−'}{formatMoneyMinor(tx.amountMinor, tx.currency || currency)}</b></td>
                <td>{formatMoneyMinor(tx.balanceAfterMinor, tx.currency || currency)}</td>
                <td>{TRANSACTION_SOURCE_LABELS[tx.sourceType] || tx.sourceType}</td>
                <td><span className="growth-feedback-message" title={tx.description || ''}>{tx.description || '—'}</span></td>
              </tr>)}
              {!transactions.length && <tr><td colSpan={7}><div className="empty-state"><b>Aucun mouvement</b><p>Les récompenses, ajustements et paiements seront listés ici.</p></div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {detailUserId ? <div className="referral-admin-drawer-backdrop" onClick={() => setDetailUserId('')}>
        <aside className="referral-admin-drawer" onClick={(event) => event.stopPropagation()}>
          <div className="referral-admin-drawer-head">
            <div>
              <span className="eyebrow">FICHE PARRAIN</span>
              <h2>{detail?.user ? userLabel(detail.user) : 'Chargement…'}</h2>
              {detail?.user ? <p>{detail.user.email || '—'} · {detail.user.phone || 'Téléphone non renseigné'} · {countryLabel(detail.user.country, detail.user.countryName)} · {detail.user.timezone || '—'}</p> : null}
            </div>
            <button type="button" className="secondary-button" onClick={() => setDetailUserId('')}><X size={14} /> Fermer</button>
          </div>
          {detailLoading ? <div className="loading-line" role="status"><span className="spinner" /> Chargement de la fiche…</div> : null}
          {detail ? <>
            <div className="metrics-grid growth-metrics referral-admin-detail-metrics">
              <Metric label="Solde disponible" value={formatMoneyMinor(detail.wallet?.availableMinor || 0, detail.wallet?.currency || currency)} note={`Total gagné : ${formatMoneyMinor(detail.wallet?.lifetimeEarnedMinor || 0, currency)}`} />
              <Metric label="Total versé" value={formatMoneyMinor(detail.wallet?.lifetimePaidMinor || 0, detail.wallet?.currency || currency)} note={`${detail.payouts?.length || 0} paiement(s)`} />
              <Metric label="Filleuls" value={String(detail.stats?.totalReferrals || 0)} note={`${Number(detail.stats?.usedReferrals || 0)} ont utilisé l’app · ${Number(detail.stats?.connectedReferrals || 0)} connecté(s)`} />
              <Metric label="Codes créés" value={String(detail.codes?.length || 0)} note={`${Number(detail.stats?.rewardedReferrals || 0)} parrainage(s) récompensé(s)`} />
            </div>
            <p className="ai-note">Inscrit le {dateLabel(detail.user?.createdAt)} · Dernière connexion : {dateLabel(detail.user?.lastActiveAt)} · Empreinte appareil : {detail.user?.lastDeviceIdHash ? `${String(detail.user.lastDeviceIdHash).slice(0, 16)}…` : '—'} · Empreinte IP : {detail.user?.lastIpHash ? `${String(detail.user.lastIpHash).slice(0, 16)}…` : '—'}</p>

            <h3>Filleuls parrainés ({detail.referrals?.length || 0})</h3>
            <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact">
              <table>
                <thead><tr><th>DATE</th><th>FILLEUL</th><th>PAYS</th><th>CONNEXION</th><th>UTILISATION</th><th>RÉCOMPENSE</th><th>STATUT</th></tr></thead>
                <tbody>
                  {(detail.referrals || []).map((row) => <tr key={String(row._id)}>
                    <td className="referral-admin-nowrap">{dateLabel(row.createdAt)}</td>
                    <td><div className="referral-admin-person"><b>{userLabel(row.invitee)}</b><small>{row.invitee?.email || '—'}</small></div></td>
                    <td>{countryLabel(row.countryCode, row.countryName)}</td>
                    <td>{row.inviteeConnected ? `Connecté · ${dateLabel(row.invitee?.lastActiveAt)}` : 'Jamais connecté'}</td>
                    <td>{row.inviteeUsedApp ? `Utilisé · ${dateLabel(row.inviteeFirstUsedAt)} · ${row.inviteeUsageCount || 0} activité(s)` : 'Pas encore utilisé'}</td>
                    <td>{formatMoneyMinor(row.rewardAmountMinor, row.currency || currency)}</td>
                    <td><span className={`status-tag ${REFERRAL_STATUS_TONE[row.status] || ''}`}>{REFERRAL_STATUS_LABELS[row.status] || row.status}</span></td>
                  </tr>)}
                  {!detail.referrals?.length && <tr><td colSpan={7}><div className="empty-state"><b>Aucun filleul</b></div></td></tr>}
                </tbody>
              </table>
            </div>

            <h3>Demandes de paiement ({detail.payoutRequests?.length || 0})</h3>
            {detail.payoutRequests?.length ? <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact"><table>
              <thead><tr><th>DATE</th><th>MONTANT</th><th>MÉTHODE</th><th>DESTINATION</th><th>STATUT</th></tr></thead>
              <tbody>{detail.payoutRequests.map((request) => <tr key={String(request._id)}>
                <td className="referral-admin-nowrap">{dateLabel(request.createdAt)}</td>
                <td>{formatMoneyMinor(request.amountMinor, request.currency || currency)}</td>
                <td>{PAYOUT_METHOD_LABELS[request.method] || request.method}</td>
                <td>{request.destination || '—'}</td>
                <td>{PAYOUT_REQUEST_STATUS_LABELS[request.status] || request.status}{request.rejectionReason ? <small className="referral-admin-sub">{request.rejectionReason}</small> : null}</td>
              </tr>)}</tbody>
            </table></div> : <p className="ai-note">Aucune demande de paiement.</p>}

            <h3>Paiements ({detail.payouts?.length || 0})</h3>
            {detail.payouts?.length ? <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact"><table>
              <thead><tr><th>DATE</th><th>MONTANT</th><th>MÉTHODE</th><th>STATUT</th><th>FOURNISSEUR</th><th>NOTE</th></tr></thead>
              <tbody>{detail.payouts.map((payout) => <tr key={String(payout._id)}>
                <td className="referral-admin-nowrap">{dateLabel(payout.createdAt)}</td>
                <td>{formatMoneyMinor(payout.amountMinor, payout.currency || currency)}</td>
                <td>{PAYOUT_METHOD_LABELS[payout.method] || payout.method}</td>
                <td>{PAYOUT_STATUS_LABELS[payout.status] || payout.status}</td>
                <td>{payout.provider && payout.provider !== 'manual' ? `${payout.provider} · ${payout.providerPayoutId || '—'}` : 'Manuel'}</td>
                <td>{payout.note || payout.cancelReason || '—'}</td>
              </tr>)}</tbody>
            </table></div> : <p className="ai-note">Aucun paiement.</p>}

            <h3>Mouvements ({detail.transactions?.length || 0})</h3>
            {detail.transactions?.length ? <div className="table-scroll growth-table referral-admin-table referral-admin-table-compact"><table>
              <thead><tr><th>DATE</th><th>TYPE</th><th>MONTANT</th><th>SOLDE APRÈS</th><th>SOURCE</th><th>DESCRIPTION</th></tr></thead>
              <tbody>{detail.transactions.map((tx) => <tr key={String(tx._id)}>
                <td className="referral-admin-nowrap">{dateLabel(tx.createdAt)}</td>
                <td>{tx.type === 'credit' ? 'Crédit' : 'Débit'}</td>
                <td>{tx.type === 'credit' ? '+' : '−'}{formatMoneyMinor(tx.amountMinor, tx.currency || currency)}</td>
                <td>{formatMoneyMinor(tx.balanceAfterMinor, tx.currency || currency)}</td>
                <td>{TRANSACTION_SOURCE_LABELS[tx.sourceType] || tx.sourceType}</td>
                <td>{tx.description || '—'}</td>
              </tr>)}</tbody>
            </table></div> : <p className="ai-note">Aucun mouvement.</p>}

            {detail.inviteeReferrals?.length ? <>
              <h3>Parrainage reçu ({detail.inviteeReferrals.length})</h3>
              {detail.inviteeReferrals.map((row) => <p key={String(row._id)} className="ai-note">Code {row.code} · parrain : {userLabel(row.inviter)} · {dateLabel(row.createdAt)} · {REFERRAL_STATUS_LABELS[row.status] || row.status}</p>)}
            </> : null}
          </> : null}
        </aside>
      </div> : null}
    </>}
  </div>
}
