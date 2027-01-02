#!/usr/bin/env bash
# One checksum over the name and the content of every file of the built site. The release workflow compares the files
# that the browsers checked on one machine with those that another machine is about to publish.
set -euo pipefail
cd "${1:-public}"
[ -n "$(find . -type f -print -quit)" ] || { echo 'No files.' >&2; exit 1; }
find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -c1-64
