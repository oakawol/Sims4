# Character sprite sheets (optional)

Drop PNGs here to replace the procedural pixel-art characters:

- `character_base.png` — required to activate PNG mode
- `hair_sheet.png` — optional overlay layer
- `outfit_sheet.png` — optional overlay layer

Layout: 4 columns (idle, step-left, idle, step-right) x 4 rows
(Down, Right, Up, Left). Frame 16x32 (sheet 64x128) or 32x32
(sheet 128x128). Rendered nearest-neighbour, no smoothing.

Palette tinting per NPC: paint template areas with sentinel colours
(any shade; shading is preserved):
skin `#00FFFF`, hair `#FF00FF`, shirt `#FFFF00`, pants `#00FF00`,
accent `#FF8000`. All other colours stay exactly as drawn, so role
uniforms (police khaki, doctor coat, delivery jacket) come from the
actor palette automatically. `character_base.template.png` shows the
sentinel layout — copy/rename it to `character_base.png` to try it.

No PNG here = built-in Stardew-style procedural pixel art.
