const text = (value: unknown) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

const exportPayload = (document: any) => ({
  school: document.school
    ? {
        id: document.school.id,
        code: document.school.code,
        name: document.school.name,
        educationLevel: document.school.educationLevel,
        principalName: document.school.principalName ?? null,
      }
    : { id: document.schoolId },
  academicYear: document.academicYear ?? null,
  semester: document.semester ?? null,
  teacher: document.teacher ?? null,
  subject: document.subject ?? null,
  classroom: document.classroom ?? null,
  document: {
    id: document.id,
    documentType: document.documentType,
    code: document.code,
    title: document.title,
    phase: document.phase,
    educationLevel: document.educationLevel,
    status: document.status,
    revision: document.revision,
    content: document.content,
    createdAt: document.createdAt,
    updatedAt: document.updatedAt,
  },
  signatureArea: {
    status: document.status === 'APPROVED' ? 'APPROVED' : 'PENDING',
    principal: document.school?.principalName ?? null,
    approvedAt: document.approvedAt ?? null,
  },
});

const linesFor = (document: any) => {
  const payload = exportPayload(document);
  return [
    `Sekolah: ${payload.school.name ?? payload.school.id}`,
    `Tahun Ajaran: ${payload.academicYear?.name ?? '-'}`,
    `Semester: ${payload.semester?.type ?? '-'}`,
    `Guru: ${payload.teacher?.name ?? '-'}`,
    `Mata Pelajaran: ${payload.subject?.name ?? '-'}`,
    `Kelas/Fase: ${payload.classroom?.name ?? payload.document.phase}`,
    `Jenis Dokumen: ${payload.document.documentType}`,
    `Kode: ${payload.document.code}`,
    `Judul: ${payload.document.title}`,
    `Status: ${payload.document.status}`,
    `Tanggal Pembuatan: ${new Date(payload.document.createdAt).toISOString()}`,
    '',
    'Content:',
    JSON.stringify(payload.document.content ?? {}, null, 2),
    '',
    'Area Tanda Tangan:',
    `Kepala Sekolah: ${payload.signatureArea.principal ?? '-'}`,
    `Approved At: ${payload.signatureArea.approvedAt ?? '-'}`,
  ];
};

const pdfEscape = (value: string) => value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

const renderPdf = (document: any) => {
  const lines = linesFor(document).slice(0, 60);
  const stream = [
    'BT',
    '/F1 11 Tf',
    '50 790 Td',
    ...lines.flatMap((line, index) =>
      index === 0 ? [`(${pdfEscape(line)}) Tj`] : ['0 -16 Td', `(${pdfEscape(line)}) Tj`],
    ),
    'ET',
  ].join('\n');
  const objects = [
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj',
    '4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    `5 0 obj << /Length ${Buffer.byteLength(stream)} >> stream\n${stream}\nendstream endobj`,
  ];
  let offset = '%PDF-1.4\n'.length;
  const body = objects
    .map((object) => {
      const current = offset;
      offset += Buffer.byteLength(`${object}\n`);
      return { object, offset: current };
    })
    .map(({ object }) => `${object}\n`)
    .join('');
  const xrefOffset = offset;
  const xref = [
    'xref',
    `0 ${objects.length + 1}`,
    '0000000000 65535 f ',
    ...objects.map((_, index) =>
      String(
        objects
          .slice(0, index)
          .reduce((sum, object) => sum + Buffer.byteLength(`${object}\n`), '%PDF-1.4\n'.length),
      ).padStart(10, '0') + ' 00000 n ',
    ),
    'trailer',
    `<< /Size ${objects.length + 1} /Root 1 0 R >>`,
    'startxref',
    String(xrefOffset),
    '%%EOF',
  ].join('\n');
  return Buffer.from(`%PDF-1.4\n${body}${xref}\n`);
};

const crcTable = Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

const crc32 = (buffer: Buffer) => {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

const writeUInt16 = (value: number) => {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value, 0);
  return buffer;
};

const writeUInt32 = (value: number) => {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value, 0);
  return buffer;
};

const createZip = (entries: Array<{ name: string; content: string }>) => {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const content = Buffer.from(entry.content);
    const crc = crc32(content);
    const local = Buffer.concat([
      writeUInt32(0x04034b50),
      writeUInt16(20),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt32(crc),
      writeUInt32(content.length),
      writeUInt32(content.length),
      writeUInt16(name.length),
      writeUInt16(0),
      name,
      content,
    ]);
    const centralEntry = Buffer.concat([
      writeUInt32(0x02014b50),
      writeUInt16(20),
      writeUInt16(20),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt32(crc),
      writeUInt32(content.length),
      writeUInt32(content.length),
      writeUInt16(name.length),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt16(0),
      writeUInt32(0),
      writeUInt32(offset),
      name,
    ]);
    locals.push(local);
    central.push(centralEntry);
    offset += local.length;
  }
  const centralBuffer = Buffer.concat(central);
  return Buffer.concat([
    ...locals,
    centralBuffer,
    writeUInt32(0x06054b50),
    writeUInt16(0),
    writeUInt16(0),
    writeUInt16(entries.length),
    writeUInt16(entries.length),
    writeUInt32(centralBuffer.length),
    writeUInt32(offset),
    writeUInt16(0),
  ]);
};

const renderDocx = (document: any) => {
  const body = linesFor(document)
    .map((line) => `<w:p><w:r><w:t>${text(line)}</w:t></w:r></w:p>`)
    .join('');
  return createZip([
    {
      name: '[Content_Types].xml',
      content:
        '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    },
    {
      name: '_rels/.rels',
      content:
        '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    },
    {
      name: 'word/document.xml',
      content: `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`,
    },
  ]);
};

export const renderDocumentExport = (document: any, format: 'DOCX' | 'PDF' | 'JSON') => {
  if (format === 'JSON') {
    return {
      mimeType: 'application/json',
      extension: 'json',
      content: Buffer.from(JSON.stringify(exportPayload(document), null, 2)),
    };
  }
  if (format === 'PDF') {
    return { mimeType: 'application/pdf', extension: 'pdf', content: renderPdf(document) };
  }
  return {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    extension: 'docx',
    content: renderDocx(document),
  };
};
