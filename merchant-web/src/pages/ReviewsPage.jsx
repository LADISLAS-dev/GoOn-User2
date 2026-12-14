import { useEffect, useMemo, useState } from 'react'
import {
  Eye, EyeOff, Flag, MessageCircle, RefreshCw, Star, ThumbsDown, ThumbsUp,
} from 'lucide-react'
import { apiRequest, merchantPath, queryString, tokenFor } from '../api'
import { number, percent, relativeTime, shortDate } from '../format'
import {
  Avatar, Badge, EmptyState, ErrorBanner, Field, LoadingLine, Modal, PageHeading,
  Pagination, Panel, ProgressBar, SearchInput, Select, StatCard, Toolbar,
} from '../components/ui'

const RATING_OPTIONS = [
  { value: '', label: 'Toutes les notes' },
  { value: '5', label: '5 étoiles' },
  { value: '4', label: '4 étoiles' },
  { value: '3', label: '3 étoiles' },
  { value: '2', label: '2 étoiles' },
  { value: '1', label: '1 étoile' },
]

const REPLY_OPTIONS = [
  { value: '', label: 'Toutes les réponses' },
  { value: '1', label: 'Répondues' },
  { value: '0', label: 'Sans réponse' },
]

const VISIBILITY_OPTIONS = [
  { value: '', label: 'Toutes visibilités' },
  { value: '0', label: 'Visibles' },
  { value: '1', label: 'Masquées' },
]

function unwrap(response) {
  const nested = response?.data && !Array.isArray(response.data) ? response.data : null
  const items = Array.isArray(response?.data) ? response.data : Array.isArray(nested?.data) ? nested.data : []
  return {
    items,
    summary: response?.summary || nested?.summary || null,
    pagination: response?.pagination || nested?.pagination || { page: 1, pages: 1, total: items.length },
  }
}

function Stars({ rating = 0 }) {
  return <span className="inline-actions" aria-label={`${rating} sur 5`} role="img">
    {[1, 2, 3, 4, 5].map((value) => <Star key={value} size={13} fill={value <= Number(rating) ? 'currentColor' : 'none'} color={value <= Number(rating) ? '#9a5b00' : 'currentColor'} aria-hidden="true" />)}
  </span>
}

function reviewerOf(review) {
  return review.reviewer || review.user || { name: review.reviewerName || review.author?.name || 'Client' }
}

export default function ReviewsPage({ tokenUser, company }) {
  const [rating, setRating] = useState('')
  const [replied, setReplied] = useState('')
  const [hidden, setHidden] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [state, setState] = useState({ items: [], summary: null, pagination: { page: 1, pages: 1, total: 0 } })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [replyTarget, setReplyTarget] = useState(null)
  const [replyText, setReplyText] = useState('')
  const [reportTarget, setReportTarget] = useState(null)
  const [reportReason, setReportReason] = useState('')
  const [busy, setBusy] = useState('')
  const [formError, setFormError] = useState('')

  useEffect(() => {
    let active = true
    const timer = window.setTimeout(() => {
      setLoading(true)
      tokenFor(tokenUser)
        .then((token) => apiRequest(merchantPath(company._id, '/reviews') + queryString({
          rating, replied, hidden, q: search.trim(), page, limit: 20,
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
  }, [tokenUser, company._id, rating, replied, hidden, search, page, revision])

  const summary = state.summary || {}
  const distribution = summary.distribution || {}
  const maxDistribution = useMemo(() => Math.max(1, ...[1, 2, 3, 4, 5].map((value) => Number(distribution[value] || distribution[String(value)] || 0))), [distribution])
  const total = Number(summary.total || state.pagination.total || 0)
  const repliedRate = Number(summary.repliedRate || 0)

  async function submitReply(event) {
    event.preventDefault()
    if (!replyTarget || busy) return
    if (replyText.trim().length < 2) { setFormError('La réponse est trop courte.'); return }
    setBusy('reply')
    setFormError('')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, `/reviews/${encodeURIComponent(replyTarget._id)}/reply`), {
        token, method: 'POST', body: { response: replyText.trim() },
      })
      setReplyTarget(null)
      setReplyText('')
      setNotice('Réponse publiée.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setFormError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  async function submitReport(event) {
    event.preventDefault()
    if (!reportTarget || busy) return
    if (reportReason.trim().length < 5) { setFormError('Expliquez le motif en quelques mots.'); return }
    setBusy('report')
    setFormError('')
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, `/reviews/${encodeURIComponent(reportTarget._id)}/report`), {
        token, method: 'POST', body: { reason: reportReason.trim() },
      })
      setReportTarget(null)
      setReportReason('')
      setNotice('Avis signalé à l’équipe GoOn.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setFormError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  async function toggleVisibility(review) {
    if (busy) return
    const nextHidden = !review.hiddenAt
    if (!window.confirm(nextHidden ? 'Masquer cet avis du profil public ?' : 'Rendre cet avis visible ?')) return
    setBusy(`visibility:${review._id}`)
    setError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, `/reviews/${encodeURIComponent(review._id)}/visibility`), {
        token, method: 'PATCH', body: { hidden: nextHidden },
      })
      setNotice(nextHidden ? 'Avis masqué.' : 'Avis rendu visible.')
      setRevision((value) => value + 1)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy('')
    }
  }

  return <>
    <PageHeading
      eyebrow="RÉPUTATION"
      title="Avis clients"
      description="Répondez, signalez et suivez la satisfaction de vos clients."
      action={<button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}><RefreshCw size={15} /> Actualiser</button>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status">{notice}</div>}

    <div className="metric-grid">
      <StatCard label="Note moyenne" value={summary.average != null ? `${Number(summary.average).toFixed(1).replace('.', ',')} / 5` : '—'} note={`${number(total)} avis`} icon={Star} tone="warning" />
      <StatCard label="Clients satisfaits" value={number(summary.satisfied)} note="4 et 5 étoiles" icon={ThumbsUp} tone="good" />
      <StatCard label="Clients mécontents" value={number(summary.unsatisfied)} note="1 et 2 étoiles" icon={ThumbsDown} tone="danger" />
      <StatCard label="Taux de réponse" value={percent(repliedRate)} note="Avis avec réponse de l’entreprise" icon={MessageCircle} tone="info" />
    </div>

    <div className="split-grid">
      <Panel eyebrow="RÉPARTITION" title="Notes reçues">
        {[5, 4, 3, 2, 1].map((value) => {
          const count = Number(distribution[value] ?? distribution[String(value)] ?? 0)
          return <div className="list-row" key={value}>
            <span className="grow"><b>{value} étoile{value > 1 ? 's' : ''}</b></span>
            <span style={{ flex: 2 }}><ProgressBar value={count} max={maxDistribution} tone={value >= 4 ? 'good' : value === 3 ? 'warning' : 'danger'} label={`${value} étoiles`} /></span>
            <b style={{ minWidth: 42, textAlign: 'right' }}>{number(count)}</b>
          </div>
        })}
        {!total && <p className="table-subtle">Aucun avis pour le moment.</p>}
      </Panel>
      <Panel eyebrow="ÉVOLUTION" title="Tendance mensuelle">
        {Array.isArray(summary.trend) && summary.trend.length ? <div className="list">
          {summary.trend.map((point) => <div className="list-row" key={point.month || point.label}>
            <span className="grow"><b>{point.month || point.label}</b><small>{number(point.count)} avis</small></span>
            <Badge tone={Number(point.average) >= 4 ? 'good' : Number(point.average) >= 3 ? 'warning' : 'danger'}>{Number(point.average || 0).toFixed(1).replace('.', ',')} / 5</Badge>
          </div>)}
        </div> : <p className="table-subtle">L’évolution apparaîtra après plusieurs avis.</p>}
      </Panel>
    </div>

    <Panel>
      <Toolbar>
        <SearchInput value={search} onChange={(value) => { setSearch(value); setPage(1) }} placeholder="Rechercher un client ou un commentaire" label="Rechercher un avis" />
        <Select label="Note" value={rating} options={RATING_OPTIONS} onChange={(value) => { setRating(value); setPage(1) }} />
        <Select label="Réponse" value={replied} options={REPLY_OPTIONS} onChange={(value) => { setReplied(value); setPage(1) }} />
        <Select label="Visibilité" value={hidden} options={VISIBILITY_OPTIONS} onChange={(value) => { setHidden(value); setPage(1) }} />
      </Toolbar>

      {loading ? <LoadingLine label="Chargement des avis…" /> : state.items.length ? <div className="list">
        {state.items.map((review) => {
          const reviewer = reviewerOf(review)
          return <div className="list-row" key={review._id} style={{ alignItems: 'flex-start' }}>
            <Avatar name={reviewer.name} src={reviewer.photo || reviewer.avatar} size={36} />
            <span className="grow">
              <span className="cell-row" style={{ flexWrap: 'wrap' }}>
                <b>{reviewer.name || 'Client'}</b>
                <Stars rating={review.rating} />
                {review.hiddenAt && <Badge tone="warning">Masqué</Badge>}
                {review.businessResponse ? <Badge tone="good">Répondu</Badge> : <Badge>Sans réponse</Badge>}
                {review.reportedAt && <Badge tone="danger">Signalé</Badge>}
              </span>
              <small>{review.comment || 'Aucun commentaire.'}</small>
              <small>Publié {relativeTime(review.createdAt)}{review.appointment?.date ? ` · Visite : ${shortDate(review.appointment.date)}` : ''}</small>
              {review.businessResponse && <div className="campaign-preview-card" style={{ marginTop: 8, padding: 10, borderLeft: '3px solid var(--brand-line)', background: 'var(--surface-raised)', borderRadius: 8 }}>
                <b style={{ fontSize: 11 }}>Votre réponse</b>
                <p style={{ color: 'var(--muted)', marginTop: 2 }}>{review.businessResponse}</p>
              </div>}
            </span>
            <span className="inline-actions">
              <button type="button" className="secondary-button" onClick={() => { setReplyTarget(review); setReplyText(review.businessResponse || ''); setFormError('') }}>
                <MessageCircle size={14} /> {review.businessResponse ? 'Modifier' : 'Répondre'}
              </button>
              <button type="button" className="icon-button" aria-label="Signaler cet avis" onClick={() => { setReportTarget(review); setReportReason(''); setFormError('') }}><Flag size={15} /></button>
              <button type="button" className="icon-button" aria-label={review.hiddenAt ? 'Rendre cet avis visible' : 'Masquer cet avis'} disabled={busy === `visibility:${review._id}`} onClick={() => toggleVisibility(review)}>
                {review.hiddenAt ? <Eye size={15} /> : <EyeOff size={15} />}
              </button>
            </span>
          </div>
        })}
      </div> : <EmptyState
        icon={Star}
        title="Aucun avis trouvé"
        text={search || rating || replied || hidden ? 'Modifiez les filtres pour voir d’autres avis.' : 'Les avis clients apparaîtront ici après un rendez-vous.'}
      />}

      {!loading && state.items.length > 0 && <Pagination page={state.pagination.page || page} pages={state.pagination.pages || 1} total={state.pagination.total || state.items.length} onChange={setPage} />}
    </Panel>

    <Modal
      open={Boolean(replyTarget)}
      title="Répondre à l’avis"
      description="Votre réponse sera visible publiquement sous l’avis."
      onClose={() => { if (busy !== 'reply') setReplyTarget(null) }}
      footer={<>
        <button type="button" className="secondary-button" onClick={() => setReplyTarget(null)} disabled={busy === 'reply'}>Annuler</button>
        <button type="submit" form="reply-form" className="primary-button" disabled={busy === 'reply'}>{busy === 'reply' ? 'Envoi…' : 'Publier la réponse'}</button>
      </>}
    >
      <form id="reply-form" onSubmit={submitReply}>
        <Field label="Réponse de l’entreprise" required htmlFor="review-reply">
          <textarea id="review-reply" required minLength={2} maxLength={500} value={replyText} onChange={(event) => setReplyText(event.target.value)} />
        </Field>
        {formError && <div className="error-banner" role="alert" style={{ marginTop: 10 }}>{formError}</div>}
      </form>
    </Modal>

    <Modal
      open={Boolean(reportTarget)}
      title="Signaler cet avis"
      description="L’équipe GoOn examinera le signalement. Un avis n’est jamais supprimé automatiquement."
      onClose={() => { if (busy !== 'report') setReportTarget(null) }}
      footer={<>
        <button type="button" className="secondary-button" onClick={() => setReportTarget(null)} disabled={busy === 'report'}>Annuler</button>
        <button type="submit" form="report-form" className="danger-button" disabled={busy === 'report'}>{busy === 'report' ? 'Envoi…' : 'Signaler'}</button>
      </>}
    >
      <form id="report-form" onSubmit={submitReport}>
        <Field label="Motif du signalement" required hint="Injures, propos faux, contenu hors sujet…" htmlFor="review-report">
          <textarea id="review-report" required minLength={5} maxLength={500} value={reportReason} onChange={(event) => setReportReason(event.target.value)} />
        </Field>
        {formError && <div className="error-banner" role="alert" style={{ marginTop: 10 }}>{formError}</div>}
      </form>
    </Modal>
  </>
}
