'use client'

import { useEffect, useMemo, useState, type MouseEvent } from 'react'
import { getMarkRange } from '@tiptap/core'
import type { Editor } from '@tiptap/react'
import type { Node } from '@tiptap/pm/model'
import { citationLabel, citationPrefix, emptyCitations, formatCitations, withEvidence } from '@/src/core/citations'
import type { ChosenEvidence, Citations, EvidencePreview } from '@/src/core/citation-types'
import { post } from './local-api'
import { Icon } from './icon'
import { EvidencePanel } from './evidence-panel'
import { CitationList } from './citation-list'
import { useCitationInspector } from './citation-inspector'

type Claim = { from: number; to: number; text: string; scroll: number; doc: Node }

// Managed labels are generated text. Deleting a single character should
// remove the link in one undoable edit, not keep regenerating the label.
export function deleteCitation(editor: Editor, event: KeyboardEvent) {
  if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey || event.shiftKey ||
    !['Backspace', 'Delete'].includes(event.key)) return false
  const { selection, doc, schema } = editor.state
  if (!selection.empty) return false
  const back = event.key === 'Backspace'
  const adjacent = back ? selection.$from.nodeBefore : selection.$from.nodeAfter
  const href = adjacent?.marks.find(mark => mark.type.name === 'link')?.attrs.href
  if (typeof href !== 'string' || !href.startsWith(citationPrefix)) return false
  const range = getMarkRange(doc.resolve(selection.from - (back ? 1 : 0)), schema.marks.link, { href })
  if (!range) return false
  const before = doc.resolve(range.from).nodeBefore?.text
  const after = doc.resolve(range.to).nodeAfter?.text
  if (before?.endsWith(' ') && (!after || /^[\s.,!?;:]/.test(after))) range.from--
  return editor.commands.deleteRange(range)
}

// Change only the text inside managed links. A full setContent would discard
// the user's selection and undo history. Work backwards to keep offsets valid.
function updateLabels(editor: Editor, labels: Map<string, string>) {
  const { doc, tr } = editor.state
  const replacements: { from: number; to: number; label: string; node: Node }[] = []
  doc.descendants((node, from) => {
    if (!node.isText) return
    const href: string | undefined = node.marks.find(mark => mark.type.name === 'link')?.attrs.href
    if (!href?.startsWith(citationPrefix)) return
    const label = labels.get(href.slice(citationPrefix.length))
    if (!label || from < (replacements.at(-1)?.to ?? 0)) return
    const range = getMarkRange(doc.resolve(from), editor.schema.marks.link, { href })
    if (range && doc.textBetween(range.from, range.to) !== label) replacements.push({ ...range, label, node })
  })
  if (!replacements.length) return
  for (const { from, to, label, node } of replacements.reverse())
    tr.replaceWith(from, to, editor.schema.text(label, node.marks))
  editor.view.dispatch(tr.setMeta('addToHistory', false))
}

export function useDraftEvidence(editor: Editor | null, body: string, initial?: Citations, onCited?: (sources: string[]) => void) {
  const [citations, setCitations] = useState(initial ?? emptyCitations)
  const [claim, setClaim] = useState<Claim>()
  const [message, setMessage] = useState('')
  const [attaching, setAttaching] = useState(false)
  const formatted = useMemo(() => formatCitations(body, citations), [body, citations])
  const inspector = useCitationInspector(citations)
  const sourceKeys = formatted.citations.works.map(work => work.sourceSha256).join(' ')
  useEffect(() => { onCited?.(sourceKeys ? sourceKeys.split(' ') : []) }, [onCited, sourceKeys])

  useEffect(() => {
    if (editor && !editor.isDestroyed && formatted.labels.size) updateLabels(editor, formatted.labels)
  }, [editor, formatted])

  useEffect(() => {
    if (!editor || !claim || !CSS.highlights || !editor.state.doc.eq(claim.doc)) return
    const from = editor.view.domAtPos(claim.from)
    const to = editor.view.domAtPos(claim.to)
    const range = document.createRange()
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
    CSS.highlights.set('draft-claim', new Highlight(range))
    return () => { CSS.highlights.delete('draft-claim') }
  }, [editor, claim, body])

  function find() {
    if (!editor) return
    const { from, to } = editor.state.selection
    const doc = editor.state.doc
    const text = doc.textBetween(from, to, '\n')
    if (!text.trim()) {
      setMessage('Select a claim in the draft, then choose Cite.')
      editor.view.focus()
      return
    }
    if (!doc.resolve(to).parent.type.allowsMarkType(editor.schema.marks.link)) {
      setMessage('Select a claim in a paragraph that can contain a link.')
      return
    }
    if (inspector.panel) inspector.close(false)
    setMessage('')
    setClaim({ from, to, text, doc, scroll: window.scrollY })
  }

  function close() {
    if (!claim || !editor) return
    setClaim(undefined)
    requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      if (editor.state.doc.eq(claim.doc)) editor.commands.setTextSelection({ from: claim.from, to: claim.to })
      editor.view.focus()
      window.scrollTo(0, claim.scroll)
    })
  }

  async function attach({ source, passage }: EvidencePreview) {
    if (!editor || !claim || attaching) return
    if (!editor.state.doc.eq(claim.doc)) throw new Error('The draft changed. Return to the draft and select the claim again.')
    setAttaching(true)
    editor.setEditable(false, false)
    try {
      const chosen = await post<ChosenEvidence>('evidence', {
        action: 'cite', referenceId: source.referenceId, sourceSha256: source.work.sourceSha256, passage,
      })
      const next = withEvidence(citations, chosen)
      const work = next.works.find(w => w.sourceSha256 === chosen.work.sourceSha256)!
      const label = citationLabel(work, next.style, 1)
      const end = claim.to - (claim.text.match(/[.!?,;:]*\s*$/)?.[0].length ?? 0)
      if (editor.isDestroyed || !editor.state.doc.eq(claim.doc) || !editor.commands.insertContentAt(Math.max(claim.from, end), [
        { type: 'text', text: ' ' },
        { type: 'text', text: label, marks: [{ type: 'link', attrs: { href: citationPrefix + chosen.target.id } }] },
      ])) {
        throw new Error((passage ? 'The highlight was saved. ' : '') + 'Select the claim again to insert the citation.')
      }
      setCitations(next)
      setMessage(passage ? 'Citation added. The passage is in My highlights.' : 'Citation added for the whole work.')
      close()
    } finally {
      if (!editor.isDestroyed) editor.setEditable(true, false)
      setAttaching(false)
    }
  }

  return {
    inspect: (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('a[href^="#hyp-cite-"]')) setClaim(undefined)
      inspector.inspect(event)
    },
    toolbar: (
      <>
        <button type="button" aria-label="Cite" title="Find evidence for the selected claim" className="cite-trigger"
          onMouseDown={event => event.preventDefault()} onClick={find} disabled={attaching}>
          <Icon name="quote" size={16} /> Cite
        </button>
        <select aria-label="Citation style" value={citations.style} disabled={attaching}
          onChange={event => setCitations({ ...citations, style: event.target.value as Citations['style'] })}>
          <option value="author-year">Author and year</option>
          <option value="numbered">Numbered</option>
        </select>
      </>
    ),
    footer: (
      <>
        {attaching && <input type="hidden" name="attaching" value="1" />}
        {(initial || citations.targets.length > 0 || citations.style !== 'author-year') &&
          <input type="hidden" name="citations" value={JSON.stringify(formatted.citations)} />}
        {message && <p role="status" className="meta">{message}</p>}
        {formatted.missing.length > 0 && <p role="alert">A citation has lost its link to a source. Select the claim and cite it again.</p>}
        {inspector.warning}
        {claim ? <EvidencePanel claim={claim.text} onClose={close} onCite={attach} /> : inspector.panel}
        <CitationList citations={formatted.citations} onChange={work => setCitations({
          ...citations, works: citations.works.map(w => w.sourceSha256 === work.sourceSha256 ? work : w),
        })} />
      </>
    ),
  }
}
