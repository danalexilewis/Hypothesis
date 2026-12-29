export function minimalPdf(lines: string[], title?: string): Buffer {
  const commands = lines
    .map((line, index) => {
      const y = 720 - index * 28
      return `BT /F1 12 Tf 72 ${y} Td (${escapePdf(line)}) Tj ET`
    })
    .join('\n')
  const stream = Buffer.from(commands)
  const objects = [
    Buffer.from('<< /Type /Catalog /Pages 2 0 R >>'),
    Buffer.from('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    Buffer.from(
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    ),
    Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`), stream, Buffer.from('\nendstream')]),
    Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'),
  ]
  if (title) objects.push(Buffer.from(`<< /Title (${escapePdf(title)}) >>`))
  const out: Buffer[] = [Buffer.from('%PDF-1.4\n')]
  const offsets: number[] = [0]
  objects.forEach((object, index) => {
    offsets.push(Buffer.concat(out).length)
    out.push(Buffer.from(`${index + 1} 0 obj\n`), object, Buffer.from('\nendobj\n'))
  })
  const body = Buffer.concat(out)
  const xref = body.length
  const rows = [`xref\n0 ${objects.length + 1}\n`, '0000000000 65535 f \n']
  for (const offset of offsets.slice(1)) rows.push(`${String(offset).padStart(10, '0')} 00000 n \n`)
  rows.push(`trailer << /Size ${objects.length + 1} /Root 1 0 R${title ? ` /Info ${objects.length} 0 R` : ''} >>\nstartxref\n${xref}\n%%EOF\n`)
  return Buffer.concat([body, Buffer.from(rows.join(''))])
}

function escapePdf(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}
