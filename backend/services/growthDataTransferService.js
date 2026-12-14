const mongoose = require('mongoose');
const Company = require('../models/company');
const Product = require('../models/Product');
const Customer = require('../models/Customer');
const SalesOrder = require('../models/SalesOrder');
const GoOnRewardOffer = require('../models/GoOnRewardOffer');
const MerchantCampaign = require('../models/MerchantCampaign');

const ENTITIES = new Set(['products', 'customers', 'services', 'orders', 'rewards', 'campaigns', 'analytics', 'crm']);
const FORMATS = new Set(['csv', 'json', 'xls', 'pdf']);
const MAX_IMPORT_ROWS = 1000;

function invalid(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let value = '';
  let quoted = false;
  const input = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"' && input[index + 1] === '"') { value += '"'; index += 1; }
      else if (char === '"') quoted = false;
      else value += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(value); value = ''; }
    else if (char === '\n') { row.push(value); rows.push(row); row = []; value = ''; }
    else value += char;
  }
  if (value || row.length) { row.push(value); rows.push(row); }
  return rows.filter((cells) => cells.some((cell) => String(cell).trim()));
}

function rowsFromCsv(text) {
  const table = parseCsv(text);
  if (!table.length) return [];
  const headers = table[0].map((header) => String(header || '').trim());
  return table.slice(1).map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ''])));
}

function parseImportContent({ content, format = 'csv' }) {
  if (format === 'json') {
    let parsed;
    try { parsed = typeof content === 'string' ? JSON.parse(content) : content; } catch { throw invalid('Le fichier JSON est invalide.'); }
    const rows = Array.isArray(parsed) ? parsed : parsed?.rows;
    if (!Array.isArray(rows)) throw invalid('Le JSON doit contenir une liste de lignes.');
    return rows;
  }
  if (format !== 'csv') throw invalid('Import disponible en CSV ou JSON.');
  if (typeof content !== 'string') throw invalid('Le contenu CSV est requis.');
  return rowsFromCsv(content);
}

function escapeCsv(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const headers = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return [headers.map(escapeCsv).join(','), ...rows.map((row) => headers.map((header) => escapeCsv(row[header])).join(','))].join('\n');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function toXls(rows) {
  const headers = rows.length ? [...new Set(rows.flatMap((row) => Object.keys(row)))] : [];
  return `<!doctype html><html><head><meta charset="utf-8"></head><body><table border="1"><thead><tr>${headers.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${headers.map((h) => `<td>${escapeHtml(row[h])}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
}

function toPdf(rows) {
  const lines = rows.length
    ? rows.slice(0, 80).map((row) => Object.values(row).map((value) => String(value ?? '')).join('  |  ').slice(0, 150))
    : ['Aucune donnée'];
  const escaped = lines.map((line) => line.replace(/[\\()]/g, (char) => `\\${char}`));
  const content = ['BT', '/F1 9 Tf', '14 TL', '40 800 Td', ...escaped.flatMap((line) => [`(${line}) Tj`, 'T*']), 'ET'].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return pdf;
}

function serializeRows(rows, format) {
  if (format === 'json') return { body: JSON.stringify(rows, null, 2), contentType: 'application/json' };
  if (format === 'xls') return { body: toXls(rows), contentType: 'application/vnd.ms-excel' };
  if (format === 'pdf') return { body: toPdf(rows), contentType: 'application/pdf' };
  return { body: toCsv(rows), contentType: 'text/csv; charset=utf-8' };
}

async function loadExportRows(companyId, entity) {
  const companyObjectId = new mongoose.Types.ObjectId(String(companyId));
  if (entity === 'products') {
    const rows = await Product.find({ companyId: companyObjectId, status: { $ne: 'archived' } }).select('name sku category priceMinor currency stockOnHand isAvailable description').lean();
    return rows.map((row) => ({ name: row.name, sku: row.sku, category: row.category, priceMinor: row.priceMinor, currency: row.currency, stockOnHand: row.stockOnHand, isAvailable: row.isAvailable, description: row.description }));
  }
  if (entity === 'customers' || entity === 'crm') {
    const rows = await Customer.find({ companyId: companyObjectId }).select('name email phone status tags isFavorite createdAt').lean();
    return rows.map((row) => ({ name: row.name, email: row.email, phone: row.phone, status: row.status, tags: (row.tags || []).join('|'), favorite: row.isFavorite, createdAt: row.createdAt }));
  }
  if (entity === 'services') {
    const company = await Company.findById(companyObjectId).select('services').lean();
    return (company?.services || []).map((row) => ({ name: row.name || '', price: row.price ?? '', description: row.description || '', category: row.category || '' }));
  }
  if (entity === 'orders') {
    const rows = await SalesOrder.find({ companyId: companyObjectId }).select('orderNumber status paymentStatus totalMinor currency createdAt customer').sort({ createdAt: -1 }).limit(5000).lean();
    return rows.map((row) => ({ orderNumber: row.orderNumber, status: row.status, paymentStatus: row.paymentStatus, totalMinor: row.totalMinor, currency: row.currency, customer: row.customer?.name || '', createdAt: row.createdAt }));
  }
  if (entity === 'rewards') {
    const rows = await GoOnRewardOffer.find({ companyId: companyObjectId }).select('title pointsCost status redeemedQuantity quantityLimit createdAt').lean();
    return rows.map((row) => ({ title: row.title, pointsCost: row.pointsCost, status: row.status, redeemed: row.redeemedQuantity, limit: row.quantityLimit, createdAt: row.createdAt }));
  }
  if (entity === 'campaigns') {
    const rows = await MerchantCampaign.find({ companyId: companyObjectId }).select('name audience status scheduledAt stats sentAt createdAt').lean();
    return rows.map((row) => ({ name: row.name, audience: row.audience, status: row.status, scheduledAt: row.scheduledAt, targeted: row.stats?.targeted || 0, sent: row.stats?.sent || 0, createdAt: row.createdAt }));
  }
  if (entity === 'analytics') {
    const [orders, customers, products, rewards] = await Promise.all([
      SalesOrder.countDocuments({ companyId: companyObjectId }),
      Customer.countDocuments({ companyId: companyObjectId }),
      Product.countDocuments({ companyId: companyObjectId, status: 'active' }),
      GoOnRewardOffer.countDocuments({ companyId: companyObjectId, status: 'active' }),
    ]);
    return [{ metric: 'orders', value: orders }, { metric: 'customers', value: customers }, { metric: 'products', value: products }, { metric: 'rewards', value: rewards }];
  }
  throw invalid('Type d’export inconnu.');
}

async function exportCompanyData({ companyId, entity, format = 'csv' }) {
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  if (!ENTITIES.has(entity)) throw invalid('Type d’export inconnu.');
  if (!FORMATS.has(format)) throw invalid('Format d’export inconnu.');
  const rows = await loadExportRows(companyId, entity);
  const serialized = serializeRows(rows, format);
  return { ...serialized, rowCount: rows.length, filename: `goon-${entity}-${new Date().toISOString().slice(0, 10)}.${format === 'xls' ? 'xls' : format}` };
}

function normalizeProductRow(row, { companyId, actorId }) {
  const name = String(row.name || '').trim();
  if (!name) throw invalid('Chaque produit doit avoir un nom.');
  return {
    companyId,
    createdBy: actorId,
    updatedBy: actorId,
    name: name.slice(0, 120),
    sku: String(row.sku || `IMP-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`).trim().toUpperCase().slice(0, 64),
    category: String(row.category || '').trim().slice(0, 80),
    priceMinor: Math.max(0, Number(row.priceMinor ?? row.price ?? 0) || 0),
    currency: String(row.currency || 'USD').trim().toUpperCase().slice(0, 3),
    stockOnHand: Math.max(0, Number(row.stockOnHand ?? row.stock ?? 0) || 0),
    description: String(row.description || '').slice(0, 2000),
    isAvailable: row.isAvailable !== false && String(row.isAvailable).toLowerCase() !== 'false',
  };
}

async function importCompanyData({ companyId, entity, format = 'csv', content, actorId }) {
  if (!actorId || !mongoose.Types.ObjectId.isValid(String(actorId))) throw invalid('Auteur de l’import invalide.');
  if (!mongoose.Types.ObjectId.isValid(String(companyId))) throw invalid('Identifiant d’entreprise invalide.');
  if (!['products', 'customers', 'services'].includes(entity)) throw invalid('Import disponible pour les catalogues, clients et services.');
  const rows = parseImportContent({ content, format });
  if (!rows.length) throw invalid('Le fichier ne contient aucune ligne.');
  if (rows.length > MAX_IMPORT_ROWS) throw invalid(`Un import est limité à ${MAX_IMPORT_ROWS} lignes.`);
  if (entity === 'services') {
    const services = rows.map((row) => ({
      name: String(row.name || '').trim().slice(0, 120),
      price: Number(row.price || 0) || 0,
      description: String(row.description || '').trim().slice(0, 500),
      category: String(row.category || '').trim().slice(0, 36),
    })).filter((row) => row.name);
    if (!services.length) throw invalid('Aucun service valide trouvé.');
    await Company.updateOne({ _id: companyId }, { $push: { services: { $each: services } } });
    return { imported: services.length, skipped: rows.length - services.length };
  }
  if (entity === 'customers') {
    const docs = rows.map((row) => ({
      companyId,
      createdBy: actorId,
      name: String(row.name || '').trim().slice(0, 120),
      email: String(row.email || '').trim().toLowerCase().slice(0, 254),
      phone: String(row.phone || '').trim().slice(0, 40),
      status: ['lead', 'active', 'inactive'].includes(String(row.status || '').toLowerCase()) ? String(row.status).toLowerCase() : 'active',
    })).filter((row) => row.name);
    if (!docs.length) throw invalid('Chaque client doit avoir un nom.');
    await Customer.insertMany(docs, { ordered: false });
    return { imported: docs.length, skipped: rows.length - docs.length };
  }

  const operations = rows.map((row) => {
    const product = normalizeProductRow(row, { companyId, actorId });
    return {
      updateOne: {
        filter: { companyId, sku: product.sku },
        update: { $set: product },
        upsert: true,
      },
    };
  });
  await Product.bulkWrite(operations, { ordered: false });
  return { imported: operations.length, skipped: 0 };
}

module.exports = {
  ENTITIES,
  FORMATS,
  MAX_IMPORT_ROWS,
  exportCompanyData,
  importCompanyData,
  parseCsv,
  parseImportContent,
  rowsFromCsv,
  serializeRows,
  toCsv,
  toPdf,
  toXls,
};
