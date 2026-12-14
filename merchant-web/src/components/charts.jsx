import { useEffect, useRef, useState } from 'react'
import { number, dayLabel, compactNumber } from '../format'

const COLORS = ['#8B2FC9', '#245B6A', '#9C452F', '#25694F', '#775E25', '#8A4264']

function normalizePoints(points = []) {
  return points.map((point) => ({ label: point.label, value: Number(point.value) || 0 }))
}

function useChartWidth(fallback = 720) {
  const ref = useRef(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const element = ref.current
    if (!element) return undefined
    const update = () => setWidth(Math.max(260, Math.round(element.getBoundingClientRect().width)))
    update()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null
    observer?.observe(element)
    window.addEventListener('resize', update)
    return () => {
      observer?.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])
  return [ref, width]
}

function buildPath(points, width, height, max) {
  if (!points.length) return ''
  const step = points.length > 1 ? width / (points.length - 1) : width
  return points.map((point, index) => {
    const x = index * step
    const y = height - (point.value / max) * height
    return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`
  }).join(' ')
}

export function LineChart({ series = [], height = 240, valueFormat = compactNumber, ariaLabel = 'Graphique', showLegend = true }) {
  const [chartRef, width] = useChartWidth(720)
  const normalized = series.map((entry, index) => ({
    name: entry.name || `Série ${index + 1}`,
    color: entry.color || COLORS[index % COLORS.length],
    points: normalizePoints(entry.points),
  })).filter((entry) => entry.points.length)
  if (!normalized.length) return <div className="chart-empty">Aucune donnée sur cette période.</div>

  const chartHeight = height - 46
  const labels = normalized[0].points.map((point) => point.label)
  const maxValue = Math.max(1, ...normalized.flatMap((entry) => entry.points.map((point) => point.value)))
  const maxLabels = Math.max(3, Math.floor(width / 62))
  const labelStep = Math.max(1, Math.ceil(labels.length / maxLabels))
  const ticks = [0, 0.25, 0.5, 0.75, 1]

  return <div className="chart" role="img" aria-label={ariaLabel} ref={chartRef}>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" className="chart-svg">
      {ticks.map((tick) => {
        const y = 8 + chartHeight - tick * chartHeight
        return <g key={tick}>
          <line x1="0" x2={width} y1={y} y2={y} className="chart-grid" />
          <text x="0" y={y - 5} className="chart-axis">{valueFormat(maxValue * tick)}</text>
        </g>
      })}
      {normalized.map((entry) => <path key={entry.name} d={buildPath(entry.points, width, chartHeight, maxValue)} fill="none" stroke={entry.color} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" transform="translate(0, 8)" />)}
      {labels.map((label, index) => (index % labelStep === 0 ? <text key={`${label}-${index}`} x={(index / Math.max(1, labels.length - 1)) * width} y={height - 6} textAnchor={index === 0 ? 'start' : index === labels.length - 1 ? 'end' : 'middle'} className="chart-axis">{label.length === 10 && label.includes('-') ? dayLabel(label) : label}</text> : null))}
    </svg>
    {showLegend && <div className="chart-legend">{normalized.map((entry) => <span key={entry.name}><i style={{ background: entry.color }} />{entry.name}</span>)}</div>}
  </div>
}

export function BarChart({ data = [], height = 220, horizontal = false, valueFormat = number, ariaLabel = 'Histogramme', color = '#8B2FC9' }) {
  const [chartRef, width] = useChartWidth(720)
  const rows = data.map((row) => ({ label: String(row.label), value: Number(row.value) || 0 }))
  if (!rows.length) return <div className="chart-empty">Aucune donnée sur cette période.</div>
  const maxValue = Math.max(1, ...rows.map((row) => row.value))

  if (horizontal) {
    return <div className="hbar-chart" role="img" aria-label={ariaLabel}>
      {rows.map((row) => <div className="hbar-row" key={row.label}>
        <span className="hbar-label">{row.label}</span>
        <span className="hbar-track"><i style={{ width: `${Math.max(1, (row.value / maxValue) * 100)}%`, background: color }} /></span>
        <b>{valueFormat(row.value)}</b>
      </div>)}
    </div>
  }

  const chartHeight = height - 34
  const gap = width / rows.length
  const barWidth = Math.max(3, Math.min(44, gap * 0.58))
  const maxLabels = Math.max(3, Math.floor(width / 40))
  const labelStep = Math.max(1, Math.ceil(rows.length / maxLabels))
  return <div className="chart" role="img" aria-label={ariaLabel} ref={chartRef}>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet" className="chart-svg">
      <line x1="0" x2={width} y1={chartHeight} y2={chartHeight} className="chart-grid" />
      {rows.map((row, index) => {
        const barHeight = (row.value / maxValue) * (chartHeight - 12)
        const x = index * gap + (gap - barWidth) / 2
        return <g key={row.label}>
          <rect x={x} y={chartHeight - barHeight} width={barWidth} height={Math.max(2, barHeight)} rx="3" fill={color} />
          {index % labelStep === 0 && <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className="chart-axis">{row.label}</text>}
        </g>
      })}
    </svg>
  </div>
}

export function Donut({ data = [], centerLabel = '', centerValue = '', ariaLabel = 'Répartition' }) {
  const rows = data.map((row) => ({ label: String(row.label), value: Number(row.value) || 0, color: row.color })).filter((row) => row.value > 0)
  const total = rows.reduce((sum, row) => sum + row.value, 0)
  if (!total) return <div className="chart-empty">Aucune donnée.</div>
  const radius = 54
  const circumference = 2 * Math.PI * radius
  let offset = 0
  return <div className="donut-wrap" role="img" aria-label={ariaLabel}>
    <svg viewBox="0 0 140 140" className="donut">
      <circle cx="70" cy="70" r={radius} fill="none" stroke="var(--surface-raised)" strokeWidth="16" />
      {rows.map((row, index) => {
        const length = (row.value / total) * circumference
        const circle = <circle key={row.label} cx="70" cy="70" r={radius} fill="none" stroke={row.color || COLORS[index % COLORS.length]} strokeWidth="16" strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-offset} transform="rotate(-90 70 70)" />
        offset += length
        return circle
      })}
      {(centerValue || centerLabel) && <g><text x="70" y="67" textAnchor="middle" className="donut-value">{centerValue}</text><text x="70" y="85" textAnchor="middle" className="donut-label">{centerLabel}</text></g>}
    </svg>
    <div className="donut-legend">{rows.map((row, index) => <span key={row.label}><i style={{ background: row.color || COLORS[index % COLORS.length] }} />{row.label}<b>{number(row.value)}</b></span>)}</div>
  </div>
}
