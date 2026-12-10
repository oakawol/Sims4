// Joshi Jewellery & Craft Market (building id 'poha') catalogue.
// Jewellery is giftable: giving a piece raises affection/trust by value.
export const JEWELLERY_ITEMS: Record<string,{name:string;price:number;affection:number}> = {
  wedding_ring:{name:'Wedding ring',price:2500,affection:12},
  gold_ring:{name:'Gold ring',price:1800,affection:9},
  mangalsutra:{name:'Mangalsutra',price:2200,affection:11},
  necklace:{name:'Gold necklace (haar)',price:3500,affection:14},
  earrings:{name:'Jhumke earrings',price:900,affection:6},
  bangles:{name:'Gold bangles (choodiyan)',price:700,affection:5},
  bracelet:{name:'Bracelet',price:1200,affection:7},
};
export const JEWELLERY_IDS=Object.keys(JEWELLERY_ITEMS);
export const isJewellery=(item:string)=>item in JEWELLERY_ITEMS;
