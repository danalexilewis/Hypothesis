'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { createContext, useContext, useEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import { UniversityLibraryLink } from './university-library'
import { SavedSources } from './saved-sources'
import type { ResearchItem } from '@/src/core/research'
import { exactReference } from '@/src/core/reference-identity'
import { ImportForms } from './import-forms'
import { RemotePaper } from './remote-paper'
import styles from './research-search.module.css'

const base = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
const Added = createContext<(id: string | null) => void>(() => {})

// The missing row can disappear on refresh. Keep the receipt with the list.
export function ReferenceAdded({ children, indexed, from }: { children: ReactNode; indexed?: boolean; from: string }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [href, setHref] = useState('')
  const receipt = useRef<HTMLParagraphElement>(null)
  useEffect(() => {
    if (href && !pending) receipt.current?.focus()
  }, [href, pending])
  function added(id: string | null) {
    if (id)
      setHref(
        '/references/' + id.split('/').map(encodeURIComponent).join('/') + '?reviewFrom=' + encodeURIComponent(from),
      )
    startTransition(() => router.refresh())
  }
  return (
    <Added.Provider value={added}>
      {href && (
        <p role="status" ref={receipt} tabIndex={-1} className="banner">
          Paper saved. {pending ? 'Refreshing results…' : indexed ? 'Indexed by QMD.' : 'Indexing needs attention.'}{' '}
          Review status unchanged. <Link href={href}>Open paper</Link>
        </p>
      )}
      {children}
    </Added.Provider>
  )
}

type Target = { workId: string; doi?: string; pmid?: string; title: string; savedAt?: string | null }

function RetryAccess({ workId, savedAt }: Pick<Target, 'workId' | 'savedAt'>) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [failed, setFailed] = useState(false)
  if (savedAt === null) return null
  function change() {
    setFailed(false)
    start(async () => {
      try {
        const response = await fetch(base + '/api/reference-access', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: savedAt ? 'remove' : 'save', workId }),
        })
        if (!response.ok || !(await response.json()).ok) throw Error()
        router.refresh()
      } catch {
        setFailed(true)
      }
    })
  }
  return (
    <div className={styles.retry}>
      <button type="button" className="action" onClick={change} disabled={pending}>
        {pending ? 'Updating retry list…' : savedAt ? 'Remove from retry list' : 'Retry later'}
      </button>
      {failed ? (
        <p role="alert">Could not update the retry list. Reload and try again.</p>
      ) : (
        <p className="meta" role="status">
          {savedAt
            ? 'Saved for retry on ' + savedAt.slice(0, 10) + '. Review status unchanged.'
            : 'Keep this citation on your retry list. Searches run only when you start them.'}
        </p>
      )}
    </div>
  )
}
export function FindReference(target: Target) {
  const [open, setOpen] = useState(false)
  if (!target.doi && !target.pmid) return null
  return (
    <div className={open ? styles.expandedLookup : undefined}>
      <button type="button" className="action" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? 'Close article search' : 'Find article'}
      </button>
      {open && <Lookup {...target} />}
    </div>
  )
}

function Lookup({ doi, pmid, title, workId, savedAt }: Target) {
  const added = useContext(Added)
  const [hasSaved, setHasSaved] = useState(false)
  const [other, setOther] = useState(false)
  const [busy, setBusy] = useState(false)
  const [local, setLocal] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [article, setArticle] = useState<ResearchItem>()
  const identifier = doi ? 'DOI ' + doi : 'PMID ' + pmid
  const [core, setCore] = useState<{ message?: string; record?: string; reader?: string }>()
  const checking = useRef(false)
  async function checkCore() {
    if (!doi || checking.current) return
    checking.current = true
    setCore({ message: 'Checking CORE…' })
    try {
      const response = await fetch(base + '/api/research/core', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doi, pmid }),
      })
      setCore(await response.json())
    } catch {
      setCore({ message: 'CORE is unavailable. Try again later.' })
    } finally {
      checking.current = false
    }
  }
  async function search() {
    if (!hasSaved) void checkCore()
    setBusy(true)
    setErrors([])
    setArticle(undefined)
    try {
      const response = await fetch(base + '/api/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: doi || pmid, providers: ['pubmed', 'europepmc'] }),
      })
      const { items, errors }: { items: ResearchItem[]; errors: string[] } = await response.json()
      const match = response.ok ? exactReference({ doi, pmid }, items) : undefined
      setArticle(match)
      setErrors(
        match || !response.ok || errors.length >= 2 ? errors : [...errors, 'No unique match in PubMed or Europe PMC.'],
      )
    } catch {
      setErrors(['Search unavailable. Try again or choose a local PDF.'])
    } finally {
      setBusy(false)
    }
  }
  return (
    <section className={styles.review} aria-label={'Find article for ' + title}>
      {!local && (
        <>
          <SavedSources onSearch={checkCore} doi={doi} pmid={pmid} onAdded={added} onAvailable={setHasSaved} />
          {hasSaved && (
            <button type="button" className="action" aria-expanded={other} onClick={() => setOther(!other)}>
              {other ? 'Hide PubMed search' : 'Try PubMed and Europe PMC'}
            </button>
          )}
          {(!hasSaved || other) && (
            <>
              <p>
                Send only {identifier} to PubMed{doi && !hasSaved ? ', Europe PMC and CORE' : ' and Europe PMC'}?
              </p>
              <button type="button" onClick={search} disabled={busy}>
                {busy ? 'Searching…' : 'Search by identifier'}
              </button>
              {errors.map((error) => (
                <p role="status" key={error}>
                  {error}
                </p>
              ))}
            </>
          )}
        </>
      )}
      {!local && !article?.knownId && core && (
        <div aria-live="polite" className={styles.copy}>
          {core.message || (
            <>
              <a href={core.record} target="_blank" rel="noreferrer">
                Open CORE record ↗
              </a>
              {core.reader && (
                <a href={core.reader} target="_blank" rel="noreferrer">
                  Read on CORE ↗
                </a>
              )}
              <p className="meta">Check the version. If you download a matching PDF, choose it below.</p>
            </>
          )}
        </div>
      )}
      {!local && !article?.knownId && <UniversityLibraryLink identifier={doi || pmid!} />}
      {article && <h3>{article.title}</h3>}
      {local ? (
        <>
          <p>Confirm this PDF is the cited work before attaching {identifier}.</p>
          <ImportForms
            inbox={false}
            canRepair={false}
            research={{
              key: article?.key,
              workId: article ? undefined : workId,
              title: article?.title ?? '',
              onAdded: added,
            }}
          />
        </>
      ) : article?.knownId ? (
        <Link href={'/references/' + article.knownId}>In your library · Open paper</Link>
      ) : article ? (
        <RemotePaper
          key={article.key}
          researchKey={article.key}
          url={article.url}
          approvedTitle={article.title}
          onAdded={added}
          onLocal={() => setLocal(true)}
        />
      ) : (
        <button type="button" className="action" disabled={busy} onClick={() => setLocal(true)}>
          Choose a local PDF
        </button>
      )}
      {!local && !article?.knownId && <RetryAccess workId={workId} savedAt={savedAt} />}
    </section>
  )
}
