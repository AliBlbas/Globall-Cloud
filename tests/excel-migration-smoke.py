#!/usr/bin/env python3
from pathlib import Path
import subprocess
import sys
import tempfile
import json

ROOT = Path(__file__).resolve().parents[1]
workbook = Path('/home/ubuntu/upload/WSHKANIcopy.xlsx')
synthetic = not workbook.exists()

with tempfile.TemporaryDirectory(prefix='globall-excel-smoke-') as tmp:
    if synthetic:
        from openpyxl import Workbook
        workbook = Path(tmp) / 'review.xlsx'
        book = Workbook()
        book.remove(book.active)
        cases = {'baraurd': 'reporting', '7ISAB DARGUL': 'expenses', '7isab_dargul': 'expenses',
                 'freight_entry': 'shipment_intake', 'expense_entry': 'expenses',
                 'shipping cost': 'expenses', 'qard': 'receivables', '7isab': 'mixed_finance',
                 'mangana': 'reporting', 'cash': 'cash_ledger', 'other': 'unclassified'}
        for name in cases:
            sheet = book.create_sheet(name)
            sheet.append(['GC-٣٤٠', 128.35, '2026-12-28'])
            sheet.append(['GC-۳۴۰', '850 USD', '31/02/2026'])
        book.save(workbook)
    result = subprocess.run([
        sys.executable,
        str(ROOT / 'scripts' / 'prepare_excel_migration.py'),
        str(workbook),
        '--output', tmp,
    ], check=True, capture_output=True, text=True)
    summary = json.loads(result.stdout)
    manifest = json.loads((Path(tmp) / 'manifest.json').read_text())
    assert manifest['totals']['rows'] > 0
    assert len(manifest['sheets']) == 11
    assert summary['totals']['rows'] == manifest['totals']['rows']
    assert (Path(tmp) / 'rows.ndjson').stat().st_size > 0
    if synthetic:
        rows = [json.loads(line) for line in (Path(tmp) / 'rows.ndjson').read_text().splitlines()]
        assert len(rows) == 22
        for row in rows:
            assert cases[row['source_sheet']] == row['category']
            assert row['normalized_candidates']['gc_codes'] == ['GC-340']
            assert not any(w.startswith('unparsed_date') for w in row['warnings'])
            if row['source_row'] == 1:
                assert row['normalized_candidates']['date_col_3'] == '2026-12-28'
            else:
                assert 'invalid_date:col_3' in row['warnings']
    print('PASS Excel migration staging smoke')
