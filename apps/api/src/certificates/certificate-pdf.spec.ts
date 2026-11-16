import { renderCertificatePdf } from './certificate-pdf';

const snapshot = {
  certificateCode: 'CN-23E22EA2378C61764D4C6E0718A9D060',
  learnerNameSnapshot: 'Nguyễn Thị Hồng Ánh',
  courseTitleSnapshot: 'Nhập môn lập trình và cấu trúc dữ liệu',
  issuerSnapshot: { name: 'CodeNest', tutorName: 'Đặng Tuấn Kiệt' },
  completedAt: new Date('2026-11-14T23:27:41.000Z'),
  issuedAt: new Date('2026-11-16T03:42:07.000Z'),
};

describe('renderCertificatePdf', () => {
  it('returns a complete single-page PDF with an embedded font for Vietnamese', async () => {
    const pdf = (await renderCertificatePdf(snapshot)).toString('latin1');

    expect(pdf).toMatch(/^%PDF-/);
    expect(pdf).toMatch(/%%EOF\s*$/);
    expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(pdf).toContain('/FontFile2');
    expect(pdf).toContain('SourceSans3-Regular');
  });

  it('keeps maximum-length names and titles on a single page', async () => {
    const pdf = await renderCertificatePdf({
      ...snapshot,
      certificateCode: `CN-${'D'.repeat(32)}`,
      learnerNameSnapshot: 'Ữ'.repeat(80),
      courseTitleSnapshot: 'Ư'.repeat(160),
      issuerSnapshot: { name: 'CodeNest', tutorName: 'Á'.repeat(80) },
    });

    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)).toHaveLength(1);
  });
});
