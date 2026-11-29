import { join } from 'node:path';
import { buffer } from 'node:stream/consumers';
import * as PDFDocument from 'pdfkit';

export interface CertificatePdfData {
  certificateCode: string;
  learnerNameSnapshot: string;
  courseTitleSnapshot: string;
  issuerSnapshot: { name: string; tutorName?: string };
  completedAt: Date;
  issuedAt: Date;
}

const FONT_PATH = join(__dirname, 'assets', 'SourceSans3-Regular.ttf');
const NAVY = '#173b63';
const GOLD = '#9a6a18';
const INK = '#172033';
const MUTED = '#525e70';
const DISCLAIMER =
  'This certificate confirms course completion on CodeNest; it is not a professional skill certification.';
const DATE_FORMAT = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'UTC',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export async function renderCertificatePdf(
  certificate: CertificatePdfData,
): Promise<Buffer> {
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 0,
    info: { Title: 'Certificate of Completion', Author: 'CodeNest' },
  });
  const { width, height } = doc.page;
  const center = width / 2;

  doc.rect(0, 0, width, height).fill('#fffdf9');
  doc
    .rect(24, 24, width - 48, height - 48)
    .lineWidth(1.25)
    .stroke(NAVY);
  doc
    .rect(30, 30, width - 60, height - 60)
    .lineWidth(0.5)
    .stroke('#c2aa7b');

  doc.font('Times-Bold').fontSize(22);
  const brandWidth = doc.widthOfString('CodeNest');
  const markX = center - (brandWidth + 37) / 2;
  doc.roundedRect(markX, 65, 27, 27, 2).fill(NAVY);
  doc.save().translate(markX, 65).lineWidth(1.2).strokeColor('#ffffff');
  doc.rect(7, 8, 3, 11).stroke();
  doc.rect(12, 7, 3, 12).stroke();
  doc
    .moveTo(17, 8)
    .lineTo(20, 7)
    .lineTo(23, 18)
    .lineTo(20, 19)
    .closePath()
    .stroke();
  doc.restore();
  doc.fillColor(NAVY).text('CodeNest', markX + 37, 68, { lineBreak: false });

  doc.fontSize(47).fillColor(NAVY);
  doc.text('Certificate of Completion', 0, 124, { width, align: 'center' });
  doc
    .moveTo(center - 45, 187)
    .lineTo(center + 45, 187)
    .lineWidth(1)
    .stroke(GOLD);

  doc.font(FONT_PATH).fontSize(15).fillColor(MUTED);
  doc.text('Presented to', 0, 210, { width, align: 'center' });
  drawFittedText(doc, certificate.learnerNameSnapshot, 231, 65, 40, NAVY);

  doc.fontSize(15).fillColor(MUTED);
  doc.text('For completing the following course on CodeNest', 0, 304, {
    width,
    align: 'center',
  });
  drawFittedText(doc, certificate.courseTitleSnapshot, 330, 58, 28, INK);

  const { name, tutorName } = certificate.issuerSnapshot;
  const issuer = tutorName
    ? `Issued by ${name} · Course tutor ${tutorName}`
    : `Issued by ${name}`;
  drawFittedText(doc, issuer, 408, 27, 15, MUTED);

  const footerMargin = 86;
  const columnWidth = (width - 2 * footerMargin) / 3;
  doc
    .moveTo(footerMargin, 459)
    .lineTo(width - footerMargin, 459)
    .lineWidth(0.5)
    .stroke('#c2aa7b');
  const details = [
    ['COMPLETED ON', DATE_FORMAT.format(certificate.completedAt)],
    ['ISSUED ON', DATE_FORMAT.format(certificate.issuedAt)],
    ['CERTIFICATE CODE', certificate.certificateCode],
  ];
  details.forEach(([label, value], index) => {
    const x = footerMargin + columnWidth * index;
    const options = { width: columnWidth, align: 'center' } as const;
    doc.fontSize(10).fillColor(GOLD).text(label, x, 477, options);
    doc.fontSize(13);
    const scale = Math.min(1, (columnWidth - 8) / doc.widthOfString(value));
    doc
      .fontSize(13 * scale)
      .fillColor(INK)
      .text(value, x, 494, options);
  });

  doc
    .fontSize(11)
    .fillColor(MUTED)
    .text(DISCLAIMER, 0, 539, { width, align: 'center' });
  doc.end();
  return buffer(doc);
}

function drawFittedText(
  doc: PDFKit.PDFDocument,
  text: string,
  top: number,
  height: number,
  fontSize: number,
  color: string,
): void {
  const displayText = text.normalize('NFC').replace(/\s+/g, ' ').trim();
  const margin = 105;
  const options = {
    width: doc.page.width - 2 * margin,
    align: 'center',
    lineGap: 1,
  } as const;
  doc.fontSize(fontSize);
  let measuredHeight = doc.heightOfString(displayText, options);
  while (measuredHeight > height && fontSize > 10) {
    fontSize -= 1;
    doc.fontSize(fontSize);
    measuredHeight = doc.heightOfString(displayText, options);
  }
  doc
    .fillColor(color)
    .text(displayText, margin, top + (height - measuredHeight) / 2, options);
}
