'use strict';

const PAGE_WIDTH = 595;
const PAGE_HEIGHT = 842;
const MARGIN = 50;
const LINE_HEIGHT = 14;
const MAX_LINES = 48;

function toAscii(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function chunkLines(lines, size = MAX_LINES) {
  if (!lines.length) return [[]];
  const pages = [];
  for (let index = 0; index < lines.length; index += size) pages.push(lines.slice(index, index + size));
  return pages;
}

function contentForPage(lines, { title = '', page = 0, total = 1 } = {}) {
  const commands = ['BT', '/F1 10 Tf', `${MARGIN} ${PAGE_HEIGHT - MARGIN} Td`, `${LINE_HEIGHT} TL`];
  if (page === 0 && title) {
    commands.push('/F1 16 Tf', `(${toAscii(title)}) Tj`, 'T*', '/F1 10 Tf');
  }
  for (const line of lines) commands.push(`(${toAscii(line)}) Tj`, 'T*');
  commands.push('/F1 8 Tf', `(Page ${page + 1}/${total} - GoOn Enterprise) Tj`, 'ET');
  return commands.join('\n');
}

function buildSimplePdf({ title = 'GoOn Enterprise', lines = [], generatedAt = new Date() } = {}) {
  const header = [
    `Genere le ${new Date(generatedAt).toISOString().replace('T', ' ').slice(0, 19)} UTC`,
    'Rapport calcule a partir des donnees GoOn. Les indicateurs indisponibles sont marques comme tels.',
    '',
  ];
  const allLines = [...header, ...lines.map((line) => String(line))];
  const pages = chunkLines(allLines);
  const objects = [];
  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  const kidIds = pages.map((_, index) => `${4 + index * 2} 0 R`);
  objects.push(`<< /Type /Pages /Kids [${kidIds.join(' ')}] /Count ${pages.length} >>`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');

  pages.forEach((pageLines, index) => {
    const content = contentForPage(pageLines, { title, page: index, total: pages.length });
    const pageId = 4 + index * 2;
    const contentId = pageId + 1;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
  });

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let index = 1; index <= objects.length; index += 1) {
    pdf += `${String(offsets[index]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf, 'latin1');
}

module.exports = { MAX_LINES, buildSimplePdf, chunkLines, contentForPage, toAscii };
