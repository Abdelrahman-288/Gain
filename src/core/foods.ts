import type { Food, FoodData, Group, Meal } from '../shared/food'

const CODES: Record<string, Group> = { d: 'dairy', g: 'gluten', e: 'egg', n: 'nuts', p: 'peanut', f: 'fish', s: 'shellfish', y: 'soy', q: 'sesame', k: 'pork', b: 'beef', c: 'poultry', l: 'lamb', h: 'honey' }

/** id | name | kcal per 100 g | protein per 100 g | groups | usual pack in grams. As bought: raw, dry or drained. Never change an id: it is stored. */
const LIST = `
chicken-breast|Chicken breast|120|22.5|c|500
chicken-thigh|Chicken thigh, no skin|121|19.7|c|500
whole-chicken|Whole chicken, with skin|215|18.6|c|1500
chicken-mince|Chicken mince|143|17.4|c|500
turkey-breast|Turkey breast|114|23.7|c|500
turkey-mince|Turkey mince|148|19.7|c|500
beef-mince-lean|Beef mince, 5% fat|131|21|b|500
beef-mince|Beef mince, 20% fat|254|17.2|b|500
beef-steak|Beef steak, sirloin|201|20.3|b|250
beef-stew|Stewing beef, lean|128|21.8|b|500
beef-liver|Beef liver|135|20.4|b|400
lamb-mince|Lamb mince|282|16.6|l|500
lamb-leg|Lamb leg, lean|128|20.6|l|500
pork-loin|Pork loin, lean|143|21.4|k|500
pork-mince|Pork mince|263|16.9|k|500
ham|Ham, sliced|163|16.6|k|150
bacon|Bacon|417|12.6|k|200
salmon|Salmon|208|20.4|f|250
tuna-canned|Tuna in water, drained|116|25.5|f|110
sardines|Sardines in oil, drained|208|24.6|f|90
mackerel|Mackerel|205|18.6|f|250
cod|White fish, like cod|82|17.8|f|400
tilapia|Tilapia|96|20.1|f|400
prawns|Prawns|85|20.1|s|250
eggs|Eggs|143|12.6|e|600
egg-white|Egg white|52|10.9|e|500
milk-whole|Whole milk|61|3.2|d|1000
milk-semi|Semi-skimmed milk|50|3.3|d|1000
milk-skim|Skimmed milk|34|3.4|d|1000
greek-yoghurt-0|Greek yoghurt, 0% fat|59|10.2|d|500
greek-yoghurt|Greek yoghurt, full fat|97|9|d|500
yoghurt|Plain yoghurt|61|3.5|d|500
kefir|Kefir|43|3.8|d|1000
cottage-cheese|Cottage cheese, low fat|81|10.5|d|250
cheddar|Cheddar|403|22.9|d|250
mozzarella|Mozzarella|299|22.2|d|250
feta|Feta|264|14.2|d|200
parmesan|Parmesan|392|35.8|d|150
cream-cheese|Cream cheese|350|6.2|d|200
butter|Butter|717|0.9|d|250
whey|Protein powder, whey (optional)|385|75|d|1000
tofu|Tofu, firm|144|17.3|y|400
tempeh|Tempeh|192|20.3|y|250
edamame|Edamame, frozen|109|11.2|y|400
soy-milk|Soy milk|43|2.6|y|1000
lentils|Lentils, dry|352|24.6||500
red-lentils|Red lentils, dry|358|23.9||500
chickpeas-dry|Chickpeas, dry|378|20.5||500
chickpeas|Chickpeas, canned, drained|139|7.1||240
black-beans|Black beans, dry|341|21.6||500
kidney-beans|Kidney beans, canned, drained|124|8||240
white-beans|White beans, canned|114|7.3||400
fava-beans|Fava beans (ful), canned|71|5.5||400
split-peas|Split peas, dry|364|23.1||500
peas|Peas, frozen|77|5.2||750
hummus|Hummus|166|7.9|q|200
rice|White rice, dry|365|7.1||1000
rice-brown|Brown rice, dry|367|7.5||1000
oats|Oats|379|13.2|g|500
pasta|Pasta, dry|371|13|g|500
pasta-whole|Wholewheat pasta, dry|352|13.9|g|500
noodles|Egg noodles, dry|384|14.2|ge|250
bread-white|White bread|266|8.9|g|500
bread-whole|Wholewheat bread|252|12.5|g|500
pita|Pita bread|275|9.1|g|400
tortilla|Flour tortillas|312|8.2|g|370
bagel|Bagels|264|10.6|g|400
couscous|Couscous, dry|376|12.8|g|500
bulgur|Bulgur, dry|342|12.3|g|500
quinoa|Quinoa, dry|368|14.1||400
barley|Pearl barley, dry|352|9.9|g|500
flour|Wheat flour|364|10.3|g|1000
cornflakes|Cornflakes|357|7.5|g|500
granola|Granola|489|13.7|gn|400
rice-cakes|Rice cakes|387|8.2||100
potatoes|Potatoes|77|2.1||2000
sweet-potatoes|Sweet potatoes|86|1.6||1000
sweetcorn|Sweetcorn, canned|67|2.3||285
plantain|Plantain|122|1.3||1000
cassava|Cassava|160|1.4||1000
banana|Bananas|89|1.1||1000
apple|Apples|52|0.3||1000
orange|Oranges|47|0.9||1000
strawberries|Strawberries|32|0.7||400
blueberries|Blueberries|57|0.7||250
berries-frozen|Mixed berries, frozen|50|0.9||500
grapes|Grapes|69|0.7||500
mango|Mango|60|0.8||400
pineapple|Pineapple|50|0.5||1000
pear|Pears|57|0.4||1000
kiwi|Kiwis|61|1.1||500
watermelon|Watermelon|30|0.6||3000
dates|Dates|277|1.8||400
raisins|Raisins|299|3.1||500
avocado|Avocado|160|2||200
lemon|Lemons|29|1.1||300
broccoli|Broccoli|34|2.8||500
spinach|Spinach|23|2.9||300
tomatoes|Tomatoes|18|0.9||500
tomatoes-canned|Tomatoes, canned|21|1||400
tomato-paste|Tomato paste|82|4.3||140
onion|Onions|40|1.1||1000
garlic|Garlic|149|6.4||100
carrot|Carrots|41|0.9||1000
pepper|Peppers|31|1||500
cucumber|Cucumber|15|0.7||300
lettuce|Lettuce|15|1.4||300
mushrooms|Mushrooms|22|3.1||250
courgette|Courgette|17|1.2||500
aubergine|Aubergine|25|1||300
cauliflower|Cauliflower|25|1.9||800
green-beans|Green beans|31|1.8||400
cabbage|Cabbage|25|1.3||1000
veg-frozen|Mixed vegetables, frozen|64|3.3||750
olive-oil|Olive oil|884|0||900
vegetable-oil|Vegetable oil|884|0||900
almonds|Almonds|579|21.2|n|200
walnuts|Walnuts|654|15.2|n|200
cashews|Cashews|553|18.2|n|200
pistachios|Pistachios|560|20.2|n|200
peanuts|Peanuts|567|25.8|p|400
peanut-butter|Peanut butter|598|22.2|p|350
sunflower-seeds|Sunflower seeds|584|20.8||200
pumpkin-seeds|Pumpkin seeds|559|30.2||200
chia|Chia seeds|486|16.5||200
tahini|Tahini|595|17|q|300
coconut-milk|Coconut milk, canned|197|2||400
mayonnaise|Mayonnaise|680|1|e|400
dark-chocolate|Dark chocolate|598|7.8|dy|100
honey|Honey|304|0.3|h|500
sugar|Sugar|387|0||1000
jam|Jam|278|0.4||400
soy-sauce|Soy sauce|53|8.1|yg|150
`

/** Words people use for a whole group. They count both in "foods I avoid" and in the names of your own foods. */
const GROUP_WORDS: Record<string, Group[]> = {
  dairy: ['dairy'], lactose: ['dairy'], milk: ['dairy'], cheese: ['dairy'], yoghurt: ['dairy'], yogurt: ['dairy'], butter: ['dairy'], cream: ['dairy'], whey: ['dairy'], casein: ['dairy'],
  gluten: ['gluten'], wheat: ['gluten'], celiac: ['gluten'], coeliac: ['gluten'], bread: ['gluten'], pasta: ['gluten'],
  egg: ['egg'], nut: ['nuts', 'peanut'], 'tree nut': ['nuts'], almond: ['nuts'], walnut: ['nuts'], cashew: ['nuts'], pistachio: ['nuts'], hazelnut: ['nuts'], peanut: ['peanut'], groundnut: ['peanut'],
  fish: ['fish'], tuna: ['fish'], salmon: ['fish'], seafood: ['fish', 'shellfish'], shellfish: ['shellfish'], prawn: ['shellfish'], shrimp: ['shellfish'], crustacean: ['shellfish'],
  soy: ['soy'], soya: ['soy'], tofu: ['soy'], sesame: ['sesame'], tahini: ['sesame'],
  pork: ['pork'], pig: ['pork'], bacon: ['pork'], ham: ['pork'], beef: ['beef'], steak: ['beef'], chicken: ['poultry'], turkey: ['poultry'], poultry: ['poultry'], lamb: ['lamb'], mutton: ['lamb'],
  meat: ['pork', 'beef', 'poultry', 'lamb'], 'red meat': ['pork', 'beef', 'lamb'],
  halal: ['pork'], kosher: ['pork', 'shellfish'],
  vegetarian: ['pork', 'beef', 'poultry', 'lamb', 'fish', 'shellfish'], vegan: ['pork', 'beef', 'poultry', 'lamb', 'fish', 'shellfish', 'dairy', 'egg', 'honey'], honey: ['honey']
}
/** Usually a matter of taste, so avoiding one doesn't take out its whole group. Single nuts do: that is more likely an allergy. */
const SINGLE_FOOD = new Set(['chicken', 'turkey', 'tuna', 'salmon', 'bacon', 'ham', 'steak', 'butter', 'cream', 'bread', 'pasta', 'tofu'])

/** Lower case, letters only, singular: "Tomatoes" and "tomato" are the same. */
const plain = (text: string) =>
  text.toLowerCase().replace(/[^\p{L}]+/gu, ' ').trim().split(' ')
    .map((w) => (w === 'yogurt' ? 'yoghurt' : w.replace(/ies$/, 'y').replace(/oes$/, 'o').replace(/([^s])s$/, '$1'))).join(' ')

export const FOODS: Food[] = LIST.trim().split('\n').map((line) => {
  const [id, name, kcal, protein, groups, packG] = line.split('|') as [string, string, string, string, string, string]
  return { id, name, kcal: Number(kcal), protein: Number(protein), groups: [...groups].map((c) => CODES[c]!), packG: Number(packG), price: null, pantryG: 0 }
})

const words = (text: string) => ` ${plain(text)} `
const groupsIn = (text: string): Group[] => Object.entries(GROUP_WORDS).flatMap(([word, groups]) => (words(text).includes(` ${plain(word)} `) ? groups : []))

/** The built-in list with the user's changes, plus their own foods. */
export function allFoods(data: FoodData): Food[] {
  const built = FOODS.map((f) => ({ ...f, ...data.foods[f.id] }))
  const own = Object.entries(data.foods).filter(([id]) => !FOODS.some((f) => f.id === id)).flatMap(([id, f]) =>
    f.name === undefined ? [] : [{ id, name: f.name, kcal: f.kcal ?? 0, protein: f.protein ?? 0, groups: [...new Set([...(f.groups ?? []), ...groupsIn(f.name)])], packG: f.packG ?? 100, price: f.price ?? null, pantryG: f.pantryG ?? 0 }]
  )
  return [...built, ...own]
}

const FILLER = /\b(no|not|never|without|any|all|allergic|allergy|allergies|to|intolerant|intolerance|i|i'm|im|am|don't|dont|do|can't|cant|cannot|eat|eating|avoid|avoiding|like|dislike|hate|please|the|a|my|of|products?|foods?|free|raw|anything|with|stuff|everything|love|really|especially|also|none|nothing)\b/gi
/** Splits "Eggs, rice and chicken" into terms. */
const termsOf = (text: string) => text.replace(/’/g, "'").split(/[,;.\n/&+()]|\band\b|\bor\b|\bbut\b/i).map((t) => plain(t.replace(FILLER, ' '))).filter(Boolean)

/** Foods matching free text, and the words that matched nothing. With `whole`, "milk" also means everything else with dairy in it. */
export function matchFoods(text: string, foods: Food[], whole: boolean): { ids: Set<string>; unknown: string[] } {
  const ids = new Set<string>()
  const unknown: string[] = []
  for (const term of termsOf(text)) {
    const groups = new Set(Object.entries(GROUP_WORDS).flatMap(([word, g]) => (words(term).includes(` ${plain(word)} `) && !SINGLE_FOOD.has(word) ? g : [])))
    const named = foods.filter((f) => term.split(' ').every((w) => words(f.name).includes(` ${w} `)))
    const grouped = foods.filter((f) => f.groups.some((g) => groups.has(g)))
    const hits = whole ? [...named, ...grouped] : named.length ? named : grouped
    if (!hits.length) unknown.push(term)
    for (const h of hits) ids.add(h.id)
  }
  return { ids, unknown }
}

const m = (id: string, name: string, slot: Meal['slot'], minutes: number, items: string, steps: string): Meal => ({
  id, name, slot, minutes, steps, items: items.split(' ').map((i) => ({ foodId: i.split(':')[0]!, grams: Number(i.split(':')[1]) }))
})
/** One portion each. */
export const MEALS: Meal[] = [
  m('oats-yoghurt', 'Oats with yoghurt and banana', 'breakfast', 5, 'oats:80 greek-yoghurt-0:200 banana:120 peanut-butter:15', 'Mix the oats with yoghurt and a splash of water. Top with banana and peanut butter. Keeps overnight in the fridge.'),
  m('oats-milk', 'Porridge with milk and raisins', 'breakfast', 8, 'oats:80 milk-semi:350 raisins:30', 'Simmer the oats in milk for 5 minutes, stirring. Add raisins.'),
  m('eggs-toast', 'Eggs on toast', 'breakfast', 10, 'eggs:180 bread-whole:90 butter:8 tomatoes:100', 'Fry or scramble 3 eggs in the butter. Serve on toast with tomatoes.'),
  m('ful-eggs', 'Ful with eggs and pita', 'breakfast', 12, 'fava-beans:250 eggs:120 pita:80 olive-oil:8 lemon:20', 'Warm and mash the beans with oil and lemon. Add 2 boiled eggs and pita.'),
  m('yoghurt-granola', 'Yoghurt with granola and berries', 'breakfast', 3, 'greek-yoghurt-0:300 granola:60 berries-frozen:100', 'Put everything in a bowl.'),
  m('rice-porridge-soy', 'Soy milk rice pudding', 'breakfast', 25, 'rice:70 soy-milk:400 banana:120 pumpkin-seeds:20', 'Simmer the rice in soy milk for 20 minutes. Top with banana and seeds.'),
  m('tofu-scramble', 'Tofu scramble with potatoes', 'breakfast', 20, 'tofu:200 potatoes:250 pepper:80 vegetable-oil:10', 'Fry diced potatoes until soft. Add crumbled tofu and pepper for 5 minutes.'),
  m('chicken-rice', 'Chicken, rice and broccoli', 'main', 25, 'chicken-breast:180 rice:90 broccoli:150 olive-oil:10', 'Boil the rice. Fry the chicken in oil until cooked through. Steam the broccoli for 5 minutes.'),
  m('chicken-potatoes', 'Tray-baked chicken and potatoes', 'main', 50, 'chicken-thigh:200 potatoes:350 carrot:100 onion:60 olive-oil:12', 'Cut everything into pieces, coat with oil, and bake at 200 °C for 40 minutes until the chicken is cooked through.'),
  m('chicken-wrap', 'Chicken wraps', 'main', 15, 'chicken-breast:150 tortilla:120 lettuce:50 pepper:50 greek-yoghurt-0:50', 'Fry sliced chicken until cooked through. Fill the wraps with everything.'),
  m('chicken-pasta', 'Chicken pasta with tomato', 'main', 25, 'chicken-breast:150 pasta:100 tomatoes-canned:200 onion:50 olive-oil:8', 'Fry onion and chicken until cooked through. Add tomatoes for 10 minutes. Mix with cooked pasta.'),
  m('bolognese', 'Pasta bolognese', 'main', 35, 'beef-mince-lean:150 pasta:100 tomatoes-canned:200 onion:50 olive-oil:5', 'Brown the mince with onion. Add tomatoes and simmer for 20 minutes. Serve on pasta.'),
  m('chili', 'Beef chili with rice', 'main', 40, 'beef-mince-lean:125 kidney-beans:120 rice:80 tomatoes-canned:200 onion:50 olive-oil:5', 'Brown the mince with onion. Add tomatoes and beans and simmer for 25 minutes. Serve on rice.'),
  m('beef-stirfry', 'Beef and vegetable stir-fry', 'main', 20, 'beef-steak:150 rice:90 pepper:100 onion:60 soy-sauce:15 vegetable-oil:8', 'Boil the rice. Fry sliced beef on high heat, then the vegetables. Add soy sauce.'),
  m('beef-stew', 'Beef stew with potatoes', 'main', 120, 'beef-stew:180 potatoes:300 carrot:120 onion:80 tomato-paste:20 olive-oil:8', 'Brown the beef. Add everything, cover with water and simmer for 90 minutes until soft.'),
  m('turkey-couscous', 'Turkey with couscous and courgette', 'main', 20, 'turkey-mince:170 couscous:90 courgette:150 olive-oil:8', 'Fry the mince until cooked through, then the courgette. Soak the couscous in the same weight of boiling water.'),
  m('lamb-kofta', 'Lamb kofta with bulgur', 'main', 30, 'lamb-mince:140 bulgur:90 cucumber:100 tomatoes:100 yoghurt:60', 'Shape the mince into fingers and grill until cooked through. Serve with boiled bulgur, salad and yoghurt.'),
  m('pork-noodles', 'Pork with noodles', 'main', 20, 'pork-loin:160 noodles:90 cabbage:120 soy-sauce:15 vegetable-oil:8', 'Fry sliced pork until cooked through, then the cabbage. Mix with boiled noodles and soy sauce.'),
  m('tuna-pasta', 'Tuna pasta', 'main', 15, 'tuna-canned:110 pasta:110 sweetcorn:80 mayonnaise:20', 'Boil the pasta. Mix with everything else. Good cold too.'),
  m('salmon-potatoes', 'Salmon with potatoes and green beans', 'main', 30, 'salmon:150 potatoes:350 green-beans:150 olive-oil:5', 'Boil the potatoes. Bake the salmon at 200 °C for 12 to 15 minutes. Steam the beans.'),
  m('fish-rice', 'White fish with rice and peas', 'main', 25, 'cod:200 rice:100 peas:120 olive-oil:12', 'Boil the rice, adding the peas at the end. Fry the fish for 3 to 4 minutes a side.'),
  m('prawn-rice', 'Prawn fried rice', 'main', 20, 'prawns:170 rice:90 eggs:60 peas:80 soy-sauce:15 vegetable-oil:8', 'Fry prawns until pink. Add cooked rice, peas, egg and soy sauce, and stir until hot.'),
  m('sardine-toast', 'Sardines on toast with salad', 'main', 8, 'sardines:90 bread-whole:100 tomatoes:120 lemon:15', 'Toast the bread and top with sardines, tomato and lemon.'),
  m('lentil-curry', 'Red lentil curry with rice', 'main', 30, 'red-lentils:90 rice:80 coconut-milk:80 tomatoes-canned:150 onion:50 spinach:80', 'Simmer everything except the rice for 20 minutes. Serve on boiled rice.'),
  m('koshari', 'Lentils, rice and pasta (koshari)', 'main', 40, 'lentils:80 rice:50 pasta:40 tomatoes-canned:150 onion:80 vegetable-oil:10', 'Boil the lentils, rice and pasta separately. Fry the onion until brown. Serve with hot tomato sauce.'),
  m('chickpea-stew', 'Chickpea and spinach stew', 'main', 25, 'chickpeas:240 couscous:80 tomatoes-canned:200 spinach:120 onion:50 olive-oil:8', 'Fry the onion. Add chickpeas, tomatoes and spinach for 15 minutes. Serve with couscous.'),
  m('tofu-stirfry', 'Tofu stir-fry with rice', 'main', 25, 'tofu:220 rice:90 broccoli:120 carrot:60 soy-sauce:15 vegetable-oil:8', 'Fry the tofu until golden. Add vegetables, then soy sauce. Serve on rice.'),
  m('bean-potato', 'Baked potato with beans and cheese', 'main', 60, 'potatoes:400 white-beans:200 cheddar:40', 'Bake the potato at 200 °C for an hour. Top with hot beans and cheese.'),
  m('omelette', 'Cheese and mushroom omelette with bread', 'main', 12, 'eggs:200 mushrooms:100 mozzarella:40 bread-whole:80 butter:8', 'Fry the mushrooms in butter. Add beaten eggs, then cheese. Serve with bread.'),
  m('yoghurt-fruit', 'Greek yoghurt with fruit', 'snack', 2, 'greek-yoghurt-0:250 berries-frozen:100 honey:10', 'Mix.'),
  m('cottage-rice-cakes', 'Cottage cheese on rice cakes', 'snack', 3, 'cottage-cheese:200 rice-cakes:30 cucumber:50', 'Spread and eat.'),
  m('pb-sandwich', 'Peanut butter and banana sandwich', 'snack', 3, 'bread-whole:80 peanut-butter:30 banana:100', 'Spread, slice, close.'),
  m('shake', 'Milk, banana and oat shake', 'snack', 4, 'milk-semi:400 banana:120 oats:40 peanut-butter:15', 'Blend until smooth.'),
  m('whey-shake', 'Protein shake with milk (optional powder)', 'snack', 2, 'milk-semi:350 whey:30', 'Shake.'),
  m('eggs-snack', 'Boiled eggs and fruit', 'snack', 10, 'eggs:120 apple:150', 'Boil 2 eggs for 8 minutes.'),
  m('tuna-crackers', 'Tuna and sweetcorn on rice cakes', 'snack', 4, 'tuna-canned:110 sweetcorn:50 rice-cakes:30', 'Mix the tuna and sweetcorn and spread.'),
  m('hummus-pita', 'Hummus with pita and carrots', 'snack', 3, 'hummus:80 pita:80 carrot:100', 'Dip.'),
  m('edamame', 'Edamame with a pear', 'snack', 6, 'edamame:200 pear:150', 'Boil the edamame for 5 minutes.'),
  m('dates-milk', 'Dates and milk', 'snack', 1, 'dates:60 milk-whole:300', 'Eat and drink.')
]
export const allMeals = (data: FoodData): Meal[] => [...MEALS, ...data.meals]
