"""Finds every spoken line in the game's scripts: [speaker, text] pairs, think() and narrate().
Prints JSON: [{"sp": speaker, "text": text, "file": f}], plus lines it could not voice (templates)."""
import re, json, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'js'
FILES = ['story.js', 'crew.js', 'outbreak.js', 'cutscene.js', 'truck.js']

def read_str(s, i):
    q = s[i]; j = i + 1; out = []
    while s[j] != q:
        if s[j] == '\\':
            nxt = s[j + 1]; out.append({'n': '\n', 't': ' '}.get(nxt, nxt)); j += 2
        else:
            out.append(s[j]); j += 1
    return ''.join(out), j + 1

def strings_until_close(s, i):
    """string literals from i to the ']' closing this pair; returns (list, templated, end)"""
    depth, res, tpl = 0, [], False
    while i < len(s):
        c = s[i]
        if c in '\'"`':
            txt, i = read_str(s, i)
            if c == '`' and '${' in txt: tpl = True; continue
            res.append(txt); continue
        if c in '([{': depth += 1
        elif c in ')]}':
            if depth == 0: return res, tpl, i
            depth -= 1
        i += 1
    return res, tpl, i

spoken = lambda t: (' ' in t.strip() or t.strip()[-1:] in '.!?') and not t.startswith('#')
lines, skipped = {}, []
pair = re.compile(r"""\[\s*(['"])([A-Za-z][A-Za-z .']*\*?|)\1\s*,\s*""")
for f in FILES:
    p = ROOT / f
    if not p.exists(): continue
    s = p.read_text(encoding='utf-8')
    for m in pair.finditer(s):
        sp = m.group(2)
        texts, tpl, _ = strings_until_close(s, m.end())
        if tpl: skipped.append((f, sp, s[m.end():m.end() + 70].replace('\n', ' ')))
        for t in texts:
            if spoken(t): lines[(sp, t)] = f
    for m in re.finditer(r"\bthink\(\s*(['\"`])", s):
        t, _ = read_str(s, m.start(1))
        if '${' not in t: lines[('Yusuf*', t)] = f
    # cutscene captions: shot objects carry dur: then text:, and the narrator reads them
    for m in re.finditer(r"\bdur:\s*[\d.]+,\s*text:\s*(['\"`])", s):
        t, _ = read_str(s, m.start(1))
        if '${' not in t and spoken(t): lines[('', t)] = f
    for m in re.finditer(r"\bnarrate\(\s*\[", s):
        texts, tpl, _ = strings_until_close(s, m.end())
        for t in texts:
            if spoken(t): lines[('', t)] = f
# free-roam chatter: a plain list of lines said by one speaker, HUD.say([['Name', lines[i]]])
st = (ROOT / 'story.js').read_text(encoding='utf-8')
for m in re.finditer(r"HUD\.say\(\[\[\s*'([^']+)',\s*lines\[", st):
    start = st.rfind('\n  roam', 0, m.start())
    i = start
    while i < m.start():
        c = st[i]
        if c in '\'"`':
            t, i = read_str(st, i)
            if spoken(t) and not t.startswith('Talk to') and '${' not in t: lines[(m.group(1), t)] = 'story.js'
            continue
        i += 1
# the police dispatcher's phrase list
v = (ROOT / 'voice.js').read_text(encoding='utf-8')
blk = v[v.index('export const RADIO = ['):]
blk = blk[:blk.index('];')]
for m in re.finditer(r"'([^']*)'", blk): lines[('Dispatch', m.group(1))] = 'voice.js'
out = [{'sp': sp, 'text': t, 'file': f} for (sp, t), f in lines.items()]
sys.stdout.reconfigure(encoding="utf-8"); json.dump({"lines": out, "skipped": skipped}, sys.stdout, ensure_ascii=False, indent=0)
