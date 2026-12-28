// Reconstruct the exact deferred tags when comparing the rest of a built
// page with the source. The bundle's bytes and order are checked separately.
import assert from 'node:assert/strict';
export function restoreToolTags(html) {
  const tag=/<script src="\/bundles\/staff-tools\.js\?v=[0-9a-f]{16}" defer data-gc-staff-tools="([^"]+)"><\/script>/g;
  const matches=[...html.matchAll(tag)];
  assert.equal(matches.length,1);
  const files=matches[0][1].split(' ');
  assert.equal(files.length,8);
  const scripts=files.map(file=>'<script src="'+file+'?v=" defer></script>').join('\n  ');
  return html.replace(tag,()=>scripts);
}
