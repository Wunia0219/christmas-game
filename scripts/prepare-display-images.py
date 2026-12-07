"""Regenerate the small runtime illustrations; normal builds use the committed WebPs."""
from pathlib import Path
from PIL import Image
root = Path(__file__).resolve().parents[1] / 'assets'
for name in ('walk', 'warm-hands', 'watch-snow'):
    directory = root / 'sprites' / 'deer'
    with Image.open(directory / (name + '.webp')) as image:
        # Keep each frame isolated during resampling so neighbouring frames cannot bleed.
        cols, rows = image.width // 256, image.height // 256
        sheet = Image.new('RGBA', (cols*128, rows*128))
        for y in range(rows):
            for x in range(cols):
                cell = image.crop((x*256, y*256, (x+1)*256, (y+1)*256))
                sheet.paste(cell.resize((128,128), Image.Resampling.LANCZOS), (x*128,y*128))
        sheet.save(directory / (name + '-128.webp'), quality=90, method=6)
with Image.open(root / 'backgrounds/lobby-dongshi-winter.webp') as image:
    image.save(root / 'backgrounds/lobby-winter-display.webp', quality=92, method=6)
