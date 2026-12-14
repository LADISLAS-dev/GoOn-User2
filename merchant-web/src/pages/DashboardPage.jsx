import { useEffect, useState } from 'react'
import {
  Activity, ArrowUpRight, CalendarDays, Gift, Receipt, ShoppingBag, Star, Ticket, UserPlus, Users,
} from 'lucide-react'
import { apiRequest, merchantPath, tokenFor } from '../api'
import { dayLabel, humanize, money, number, percent, relativeTime } from '../format'
import { Badge, EmptyState, ErrorBanner, LoadingLine, PageHeading, Panel, StatCard } from '../components/ui'
import { BarChart, LineChart } from '../components/charts'

const PERIODS = [
  { value: 'today', label: "Aujourd'hui" },
  { value: 'week', label: 'Cette semaine' },
  { value: 'month', label: 'Ce mois' },
  { value: 'year', label: 'Cette année' },
]

const ACTIVITY_TONES = {
  order: 'brand',
  appointment: 'info',
  customer: 'good',
  review: 'warning',
  reward: 'brand',
}

export default function DashboardPage({ tokenUser, company }) {
  const [period, setPeriod] = useState('month')
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    tokenFor(tokenUser)
      .then((token) => apiRequest(`${merchantPath(company._id, '/dashboard')}?period=${period}`, { token }))
      .then((result) => { if (active) setData(result.data || null) })
      .catch((loadError) => { if (active) setError(loadError.message) })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [tokenUser, company._id, period, revision])

  const kpis = data?.kpis || {}
  const currency = data?.currency || 'USD'
  const comparison = data?.comparison || {}
  const series = Array.isArray(data?.series) ? data.series : []
  const activity = Array.isArray(data?.recentActivity) ? data.recentActivity : []
  const topProducts = Array.isArray(data?.topProducts) ? data.topProducts : []
  const periodLabel = PERIODS.find((item) => item.value === period)?.label || ''

  return <>
    <PageHeading
      eyebrow="TABLEAU DE BORD"
      title={company.name}
      description="Votre activité commerciale, résumée et comparable."
      action={<div className="segmented" role="group" aria-label="Période du tableau de bord">
        {PERIODS.map((item) => <button key={item.value} type="button" className={period === item.value ? 'active' : ''} aria-pressed={period === item.value} onClick={() => setPeriod(item.value)}>{item.label}</button>)}
      </div>}
    />

    {error && <ErrorBanner message={error} onRetry={() => setRevision((value) => value + 1)} />}
    {loading && !data && <LoadingLine label="Calcul des indicateurs…" />}

    {data && <>
      <div className="metric-grid">
        <StatCard label="Chiffre d’affaires" value={money(kpis.revenueMinor, currency)} note={periodLabel} icon={Receipt} tone="brand" trend={comparison.revenuePercent} />
        <StatCard label="Commandes" value={number(kpis.orders)} note="Commandes de vente" icon={ShoppingBag} tone="info" trend={comparison.ordersPercent} />
        <StatCard label="Rendez-vous" value={number(kpis.appointments)} note="Demandes et visites" icon={CalendarDays} tone="warning" trend={comparison.appointmentsPercent} />
        <StatCard label="Nouveaux clients" value={number(kpis.newCustomers)} note="Premiers contacts" icon={UserPlus} tone="good" trend={comparison.customersPercent} />
        <StatCard label="Panier moyen" value={money(kpis.averageBasketMinor, currency)} note="Par commande payée" icon={ArrowUpRight} tone="brand" />
        <StatCard label="Points distribués" value={number(kpis.pointsDistributed)} note="Fidélité de votre entreprise" icon={Gift} tone="warning" />
        <StatCard label="Récompenses utilisées" value={number(kpis.rewardsUsed)} note="GoOn Rewards et fidélité" icon={Ticket} tone="info" />
        <StatCard label="Coupons actifs" value={number(kpis.activeCoupons)} note="Promotions en cours" icon={Activity} tone="good" />
      </div>

      <div className="split-grid">
        <Panel eyebrow="ÉVOLUTION" title="Chiffre d’affaires" action={<span className="panel-meta">{periodLabel}</span>}>
          <LineChart
            ariaLabel={`Évolution du chiffre d’affaires, ${periodLabel}`}
            valueFormat={(value) => money(value, currency)}
            series={[{ name: 'Chiffre d’affaires', points: series.map((row) => ({ label: dayLabel(row.day), value: row.revenueMinor })) }]}
          />
        </Panel>
        <Panel eyebrow="VOLUME" title="Commandes et rendez-vous">
          <LineChart
            ariaLabel={`Évolution des commandes et rendez-vous, ${periodLabel}`}
            valueFormat={number}
            series={[
              { name: 'Commandes', points: series.map((row) => ({ label: dayLabel(row.day), value: row.orders })) },
              { name: 'Rendez-vous', points: series.map((row) => ({ label: dayLabel(row.day), value: row.appointments })), color: '#245B6A' },
            ]}
          />
        </Panel>
      </div>

      <div className="split-grid">
        <Panel eyebrow="PRODUITS" title="Meilleures ventes" action={<span className="panel-meta">Unités vendues</span>}>
          {topProducts.length
            ? <BarChart horizontal ariaLabel="Meilleures ventes par unités" valueFormat={number} data={topProducts.map((row) => ({ label: row.name || 'Produit', value: row.quantity }))} />
            : <EmptyState icon={ShoppingBag} title="Aucune vente sur la période" text="Les produits vendus apparaîtront ici dès la première commande." />}
        </Panel>
        <Panel eyebrow="QUALITÉ" title="Indicateurs de suivi">
          <div className="detail-grid">
            <div className="detail-item"><small>Taux de retour</small><b>{percent(kpis.returnRate)}</b></div>
            <div className="detail-item"><small>Conversion</small><b>{percent(kpis.conversionRate)}</b></div>
            <div className="detail-item"><small>Annulations</small><b>{percent(kpis.cancellationRate)}</b></div>
            <div className="detail-item"><small>Note moyenne</small><b>{Number.isFinite(Number(kpis.averageRating)) && kpis.reviewsCount ? `${Number(kpis.averageRating).toFixed(1).replace('.', ',')} / 5` : '—'}</b></div>
            <div className="detail-item"><small>Clients fidèles</small><b>{number(kpis.returningCustomers)}</b></div>
            <div className="detail-item"><small>Avis reçus</small><b>{number(kpis.reviewsCount)}</b></div>
          </div>
          <div className="list" style={{ marginTop: 10 }}>
            <div className="list-row">
              <span className="metric-icon brand" aria-hidden="true"><Star size={16} /></span>
              <span className="grow"><b>Satisfaction client</b><small>{kpis.reviewsCount ? 'Moyenne des avis reçus' : 'Aucun avis sur la période'}</small></span>
              <b>{kpis.reviewsCount ? `${Number(kpis.averageRating || 0).toFixed(1).replace('.', ',')} / 5` : '—'}</b>
            </div>
            <div className="list-row">
              <span className="metric-icon info" aria-hidden="true"><Users size={16} /></span>
              <span className="grow"><b>Clients actifs</b><small>Clients ayant acheté ou réservé</small></span>
              <b>{number(Number(kpis.newCustomers || 0) + Number(kpis.returningCustomers || 0))}</b>
            </div>
          </div>
        </Panel>
      </div>

      <Panel eyebrow="ACTIVITÉ" title="Derniers mouvements" action={<span className="panel-meta">{periodLabel}</span>}>
        {activity.length ? <div className="list">
          {activity.map((item, index) => <div className="list-row" key={`${item.type}-${index}-${item.at}`}>
            <span className={`metric-icon ${ACTIVITY_TONES[item.type] || 'neutral'}`} aria-hidden="true"><Activity size={16} /></span>
            <span className="grow">
              <b>{item.title || 'Activité'}</b>
              <small>{item.type ? <Badge>{item.type === 'order' ? 'Commande' : item.type === 'appointment' ? 'Rendez-vous' : humanize(item.type)}</Badge> : null}</small>
            </span>
            {item.amountMinor != null && <b>{money(item.amountMinor, currency)}</b>}
            <time>{relativeTime(item.at)}</time>
          </div>)}
        </div> : <EmptyState icon={Activity} title="Aucune activité récente" text="Les commandes, rendez-vous et avis récents s’afficheront ici." />}
      </Panel>
    </>}
  </>
}
