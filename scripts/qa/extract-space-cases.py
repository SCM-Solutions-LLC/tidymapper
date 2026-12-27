"""Turn the QA plan's 'Space test cases' tab into tests/qa/space-cases.json.

The workbook is the human tester's script; the automated pass reads the same
expectations so the two cannot drift. Run with the plan's path:
  python3 -I scripts/qa/extract-space-cases.py /mnt/project-files/fiverr/TidyMaps-QA-test-plan-v3.xlsx
"""
import json, re, sys, pathlib
import openpyxl

wb = openpyxl.load_workbook(sys.argv[1])
ws = wb['Space test cases']
rows = list(ws.iter_rows(min_row=7, values_only=True))
hdr = rows[0]
out = []

def q(pattern, text):
    m = re.search(pattern, text)
    return m.group(1) if m else None

for r in rows[1:]:
    if not r[0]:
        continue
    o = dict(zip(hdr, r))
    exp = o['Expected result'] or ''
    # The v3 workbook predates the Dec 24 fridge change. Match the current
    # design in tests/ticked-picks.test.mjs if an older workbook is imported.
    if o['ID'] == 'SC-FRG-01':
        exp = exp.replace('Top shelf, Eye level, Lowest shelf, Crisper drawers, Freezer',
                          'Freezer, Top shelf, Eye level, Lowest shelf, Door shelves, Crisper drawers')
        exp = exp.replace('5 zones: 3 shelves, 1 drawer, 1 in the freezer',
                          '6 zones: 3 shelves, 1 drawer, 1 door bin, 1 in the freezer')
    steps = o['Steps to reproduce'] or ''
    space = q(r"Step 1 of 11: tap the '([^']+)' card", steps)
    case = {
        'id': o['ID'], 'space': o['Space'], 'spaceCard': space, 'setup': o['Setup'],
        'device': o['Device'], 'photos': o['Photos?'] == 'Yes',
        'title': o['Test case description'],
        'expected': exp,
    }
    case['cards'] = q(r"Step 2 cards, exactly: (.+?)\.\n", exp + '\n')
    if 'Nothing drilled or mounted' in exp:
        case['walls'] = "NOT shown" not in exp
    for n in (6, 7):
        line = q(rf"Step {n} options: (.+)", exp)
        if line:
            m = re.match(r"(.*?)(?: \(\+ (.+?)\))?\.?$", line)
            case[f'step{n}'] = m.group(1)
            case[f"step{n}Kids"] = re.sub(r" with kids$", "", m.group(2)) if m.group(2) else None
    case['measure'] = q(r"Step 3 sentence: '([^']+)'", exp)
    case['planTitle'] = q(r"Plan title: '([^']+)'", exp)
    ut = re.search(r"Under the title: '([^']+)' and '([^']+)'", exp)
    if ut:
        case['chipDims'], case['time'] = ut.group(1), ut.group(2)
    case['levels'] = q(r"lists these levels in this order: (.+?)\.\n", exp + '\n') \
        or q(r"Without photos the levels are: (.+?)\. With photos", exp)
    case['viewLine'] = q(r"View tab first line: '([^']+)'", exp)
    case['layout'] = q(r"'([^']+)' is the highlighted Layout type", exp)
    # The contents step's chips for this case, from "tap 'A', 'B'" on step 6.
    s6 = q(r"Step 6 of 11[^\n]*?: tap (.+?)\.\n", steps + '\n')
    case['cats'] = re.findall(r"'(.+?)'(?=,| and|$)", s6) if s6 and 'first 3' not in s6 else ('first3' if s6 else [])
    case['kids'] = "tap the '+' next to Kids once" in steps and '-00' not in o['ID']
    case['toddler'] = "tap 'Toddler'" in steps
    case['noMount'] = "tap 'Nothing drilled or mounted'" in steps
    out.append(case)

dest = pathlib.Path(__file__).resolve().parents[2] / 'tests/qa/space-cases.json'
dest.write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n')
print(len(out), 'cases ->', dest)
