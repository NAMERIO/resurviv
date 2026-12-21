import type { AtlasDef } from "../atlasDefs";
import { BuildingSprites } from "./buildings";

export const SnowAtlas: AtlasDef = {
    compress: true,
    images: [
        ...BuildingSprites.greenhouse_aged,
        ...BuildingSprites.bunker_chrys_aged,

        "map/map-plane-01x.svg",

        "map/map-airdrop-01x.svg",
        "map/map-airdrop-02x.svg",

        "map/map-bush-01x.svg",

        "map/map-chest-03x.svg",
        "map/map-chute-01x.svg",

        "particles/part-snow-01.svg",
        "particles/part-snow-footprint.svg",

        "map/map-crate-01x.svg",
        "map/map-crate-02x.svg",
        "map/map-crate-03x.svg",

        "map/map-case-meteor-01.svg",
        "map/map-case-meteor-res-01.svg",

        "map/map-snow-01.svg",
        "map/map-snow-02.svg",
        "map/map-snow-03.svg",
        "map/map-snow-04.svg",
        "map/map-snow-05.svg",
        "map/map-snow-06.svg",

        "map/map-stone-01x.svg",
        "map/map-stone-03x.svg",
        "map/map-stone-04x.svg",
        "map/map-stone-res-01x.svg",
        "map/map-stone-res-02x.svg",

        "map/map-table-01x.svg",
        "map/map-table-02x.svg",
        "map/map-table-03x.svg",

        "map/map-tree-04h.svg",
        "map/map-tree-10.svg",
        "map/map-tree-11.svg",

        "map/map-woodpile-03.svg",
        "map/map-woodpile-res-03.svg",

        "map/map-tree-07.svg",

        // Saloon
        "map/map-building-saloon-floor-01.svg",
        "map/map-building-saloon-ceiling-01.svg",
        "map/map-building-saloon-ceiling-02.svg",
        "map/map-building-saloon-cellar-01.svg",
    ],
};
