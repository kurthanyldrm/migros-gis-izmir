/* sunum-metni.md -> Word. Markdown'daki her sey korunur:
   baslik duzeyleri, tablo, kalin/italik, sahne yonergeleri. */
const fs = require('fs');
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType,
  Table, TableRow, TableCell, WidthType, ShadingType, BorderStyle, PageBreak
} = require('docx');

const SRC = 'C:/Users/kurti/migros-gis/sunum/sunum-metni.md';
const OUT = 'C:/Users/kurti/migros-gis/sunum/Migros_GIS_Sunum_Metni.docx';
const BRAND = 'F36B21', INK = '232B30', MUTED = '66737B', LINE = 'E4E4E4';

/* **kalin** ve *italik* -> TextRun dizisi */
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|“[^”]+”|"[^"]+")/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), ...base }));
    const t = m[0];
    if (t.startsWith('**')) out.push(new TextRun({ text: t.slice(2, -2), bold: true, ...base }));
    else if (t.startsWith('*')) out.push(new TextRun({ text: t.slice(1, -1), italics: true, ...base }));
    else out.push(new TextRun({ text: t, ...base }));
    last = re.lastIndex;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), ...base }));
  return out.length ? out : [new TextRun({ text: '', ...base })];
}

const cell = (text, head) => new TableCell({
  width: { size: head ? 1700 : 1700, type: WidthType.DXA },
  shading: head ? { type: ShadingType.CLEAR, fill: 'F7F7F7' } : undefined,
  margins: { top: 90, bottom: 90, left: 120, right: 120 },
  children: [new Paragraph({ children: runs(text, { size: 20, font: 'Calibri',
    color: head ? INK : INK, bold: head || undefined }) })]
});

const src = fs.readFileSync(SRC, 'utf8').split(/\r?\n/);
const kids = [];
let i = 0, tableBuf = null;

function flushTable() {
  if (!tableBuf || tableBuf.length < 2) { tableBuf = null; return; }
  const rows = tableBuf.filter(r => !/^\|[\s|:-]+\|$/.test(r));
  const cells = rows.map(r => r.replace(/^\||\|$/g, '').split('|').map(s => s.trim()));
  const widths = [1500, 1500, 1200, 5000];
  kids.push(new Table({
    columnWidths: widths,
    rows: cells.map((row, ri) => new TableRow({
      children: row.map((c, ci) => new TableCell({
        width: { size: widths[ci], type: WidthType.DXA },
        shading: ri === 0 ? { type: ShadingType.CLEAR, fill: 'F7F7F7' } : undefined,
        margins: { top: 90, bottom: 90, left: 120, right: 120 },
        children: [new Paragraph({ children: runs(c, { size: 20, bold: ri === 0 || undefined }) })]
      }))
    }))
  }));
  kids.push(new Paragraph({ text: '', spacing: { after: 160 } }));
  tableBuf = null;
}

while (i < src.length) {
  const line = src[i];

  if (/^\s*\|/.test(line)) { (tableBuf ||= []).push(line.trim()); i++; continue; }
  if (tableBuf) flushTable();

  if (/^---\s*$/.test(line)) {
    kids.push(new Paragraph({ children: [new PageBreak()] })); i++; continue;
  }
  if (/^# /.test(line)) {
    kids.push(new Paragraph({ heading: HeadingLevel.TITLE,
      children: runs(line.slice(2)) })); i++; continue;
  }
  if (/^## /.test(line)) {
    kids.push(new Paragraph({ heading: HeadingLevel.HEADING_1,
      children: runs(line.slice(3)) })); i++; continue;
  }
  if (/^### /.test(line)) {
    kids.push(new Paragraph({ heading: HeadingLevel.HEADING_2,
      children: runs(line.slice(4)) })); i++; continue;
  }
  if (!line.trim()) { i++; continue; }

  /* Bastan sona kalin bir satir kendi basina durur (soru basliklari,
     alt basliklar). Yoksa cevabiyla tek paragrafta birlesiyordu. */
  if (/^\*\*[^*]+\*\*$/.test(line.trim())) {
    kids.push(new Paragraph({
      spacing: { before: 200, after: 60 },
      children: [new TextRun({ text: line.trim().slice(2, -2), bold: true, size: 22 })]
    }));
    i++; continue;
  }

  // yumusak satir sonlarini birlestir
  const buf = [];
  while (i < src.length && src[i].trim() && !/^(#|\||---)/.test(src[i])
         && !/^\*\*[^*]+\*\*$/.test(src[i].trim())) {
    buf.push(src[i].trim()); i++;
  }
  const text = buf.join(' ');
  const direction = /^\*[^*].*\*$/.test(text);      // tam satir italik = sahne yonergesi
  kids.push(new Paragraph({
    spacing: { after: 140, line: 276 },
    indent: direction ? { left: 340 } : undefined,
    border: direction ? { left: { style: BorderStyle.SINGLE, size: 12, color: BRAND, space: 10 } } : undefined,
    children: direction
      ? [new TextRun({ text: text.slice(1, -1), italics: true, color: MUTED, size: 21 })]
      : runs(text, { size: 22 })
  }));
}
flushTable();

const doc = new Document({
  creator: 'Bora Kalfaoğlu · Kurthan Yıldırım · Kadir Berk Yörük',
  title: 'Migros GIS — Sunum metni',
  styles: {
    default: {
      document:  { run: { font: 'Calibri', size: 22, color: INK },
                   paragraph: { spacing: { after: 140, line: 276 } } },
      title:     { run: { font: 'Cambria', size: 40, bold: true, color: INK },
                   paragraph: { spacing: { before: 0, after: 80 }, keepNext: true } },
      heading1:  { run: { font: 'Cambria', size: 30, bold: true, color: BRAND },
                   paragraph: { spacing: { before: 320, after: 140 }, keepNext: true,
                     border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: LINE, space: 6 } } } },
      heading2:  { run: { font: 'Cambria', size: 24, bold: true, color: INK },
                   paragraph: { spacing: { before: 240, after: 100 }, keepNext: true } }
    }
  },
  sections: [{
    properties: { page: {
      size: { width: 11906, height: 16838 },               // A4
      margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 }
    } },
    children: kids
  }]
});

Packer.toBuffer(doc).then(b => { fs.writeFileSync(OUT, b); console.log('yazildi:', OUT, b.length, 'bayt'); });
