# Game art sources and licenses

The present build is a private, **non-commercial game prototype**. The LimeZu FREE artwork listed below is licensed for non-commercial use only. A commercial release must replace those assets or obtain the appropriate paid license from the author. No paid assets have been downloaded.

| Pack | Author / official source | License | Game usage |
| --- | --- | --- | --- |
| RPG Urban Pack | [Kenney](https://kenney.nl/assets/rpg-urban-pack) | CC0 | Town buildings, road and exterior details |
| Roguelike Modern City | [Kenney](https://kenney.nl/assets/roguelike-modern-city) | CC0 | Utility boxes, street details, urban decorations |
| Roguelike/RPG Pack | [Kenney, with Lynn Evers](https://kenney.nl/assets/roguelike-rpg-pack) | CC0 | Interior ornaments and terrain details |
| Tiny Town | [Kenney](https://kenney.nl/assets/tiny-town) | CC0 | Gardens, vegetation, public-space accents |
| Tiny Dungeon | [Kenney](https://kenney.nl/assets/tiny-dungeon) | CC0 | Pots, storage and small interior decorations |
| Modern Interiors FREE v2.2 | [LimeZu](https://limezu.itch.io/moderninteriors) | **Non-commercial use and editing only** | Animated adult character bases, detailed furniture, room materials |
| Original Indore Life supplements | This project | Project-original | Indore-specific signs, functional props, animals and missing animation details |
| MetroCity Free Top Down Character Pack + Update 2.0 | [JIK-A-4](https://jik-a-4.itch.io/metrocity-free-topdown-character-pack) | CC0 1.0 Universal | Animated town residents: police, firefighters, office workers, medical staff, service workers, civilians and the mandir pujari (saffron kurta/dhoti/tilak details drawn by the project on the CC0 sheet) |

Original author license files remain inside each pack directory. LimeZu's exact FREE license is also copied to `additional/curated/LIMEZU-LICENSE.txt`.

`additional/manifest.json` describes runtime spritesheet sizes and frames. `additional/interiors-catalogue.png` labels curated furniture. `additional/build_catalogue.py` reproduces the cropped furniture atlas from the original downloaded free sheet.

Kenney CC0 permits personal and commercial use and modification without mandatory attribution; credit is retained here. LimeZu's FREE license explicitly prohibits commercial use, including edited versions, and prohibits editing and reselling the sprites.

The packs were obtained through their official public free download flows on 7 December 2026. Itch.io's Modern Interiors download used only the file labelled `Modern_Interiors_Free_v2.2.zip`; full paid packs and generators are not included.


## Additional December 8 assets

Four further Kenney CC0 packs are catalogued in additional/newpack/ASSET-LICENSES.md and additional/newpack/manifest.json: Roguelike Interior, Tiny Farm, Generic Items, and Pixel Platformer Food Expansion. Generic Items supplies selected phone shop icons. The other source sprites are available for future world art; importing a pack does not imply every sprite appears in the scene.

Kenney Interface Sounds and Impact Sounds are retained under audio/ with their own original licenses and audio/ADDITIONAL-AUDIO-LICENSES.md; existing runtime vehicle/music audio remains separately documented.

Noto Sans and Noto Sans Devanagari are self-hosted under fonts/ for phone text. Both use SIL OFL 1.1; the original license files and font-source manifest are retained in that directory.

MetroCity was downloaded through the author's official free download flow on December 8. Original archives and sheets, source details and the license reference are retained in `additional/metrocity/`. The game combines the new bodies, hairstyles and uniform layers at runtime, with khaki police recoloring and small project-original medical/chef details. Both world characters and their phone portraits use the same composed appearance. Player characters retain their existing LimeZu art.
