import Link from 'next/link'
import { Icon } from './icon'

function PapersIllustration() {
  return (
    <svg className="papers-art" viewBox="0 0 310 210" fill="none" aria-hidden="true">
      <g stroke="#487069" strokeWidth="1.4" strokeLinejoin="round">
        <path d="M70 43 175 14l48 144-107 37z" fill="#d5e1d6" />
        <path d="M77 39 185 19l26 153-108 20z" fill="#fffffa" />
        <g transform="rotate(9 162 100)">
          <rect x="107" y="25" width="116" height="155" rx="2" fill="#faf7eb" />
          <path d="M107 26v152h-6V26z" fill="#245f58" />
          <path d="M188 24h17v43l-8.5-7-8.5 7z" fill="#28665f" />
          <path d="M121 47h54m-54 7h43" stroke="#28534e" strokeWidth="3.7" />
          <path d="M121 65h30m-30 9h87" />
          <path d="M120 98h42m-42 6h32" stroke="#edcc79" strokeWidth="6" />
          {[0, 1].map((column) => (
            <g key={column} transform={`translate(${column * 46} 0)`} strokeWidth="1" opacity=".82">
              {Array.from({ length: 14 }, (_, i) => (
                <path key={i} d={`M121 ${86 + i * 6}h${i % 5 === 3 ? 31 : 40}`} />
              ))}
            </g>
          ))}
        </g>
        <g transform="rotate(30 247 119)">
          <path d="M240 49h12v112l-6 22-6-22z" fill="#fcf8e9" />
          <path d="M240 52h12v108h-12z" fill="#29605a" />
          <path d="M240 61h12v5h-12z" fill="#ebcd8b" />
          <path d="M244 175h4l-2 8z" fill="#153e34" />
          <path d="M243 72v82" stroke="#88aca5" />
        </g>
      </g>
    </svg>
  )
}

export function FirstPaper() {
  return (
    <section className="first-paper" aria-labelledby="first-title">
      <div className="welcome">
        <div>
          <h2 id="first-title">Start with a paper</h2>
          <p>Choose Import sources to add a PDF, Word document, Markdown or text file. Your files stay on this computer.</p>
          <Link href="/handbook#import-sources" className="action">
            How import works <Icon name="right" />
          </Link>
        </div>
        <PapersIllustration />
      </div>
      <h2 className="guide-title">From paper to notebook</h2>
      <ol className="guide">
        <li>
          <h3>Find a passage</h3>
          <p>Search the library and open a result to read the matching page.</p>
        </li>
        <li>
          <h3>Save a quote</h3>
          <p>Select a passage and add it to a new or existing note. The quote links back to the page.</p>
        </li>
        <li>
          <h3>Plan a follow-up</h3>
          <p>Add a to-do and type @ to link the paper, a note or a citation.</p>
        </li>
      </ol>
    </section>
  )
}
