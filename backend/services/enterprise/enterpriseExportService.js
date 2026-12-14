'use strict';

const { buildSimplePdf } = require('./simplePdf');

const FORMATS = ['json', 'csv', 'pdf', 'xls'];
const MIME = {
  json: 'application/json; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
  xls: 'application/vnd.ms-excel; charset=utf-8',
};

function invalid(message, status = 400) {
  return Object.assign(new Error(message), { status });
}

function escapeCsv(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

function escapeXml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeRows(rows = []) {
  return rows
    .filter((row) => row && typeof row === 'object')
    .map((row) => ({
      section: String(row.section || 'Général').slice(0, 80),
      label: String(row.label || '').slice(0, 160),
      value: row.value === null || row.value === undefined ? '' : row.value,
      detail: String(row.detail || '').slice(0, 500),
    }));
}

function buildCsv(rows = []) {
  const lines = ['Section,Indicateur,Valeur,Détail'];
  for (const row of normalizeRows(rows)) {
    lines.push([row.section, row.label, row.value, row.detail].map(escapeCsv).join(','));
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

function buildXls(rows = [], { title = 'GoOn Enterprise' } = {}) {
  const normalized = normalizeRows(rows);
  const header = ['Section', 'Indicateur', 'Valeur', 'Détail']
    .map((label) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeXml(label)}</Data></Cell>`)
    .join('');
  const body = normalized.map((row) => `<Row>${[
    ['String', row.section], ['String', row.label],
    [typeof row.value === 'number' ? 'Number' : 'String', row.value], ['String', row.detail],
  ].map(([type, value]) => `<Cell><Data ss:Type="${type}">${escapeXml(value)}</Data></Cell>`).join('')}</Row>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
<Styles><Style ss:ID="Header"><Font ss:Bold="1"/><Interior ss:Color="#D9E8F5" ss:Pattern="Solid"/></Style></Styles>
<Worksheet ss:Name="Enterprise"><Table>
<Row><Cell ss:MergeAcross="3"><Data ss:Type="String">${escapeXml(title)}</Data></Cell></Row>
<Row>${header}</Row>
${body}
</Table></Worksheet></Workbook>`;
}

function buildPdf(rows = [], { title = 'GoOn Enterprise', generatedAt = new Date() } = {}) {
  const normalized = normalizeRows(rows);
  const lines = [];
  let section = '';
  for (const row of normalized) {
    if (row.section !== section) {
      section = row.section;
      lines.push('', `[${section}]`);
    }
    lines.push(`${row.label}: ${row.value}${row.detail ? ` - ${row.detail}` : ''}`);
  }
  return buildSimplePdf({ title, lines, generatedAt });
}

function exportDataset({ format = 'json', rows = [], data = {}, title = 'GoOn Enterprise', generatedAt = new Date() } = {}) {
  const normalizedFormat = String(format).toLowerCase();
  if (!FORMATS.includes(normalizedFormat)) throw invalid('Format d’export invalide. Utilisez json, csv, pdf ou xls.');
  if (normalizedFormat === 'json') {
    return { format: 'json', contentType: MIME.json, body: Buffer.from(JSON.stringify({ title, generatedAt, data }, null, 2), 'utf8') };
  }
  if (normalizedFormat === 'csv') {
    return { format: 'csv', contentType: MIME.csv, body: Buffer.from(buildCsv(rows), 'utf8') };
  }
  if (normalizedFormat === 'xls') {
    return { format: 'xls', contentType: MIME.xls, body: Buffer.from(buildXls(rows, { title }), 'utf8') };
  }
  return { format: 'pdf', contentType: MIME.pdf, body: buildPdf(rows, { title, generatedAt }) };
}

function overviewRows(overview = {}) {
  const kpis = overview.kpis || {};
  const period = overview.period?.days ? `${overview.period.days} jours` : '';
  const rows = [
    { section: 'Période', label: 'Fenêtre', value: period },
    { section: 'Période', label: 'Généré le', value: overview.generatedAt || '' },
    { section: 'Revenus', label: 'Revenu encaissé (centimes)', value: Number(kpis.revenueMinor || 0) },
    { section: 'Revenus', label: 'Croissance du revenu (%)', value: kpis.revenueGrowthPercent ?? 'indisponible' },
    { section: 'Revenus', label: 'Panier moyen (centimes)', value: Number(kpis.averageBasketMinor || 0) },
    { section: 'Revenus', label: 'MRR (centimes)', value: Number(kpis.mrrMinor || 0) },
    { section: 'Revenus', label: 'ARR (centimes)', value: Number(kpis.arrMinor || 0) },
    { section: 'Clients', label: 'Clients', value: Number(kpis.customers || 0) },
    { section: 'Clients', label: 'Nouveaux clients', value: Number(kpis.newCustomers || 0) },
    { section: 'Clients', label: 'Croissance clients (%)', value: kpis.customerGrowthPercent ?? 'indisponible' },
    { section: 'Clients', label: 'DAU', value: Number(kpis.dau || 0) },
    { section: 'Clients', label: 'MAU', value: Number(kpis.mau || 0) },
    { section: 'Clients', label: 'Rétention (%)', value: kpis.retentionRate ?? 0 },
    { section: 'Clients', label: 'Churn (%)', value: kpis.churnRate ?? 0 },
    { section: 'Clients', label: 'Repeat purchase (%)', value: kpis.repeatPurchaseRate ?? 0 },
    { section: 'Clients', label: 'LTV (centimes)', value: Number(kpis.lifetimeValueMinor || 0) },
    { section: 'Commerces', label: 'Commerces', value: Number(kpis.merchants || 0) },
    { section: 'Commerces', label: 'Nouveaux commerces', value: Number(kpis.newMerchants || 0) },
    { section: 'Commerces', label: 'Croissance commerces (%)', value: kpis.merchantGrowthPercent ?? 'indisponible' },
    { section: 'Activité', label: 'Commandes', value: Number(kpis.orders || 0) },
    { section: 'Activité', label: 'Commandes payées', value: Number(kpis.paidOrders || 0) },
    { section: 'Activité', label: 'Portée campagnes', value: Number(kpis.campaignReach || 0) },
    { section: 'Activité', label: 'Récompenses utilisées', value: Number(kpis.rewardRedemptions || 0) },
  ];
  for (const [key, roi] of Object.entries(overview.roi || {})) {
    rows.push({ section: 'ROI', label: `ROI ${key}`, value: roi.value ?? 'indisponible', detail: roi.reason || '' });
  }
  for (const row of overview.top?.businesses || []) {
    rows.push({ section: 'Top commerces', label: row.name, value: row.revenueMinor, detail: `${row.orders} commandes` });
  }
  const forecast = overview.forecasts?.revenue;
  if (forecast?.points?.length) {
    rows.push({ section: 'Prévisions', label: 'Revenu prévu 30 jours (centimes)', value: forecast.points.reduce((sum, point) => sum + Number(point.value || 0), 0), detail: `Confiance ${forecast.confidence ?? 0}` });
  }
  return rows;
}

function merchantRows(data = {}) {
  const performance = data.performance || {};
  const comparison = data.comparison || {};
  return [
    { section: 'Commerce', label: 'Nom', value: data.company?.name || '' },
    { section: 'Commerce', label: 'Ville', value: data.company?.city || '' },
    { section: 'Performance', label: 'Revenu 30 jours (centimes)', value: Number(performance.revenueMinor || 0) },
    { section: 'Performance', label: 'Croissance revenu (%)', value: performance.revenueChangePercent ?? 'indisponible' },
    { section: 'Performance', label: 'Commandes', value: Number(performance.orders || 0) },
    { section: 'Performance', label: 'Panier moyen (centimes)', value: Number(performance.averageBasketMinor || 0) },
    { section: 'Performance', label: 'Clients', value: Number(performance.customers || 0) },
    { section: 'Performance', label: 'Note moyenne', value: performance.averageRating ?? 'aucune note' },
    { section: 'Performance', label: 'Taux de conversion (%)', value: performance.conversionRate ?? 0 },
    { section: 'Comparaison', label: 'Commerces comparés', value: comparison.peers ?? 0 },
    { section: 'Comparaison', label: 'Revenu moyen des pairs (centimes)', value: comparison.peerAverageRevenueMinor ?? 0 },
    { section: 'Comparaison', label: 'Écart aux pairs (%)', value: comparison.differencePercent ?? 'indisponible' },
    { section: 'Santé', label: 'Score', value: data.health?.score ?? 0 },
    { section: 'Santé', label: 'Niveau', value: data.health?.grade?.label || '' },
    ...(data.insights?.insights || []).map((row) => ({ section: 'Opportunités', label: row.title, value: row.severity, detail: row.body })),
  ];
}

module.exports = {
  FORMATS,
  MIME,
  buildCsv,
  buildPdf,
  buildXls,
  escapeCsv,
  escapeXml,
  exportDataset,
  merchantRows,
  normalizeRows,
  overviewRows,
};
