import Link from 'next/link'
import { hypothesisRoot } from '@/src/core/paths'
import { readTrails } from '@/src/core/reference-trails'
import { readReviews } from '@/src/core/reference-reviews'
import { ReviewActions } from './reference-review'
import styles from './reference-trails.module.css'

export async function PaperReview({ id, back, sourceSha256 }: { id: string; back: string; sourceSha256: string }) {
  const question = new URL(back, 'http://localhost').searchParams.get('q') ?? ''
  const root = hypothesisRoot()
  const data = await readTrails(root, new Set([id])).catch(() => null)
  const work = data && [...data.works.values()].find((w) => w.sourceIds[0] === id)
  if (!data || !work || data.hashes.get(id) !== sourceSha256)
    return <p className="meta">Review unavailable for this version.</p>
  const review = (await readReviews(root, question, [work]).catch(() => null))?.get(work.id)
  const next = new URLSearchParams({ view: 'references', paper: id })
  if (question) next.set('q', question)
  return (
    <section className={styles.readerReview} id="paper-review" aria-label="Review this paper">
      Reviewing for <b>{question ? '“' + question + '”' : 'the whole library'}</b>
      {review ? (
        <ReviewActions
          question={question}
          title={work.title}
          workId={work.id}
          sourceSha256={sourceSha256}
          review={review}
        />
      ) : (
        <p role="alert">Review history unavailable.</p>
      )}
      {!!data.trails.length && (
        <Link href={'/graph?' + next}>Follow this paper’s references ({data.trails.length}) →</Link>
      )}
    </section>
  )
}
