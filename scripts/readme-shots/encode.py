"""Encode README screenshots as lossless palette WebP (small, sharp UI text)."""
import pathlib, sys
from PIL import Image

src = pathlib.Path(sys.argv[1]); dst = pathlib.Path(sys.argv[2]); dst.mkdir(parents=True, exist_ok=True)
for p in sorted(src.glob('*.png')):
    im = Image.open(p).convert('RGB').quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    out = dst / (p.stem + '.webp')
    im.save(out, 'WEBP', lossless=True, method=6)
    print(f'{out.name}\t{out.stat().st_size}')
