#!/usr/bin/env bash
# scripts/secret-scan.sh
# Local secret scanning wrapper: detect-secrets (Yelp), truffleHog3 and a quick
# pattern grep. Only Git-tracked files are scanned, so build output (public/,
# Build/), virtualenvs, node_modules and the scanners' own result files never
# produce findings. Exits non-zero when a finding needs review.

set -euo pipefail
cd "$(dirname "$0")/.." || exit 1

command -v python3 >/dev/null 2>&1 || { echo "python3 is required. Install python3 and pip." >&2; exit 2; }
command -v git >/dev/null 2>&1 || { echo "git is required." >&2; exit 2; }

# Isolated, pinned tool install (no global packages).
VENV_DIR=".venv-secret-scan"
[ -x "$VENV_DIR/bin/python" ] || python3 -m venv "$VENV_DIR"
# shellcheck disable=SC1091
source "$VENV_DIR/bin/activate"
pip install --quiet --upgrade pip
pip install --quiet "detect-secrets==1.5.0" "truffleHog3==3.0.10"

# The Supabase publishable key (sb_publishable_...) is a browser key that is
# public by design. Excluding lines that contain it keeps real findings visible.
PUBLIC_KEY_LINES='sb_publishable_[A-Za-z0-9_-]+'

# Files this script writes or that only describe patterns are not scan targets.
SELF_FILES='^(scripts/secret-scan\.sh|\.secrets\.baseline|trufflehog-results\.json)$'
FILES=()
while IFS= read -r -d '' file; do
  [[ "$file" =~ $SELF_FILES ]] && continue
  [ -f "$file" ] && FILES+=("$file")
done < <(git ls-files -z)
echo "Scanning ${#FILES[@]} Git-tracked files."

EXIT_CODE=0

echo "Running detect-secrets (Yelp) ..."
if [ ! -f .secrets.baseline ]; then
  # A new baseline records every current finding as "known". Audit it before
  # committing: detect-secrets audit .secrets.baseline
  detect-secrets scan --exclude-lines "$PUBLIC_KEY_LINES" "${FILES[@]}" > .secrets.baseline
  echo "Baseline created at .secrets.baseline: review it with 'detect-secrets audit .secrets.baseline' before committing." >&2
fi
# detect-secrets-hook exits non-zero when a secret is not in the reviewed baseline.
detect-secrets-hook --baseline .secrets.baseline --exclude-lines "$PUBLIC_KEY_LINES" "${FILES[@]}" || EXIT_CODE=1

echo "Running truffleHog3 (pattern rules, current files) ..."
# truffleHog3 reads a file target as its config, so scan the repository root with
# an explicit config that skips untracked output instead of passing a file list.
# Entropy checks are disabled: minified bundles are full of high-entropy strings.
# Git history is not scanned here; run a dedicated history scan for that.
TRUFFLEHOG_CONFIG="$(mktemp "${TMPDIR:-/tmp}/trufflehog3-XXXXXX.yml")"
trap 'rm -f "$TRUFFLEHOG_CONFIG"' EXIT
cat > "$TRUFFLEHOG_CONFIG" <<'YML'
exclude:
  - message: Build output, virtualenvs, dependencies and scanner artifacts are not source files
    paths:
      - .git
      - .venv-secret-scan
      - node_modules
      - public
      - Build
      - scripts/secret-scan.sh
      - .secrets.baseline
      - trufflehog-results.json
YML
if ! trufflehog3 -c "$TRUFFLEHOG_CONFIG" --no-entropy --no-history --format JSON --output trufflehog-results.json .; then
  echo "truffleHog3 reported findings: see trufflehog-results.json" >&2
  EXIT_CODE=1
fi

echo "Running quick-pattern checks ..."
# Patterns match secret values, not variable names, so code such as
# Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') or 'GRANT ... TO service_role' is not reported.
GREP_PATTERNS=(
  'AKIA[0-9A-Z]{16}'                                            # AWS access key id
  'aws_secret_access_key[[:space:]]*[:=][[:space:]]*[A-Za-z0-9/+]{30,}'
  '-----BEGIN ([A-Z]+ )?PRIVATE KEY-----'                       # PEM private keys
  'sb_secret_[A-Za-z0-9_-]{16,}'                                # Supabase secret API keys
  'eyJhbGciOi[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}'  # JWTs (check the role claim)
  'xox[abposr]-[0-9A-Za-z-]{10,}'                               # Slack tokens
  '(sk|rk)_live_[0-9A-Za-z]{16,}'                               # Stripe live secret keys
  'gh[pousr]_[A-Za-z0-9]{36,}'                                  # GitHub tokens
)
PATTERN_FOUND=0
for p in "${GREP_PATTERNS[@]}"; do
  # -e keeps patterns that start with '-' from being parsed as options.
  if git grep -n -I -E -e "$p" -- "${FILES[@]}" | sed -n '1,10p' | grep .; then
    PATTERN_FOUND=1
  fi
done
if [ "$PATTERN_FOUND" -eq 1 ]; then
  echo "Potential secrets found by quick-pattern grep (see output above)." >&2
  EXIT_CODE=1
fi

if [ "$EXIT_CODE" -eq 0 ]; then
  echo "Secret scan finished: no findings outside the reviewed baseline." >&2
else
  echo "Secret scan finished: findings detected. Review the output above, .secrets.baseline and trufflehog-results.json." >&2
fi

deactivate || true
exit "$EXIT_CODE"
