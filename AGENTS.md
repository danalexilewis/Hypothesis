# Hypothesis

This library is for published studies and personal notes and projects. The process map is [ARCHITECTURE.md](ARCHITECTURE.md). The same account is in the handbook under Architecture.

Do not save or index patient data. Do not work around the import gate. A refused file is not copied into the library, not written under `content/`, and not given to qmd.

Study markdown is an assembly of the PDF text layer. Do not rewrite a study, do not send a successful extract to a model, and do not clean up page text. A quote that is not an exact string is a failed quote.

`hypothesis repair` is the only path that calls a model, and only for a scan that already failed extraction.

Network tools are read-only. Ingest, repair, and saving quotes stay on this machine.
