"""將總部原裝表格加入 docxtemplater 標記 {tag}，輸出至 public/templates/。
Prepare HQ forms with {tag} placeholders. Run: python3 scripts/prepare_templates.py"""
import copy, os
import docx
from docx.oxml.ns import qn

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC, OUT = os.path.join(ROOT, 'templates-src'), os.path.join(ROOT, 'public', 'templates')
os.makedirs(OUT, exist_ok=True)

def underlined(r):
    rpr = r._r.rPr
    return rpr is not None and rpr.find(qn('w:u')) is not None

def fill_after(p, label, tag, keep_tail=1):
    """把 label 之後連續的底線空白 run 合併為一個含 {tag} 的底線 run。"""
    runs = p.runs
    idx = None
    acc = ''
    for i, r in enumerate(runs):
        acc += r.text
        if label in acc and idx is None:
            idx = i
            break
    assert idx is not None, label
    j = idx + 1
    # 跳過非底線（例如 ' #'、'：'）
    while j < len(runs) and not underlined(runs[j]):
        j += 1
    k = j
    while k < len(runs) and underlined(runs[k]) and runs[k].text.strip() == '':
        k += 1
    group = runs[j:k]
    assert group, label
    group[0].text = ' {%s} ' % tag
    tail = group[1:]
    drop = tail[:-keep_tail] if keep_tail and len(tail) > keep_tail else ([] if keep_tail else tail)
    for r in drop:
        r._r.getparent().remove(r._r)

def strike_choice(p, run_text, options, flag_tags, rest='', lead=''):
    """將『支持／不支持』之類改為可按條件刪去（加刪除線）的選項。"""
    for r in p.runs:
        if r.text == run_text:
            base = r
            break
    else:
        raise AssertionError(run_text)
    parent = base._r.getparent()
    pos = parent.index(base._r)
    new = []
    def mk(text, strike=False):
        nr = copy.deepcopy(base._r)
        for t in nr.findall(qn('w:t')): nr.remove(t)
        for t in nr.findall(qn('w:tab')): nr.remove(t)
        rpr = nr.find(qn('w:rPr'))
        if strike:
            if rpr is None:
                rpr = nr.makeelement(qn('w:rPr'), {}); nr.insert(0, rpr)
            rpr.append(rpr.makeelement(qn('w:strike'), {}))
        t = nr.makeelement(qn('w:t'), {}); t.text = text
        t.set('{http://www.w3.org/XML/1998/namespace}space', 'preserve')
        nr.append(t)
        return nr
    if lead: new.append(mk(lead))
    for n, (opt, tag) in enumerate(zip(options, flag_tags)):
        if n: new.append(mk('／'))
        new += [mk('{#%s}%s{/%s}' % (tag, opt, tag)), mk('{^%s}' % tag), mk(opt, True), mk('{/%s}' % tag)]
    if rest: new.append(mk(rest))
    parent.remove(base._r)
    for i, e in enumerate(new): parent.insert(pos + i, e)

# ---------- 臨時泊車證申請表 Parking ----------
d = docx.Document(os.path.join(SRC, 'parking.docx'))
P = {}
for p in d.paragraphs + [p for t in d.tables for row in t.rows for c in row.cells for p in c.paragraphs]:
    P.setdefault(p.text.strip()[:6], p)
def para(start):
    for p in [p for t in d.tables for row in t.rows for c in row.cells for p in c.paragraphs] + d.paragraphs:
        if p.text.strip().startswith(start): return p
    raise AssertionError(start)
p = para('申請人姓名'); fill_after(p, '申請人姓名', 'name'); fill_after(p, '民安隊編號', 'cas_no', 0)
p = para('所屬單位'); fill_after(p, '所屬單位', 'unit', 0); fill_after(p, '傳真機號碼或電郵地址', 'email'); fill_after(p, '聯絡', 'phone', 0)
p = para('車輛號碼'); fill_after(p, '車輛號碼', 'vehicle_no')
strike_choice(p, '：私家車／電單車／其他（請說明）：', ['私家車', '電單車', '其他（請說明）'], ['is_car', 'is_moto', 'is_other'], rest='：', lead='：')
# 「其他」說明
for r in p.runs:
    pass
fill_after(p, '其他（請說明）', 'vehicle_other', 0)
p = para('停泊目的'); fill_after(p, '停泊目的', 'purpose')
p = para('停泊日期'); fill_after(p, '停泊日期', 'date'); fill_after(p, '（星期', 'weekday', 0); fill_after(p, '停泊時間', 'time')
p = para('本人'); strike_choice(p, '支持／不支持申請人的', ['支持', '不支持'], ['support', 'no_support'], '申請人的'); fill_after(p, '原因為', 'support_reason')
p = para('單位主管或長官姓名'); fill_after(p, '單位主管或長官姓名', 'officer_name'); fill_after(p, '職位', 'officer_post')
p = para('聯絡電話'); fill_after(p, '聯絡電話', 'officer_phone'); fill_after(p, '回覆批核結果的電郵地址', 'officer_email')
d.save(os.path.join(OUT, 'parking.docx'))

# ---------- 夜間逗留申請表 Overnight ----------
d = docx.Document(os.path.join(SRC, 'overnight.docx'))
t = d.tables[0]
def cell_fill(cell, tag):
    p = cell.paragraphs[0]
    rs = p.runs
    if rs and rs[-1].text.strip() == '' and len(rs) > 1:
        rs[-1].text = ' {%s}' % tag
    else:
        p.add_run(' {%s}' % tag)
seen = []
labels = {'申請人姓名': 'applicant_name', '聯絡電話': 'phone', '隊員編號／職位': 'cas_post', '所屬單位': 'unit',
          '逗留原因': 'reason', '逗留日期': 'date', '逗留時段': 'period'}
for row in t.rows[:4]:
    for c in row.cells:
        if c._tc in seen: continue
        seen.append(c._tc)
        txt = c.text.split(':')[0].strip()
        if txt in labels: cell_fill(c, labels[txt])
for n in range(10):
    row = t.rows[5 + n]
    cells = []
    for c in row.cells:
        if not cells or cells[-1]._tc is not c._tc: cells.append(c)
    # cells: [no1, cas1, no2, cas2]
    def put(c, tag):
        p = c.paragraphs[0]
        if p.runs and p.runs[0].text.strip(): p.runs[-1].text = p.runs[-1].text + ' {%s}' % tag
        elif p.runs: p.runs[0].text = '{%s}' % tag
        else: p.add_run('{%s}' % tag)
    put(cells[0], 'n%d' % (n + 1)); put(cells[1], 'c%d' % (n + 1))
    put(cells[2], 'n%d' % (n + 11)); put(cells[3], 'c%d' % (n + 11))
d.save(os.path.join(OUT, 'overnight.docx'))
print('OK')
