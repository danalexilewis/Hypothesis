FROM debian:bookworm-slim AS tools
RUN apt-get update && apt-get install -y --no-install-recommends poppler-utils poppler-data && rm -rf /var/lib/apt/lists/*
RUN set -eu; mkdir -p /out/bin /out/lib /out/licenses; \
    for tool in pdfinfo pdftotext; do \
      cp "/usr/bin/$tool" /out/lib/; \
      printf '%s\n' '#!/bin/sh' 'dir=$(dirname "$0")/../lib' 'export LD_LIBRARY_PATH="$dir"' "exec \"\$dir/$tool\" \"\$@\"" > "/out/bin/$tool"; \
      chmod +x "/out/bin/$tool"; \
      ldd "/usr/bin/$tool" | awk '/=> \// {print $3}' | grep -vE '/lib(c|m|dl|pthread|rt|resolv)\.so\.' | xargs -I{} cp -L {} /out/lib/; \
    done; \
    for file in /usr/share/doc/*/copyright; do cp -L "$file" "/out/licenses/$(basename "$(dirname "$file")")"; done; \
    /out/bin/pdftotext -v
FROM scratch AS export
COPY --from=tools /out/ /
