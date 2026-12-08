/** One artwork source for restaurant menus, inventory and physical table service. */
export const FOOD_ART_PATHS: Readonly<Record<string, string>> = {
  poha:'/assets/food/poha.svg', jalebi:'/assets/food/jalebi.svg', thali:'/assets/food/thali.svg',
  dosa:'/assets/food/dosa.svg', idli:'/assets/food/idli.svg', noodles:'/assets/food/noodles.svg',
  friedrice:'/assets/food/friedrice.svg', pizza:'/assets/food/pizza.svg', pasta:'/assets/food/pasta.svg',
  samosa:'/assets/food/samosa.svg', paneer_tikka:'/assets/food/paneer_tikka.svg', biryani:'/assets/food/biryani.svg',
  gulab_jamun:'/assets/food/gulab_jamun.svg', chai:'/assets/food/chai.svg', coffee:'/assets/food/coffee.svg',
  water:'/assets/food/water.svg', nimbupani:'/assets/food/nimbupani.svg', lassi:'/assets/food/lassi.svg',
};

export const foodTextureKey = (item: string): string => `food-${item}`;
