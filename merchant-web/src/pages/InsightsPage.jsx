import { useEffect, useState } from 'react'
import { Lightbulb, Megaphone, Sparkles, TrendingUp, Users } from 'lucide-react'
import { apiRequest, merchantPath, tokenFor } from '../api'
import { dayLabel, money, number, percent } from '../format'
import { Badge, EmptyState, ErrorBanner, LoadingLine, PageHeading, Panel, ProgressBar } from '../components/ui'
import { Donut, LineChart } from '../components/charts'

const SEVERITY_TONES = { good: 'good', info: 'info', warning: 'warning', critical: 'danger', danger: 'danger' }
const SEGMENT_COLORS = ['#8B2FC9', '#245B6A', '#9C452F', '#25694F', '#775E25']
const AUDIENCE_LABELS = {
  all: 'Tous les clients',
  new: 'Nouveaux clients',
  loyal: 'Clients fidèles',
  inactive: 'Clients inactifs',
  gold: 'Niveau Gold',
  platinum: 'Niveau Platinum',
  rewards: 'Utilisateurs Rewards',
}

export default function InsightsPage({ tokenUser, company }) {
  const [data, setData] = useState({ insights: null, forecast: null, segments: null, suggestions: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    const base = merchantPath(company._id, '/insights')
    tokenFor(tokenUser).then((token) => Promise.allSettled([
      apiRequest(base, { token }),
      apiRequest(`${base}/sales-forecast?days=30`, { token }),
      apiRequest(`${base}/segments`, { token }),
      apiRequest(`${base}/campaign-suggestions`, { token }),
    ])).then((results) => {
      if (!active) return
      const [insights, forecast, segments, suggestions] = results
      const failure = results.find((result) => result.status === 'rejected')
      setData({
        insights: insights.status === 'fulfilled' ? insights.value.data : null,
        forecast: forecast.status === 'fulfilled' ? forecast.value.data : null,
        segments: segments.status === 'fulfilled' ? segments.value.data : null,
        suggestions: suggestions.status === 'fulfilled' ? suggestions.value.data : null,
      })
      setError(failure ? failure.reason?.message || 'Certaines analyses sont indisponibles.' : '')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, revision])

  const insights = Array.isArray(data.insights?.insights) ? data.insights.insights : []
  const forecast = Array.isArray(data.forecast?.forecast) ? data.forecast.forecast : []
  const segments = Array.isArray(data.segments?.segments) ? data.segments.segments : []
  const suggestions = Array.isArray(data.suggestions?.suggestions) ? data.suggestions.suggestions : []
  const healthScore = Math.max(0, Math.min(100, Number(data.insights?.healthScore) || 0))
  const currency = company.currency || 'USD'
  const simulated = data.insights?.simulated || data.forecast?.simulated || data.segments?.simulated || data.suggestions?.simulated

  return <>
    <PageHeading
      eyebrow="ASSISTANT"
      title="Analyses et recommandations"
      description="Des pistes calculées à partir de votre activité. L’intelligence artificielle n’est pas encore branchée : ces réponses sont simulées."
      action={<Badge tone="info">Préparation IA · simulé</Badge>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {loading && !insights && !forecast && <LoadingLine label="Préparation des analyses…" />}

    {!loading && !insights && !forecast && !segments && !suggestions && <EmptyState
      icon={Sparkles}
      title="Aucune analyse disponible"
      text="Les analyses apparaîtront lorsque votre entreprise aura enregistré quelques commandes et rendez-vous."
    />}

    {insights && <div className="metric-grid">
      <article className="metric-card">
        <div className="metric-top"><span className="metric-icon brand" aria-hidden="true"><Sparkles size={18} /></span><Badge tone={healthScore >= 70 ? 'good' : healthScore >= 40 ? 'warning' : 'danger'}>{healthScore >= 70 ? 'Saine' : healthScore >= 40 ? 'À surveiller' : 'Fragile'}</Badge></div>
        <span className="metric-label">Santé de l’activité</span>
        <strong className="metric-value">{number(healthScore)}<span style={{ fontSize: 14, color: 'var(--muted)' }}> / 100</span></strong>
        <ProgressBar value={healthScore} max={100} label="Score de santé de l’activité" tone={healthScore >= 70 ? 'good' : healthScore >= 40 ? 'warning' : 'danger'} />
      </article>
      {simulated && <article className="metric-card">
        <div className="metric-top"><span className="metric-icon info" aria-hidden="true"><Lightbulb size={18} /></span></div>
        <span className="metric-label">Mode</span>
        <strong className="metric-value" style={{ fontSize: 20 }}>Données simulées</strong>
        <span className="metric-note">Architecture prête pour un modèle réel. Aucune décision automatique n’est prise.</span>
      </article>}
    </div>}

    {insights && <Panel eyebrow="RECOMMANDATIONS" title="Ce qui mérite votre attention">
      {insights.length ? <div className="list">
        {insights.map((insight) => <div className="list-row" key={insight.key}>
          <span className={`metric-icon ${insight.severity === 'good' ? 'good' : insight.severity === 'critical' || insight.severity === 'danger' ? 'danger' : insight.severity === 'warning' ? 'warning' : 'info'}`} aria-hidden="true"><Lightbulb size={16} /></span>
          <span className="grow">
            <b>{insight.title}</b>
            <small>{insight.body}</small>
          </span>
          <span className="inline-actions">
            {insight.action && <Badge>{insight.action}</Badge>}
            <Badge tone={SEVERITY_TONES[insight.severity] || 'neutral'}>{insight.severity || 'info'}</Badge>
          </span>
        </div>)}
      </div> : <EmptyState icon={Lightbulb} title="Aucune recommandation" text="Votre activité ne présente pas de point d’attention particulier." />}
    </Panel>}

    {forecast && <Panel
      eyebrow="PRÉVISION"
      title="Ventes des 30 prochains jours"
      action={<span className="panel-meta">{data.forecast?.confidence != null ? `Confiance ${percent(Number(data.forecast.confidence) * (Number(data.forecast.confidence) <= 1 ? 100 : 1))}` : 'Estimation'}</span>}
    >
      {forecast.length ? <>
        <LineChart
          ariaLabel="Prévision de chiffre d’affaires sur 30 jours"
          valueFormat={(value) => money(value, currency)}
          series={[
            { name: 'Prévision', points: forecast.map((row) => ({ label: dayLabel(row.day), value: row.predictedRevenueMinor })) },
            { name: 'Hypothèse haute', points: forecast.map((row) => ({ label: dayLabel(row.day), value: row.highMinor })), color: '#25694F' },
            { name: 'Hypothèse basse', points: forecast.map((row) => ({ label: dayLabel(row.day), value: row.lowMinor })), color: '#9C452F' },
          ]}
        />
        <p className="table-subtle" style={{ marginTop: 8 }}>Méthode : {data.forecast?.method || 'moyenne glissante'}. Les hypothèses haute et basse encadrent la prévision.</p>
      </> : <EmptyState icon={TrendingUp} title="Pas assez d’historique" text="La prévision nécessite plusieurs semaines de ventes." />}
    </Panel>}

    <div className="split-grid">
      <Panel eyebrow="SEGMENTS" title="Vos clients par valeur" action={<span className="panel-meta">{number(data.segments?.total)} clients</span>}>
        {segments.length ? <>
          <Donut
            ariaLabel="Répartition des clients par segment"
            centerValue={number(data.segments?.total)}
            centerLabel="Clients"
            data={segments.map((segment, index) => ({ label: segment.label || segment.key, value: segment.count, color: SEGMENT_COLORS[index % SEGMENT_COLORS.length] }))}
          />
          <div className="list" style={{ marginTop: 10 }}>
            {segments.map((segment) => <div className="list-row" key={segment.key}>
              <span className="grow"><b>{segment.label || segment.key}</b><small>{segment.description || `${percent(segment.share)} des clients`}</small></span>
              <b>{money(segment.revenueMinor, currency)}</b>
            </div>)}
          </div>
        </> : <EmptyState icon={Users} title="Aucun segment calculé" text="Les segments se construisent à partir de l’historique client." />}
      </Panel>

      <Panel eyebrow="CAMPAGNES" title="Idées de campagne">
        {suggestions.length ? <div className="list">
          {suggestions.map((suggestion) => <div className="list-row" key={suggestion.key} style={{ alignItems: 'flex-start' }}>
            <span className="metric-icon brand" aria-hidden="true"><Megaphone size={16} /></span>
            <span className="grow">
              <b>{suggestion.title}</b>
              <small>{suggestion.reason}</small>
              <div className="inline-actions" style={{ marginTop: 6 }}>
                <Badge tone="info">{AUDIENCE_LABELS[suggestion.audience] || suggestion.audience}</Badge>
                {suggestion.expectedOpenRate != null && <Badge>Ouverture estimée {percent(Number(suggestion.expectedOpenRate) * (Number(suggestion.expectedOpenRate) <= 1 ? 100 : 1))}</Badge>}
              </div>
              <small style={{ marginTop: 6 }}><b>{suggestion.messageTitle}</b> — {suggestion.messageBody}</small>
            </span>
          </div>)}
        </div> : <EmptyState icon={Megaphone} title="Aucune suggestion" text="Les suggestions apparaîtront quand votre base clients sera assez large." />}
        <p className="table-subtle" style={{ marginTop: 8 }}>Suggestions en lecture seule. Créez la campagne depuis l’onglet Campagnes, après prévisualisation.</p>
      </Panel>
    </div>
  </>
}
