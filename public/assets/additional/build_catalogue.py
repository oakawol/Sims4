"""Reproducible crops/atlas of downloaded free game art. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw
import json
import shutil

ROOT = Path(__file__).resolve().parent
LIME = ROOT / 'limezu-modern-interiors-free' / 'Modern tiles_Free'
OUT = ROOT / 'curated'
OUT.mkdir(exist_ok=True)
SHEET = Image.open(LIME / 'Interiors_free/16x16/Interiors_free_16x16.png').convert('RGBA')

# Rectangles are in original 16px grid units; preserve entire multi-tile objects.
PROPS = {
    'table-wood': (1,10,3,3), 'table-gold': (6,10,3,3),
    'table-coffee': (7,13,3,2), 'stool-round': (6,13,1,1),
    'nightstand': (11,10,1,2), 'food-plate': (11,12,1,1), 'food-meal': (12,14,1,1),
    'grocery-shelf': (5,14,2,4), 'grocery-fridge': (2,18,4,3),
    'sofa-rose': (8,18,2,2), 'rug-red': (7,15,4,3), 'rug-gold': (13,11,3,4),
    'chair-wood': (2,21,1,2), 'chair-blue': (3,21,1,2), 'chair-cream': (4,21,1,2),
    'window-curtains': (4,24,3,2), 'window-red': (7,24,2,2),
    'painting-green': (0,23,2,1), 'painting-blue': (0,25,2,1),
    'desk-book': (5,36,2,2), 'desk-writing': (4,36,1,2), 'desk-green': (10,38,2,2),
    'blackboard': (10,40,2,2), 'locker': (12,40,1,2), 'globe': (13,36,1,2),
    'plant-fern': (10,44,2,3), 'plant-small': (12,45,1,2), 'plant-palm': (13,44,2,3),
    'armchair-purple': (4,46,1,2), 'sofa-purple': (2,45,2,1),
    'dresser-mirror': (2,48,2,3), 'wardrobe-wood': (7,48,2,3),
    'wardrobe-mirror': (9,49,2,2), 'wardrobe-white': (11,49,2,2),
    'bench-light': (2,51,2,2), 'counter-rattan': (3,55,2,2),
    'basket-produce': (0,53,1,2), 'basket-fruit': (1,53,1,2), 'basket-flowers': (2,53,1,2),
    'lamp-red': (11,53,1,3), 'lamp-blue': (12,53,1,3),
    'bookshelf-green': (10,68,2,3),
    'bookshelf-gold': (12,68,2,3), 'bookshelf-red': (14,68,2,3),
    'bookcase-short': (10,71,2,3), 'map-wall': (10,66,2,2),
    'sofa-blue': (1,72,3,2), 'sofa-white': (4,72,3,2), 'sofa-tan': (7,72,3,2),
    'armchair-blue': (1,74,1,2), 'armchair-white': (4,74,1,2),
    'chair-office': (3,74,1,2), 'cushion-blue': (12,74,1,1),
    'fireplace': (4,68,2,3),
}

# The earlier teal crops were roller shutters, not beds. These original pixel
# sprites explicitly show a pillow, mattress, quilt and frame. They are not
# derived from LimeZu and remain reproducible alongside the downloaded crops.
def original_bed(hospital=False):
    image = Image.new('RGBA', (32,56))
    d = ImageDraw.Draw(image)
    def r(x,y,w,h,c): d.rectangle((x,y,x+w-1,y+h-1),fill=c)
    if hospital:
        r(2,4,28,48,'#495e66'); r(3,1,26,6,'#becdd0')
        r(5,3,22,5,'#e4ebdf'); r(4,8,24,42,'#a8bab7')
        r(5,8,22,40,'#f3f0d9'); r(7,10,18,10,'#fffcef')
        r(8,11,16,7,'#ecefe2'); r(7,20,18,27,'#6ca9a5')
        r(8,21,16,4,'#9acac0'); r(24,24,1,20,'#4f8988')
        r(1,23,3,23,'#c1cecb'); r(28,23,3,23,'#c1cecb')
        r(1,23,3,2,'#eff2df'); r(28,23,3,2,'#eff2df')
        r(4,50,24,3,'#bbc9c5'); r(5,54,4,2,'#354c55'); r(23,54,4,2,'#354c55')
    else:
        r(1,3,30,50,'#594533'); r(2,2,28,7,'#a6794f')
        r(4,3,24,2,'#cda071'); r(4,6,24,3,'#86603e')
        r(3,9,26,40,'#f1dfb8'); r(4,10,24,37,'#e9e2c6')
        r(6,11,20,10,'#fff6d9'); r(7,12,18,7,'#f9f0d7')
        r(6,20,20,2,'#cfc7ab'); r(4,23,24,25,'#458b88')
        r(5,24,22,4,'#72b1a2'); r(5,28,1,18,'#61a39a')
        r(25,28,2,18,'#357775'); r(6,46,19,2,'#397a77')
        for x,y in [(9,32),(17,33),(11,40),(21,41)]:
            r(x,y,2,2,'#69a59b')
        r(2,49,28,5,'#9d7048'); r(3,49,26,2,'#c59562')
        r(3,54,4,2,'#624630'); r(25,54,4,2,'#624630')
    return image

def original_counter():
    image=Image.new('RGBA',(32,32)); d=ImageDraw.Draw(image)
    d.rectangle((0,6,31,28),fill='#734e37')
    d.rectangle((1,7,30,26),fill='#ae7950')
    d.rectangle((1,15,30,17),fill='#8e5e40')
    d.rectangle((3,19,13,25),outline='#c29462')
    d.rectangle((17,19,28,25),outline='#c29462')
    d.rectangle((0,4,31,12),fill='#d5c6a3')
    d.rectangle((1,4,30,5),fill='#f5e6bc')
    d.rectangle((1,11,30,13),fill='#b2a07f')
    return image

images = {'bed-teal': original_bed(), 'bed-hospital': original_bed(True), 'counter-light': original_counter()}

for name,image in images.items(): image.save(OUT / f'{name}.png')

for name, (x,y,w,h) in PROPS.items():
    image = SHEET.crop((x*16,y*16,(x+w)*16,(y+h)*16))
    image.save(OUT / f'{name}.png')
    images[name] = image

# One small atlas means detailed interiors do not create dozens of HTTP requests.
atlas_width = 512
placements, x, y, line_height = {}, 0, 0, 0
for name,image in images.items():
    if x + image.width + 2 > atlas_width:
        x, y, line_height = 0, y + line_height + 2, 0
    placements[name] = (x,y,image.width,image.height)
    x += image.width + 2
    line_height = max(line_height, image.height)
atlas = Image.new('RGBA',(atlas_width,y+line_height+2))
frames = {}
for name,(x,y,w,h) in placements.items():
    atlas.alpha_composite(images[name],(x,y))
    frames[name] = {'frame': {'x':x,'y':y,'w':w,'h':h}, 'rotated':False, 'trimmed':False, 'spriteSourceSize':{'x':0,'y':0,'w':w,'h':h}, 'sourceSize':{'w':w,'h':h}}
atlas.save(OUT/'interiors.png')
(OUT/'interiors.json').write_text(json.dumps({'frames':frames,'meta':{'image':'interiors.png','size':{'w':atlas.width,'h':atlas.height},'scale':'1'}},indent=2),encoding='utf-8')

# Keep runtime paths simple, with no spaces, and preserve the original license.
for name in ['Adam','Alex','Amelia','Bob']:
    for action in ['run','idle','idle_anim','sit','sit2','sit3','phone']:
        original = LIME/'Characters_free'/f'{name}_{action}_16x16.png'
        shutil.copyfile(original, OUT/f'{name.lower()}-{action}.png')
shutil.copyfile(LIME/'LICENSE.txt',OUT/'LIMEZU-LICENSE.txt')
shutil.copyfile(LIME/'Interiors_free/16x16/Room_Builder_free_16x16.png', OUT/'room-builder.png')

# A labelled contact sheet is also useful when adding another authored room.
cell_w, cell_h, columns = 128, 134, 8
rows=(len(images)+columns-1)//columns
catalogue=Image.new('RGB',(columns*cell_w,rows*cell_h),'#263942')
draw=ImageDraw.Draw(catalogue)
for index,(name,image) in enumerate(images.items()):
    cx,cy=(index%columns)*cell_w,(index//columns)*cell_h
    scale=min(2,112/max(image.width,image.height))
    shown=image.resize((int(image.width*scale),int(image.height*scale)),Image.Resampling.NEAREST)
    catalogue.paste(shown,(cx+(cell_w-shown.width)//2,cy+5),shown)
    draw.text((cx+4,cy+114),name,fill='#f5e5bd')
catalogue.save(ROOT/'interiors-catalogue.png')

manifest={
  'interiors':{'texture':'/assets/additional/curated/interiors.png','atlas':'/assets/additional/curated/interiors.json','license':'non-commercial only; LimeZu FREE v2.2','frames':list(images)},
  'characters':{'path':'/assets/additional/curated/{adam,alex,amelia,bob}-{action}.png','frameWidth':16,'frameHeight':32,'runFrames':{'right':[0,5],'up':[6,11],'left':[12,17],'down':[18,23]},'idleFrames':{'right':0,'up':1,'left':2,'down':3},'sitFrameWidth':32,'sitFrameHeight':32,'sitFrames':{'right':[0,5],'left':[6,11]}},
  'tilepacks':[
    {'key':'modern-city','path':'/assets/additional/roguelike-modern-city/Tilemap/tilemap_packed.png','frameWidth':16,'frameHeight':16,'columns':37,'spacing':0,'license':'CC0','selectedFrames':{'bin-gray':496,'bin-brown':497,'utility-box':519,'traffic-light':520,'hydrant':533,'mailbox':587,'bin-green':624,'crate':625}},
    {'key':'tiny-town','path':'/assets/additional/tiny-town/Tilemap/tilemap_packed.png','frameWidth':16,'frameHeight':16,'columns':12,'spacing':0,'license':'CC0','selectedFrames':{'flowers':2,'mushrooms':29,'cart':57,'bucket':130,'water-bucket':131}},
    {'key':'tiny-dungeon','path':'/assets/additional/tiny-dungeon/Tilemap/tilemap_packed.png','frameWidth':16,'frameHeight':16,'columns':12,'spacing':0,'license':'CC0','selectedFrames':{'barrel':54,'pot':55,'crate':75}},
    {'key':'roguelike-rpg','path':'/assets/additional/roguelike-rpg-pack/Spritesheet/roguelikeSheet_transparent.png','frameWidth':16,'frameHeight':16,'columns':57,'spacing':1,'license':'CC0','selectedFrames':{'chair':191,'dresser':209,'stool':239,'bowl':259}},
  ],
  'originalFrames':['bed-teal','bed-hospital','counter-light'],
  'cropGrid':{name:{'x':r[0],'y':r[1],'w':r[2],'h':r[3]} for name,r in PROPS.items()}
}
(ROOT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8')
print(f'Built {len(images)} interior props, 28 character sheets, atlas {atlas.size}; manifest.json ready.')
