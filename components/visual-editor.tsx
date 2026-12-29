'use client'

import { EditorContent, useEditor, type Editor } from '@tiptap/react'
import { StarterKit } from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import { Placeholder } from '@tiptap/extension-placeholder'
import { useRef, useState } from 'react'
import type { Target } from '@/src/core/links'
import { useMentions } from './mention-field'
import type { Citations } from '@/src/core/citation-types'
import { deleteCitation, useDraftEvidence } from './draft-evidence'

const extensions = [
  StarterKit.configure({ link: { openOnClick: false, autolink: false }, underline: false, trailingNode: false }),
  Markdown,
  TaskList,
  TaskItem.configure({ nested: true }),
  TableKit,
  Placeholder.configure({ placeholder: 'Start writing here…' }),
]

function beforeCursor(editor: Editor) {
  const { empty, $from } = editor.state.selection
  return empty ? $from.parent.textBetween(0, $from.parentOffset, '\n', '\uFFFC') : ''
}

export default function VisualEditor({
  targets,
  initial = '',
  initialCitations,
  onCited,
  onChange,
}: {
  targets: Target[]
  initial?: string
  initialCitations?: Citations
  onCited?: (sources: string[]) => void
  onChange: (value: string) => void
}) {
  const [body, setBody] = useState(initial)
  const [menuTop, setMenuTop] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const handleKey = useRef<(event: KeyboardEvent) => boolean>(() => false)
  const editor = useEditor({
    extensions,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    content: initial,
    contentType: 'markdown',
    editorProps: {
      attributes: { role: 'textbox', 'aria-label': 'Note', 'aria-multiline': 'true', spellcheck: 'true' },
      handleKeyDown: (_view, event) => !event.isComposing && handleKey.current(event),
    },
    onUpdate({ editor }) {
      const markdown = editor.isEmpty ? '' : editor.getMarkdown()
      setBody(markdown)
      onChange(markdown)
      updateMenu(editor)
    },
    onBlur() {
      menu.close()
    },
    onSelectionUpdate({ editor }) {
      updateMenu(editor)
    },
  })
  const evidence = useDraftEvidence(editor, body, initialCitations, onCited)
  const menu = useMentions(targets, (item) => {
    if (!editor) return
    const prefix = beforeCursor(editor)
    const at = prefix.lastIndexOf('@')
    if (at < 0) return
    const to = editor.state.selection.from
    editor
      .chain()
      .focus()
      .insertContentAt({ from: to - prefix.length + at, to }, [
        { type: 'text', text: '@' + item.title, marks: [{ type: 'link', attrs: { href: item.href } }] },
        { type: 'text', text: ' ' },
      ])
      .run()
  })
  function updateMenu(editor: Editor) {
    const prefix = beforeCursor(editor)
    menu.update(prefix)
    if (prefix.includes('@') && frame.current) {
      const rect = editor.view.coordsAtPos(editor.state.selection.from)
      const top = frame.current.getBoundingClientRect().top
      const above = rect.bottom + 248 > window.innerHeight && rect.top > 248
      setMenuTop(above ? rect.top - top - 248 : rect.bottom - top + 6)
    }
  }
  handleKey.current = event => menu.key(event) || (!!editor && deleteCitation(editor, event))
  if (!editor) return <p className="editor-loading" role="status">Opening editor…</p>
  function button(label: string, text: string, active: boolean, run: () => void) {
    return (
      <button
        type="button"
        aria-label={label}
        title={label}
        aria-pressed={active}
        onMouseDown={(e) => e.preventDefault()}
        onClick={run}
      >
        {text}
      </button>
    )
  }
  return (
    <div className="mention-field rich-field">
      <input type="hidden" name="body" value={body} />
      <div ref={frame} className="editor-frame">
        <div className="editor-tools" role="group" aria-label="Text formatting">
          <select
            aria-label="Paragraph style"
            value={editor.getAttributes('heading').level ?? 0}
            onChange={(e) => {
              const level = Number(e.currentTarget.value)
              if (level === 0) editor.chain().focus().setParagraph().run()
              else
                editor
                  .chain()
                  .focus()
                  .setHeading({ level: level as 1 | 2 | 3 })
                  .run()
            }}
          >
            <option value="0">Paragraph</option>
            {[1, 2, 3, 4, 5, 6].map((n) => (
              <option key={n} value={n}>
                Heading {n}
              </option>
            ))}
          </select>
          {button('Bold', 'B', editor.isActive('bold'), () => editor.chain().focus().toggleBold().run())}
          {button('Italic', 'I', editor.isActive('italic'), () => editor.chain().focus().toggleItalic().run())}
          {button('Bulleted list', '• List', editor.isActive('bulletList'), () =>
            editor.chain().focus().toggleBulletList().run(),
          )}
          {button('Numbered list', '1. List', editor.isActive('orderedList'), () =>
            editor.chain().focus().toggleOrderedList().run(),
          )}
          {button('Block quote', '“ ”', editor.isActive('blockquote'), () =>
            editor.chain().focus().toggleBlockquote().run(),
          )}
          {button('Mention', '@ Link', !!menu.list, () => {
            const prefix = beforeCursor(editor)
            editor
              .chain()
              .focus()
              .insertContent(prefix && !/\s$/.test(prefix) ? ' @' : '@')
              .run()
          })}
          {evidence.toolbar}
        </div>
        <EditorContent editor={editor} onClickCapture={evidence.inspect} />
        {menu.list && (
          <div className="editor-suggestions" style={{ top: menuTop }}>
            {menu.list}
          </div>
        )}
      </div>
      <small>
        Select a claim and choose <strong>Cite</strong> to find evidence. Type <strong>@</strong> to link a paper or note.
      </small>
      {evidence.footer}
    </div>
  )
}
