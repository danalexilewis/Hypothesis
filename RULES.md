# Rules

No patient data is saved or indexed.

Every PDF import runs the clinical gate first. The gate looks for record identifiers and clinic-letter shapes. It does not treat an author name as an identifier. A hit refuses the file. The receipt is the record of that decision.

Do not disable the gate, do not copy a refused PDF into `content/` by hand, and do not add it to the qmd index.

Studies are assembled, not rewritten. Commentary belongs in a project or a note.
