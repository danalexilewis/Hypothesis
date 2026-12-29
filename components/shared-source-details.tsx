type SourceClaims = { sourceSha256?: unknown; sourceFormat?: unknown; citation?: unknown }

/** Render sender-provided values as plain text, without treating them as verified links. */
export function SharedSourceDetails({ sourceSha256, sourceFormat, citation }: SourceClaims) {
  const fields = citation && typeof citation === 'object' && !Array.isArray(citation) ? citation as Record<string, unknown> : {}
  const claims = [
    ['Source format', sourceFormat],
    ['Source SHA-256', sourceSha256],
    ['Citation URL', fields.url],
    ['Citation source', fields.source],
    ['Publication date', fields.publishedAt],
  ].filter((entry): entry is [string, string] => typeof entry[1] === 'string')
  if (!claims.length) return null
  return <div aria-label="Unverified source claims" style={{ overflowWrap: 'anywhere' }}>
    <p><strong>Source claims supplied by sender (unverified)</strong></p>
    <dl>{claims.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
  </div>
}
