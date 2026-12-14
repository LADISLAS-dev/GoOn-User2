import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, CalendarClock, Check, Clock3, Gift, Lightbulb, Megaphone,
  Package, RefreshCw, Send, ShieldCheck, Sparkles, TrendingUp, Users, Wallet,
} from 'lucide-react'
import { apiRequest, merchantPath, tokenFor } from '../api'
import { dayLabel, money, number, percent, shortDate } from '../format'
import { Badge, EmptyState, ErrorBanner, LoadingLine, PageHeading, Panel, StatCard } from '../components/ui'
import { LineChart } from '../components/charts'
import { campaignTypeLabel, confidencePercent, groupForecasts, severityTone } from '../aiFormat'

const CAMPAIGN_TYPES = ['inactive', 'lunch', 'weekend', 'birthday', 'new', 'vip']

function hourLabel(hour) {
  return `${String(Number(hour) || 0).padStart(2, '0')}:00`
}

function forecastValueFormat(metric, currency = 'USD') {
  return ['revenue', 'growth'].includes(metric)
    ? (value) => money(value, currency)
    : (value) => number(value)
}

export default function AIPage({ tokenUser, company, onNavigate }) {
  const [assistant, setAssistant] = useState(null)
  const [forecasts, setForecasts] = useState(null)
  const [gamification, setGamification] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [campaignType, setCampaignType] = useState('inactive')
  const [campaign, setCampaign] = useState(null)
  const [campaignBusy, setCampaignBusy] = useState(false)
  const [campaignError, setCampaignError] = useState('')
  const [creating, setCreating] = useState(false)
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const base = `/ai/merchant/${encodeURIComponent(company._id)}`
    tokenFor(tokenUser)
      .then((token) => Promise.allSettled([
        apiRequest(`${base}/assistant`, { token }),
        apiRequest(`${base}/forecasts`, { token }),
        apiRequest(`${base}/gamification-suggestions`, { token }),
      ]))
      .then((results) => {
        if (!active) return
        const [assistantResult, forecastResult, gamificationResult] = results
        setAssistant(assistantResult.status === 'fulfilled' ? assistantResult.value : null)
        setForecasts(forecastResult.status === 'fulfilled' ? forecastResult.value : null)
        setGamification(gamificationResult.status === 'fulfilled' ? gamificationResult.value : null)
        const failure = results.find((result) => result.status === 'rejected')
        setError(failure ? failure.reason?.message || 'Certaines analyses IA sont indisponibles.' : '')
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, revision])

  const assistantData = assistant?.data || null
  const forecastData = forecasts?.data || null
  const gamificationData = gamification?.data || null
  const metrics = assistantData?.metrics || {}
  const insights = Array.isArray(assistantData?.insights) ? assistantData.insights : []
  const bestHours = Array.isArray(assistantData?.bestHours) ? assistantData.bestHours : []
  const popularProducts = Array.isArray(assistantData?.popularProducts) ? assistantData.popularProducts : []
  const effectiveRewards = Array.isArray(assistantData?.effectiveRewards) ? assistantData.effectiveRewards : []
  const forecastRows = useMemo(() => groupForecasts(forecastData?.forecasts), [forecastData])
  const suggestions = Array.isArray(gamificationData?.suggestions) ? gamificationData.suggestions : []
  const disabledCount = [assistant, forecasts, gamification].filter((result) => result?.enabled === false).length
  const degraded = [assistant, forecasts, gamification].some((result) => result?.degraded)
  const currency = company.currency || 'USD'

  async function generateCampaign() {
    if (campaignBusy) return
    setCampaignBusy(true)
    setCampaignError('')
    setCampaign(null)
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      const result = await apiRequest(`/ai/merchant/${encodeURIComponent(company._id)}/campaigns/generate`, {
        token,
        method: 'POST',
        body: { type: campaignType },
      })
      if (result.enabled === false) {
        setCampaignError('Le générateur de campagnes IA est désactivé par l’administration.')
        return
      }
      if (!result.data) {
        setCampaignError('Le générateur n’a pas retourné de brouillon exploitable.')
        return
      }
      setCampaign(result.data)
    } catch (generateError) {
      setCampaignError(generateError.message)
    } finally {
      setCampaignBusy(false)
    }
  }

  async function createDraft() {
    if (!campaign || creating) return
    setCreating(true)
    setCampaignError('')
    setNotice('')
    try {
      const token = await tokenFor(tokenUser)
      await apiRequest(merchantPath(company._id, '/campaigns'), {
        token,
        method: 'POST',
        body: {
          name: campaign.name,
          audience: campaign.audience,
          messageTitle: campaign.messageTitle,
          messageBody: campaign.messageBody,
          scheduledAt: null,
          durationDays: campaign.durationDays || 1,
          budgetMinor: campaign.budgetMinor || 0,
          currency: campaign.currency || currency,
        },
      })
      setNotice('Brouillon créé. Aucun message n’est envoyé automatiquement. Planifiez-le depuis l’onglet Campagnes après validation.')
      setCampaign(null)
      if (typeof onNavigate === 'function') onNavigate('campaigns')
    } catch (createError) {
      setCampaignError(createError.message)
    } finally {
      setCreating(false)
    }
  }

  return <>
    <PageHeading
      eyebrow="INTELLIGENCE"
      title="IA commerçant"
      description="Des analyses calculées à partir de votre activité. Chaque recommandation explique ses données, son score et sa confiance. Aucune campagne n’est envoyée sans votre validation."
      action={<button type="button" className="secondary-button" onClick={() => setRevision((value) => value + 1)} disabled={loading}>
        <RefreshCw size={15} /> Actualiser
      </button>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {notice && <div className="success-banner" role="status"><Check size={16} /><span>{notice}</span></div>}
    {degraded && <div className="error-banner" role="status"><AlertTriangle size={16} /><span>Un module IA est temporairement indisponible. Les autres analyses restent disponibles.</span></div>}
    {disabledCount > 0 && <div className="success-banner" role="status"><ShieldCheck size={16} /><span>{disabledCount} module{disabledCount > 1 ? 's' : ''} IA désactivé{disabledCount > 1 ? 's' : ''} par l’administration.</span></div>}
    {loading && !assistantData && !forecastData && !gamificationData && <LoadingLine label="Calcul des analyses IA…" />}

    {!loading && !assistantData && !forecastData && !gamificationData && !error && <EmptyState
      icon={Sparkles}
      title="Aucune analyse IA disponible"
      text="Les modules IA sont peut-être désactivés, ou votre activité n’a pas encore assez de données."
    />}

    {assistantData && <>
      <div className="metric-grid">
        <StatCard label="Ventes payées (30 j)" value={money(metrics.revenueMinor, currency)} note={`Période précédente : ${money(metrics.previousRevenueMinor, currency)}`} icon={Wallet} tone="brand" trend={metrics.revenueChangePercent} />
        <StatCard label="Commandes payées" value={number(metrics.paidOrders)} note={`${number(metrics.orders)} commandes au total`} icon={Package} tone="info" />
        <StatCard label="Clients fidèles" value={number(metrics.loyalCustomers)} note="Au moins deux commandes" icon={Users} tone="good" />
        <StatCard label="Clients à réactiver" value={number(metrics.lostCustomers)} note="Sans commande depuis 90 jours" icon={AlertTriangle} tone="warning" />
        <StatCard label="Panier moyen" value={money(metrics.averageBasketMinor, currency)} note="Commandes payées" icon={TrendingUp} tone="neutral" />
      </div>

      <Panel eyebrow="ASSISTANT COMMERÇANT" title="Pourquoi vos ventes bougent" action={<Badge tone="info">Confiance {confidencePercent(assistantData.confidence)}</Badge>}>
        {insights.length ? <div className="list">
          {insights.map((insight) => <div className="list-row" key={insight.key} style={{ alignItems: 'flex-start' }}>
            <span className={`metric-icon ${severityTone(insight.severity)}`} aria-hidden="true"><Lightbulb size={16} /></span>
            <span className="grow">
              <b>{insight.title}</b>
              <small>{insight.body}</small>
              <div className="inline-actions" style={{ marginTop: 6 }}>
                <Badge tone={severityTone(insight.severity)}>{insight.severity || 'info'}</Badge>
                <Badge>Confiance {confidencePercent(insight.confidence)}</Badge>
                {(insight.dataSources || []).map((source) => <Badge key={source} tone="neutral">{source}</Badge>)}
              </div>
              {insight.explanation && <small style={{ marginTop: 6, display: 'block' }}><b>Explication :</b> {insight.explanation}</small>}
            </span>
          </div>)}
        </div> : <EmptyState icon={Lightbulb} title="Pas encore de conclusion" text="Ajoutez des commandes ou des rendez-vous pour obtenir une analyse." />}
      </Panel>

      <div className="split-grid">
        <Panel eyebrow="RYTHME" title="Heures les plus rentables">
          {bestHours.length ? <div className="list">
            {bestHours.map((row) => <div className="list-row" key={row.hour}>
              <span className="metric-icon info" aria-hidden="true"><Clock3 size={16} /></span>
              <span className="grow"><b>{hourLabel(row.hour)}</b><small>{number(row.orders)} commande{Number(row.orders) > 1 ? 's' : ''}</small></span>
              <b>{money(row.revenueMinor, currency)}</b>
            </div>)}
          </div> : <EmptyState icon={Clock3} title="Pas assez de commandes" text="Les créneaux apparaîtront avec l’historique." />}
          {assistantData.campaignTiming && <p className="table-subtle" style={{ marginTop: 10 }}>
            <CalendarClock size={14} aria-hidden="true" /> Meilleur moment pour une campagne : <b>{assistantData.campaignTiming.weekdayLabel} vers {hourLabel(assistantData.campaignTiming.hour)}</b>.
          </p>}
        </Panel>

        <Panel eyebrow="CATALOGUE" title="Produits populaires">
          {popularProducts.length ? <div className="list">
            {popularProducts.map((product) => <div className="list-row" key={product.name}>
              <span className="metric-icon brand" aria-hidden="true"><Package size={16} /></span>
              <span className="grow"><b>{product.name}</b><small>{number(product.quantity)} unité{Number(product.quantity) > 1 ? 's' : ''} vendue{Number(product.quantity) > 1 ? 's' : ''}</small></span>
              <b>{money(product.revenueMinor, currency)}</b>
            </div>)}
          </div> : <EmptyState icon={Package} title="Aucun produit vendu" text="Les produits apparaîtront après les premières commandes." />}
        </Panel>
      </div>

      <Panel eyebrow="RÉCOMPENSES" title="Ce qui fonctionne">
        {effectiveRewards.length ? <div className="list">
          {effectiveRewards.map((reward) => <div className="list-row" key={reward.offerId}>
            <span className="metric-icon good" aria-hidden="true"><Gift size={16} /></span>
            <span className="grow"><b>{reward.title}</b><small>{number(reward.redeemed)} utilisation{Number(reward.redeemed) > 1 ? 's' : ''} · efficacité {percent(reward.effectiveness)}</small></span>
            <Badge tone="good">Active</Badge>
          </div>)}
        </div> : <EmptyState icon={Gift} title="Aucune récompense utilisée" text="Publiez une récompense simple pour mesurer son effet." />}
      </Panel>
    </>}

    {forecastData && <Panel eyebrow="PRÉVISIONS" title="Les 30 prochains jours" action={<Badge tone="info">Confiance par indicateur</Badge>}>
      {forecastRows.length ? <div className="split-grid">
        {forecastRows.map((forecast) => <div key={forecast.metric} className="panel" style={{ marginBottom: 0 }}>
          <div className="panel-head">
            <div><span className="eyebrow">{forecast.metric}</span><h2>{forecast.label || forecast.metric}</h2></div>
            <Badge tone="info">{confidencePercent(forecast.confidence)}</Badge>
          </div>
          {forecast.points.length ? <LineChart
            ariaLabel={`Prévision ${forecast.label || forecast.metric}`}
            valueFormat={forecastValueFormat(forecast.metric, currency)}
            series={[
              { name: 'Prévision', points: forecast.points.map((point) => ({ label: dayLabel(point.day), value: point.value })) },
              ...(forecast.points.some((point) => point.high !== null && point.high !== undefined)
                ? [{ name: 'Hypothèse haute', points: forecast.points.map((point) => ({ label: dayLabel(point.day), value: point.high })), color: '#25694F' }]
                : []),
              ...(forecast.points.some((point) => point.low !== null && point.low !== undefined)
                ? [{ name: 'Hypothèse basse', points: forecast.points.map((point) => ({ label: dayLabel(point.day), value: point.low })), color: '#9C452F' }]
                : []),
            ]}
          /> : <div className="detail-grid">
            <div className="detail-item"><small>Valeur estimée</small><b>{forecast.metric === 'churn_risk' ? percent(forecast.value) : number(forecast.value)}</b></div>
            <div className="detail-item"><small>Horizon</small><b>{number(forecast.horizonDays)} jours</b></div>
          </div>}
          {forecast.factors?.length > 0 && <div className="inline-actions" style={{ marginTop: 8 }}>
            {forecast.factors.map((factor) => <Badge key={factor} tone="neutral">{factor}</Badge>)}
          </div>}
          <p className="table-subtle" style={{ marginTop: 8 }}>Méthode : {forecast.method || 'moyenne glissante'}.</p>
        </div>)}
      </div> : <EmptyState icon={TrendingUp} title="Pas assez d’historique" text="Les prévisions nécessitent plusieurs semaines de données." />}
    </Panel>}

    <Panel eyebrow="CAMPAGNES" title="Générer une campagne" action={<Badge tone="warning">Validation obligatoire</Badge>}>
      <div className="form-grid">
        <label className="field" htmlFor="ai-campaign-type">
          <span>Type de campagne</span>
          <select id="ai-campaign-type" value={campaignType} onChange={(event) => { setCampaignType(event.target.value); setCampaign(null); setCampaignError('') }}>
            {CAMPAIGN_TYPES.map((type) => <option key={type} value={type}>{campaignTypeLabel(type)}</option>)}
          </select>
        </label>
        <div style={{ display: 'flex', alignItems: 'flex-end' }}>
          <button type="button" className="primary-button" onClick={generateCampaign} disabled={campaignBusy}>
            <Sparkles size={15} /> {campaignBusy ? 'Génération…' : 'Générer un brouillon'}
          </button>
        </div>
      </div>
      <p className="table-subtle" style={{ marginTop: 8 }}>Le générateur prépare un texte et une audience. Il ne publie rien et n’envoie aucun message.</p>
      {campaignError && <div className="error-banner" role="alert" style={{ marginTop: 10 }}>{campaignError}</div>}
      {campaign && <div style={{ marginTop: 14, padding: 14, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--surface-raised)' }}>
        <div className="inline-actions" style={{ justifyContent: 'space-between' }}>
          <Badge tone="brand">{campaignTypeLabel(campaign.type)}</Badge>
          <Badge tone="info">Confiance {confidencePercent(campaign.confidence)}</Badge>
        </div>
        <h3 style={{ marginTop: 10 }}>{campaign.name}</h3>
        <p style={{ marginTop: 4 }}><b>{campaign.messageTitle}</b></p>
        <p style={{ marginTop: 4, color: 'var(--muted)' }}>{campaign.messageBody}</p>
        <div className="detail-grid" style={{ marginTop: 10 }}>
          <div className="detail-item"><small>Audience</small><b>{campaign.audience}</b></div>
          <div className="detail-item"><small>Date proposée</small><b>{campaign.scheduledAt ? shortDate(campaign.scheduledAt) : 'Aucune date'}</b></div>
          <div className="detail-item"><small>Budget</small><b>{money(campaign.budgetMinor || 0, campaign.currency || currency)}</b></div>
        </div>
        <p className="table-subtle" style={{ marginTop: 8 }}><b>Pourquoi :</b> {campaign.reason}</p>
        <div className="inline-actions" style={{ marginTop: 12 }}>
          <button type="button" className="primary-button" onClick={createDraft} disabled={creating}>
            <Send size={15} /> {creating ? 'Création…' : 'Créer le brouillon'}
          </button>
          <button type="button" className="secondary-button" onClick={() => setCampaign(null)} disabled={creating}>Ignorer</button>
        </div>
        <p className="table-subtle" style={{ marginTop: 8 }}><ShieldCheck size={14} aria-hidden="true" /> Aucun envoi automatique. La campagne reste un brouillon jusqu’à votre validation dans l’onglet Campagnes.</p>
      </div>}
    </Panel>

    {gamificationData && <Panel eyebrow="GAMIFICATION" title="Suggestions personnalisées" action={<Badge tone={gamificationData.frequencyLimited ? 'warning' : 'info'}>{gamificationData.frequencyLimited ? 'Fréquence limitée' : 'Nouvelles suggestions'}</Badge>}>
      {gamificationData.frequencyLimited && <p className="table-subtle" style={{ marginBottom: 10 }}>Les suggestions sont limitées pour éviter la lassitude. Prochaine révision : {shortDate(gamificationData.nextRefreshAt)}.</p>}
      {suggestions.length ? <div className="list">
        {suggestions.map((suggestion) => <div className="list-row" key={suggestion.key} style={{ alignItems: 'flex-start' }}>
          <span className="metric-icon brand" aria-hidden="true"><Megaphone size={16} /></span>
          <span className="grow">
            <b>{suggestion.title}</b>
            <small>{suggestion.body}</small>
            <div className="inline-actions" style={{ marginTop: 6 }}>
              <Badge tone="info">{suggestion.kind || 'suggestion'}</Badge>
              <Badge>Confiance {confidencePercent(suggestion.confidence)}</Badge>
            </div>
            <small style={{ marginTop: 6, display: 'block' }}><b>Pourquoi :</b> {suggestion.reason}</small>
          </span>
        </div>)}
      </div> : <EmptyState icon={Sparkles} title="Aucune suggestion" text="Les suggestions apparaîtront avec l’activité du programme." />}
    </Panel>}
  </>
}
