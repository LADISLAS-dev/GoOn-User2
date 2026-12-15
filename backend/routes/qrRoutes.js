'use strict';

const path = require('path');
const express = require('express');
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const Product = require('../models/Product');
const Company = require('../models/company');
const { canDisplayPublicRetailCatalog, canDisplayPublicRestaurantMenu } = require('../services/productService');

const router = express.Router();
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;
const GOON_LOGO_PATH = path.join(__dirname, '..', 'assets', 'goon-logo.png');

const LANDING_COPY = {
  fr: {
    lang: 'fr',
    shopSubtitle: 'Boutique sur GoOn',
    open: 'Ouvrir dans GoOn',
    note: 'Installe GoOn puis rouvre ce lien si l’application ne s’ouvre pas.',
  },
  en: {
    lang: 'en',
    shopSubtitle: 'Shop on GoOn',
    open: 'Open in GoOn',
    note: 'Install GoOn and reopen this link if the app does not open.',
  },
};

function resolveLandingLanguage(req) {
  const header = String(req.get('accept-language') || '').toLowerCase();
  const first = header.split(',')[0]?.trim() || '';
  return first.startsWith('fr') ? 'fr' : 'en';
}

function resolveCompanyLogoUrl(req, logo) {
  const raw = String(logo || '').trim();
  if (!raw || raw.startsWith('data:')) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const baseUrl = resolvePublicBaseUrl(req);
  if (!baseUrl) return '';
  return `${baseUrl}${raw.startsWith('/') ? raw : `/${raw}`}`;
}

function resolvePublicBaseUrl(req) {
  const configured = String(process.env.PUBLIC_QR_BASE_URL || process.env.PUBLIC_API_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(configured)) return configured;
  const host = String(req.get('x-forwarded-host') || req.get('host') || '').trim().split(',')[0].trim();
  if (!host) return '';
  const protocol = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  return `${protocol}://${host}`;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[character]));
}

function buildProductDeepLink(companyId, productId) {
  return `goon://product/${encodeURIComponent(String(productId))}?businessId=${encodeURIComponent(String(companyId))}`;
}

function buildCompanyDeepLink(companyId) {
  return `goon://business/${encodeURIComponent(String(companyId))}`;
}

function buildProductLandingPath(productId) {
  return `/qr/p/${encodeURIComponent(String(productId))}`;
}

function buildCompanyLandingPath(companyId) {
  return `/qr/b/${encodeURIComponent(String(companyId))}`;
}

function formatPrice(priceMinor, currency) {
  const code = String(currency || 'USD').toUpperCase();
  const zeroDecimal = new Set(['XOF', 'XAF', 'JPY', 'KRW', 'CLP', 'VND', 'GNF', 'RWF', 'UGX']);
  const amount = Number(priceMinor || 0) / (zeroDecimal.has(code) ? 1 : 100);
  try {
    return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(amount)} ${code}`;
  } catch (_) {
    return `${amount} ${code}`;
  }
}

function renderLandingPage({ title, subtitle, appUrl, logoUrl = '', fallbackLogoUrl = '/qr/assets/goon-logo.png', language = 'en' }) {
  const l10n = LANDING_COPY[language] || LANDING_COPY.en;
  const safeTitle = escapeHtml(title);
  const safeSubtitle = escapeHtml(subtitle || '');
  const safeAppUrl = escapeHtml(appUrl);
  const safeLogo = escapeHtml(logoUrl || fallbackLogoUrl);
  const safeFallbackLogo = escapeHtml(fallbackLogoUrl);
  return `<!doctype html>
<html lang="${l10n.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${safeTitle} · GoOn</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 24px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; background: #F6F3FB; color: #211A2E; }
  .card { width: 100%; max-width: 420px; padding: 28px 24px; border-radius: 24px; background: #FFFFFF; text-align: center; box-shadow: 0 18px 50px rgba(45, 24, 76, 0.12); }
  .logo { display: block; width: 76px; height: 76px; margin: 0 auto 16px; border-radius: 20px; object-fit: cover; background: #F1E8FD; }
  h1 { margin: 0; font-size: 22px; line-height: 1.25; }
  p { margin: 8px 0 0; color: #6E667C; font-size: 14px; line-height: 1.5; }
  a.button { display: inline-flex; align-items: center; justify-content: center; width: 100%; min-height: 50px; margin-top: 22px; padding: 0 18px; border-radius: 16px; background: #8B2FC9; color: #FFFFFF; font-size: 15px; font-weight: 800; text-decoration: none; }
  .note { margin-top: 14px; color: #8A8297; font-size: 12px; line-height: 1.5; }
</style>
</head>
<body>
<main class="card">
  <img class="logo" src="${safeLogo}" alt="${safeTitle}" onerror="this.onerror=null;this.src='${safeFallbackLogo}';" />
  <h1>${safeTitle}</h1>
  ${safeSubtitle ? `<p>${safeSubtitle}</p>` : ''}
  <a class="button" href="${safeAppUrl}">${l10n.open}</a>
  <p class="note">${l10n.note}</p>
</main>
</body>
</html>`;
}

function sendLandingPage(res, html) {
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'unsafe-inline'; img-src 'self' data: https:; script-src 'unsafe-inline'");
  res.type('html').send(html);
}

async function loadPublicProduct(productId) {
  if (!OBJECT_ID_PATTERN.test(String(productId || ''))) return null;
  const product = await Product.findOne({
    _id: productId,
    status: 'active',
    isAvailable: { $ne: false },
  }).select('_id companyId name description imageUrl priceMinor currency stockOnHand').lean();
  if (!product) return null;
  const company = await Company.findById(product.companyId)
    .select('name logo categoryId categoryIds businessTypeId setupStatus profileValidatedAt')
    .lean();
  const isRetail = canDisplayPublicRetailCatalog(company);
  const isRestaurant = canDisplayPublicRestaurantMenu(company);
  if (!isRetail && !isRestaurant) return null;
  if (isRetail && Number(product.stockOnHand || 0) <= 0) return null;
  return { product, company };
}

async function loadPublicCompany(companyId) {
  if (!OBJECT_ID_PATTERN.test(String(companyId || ''))) return null;
  const company = await Company.findById(companyId)
    .select('name logo setupStatus profileValidatedAt')
    .lean();
  if (!company) return null;
  const isPublic = company.setupStatus === 'ready' || Boolean(company.profileValidatedAt);
  return isPublic ? company : null;
}

router.get('/assets/goon-logo.png', (req, res) => {
  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(GOON_LOGO_PATH);
});

router.get('/products/:productId/qr', async (req, res) => {
  try {
    const item = await loadPublicProduct(req.params.productId);
    if (!item) return res.status(404).json({ error: 'Produit introuvable ou indisponible.' });
    const baseUrl = resolvePublicBaseUrl(req);
    if (!baseUrl) return res.status(500).json({ error: 'Adresse publique indisponible.' });
    const targetUrl = `${baseUrl}${buildProductLandingPath(item.product._id)}`;
    const png = await QRCode.toBuffer(targetUrl, {
      type: 'png',
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(png);
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de générer le QR code du produit.' });
  }
});

router.get('/companies/:companyId/qr', async (req, res) => {
  try {
    const company = await loadPublicCompany(req.params.companyId);
    if (!company) return res.status(404).json({ error: 'Boutique introuvable ou non publiée.' });
    const baseUrl = resolvePublicBaseUrl(req);
    if (!baseUrl) return res.status(500).json({ error: 'Adresse publique indisponible.' });
    const targetUrl = `${baseUrl}${buildCompanyLandingPath(company._id)}`;
    const png = await QRCode.toBuffer(targetUrl, {
      type: 'png',
      width: 640,
      margin: 2,
      errorCorrectionLevel: 'M',
    });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(png);
  } catch (error) {
    return res.status(500).json({ error: 'Impossible de générer le QR code de la boutique.' });
  }
});

router.get('/p/:productId', async (req, res) => {
  try {
    const item = await loadPublicProduct(req.params.productId);
    if (!item) {
      return res.status(404).type('text').send('Produit introuvable ou indisponible.');
    }
    const appUrl = buildProductDeepLink(item.product.companyId, item.product._id);
    const subtitle = [item.company?.name, formatPrice(item.product.priceMinor, item.product.currency)].filter(Boolean).join(' · ');
    return sendLandingPage(res, renderLandingPage({
      title: item.product.name,
      subtitle,
      appUrl,
      logoUrl: resolveCompanyLogoUrl(req, item.company?.logo),
      language: resolveLandingLanguage(req),
    }));
  } catch (error) {
    return res.status(500).type('text').send('Impossible d’ouvrir ce produit.');
  }
});

router.get('/b/:companyId', async (req, res) => {
  try {
    const company = await loadPublicCompany(req.params.companyId);
    if (!company) {
      return res.status(404).type('text').send('Boutique introuvable ou non publiée.');
    }
    const appUrl = buildCompanyDeepLink(company._id);
    const language = resolveLandingLanguage(req);
    return sendLandingPage(res, renderLandingPage({
      title: company.name,
      subtitle: (LANDING_COPY[language] || LANDING_COPY.en).shopSubtitle,
      appUrl,
      logoUrl: resolveCompanyLogoUrl(req, company.logo),
      language,
    }));
  } catch (error) {
    return res.status(500).type('text').send('Impossible d’ouvrir cette boutique.');
  }
});

module.exports = router;
module.exports.escapeHtml = escapeHtml;
module.exports.buildProductDeepLink = buildProductDeepLink;
module.exports.buildCompanyDeepLink = buildCompanyDeepLink;
module.exports.buildProductLandingPath = buildProductLandingPath;
module.exports.buildCompanyLandingPath = buildCompanyLandingPath;
module.exports.renderLandingPage = renderLandingPage;
module.exports.resolvePublicBaseUrl = resolvePublicBaseUrl;
module.exports.resolveLandingLanguage = resolveLandingLanguage;
module.exports.resolveCompanyLogoUrl = resolveCompanyLogoUrl;
