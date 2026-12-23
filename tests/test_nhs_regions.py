"""Vendas de casas novas por região: leitura da planilha oficial (xlsx mínimo gerado no teste)."""
import io, zipfile
import nhs_regions as N

def _xlsx(rows):
    ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"'
    body = ''
    for i, r in enumerate(rows, start=1):
        cells = ''.join(f'<c r="{c}{i}"{t}><v>{v}</v></c>' for c, (v, t) in r.items())
        body += f'<row r="{i}">{cells}</row>'
    b = io.BytesIO()
    with zipfile.ZipFile(b, 'w') as z:
        z.writestr('xl/workbook.xml', f'<workbook {ns} xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Annual" sheetId="1" r:id="rId1"/><sheet name="Monthly" sheetId="3" r:id="rId2"/></sheets></workbook>')
        z.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>')
        z.writestr('xl/worksheets/sheet2.xml', f'<worksheet {ns}><sheetData>{body}</sheetData></worksheet>')
    return b.getvalue()

def test_parse_monthly_saar_por_regiao():
    num = lambda v: (str(v), '')
    rows = [
        {'A': num('Month')},
        {'A': num(46296), 'G': num(632), 'H': num(15), 'I': num(86), 'J': num(440), 'K': num(91)},
        {'A': num(46327), 'G': num(562), 'H': num(29), 'I': num(88), 'J': num(341), 'K': num(104)},
        {'A': num(46357), 'G': ('1', ' t="s"'), 'H': num(1)},
    ]
    d = N.parse_xlsx(_xlsx(rows))
    assert d['dates'] == ['2026-10-01', '2026-11-01']
    assert [d[k][-1] for k in N.KEYS] == [562, 29, 88, 341, 104]
    assert sum(d[k][-1] for k in N.KEYS[1:]) == d['total'][-1]

def test_merge_regions():
    base = {'dates': ['2026-09-01', '2026-10-01'], 'total': [615, 630], 'northeast': [26, 15], 'midwest': [90, 86], 'south': [380, 440], 'west': [119, 91]}
    live = {'dates': ['2026-10-01', '2026-11-01'], 'total': [632, 562], 'northeast': [15, 29], 'midwest': [86, 88], 'south': [440, 341], 'west': [91, 104]}
    m = N.merge_regions(base, live)
    assert m['dates'] == ['2026-09-01', '2026-10-01', '2026-11-01'] and m['total'] == [615, 632, 562]
    assert N.merge_regions(base, None) == base
