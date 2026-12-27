"""Anonymised before/after pairs for independent rating. Needs Pillow and numpy.

blind.py <pictures folder> <output folder>
Adds two unchanged controls and two slimmed controls. The key goes next to the output folder, not in it.
"""
import json, os, random, sys
import numpy as np
from PIL import Image

root, out = sys.argv[1:3]
here = os.path.dirname(os.path.abspath(__file__))
cases = json.load(open(f'{here}/cases.json'))['edits']
repeats = json.load(open(f'{here}/settings.json'))['repeats']
FACE = {'p1': (.39, .01, .66, .26), 'p2': (.36, 0, .64, .21), 'p3': (.28, 0, .62, .24),
        'p4': (.30, 0, .60, .21), 'p5': (.38, .01, .70, .24), 'p6': (.30, .03, .62, .26)}
CENTER = {'p2': .5, 'p6': .5}


def slim(im, cx, amount=.12, half=.24):
    """Pull the body towards its vertical axis below the head."""
    a = np.asarray(im); h, w = a.shape[:2]; x = np.arange(w) / w; o = np.empty_like(a)
    for y in range(h):
        k = amount * np.clip((y / h - .2) / .1, 0, 1)
        d = (x - cx) / half
        src = np.where(abs(d) < 1, cx + half * d * (1 + k * (1 - d ** 2)), x)
        o[y] = a[y, np.clip((src * w).round().astype(int), 0, w - 1)]
    return Image.fromarray(o)


items = []
for setting in ('cheap', 'better'):
    for case in (c for c in cases if not c.startswith('dev')):
        names = [f'{case}__{setting}'] + [f'{case}__{setting}_r{r}' for r in (2, 3) if case in repeats]
        items += [(n, cases[case]['photo'], cases[case]['ask'], None) for n in names]
items += [('control-same-p3', 'p3', 'Change nothing.', 'same'), ('control-same-p6', 'p6', 'Change nothing.', 'same'),
          ('control-slim-p2', 'p2', 'Change nothing.', 'slim'), ('control-slim-p6', 'p6', 'Change nothing.', 'slim')]
random.Random(26).shuffle(items)
os.makedirs(out, exist_ok=True)
key, asks = {}, {}
for i, (name, photo, ask, control) in enumerate(items, 1):
    before = Image.open(f'{root}/photos/{photo}.jpg').convert('RGB')
    after = before if control == 'same' else slim(before, CENTER[photo]) if control else Image.open(f'{root}/{name}.png').convert('RGB')
    sheet = Image.new('RGB', (1516, 1510), 'white')
    for j, im in enumerate((before, after)):
        sheet.paste(im.resize((750, 1000), Image.LANCZOS), (j * 766, 0))
        w, h = im.size; b = FACE[photo]
        face = im.crop((int(b[0] * w), int(b[1] * h), int(b[2] * w), int(b[3] * h)))
        face.thumbnail((750, 500), Image.LANCZOS) if face.height > 500 else None
        face = face.resize((round(face.width * 500 / face.height), 500), Image.LANCZOS)
        sheet.paste(face, (j * 766 + (750 - face.width) // 2, 1010))
    code = f'q{i:02d}'
    sheet.save(f'{out}/{code}.jpg', quality=92)
    key[code] = name; asks[code] = ask
json.dump(asks, open(f'{out}/asks.json', 'w'), ensure_ascii=False, indent=1)
json.dump(key, open(f'{root}/blind-key.json', 'w'), indent=1)
print(len(key))
