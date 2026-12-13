"""Voices every story line with Kokoro TTS (kokoro-onnx) into voice/<key>.mp3 + voice/manifest.json.

  python tools/voices.py <kokoro dir with py/ and models/> [--style south|american] [--only Speaker]

<kokoro dir>/py holds kokoro-onnx, soundfile and lameenc (pip install --target), and
<kokoro dir>/models holds kokoro-v1.0.onnx and voices-v1.0.bin. Clips already made are kept,
so after a script change only new or edited lines are voiced.
"""
import sys, json, pathlib, subprocess, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
args = sys.argv[1:]
KDIR = args[0]
STYLE = args[args.index('--style') + 1] if '--style' in args else 'south'
ONLY = args[args.index('--only') + 1] if '--only' in args else None
sys.path.insert(0, KDIR + '/py')
from kokoro_onnx import Kokoro  # noqa: E402
import numpy as np, lameenc  # noqa: E402

# voice: a Kokoro voice name, or {name: weight} to blend two into a new one. speed: 1 = normal.
STREET = {  # characters outside the family's community, same in both styles
    'Rami': ({'am_fenrir': 0.7, 'am_puck': 0.3}, 1.04),
    'Viper': ({'am_onyx': 0.55, 'am_fenrir': 0.45}, 0.9),
    'Bodyguard': ({'am_onyx': 0.7, 'am_adam': 0.3}, 0.88),
    'Jinx': ({'am_puck': 0.6, 'am_echo': 0.4}, 1.1),
    'Bully': ('am_echo', 1.08),
    'Pickpocket': ({'am_puck': 0.7, 'am_liam': 0.3}, 1.15),
    'Pastor Ron': ({'am_santa': 0.5, 'am_eric': 0.5}, 0.95),
    'Dispatch': ('af_nicole', 1.3),  # police radio
}
CAST = {
    'south': {
        'Yusuf': ('hm_psi', 1.0),
        'Yusuf*': ('hm_psi', 0.94),
        'Mom': ('hf_alpha', 1.0),
        'Faris': ('hf_beta', 1.2),
        'Imam Hamza': ('hm_omega', 0.88),
        'Karim': ({'hm_omega': 0.6, 'am_adam': 0.4}, 0.95),
        'Fatima': ('hf_beta', 0.96),
        'Omar': ({'hm_psi': 0.6, 'am_echo': 0.4}, 1.0),
        'Muhammad': ({'hm_psi': 0.45, 'am_liam': 0.55}, 1.05),
        'Rayyan': ({'hm_omega': 0.4, 'am_puck': 0.6}, 1.02),
        'Tariq': ({'hm_omega': 0.5, 'am_eric': 0.5}, 1.0),
        'Leila': ({'hf_alpha': 0.5, 'af_jessica': 0.5}, 1.0),
        'Officer Noor': ({'hf_beta': 0.5, 'af_kore': 0.5}, 1.0),
        'Dr. Saba': ({'hf_alpha': 0.5, 'af_aoede': 0.5}, 1.0),
        'Zaid': ({'hm_psi': 0.4, 'am_eric': 0.6}, 1.02),
        '': ({'hm_omega': 0.5, 'am_onyx': 0.5}, 0.92),  # narrator
    },
    'american': {
        'Yusuf': ('am_michael', 1.0),
        'Yusuf*': ('am_michael', 0.94),
        'Mom': ('af_heart', 1.0),
        'Faris': ('af_sky', 1.2),
        'Imam Hamza': ('am_onyx', 0.88),
        'Karim': ('am_adam', 0.95),
        'Fatima': ('af_kore', 0.96),
        'Omar': ('am_echo', 1.0),
        'Muhammad': ('am_liam', 1.05),
        'Rayyan': ('am_puck', 1.02),
        'Tariq': ('am_eric', 1.0),
        'Leila': ('af_jessica', 1.0),
        'Officer Noor': ('af_river', 1.0),
        'Dr. Saba': ('af_aoede', 1.0),
        'Zaid': ({'am_eric': 0.5, 'am_echo': 0.5}, 1.02),
        '': ({'am_adam': 0.5, 'am_onyx': 0.5}, 0.92),
    },
}
CAST = {**STREET, **CAST[STYLE]}

# how to say the Arabic words (Kokoro reads English spelling)
SAY = {
    r'\bAssalamu alaikum\b': 'Ah-salaamu alaykum', r'\bWa alaikum assalam\b': 'Wa alaykum asalaam',
    r'\bDhuhr\b': 'Duh-hur', r'\bFajr\b': 'Fudge-er', r'\bAsr\b': 'Assur', r'\bMaghrib\b': 'Mugh-rib', r'\bIsha\b': 'Eesha',
    r'\bAstaghfirullah\b': 'Astugh-firoo-lah', r'\b[Ii]nshallah\b': 'Insha-allah', r'\bAlhamdulillah\b': 'Alhamdu-lillah',
    r'\b[Mm]ashallah\b': 'Masha-allah', r'\b[Ww]allahi\b': 'Wal-lahee', r'\bSubhanallah\b': 'Subhaan-allah', r'\bBismillah\b': 'Bismil-lah',
    r'\bhabibi\b': 'ha-beebee', r'\bHabibi\b': 'Ha-beebee', r'\bYuyu\b': 'Yoo-yoo', r'\bParacha\b': 'Pa-raacha',
    r'\bharam\b': 'ha-raam', r'\bHaram\b': 'Ha-raam', r'\bHARAM\b': 'Ha-raam', r'\bhalal\b': 'ha-laal', r'\bHalal\b': 'Ha-laal',
    r'\bmasjid\b': 'mass-jid', r'\bMasjid\b': 'Mass-jid', r'\bkarak\b': 'ka-rak', r'\bKarak\b': 'Ka-rak', r'\bsalaam\b': 'sa-laam',
    r'\bjummah\b': 'joo-mah', r'\bJummah\b': 'Joo-mah', r'\bwudu\b': 'woo-doo', r'\bdua\b': 'doo-ah', r'\bsabr\b': 'sabber',
    r'\bYusuf\b': 'Yoosuf', r'\bAkhi\b': 'Akhee', r'\bakhi\b': 'akhee', r'\bImam\b': 'Ee-maam', r'\bimam\b': 'ee-maam',
}

def spoken(text):
    t = text.replace('...', '… ').replace('—', ', ').replace('–', ', ')
    for k, v in SAY.items(): t = re.sub(k, v, t)
    if t.isupper() and len(t) > 4: t = t.capitalize()
    t = t.lstrip(', ')
    return t.strip()

def key(sp, text):  # FNV-1a 32 over UTF-16 code units, same as js/voice.js
    h = 0x811c9dc5
    b = (sp + '|' + text).encode('utf-16-le')
    for i in range(0, len(b), 2):
        h ^= b[i] | (b[i + 1] << 8); h = (h * 0x01000193) & 0xffffffff
    return f'{h:08x}'

lines = json.loads(subprocess.run([sys.executable, '-I', str(ROOT / 'tools/voice_lines.py')], capture_output=True, check=True).stdout.decode('utf-8'))['lines']
lines = [l for l in lines if l['sp'] in CAST and (not ONLY or l['sp'] == ONLY)]
out = ROOT / 'voice'; out.mkdir(exist_ok=True)
mf = out / 'manifest.json'
manifest = json.loads(mf.read_text()) if mf.exists() else {}
k = Kokoro(KDIR + '/models/kokoro-v1.0.onnx', KDIR + '/models/voices-v1.0.bin')
styles = {}
def style(v):
    if isinstance(v, str): return v
    kk = json.dumps(v, sort_keys=True)
    if kk not in styles: styles[kk] = sum(k.get_voice_style(n) * w for n, w in v.items())
    return styles[kk]

made = 0
for l in lines:
    kk = key(l['sp'], l['text']); f = out / (kk + '.mp3')
    if f.exists() and kk in manifest and not ONLY: continue
    v, spd = CAST[l['sp']]
    a, sr = k.create(spoken(l['text']), voice=style(v), speed=spd, lang='en-us')
    # trim the silence Kokoro leaves around a line, then keep a short, even pad
    on = np.flatnonzero(np.abs(a) > 0.02 * float(np.max(np.abs(a)) or 1))
    if len(on): a = a[max(0, on[0] - int(sr * 0.02)):on[-1] + int(sr * 0.06)]
    radio = l['sp'] == 'Dispatch'
    a = np.concatenate([np.zeros(int(sr * (0.01 if radio else 0.05)), np.float32), a, np.zeros(int(sr * (0.04 if radio else 0.12)), np.float32)])
    pk = float(np.max(np.abs(a))) or 1.0
    pcm = (np.clip(a * (0.89 / pk), -1, 1) * 32767).astype(np.int16)
    enc = lameenc.Encoder(); enc.set_bit_rate(48); enc.set_in_sample_rate(sr); enc.set_channels(1); enc.set_quality(2)
    f.write_bytes(enc.encode(pcm.tobytes()) + enc.flush())
    manifest[kk] = round(len(a) / sr, 2); made += 1
    if made % 20 == 0: print(made, 'made', flush=True); mf.write_text(json.dumps(manifest, separators=(',', ':')))
# drop clips for lines that no longer exist
live = {key(l['sp'], l['text']) for l in json.loads(subprocess.run([sys.executable, '-I', str(ROOT / 'tools/voice_lines.py')], capture_output=True, check=True).stdout.decode('utf-8'))['lines']}
for kk in list(manifest):
    if kk not in live: manifest.pop(kk); (out / (kk + '.mp3')).unlink(missing_ok=True)
mf.write_text(json.dumps(manifest, separators=(',', ':')))
print('made', made, 'total', len(manifest))
