/* What a named line of a plan is made of, for the 3D view's look inside.

   A plan line is either a thing ("Peanut butter") or a kind of thing ("Daily
   snacks"). A bin of peanut butter holds peanut butter, and that is all there
   is to say. A bin of daily snacks opened up should not be five of the same
   blank carton, but the plan never said what the snacks are. So a line that is
   only a kind answers with a few typical things, marked `example`, and every
   place that shows them says they are examples and not something read off
   anybody's photo.

   A rule matches the whole name, so "Snack bars" is a thing and stays one.
   A name
   whose words do not say what it looks like carries the kind to draw
   (three/itemKinds.js) after a colon. */

const KINDS = [
  // Pantry.
  [/(?:daily |everyday |kids )?snacks?/, ['Crackers', 'Snack bars', 'Popcorn', 'Fruit snacks', 'Cookies']],
  [/breakfast(?: items| foods?)?/, ['Pancake mix', 'Cereal:container', 'Oatmeal:container', 'Syrup', 'Granola']],
  [/coffee(?: (?:&|and|or) tea)?(?: supplies| station)?/, ['Coffee', 'Tea', 'Coffee creamer', 'Honey jar']],
  [/cann?ed (?:goods?|foods?)|cans/, ['Canned beans', 'Canned tomatoes', 'Canned corn', 'Canned soup']],
  [/pastas?(?: (?:&|and) (?:grains?|rice))?|grains?|dry goods/, ['Pasta', 'Spaghetti', 'Rice', 'Quinoa', 'Couscous']],
  [/dinner ingredients|dinner staples/, ['Taco kit:container', 'Broth:container', 'Pasta sauce jar', 'Rice', 'Breadcrumbs']],
  [/bulk (?:overflow|items|goods|food)|overflow/, ['Cereal:container', 'Paper towels:container', 'Rice', 'Water bottles']],
  [/spices?|seasonings?|herbs? (?:&|and) spices/, ['Paprika:can', 'Cumin:can', 'Oregano:can', 'Cinnamon:can', 'Garlic:can']],
  [/sauces?(?: (?:&|and) condiments)?|condiments?|oils? (?:&|and) (?:vinegars?|sauces)/, ['Soy sauce', 'Hot sauce', 'Olive oil', 'Vinegar', 'Ketchup']],
  [/small packets?|packets?/, ['Taco seasoning:container', 'Gravy mix:container', 'Yeast:container', 'Drink mix:container']],
  [/baking(?: supplies| items| ingredients)?/, ['Flour', 'Sugar', 'Baking soda:container', 'Vanilla bottle', 'Chocolate chips']],
  [/(?:backup )?paper goods|bulk paper/, ['Paper towels:container', 'Napkins:container', 'Toilet paper:container', 'Tissues:container']],
  [/party supplies/, ['Paper plates:dish', 'Candles:container', 'Napkins:container', 'Party cups:container']],
  [/rarely used(?: items)?/, ['Fondue set:container', 'Cake stand:container', 'Holiday platter:container']],
  // Cabinets and drawers.
  [/food storage|containers (?:&|and) lids|spare containers/, ['Large container', 'Medium container', 'Small container', 'Lids:container']],
  [/serving dishes/, ['Serving bowl', 'Platter dish', 'Casserole dish']],
  [/everyday utensils|utensils|silverware/, ['Forks:tool', 'Spoons:tool', 'Knives:tool']],
  [/cooking tools|cooking utensils/, ['Spatula:tool', 'Whisk:tool', 'Ladle:tool', 'Tongs:tool']],
  [/measuring tools/, ['Measuring cup:tool', 'Measuring spoon:tool']],
  [/sharp tools|knives/, ['Chef knife:tool', 'Paring knife:tool', 'Scissors', 'Peeler:tool']],
  [/foil (?:&|and) wraps?|wraps?/, ['Foil', 'Plastic wrap', 'Parchment', 'Zip bags']],
  [/picnic ware/, ['Picnic plates:container', 'Picnic cups:container', 'Cooler bag']],
  // Fridge and freezer.
  [/drinks?|beverages?/, ['Juice', 'Water bottle', 'Milk', 'Soda cans']],
  [/ready to eat/, ['Yogurt:container', 'Cut fruit:container', 'Hummus:container', 'Cheese:container']],
  [/leftovers(?: bin)?/, ['Soup container', 'Pasta container', 'Rice container']],
  [/dairy(?: (?:&|and) eggs)?|eggs (?:&|and) dairy/, ['Egg carton', 'Butter:container', 'Cheese:container', 'Yogurt']],
  [/raw meat(?: (?:&|and) fish)?|meats?(?: (?:&|and) fish)?/, ['Chicken meat', 'Ground meat', 'Salmon:food']],
  [/leafy greens|greens/, ['Lettuce', 'Spinach:produce', 'Kale:produce', 'Fresh herbs']],
  [/fruits?/, ['Apples', 'Berries', 'Grapes', 'Lemons']],
  [/vegetables?|veggies|produce|fruits? (?:&|and) (?:vegetables|veggies)/, ['Carrots', 'Tomatoes', 'Broccoli', 'Peppers']],
  [/frozen vegetables/, ['Frozen peas:food', 'Frozen corn:food', 'Frozen broccoli:food']],
  [/frozen (?:meals|foods?)/, ['Frozen pizza:food', 'Frozen burrito:food', 'Frozen lasagna:food']],
  // Closet and dresser.
  [/accessories/, ['Scarf:linen', 'Gloves:linen', 'Sunglasses case:container', 'Watch box']],
  [/belts (?:&|and) scarves/, ['Belt:tool', 'Scarf:linen']],
  [/bags (?:&|and) purses|bags/, ['Tote bag', 'Handbag:container', 'Clutch purse']],
  [/daily tray/, ['Wallet', 'Keys', 'Watch box']],
  [/seasonal (?:boxes|bins|items)/, ['Winter hats:container', 'Gloves:container', 'Swimwear:container']],
  // Bathroom and linen.
  [/(?:daily )?skincare/, ['Cleanser:bottle', 'Moisturizer:bottle', 'Sunscreen:bottle', 'Serum:bottle']],
  [/makeup|cosmetics/, ['Foundation:bottle', 'Mascara:bottle', 'Lip color:bottle']],
  [/hair accessories/, ['Hair ties', 'Hair clips', 'Headbands']],
  [/hair tools/, ['Hair brush:tool', 'Hair dryer:tool', 'Curling iron:tool']],
  [/first[- ]aid(?: overflow| supplies| kit)?/, ['Bandages', 'Gauze', 'Thermometer', 'Medical tape:container']],
  [/cleaning (?:sprays|supplies|products)|cleaners?/, ['Glass cleaner', 'Bathroom cleaner', 'All-purpose spray']],
  [/chemical refills/, ['Soap refill', 'Cleaner refill', 'Bleach bottle']],
  [/backstock|toiletry backstock|toiletries/, ['Toothpaste:container', 'Bar soap:container', 'Shampoo bottle', 'Floss:container']],
  // Garage and workbench.
  [/spray products/, ['Spray paint:bottle', 'Lubricant:bottle', 'Bug spray']],
  [/solvents (?:&|and) cleaners/, ['Mineral spirits:bottle', 'Degreaser:bottle', 'Wood cleaner']],
  [/paints? (?:&|and) (?:stains?|supplies)/, ['Wall paint', 'Wood stain:can', 'Primer paint']],
  [/automotive supplies/, ['Motor oil:container', 'Car wax:container', 'Wiper fluid bottle']],
  [/hand tools/, ['Hammer', 'Screwdriver', 'Wrench', 'Pliers:tool']],
  [/power tools|(?:go-to|heavy) power tools/, ['Drill:tool', 'Sander:tool', 'Circular saw:tool']],
  [/garden tools/, ['Trowel:tool', 'Pruner:tool', 'Hand fork:tool']],
  [/hardware organizer|screws (?:&|and) fasteners|hardware/, ['Screws:tool', 'Nails:tool', 'Wall anchors:tool']],
  [/tape,? (?:glue,? utility|(?:&|and) adhesives)/, ['Duct tape', 'Painter tape:tool', 'Packing tape']],
  [/batteries (?:&|and) cords/, ['AA batteries', 'Charging cable', 'Extension cord']],
  [/safety gear/, ['Work gloves:linen', 'Safety glasses case:container', 'Dust masks:container']],
  [/sports equipment/, ['Sports balls:container', 'Rackets bag', 'Helmet:container']],
  [/holiday boxes|seasonal lights/, ['String lights:container', 'Ornaments:container', 'Garland:container']],
].map(([re, names]) => [new RegExp(`^(?:${re.source})$`, 'i'), names.map(n => {
  const [name, kind = null] = n.split(':');
  return { name, kind };
})]);

/**
 * @param {string} name a plan line's item name
 * @returns {{ example: boolean, things: Array<{ name: string, kind: string|null }> }}
 *   `kind` is what to draw where the name alone does not say it (a jar of
 *   paprika). `example` is true when the things are typical ones and not the
 *   plan's own.
 */
export function contentsFor(name) {
  const text = String(name || '').replace(/\s+/g, ' ').trim();
  const hit = KINDS.find(([re]) => re.test(text));
  return hit ? { example: true, things: hit[1].map(t => ({ ...t })) }
    : { example: false, things: [{ name: text, kind: null }] };
}
