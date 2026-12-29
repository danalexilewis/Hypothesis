# Hypothesis storyboard

Open [the prototype](index.html) in a browser. Pick **Find & cite** or **First import**. Use **Next** for a guided tour, or use the controls inside Hypothesis. [The eight-frame contact sheet](find-and-cite.png) shows the main path.

The examples are fictional. The prototype runs in memory, remembers one sample quote and resets on reload. The PDF preview, import results, project draft and secondary menus illustrate the proposed interface. They have no connection to a real library.

## What to test

Give someone the task below without the top row of hints. Watch where they pause.

> Find the definition of “set point” in Ellis and Lin. Save it for journal club, use it in your review, and check the source.

| Moment | What should be clear | Where to look for friction |
| --- | --- | --- |
| Find | Search and browsing share the Library. Each result offers a page to read. | Does the reader know where the link will take them? |
| Save | The project choice appears beside the selection, or below it on a phone. A new project can be created there. | Can the reader tell which words, page and project will be saved? |
| Write | Saving collects evidence. Inserting puts the quote, numbered citation and reference into the draft. | Does the reader expect the first action to change the document? |
| Check | The citation opens the passage in context. Back to draft restores the writing view. | Can the reader return without searching again? |

For **First import**, ask which files can be searched and what to do about the scan. The storyboard uses the Windows Papers folder. The native app also needs its existing path input.

## Production considerations

- Show resume progress only after someone reads a page. Author, journal, year and figure previews are illustrative. If metadata is missing, use the known title and page. Keep the original PDF link.
- Bind a selection to the actual page and range. Keep exact-string validation and the existing quote record. If the source changes and the quote no longer matches, show the stored quote with a warning and leave the current page unmarked.
- Keep citation IDs in storage. Display numbered links in the draft and resolve them against the project. Keep consulted papers distinct from exact quotes.
- Keep import checks and refusal privacy intact. Only show identifying metadata for accepted papers. Put diagnostic details in import history.

Local design references in the frontend skill’s private Refactoring UI index

- `01-starting-from-scratch/01-start-with-a-feature.md` for the passage-to-citation task
- `02-hierarchy-is-everything/08-semantics-are-secondary.md` for action priority
- `08-finishing-touches/04-dont-overlook-empty-states.md` for the first import
