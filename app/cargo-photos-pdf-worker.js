// One same-origin job. PDFKit embeds each prepared JPEG without resampling.
// No file, code, customer or signed URL is sent to a document service.
'use strict';
importScripts('/vendor/pdfkit-0.21.0.min.js');
self.onmessage = async ({ data: { rows, from, total } }) => {
  try {
    const pdf = new self.PDFDocument({ autoFirstPage: false, margin: 0, compress: true,
      info: { Title: 'Parcel photos', Author: 'Globall Cloud' } });
    const chunks = [];
    pdf.on('data', value => chunks.push(value));
    pdf.on('end', () => self.postMessage({ file: new Blob(chunks, { type: 'application/pdf' }) }));
    pdf.on('error', () => self.postMessage({ error: true }));
    for (let i = 0; i < rows.length; ++i) {
      const { file, tracking } = rows[i];
      const image = pdf.openImage(await file.arrayBuffer());
      const landscape = image.width > image.height;
      pdf.addPage({ size: 'A4', layout: landscape ? 'landscape' : 'portrait' });
      const { width, height } = pdf.page;
      const text = tracking || 'GLOBALL CLOUD';
      pdf.font('Helvetica-Bold').fontSize(14).fillColor('#08253a');
      if (pdf.widthOfString(text) > width - 155) pdf.fontSize(14 * (width - 155) / pdf.widthOfString(text));
      pdf.text(text, 24, 20, { lineBreak: false });
      pdf.font('Helvetica').fontSize(11).text((from + i + 1) + ' / ' + total, width - 102, 21, { lineBreak: false });
      pdf.image(image, 24, 48, { fit: [width - 48, height - 72], align: 'center', valign: 'center' });
    }
    pdf.end();
  } catch { self.postMessage({ error: true }); }
};
