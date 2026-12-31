import assert from 'node:assert/strict';

// The last digit must stay with the rest of a normal courier number.
// For unusually long labels all the characters must still be visible.
export async function checkWaybillLayout(page, gallery) {
  const viewport = page.viewportSize();
  try {
    for (const width of [320, 375, 390, 430, 768, 1280]) {
      await page.setViewportSize({ width, height: viewport.height });
      const issues = await gallery.evaluate(grid => {
        const errors = [];
        const labels = [...grid.querySelectorAll('bdi')];
        if (!labels.length) errors.push('missing labels');
        for (const label of labels) {
          const range = document.createRange();
          range.selectNodeContents(label);
          if (label.textContent.length <= 15 && new Set([...range.getClientRects()].map(r => r.top)).size !== 1)
            errors.push('split waybill');
          if (label.scrollWidth > label.clientWidth + 1) errors.push('clipped waybill');
        }
        const sample = labels[0]?.cloneNode(true);
        if (sample) {
          sample.textContent = 'Y'.repeat(60);
          labels[0].after(sample);
          if (grid.scrollWidth > grid.clientWidth + 1 || sample.scrollWidth > sample.clientWidth + 1 ||
              sample.scrollHeight > sample.clientHeight + 1) errors.push('long waybill overflow');
          sample.remove();
        }
        return errors;
      });
      assert.deepEqual(issues, [], 'Complete tracking numbers at width ' + width);
    }
  } finally {
    await page.setViewportSize(viewport);
  }
}
