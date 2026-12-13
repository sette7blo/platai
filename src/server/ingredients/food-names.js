// Food name normalization and shopping category guessing. Pure.
// instruction.md 6.3.

// Words that end in "s" but are not plurals.
const INVARIANT = new Set([
  'asparagus', 'hummus', 'couscous', 'molasses', 'citrus', 'octopus', 'bass', 'swiss', 'grass',
  'lemongrass', 'cress', 'watercress', 'hibiscus', 'haggis', 'oats', 'grits', 'greens', 'brussels',
  'species', 'series', 'news', 'jus', 'anise', 'quinoa', 'gnocchi', 'chips', 'tortellini', 'bucatini'
])

const IRREGULAR = {
  leaves: 'leaf', loaves: 'loaf', halves: 'half', calves: 'calf', knives: 'knife',
  cookies: 'cookie', pies: 'pie', brownies: 'brownie', smoothies: 'smoothie', veggies: 'veggie',
  movies: 'movie', ties: 'tie', geese: 'goose', mice: 'mouse', teeth: 'tooth'
}

function singularWord(word) {
  const lower = word.toLowerCase()
  if (lower.length < 4 || INVARIANT.has(lower)) return word
  if (IRREGULAR[lower]) return matchCase(word, IRREGULAR[lower])
  if (/(?:ss|us|is)$/.test(lower)) return word
  if (/(?:sses|ches|shes|xes|zes|oes)$/.test(lower)) return word.slice(0, -2)
  if (/[^aeiou]ies$/.test(lower)) return `${word.slice(0, -3)}${word.at(-3) === word.at(-3).toUpperCase() ? 'Y' : 'y'}`
  if (lower.endsWith('s')) return word.slice(0, -1)
  return word
}

function matchCase(original, replacement) {
  return original === original.toUpperCase() ? replacement.toUpperCase()
    : original[0] === original[0].toUpperCase() ? replacement[0].toUpperCase() + replacement.slice(1)
      : replacement
}

// "  Red   Onions " -> "Red Onion": trimmed, spaces collapsed, last word in
// singular. Case is kept for display; lookups ignore case.
export function normalizeFoodName(name) {
  const words = String(name ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  if (!words.length) return ''
  words[words.length - 1] = singularWord(words[words.length - 1])
  return words.join(' ')
}

// Leading words that describe how a food is prepared or how big it is, not
// what to buy: "minced garlic" and "garlic" are one food. Words that make a
// different product ("ground beef", "frozen peas", "dried oregano", "unsalted
// butter", "whole milk") are not here.
const DESCRIPTORS = new Set([
  'chopped', 'minced', 'diced', 'sliced', 'grated', 'shredded', 'crushed', 'cubed', 'halved',
  'quartered', 'julienned', 'peeled', 'pitted', 'seeded', 'deseeded', 'cored', 'trimmed', 'rinsed',
  'drained', 'softened', 'melted', 'beaten', 'sifted', 'packed', 'heaping', 'level', 'cooked',
  'uncooked', 'raw', 'fresh', 'ripe', 'boneless', 'skinless', 'lean', 'organic',
  'finely', 'roughly', 'coarsely', 'thinly', 'thickly', 'freshly', 'lightly', 'firmly',
  'large', 'medium', 'small', 'big', 'jumbo', 'extra-large', 'medium-sized', 'large-sized', 'small-sized'
])

export function isDescriptor(word) {
  return DESCRIPTORS.has(String(word).toLowerCase().replace(/,$/, ''))
}

// A food as written without its leading descriptors, singular or plural as
// written: "minced garlic" -> "garlic", "large eggs" -> "eggs". A name made
// only of descriptors is kept whole.
export function stripDescriptors(name) {
  const words = String(name ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean)
  let start = 0
  while (start < words.length - 1 && isDescriptor(words[start])) start++
  return words.slice(start).join(' ')
}

// The catalog name for a food as a recipe writes it: normalized, with leading
// descriptors dropped ("2 Large Eggs" food "Large Eggs" -> "Eggs" -> "Egg").
export function foodCoreName(name) {
  return normalizeFoodName(stripDescriptors(name))
}

// [phrase, category]. Matched on whole words of the singular, lowercase name.
const KEYWORDS = [
  ['milk', 'dairy'], ['cream', 'dairy'], ['butter', 'dairy'], ['cheese', 'dairy'], ['yogurt', 'dairy'],
  ['yoghurt', 'dairy'], ['egg', 'dairy'], ['parmesan', 'dairy'], ['mozzarella', 'dairy'], ['feta', 'dairy'],
  ['ricotta', 'dairy'], ['mascarpone', 'dairy'], ['creme fraiche', 'dairy'], ['buttermilk', 'dairy'],
  ['chicken', 'meat'], ['beef', 'meat'], ['pork', 'meat'], ['lamb', 'meat'], ['bacon', 'meat'],
  ['sausage', 'meat'], ['ham', 'meat'], ['turkey', 'meat'], ['mince', 'meat'], ['steak', 'meat'],
  ['salmon', 'meat'], ['tuna', 'meat'], ['shrimp', 'meat'], ['prawn', 'meat'], ['fish', 'meat'],
  ['cod', 'meat'], ['chorizo', 'meat'], ['pancetta', 'meat'], ['prosciutto', 'meat'],
  ['bread', 'bakery'], ['baguette', 'bakery'], ['bun', 'bakery'], ['roll', 'bakery'], ['tortilla', 'bakery'],
  ['pita', 'bakery'], ['croissant', 'bakery'], ['bagel', 'bakery'], ['breadcrumb', 'pantry'],
  ['onion', 'produce'], ['garlic', 'produce'], ['tomato', 'produce'], ['potato', 'produce'],
  ['carrot', 'produce'], ['celery', 'produce'], ['pepper', 'produce'], ['lettuce', 'produce'],
  ['spinach', 'produce'], ['lemon', 'produce'], ['lime', 'produce'], ['apple', 'produce'],
  ['banana', 'produce'], ['avocado', 'produce'], ['cucumber', 'produce'], ['zucchini', 'produce'],
  ['courgette', 'produce'], ['mushroom', 'produce'], ['ginger', 'produce'], ['parsley', 'produce'],
  ['cilantro', 'produce'], ['coriander', 'produce'], ['basil', 'produce'], ['mint', 'produce'],
  ['scallion', 'produce'], ['green onion', 'produce'], ['shallot', 'produce'], ['leek', 'produce'],
  ['cabbage', 'produce'], ['broccoli', 'produce'], ['cauliflower', 'produce'], ['kale', 'produce'],
  ['berry', 'produce'], ['strawberry', 'produce'], ['orange', 'produce'], ['chilli', 'produce'],
  ['chili', 'produce'], ['eggplant', 'produce'], ['aubergine', 'produce'], ['pea', 'produce'],
  ['bean sprout', 'produce'], ['asparagus', 'produce'], ['thyme', 'produce'], ['rosemary', 'produce'],
  ['flour', 'pantry'], ['sugar', 'pantry'], ['rice', 'pantry'], ['pasta', 'pantry'], ['spaghetti', 'pantry'],
  ['noodle', 'pantry'], ['oil', 'pantry'], ['vinegar', 'pantry'], ['stock', 'pantry'], ['broth', 'pantry'],
  ['honey', 'pantry'], ['oats', 'pantry'], ['lentil', 'pantry'], ['chickpea', 'pantry'], ['bean', 'pantry'],
  ['sauce', 'pantry'], ['soy sauce', 'pantry'], ['mustard', 'pantry'], ['ketchup', 'pantry'],
  ['mayonnaise', 'pantry'], ['peanut butter', 'pantry'], ['baking powder', 'pantry'], ['baking soda', 'pantry'],
  ['yeast', 'pantry'], ['cornstarch', 'pantry'], ['cocoa', 'pantry'], ['chocolate', 'pantry'],
  ['nut', 'pantry'], ['almond', 'pantry'], ['walnut', 'pantry'], ['couscous', 'pantry'], ['quinoa', 'pantry'],
  ['coconut milk', 'pantry'], ['tomato paste', 'pantry'], ['canned tomato', 'pantry'], ['vanilla', 'pantry'],
  ['salt', 'spices'], ['black pepper', 'spices'], ['cumin', 'spices'], ['paprika', 'spices'],
  ['cinnamon', 'spices'], ['oregano', 'spices'], ['turmeric', 'spices'], ['nutmeg', 'spices'],
  ['chilli flake', 'spices'], ['chili powder', 'spices'], ['curry powder', 'spices'], ['bay leaf', 'spices'],
  ['clove', 'spices'], ['cardamom', 'spices'], ['dried', 'spices'], ['garam masala', 'spices'],
  ['water', 'drinks'], ['wine', 'drinks'], ['beer', 'drinks'], ['juice', 'drinks'], ['coffee', 'drinks'],
  ['tea', 'drinks'], ['soda', 'drinks'],
  ['ice cream', 'frozen'], ['frozen', 'frozen'],
  ['foil', 'household'], ['parchment', 'household'], ['baking paper', 'household'], ['paper towel', 'household'],
  ['plastic wrap', 'household'], ['dish soap', 'household']
]

function wordIndex(words, phrase) {
  const parts = phrase.split(' ')
  for (let i = words.length - parts.length; i >= 0; i--) {
    if (parts.every((part, j) => words[i + j] === part)) return i + parts.length
  }
  return -1
}

// The keyword ending nearest the end wins, since the last noun names the food
// ("chicken stock" is pantry); "frozen ..." is always frozen.
export function guessCategory(name) {
  const words = normalizeFoodName(name).toLowerCase().split(' ')
  if (words[0] === 'frozen') return 'frozen'
  let best = { end: -1, length: 0, category: 'other' }
  for (const [phrase, category] of KEYWORDS) {
    const end = wordIndex(words, phrase)
    const length = phrase.split(' ').length
    if (end > best.end || (end === best.end && end !== -1 && length > best.length)) best = { end, length, category }
  }
  return best.category
}

const PLURAL_IRREGULAR = Object.fromEntries(Object.entries(IRREGULAR).map(([plural, singular]) => [singular, plural]))
const ADD_ES = new Set(['tomato', 'potato', 'mango', 'avocado', 'echo', 'hero'])

// "onion" -> "onions" for display next to a count ("4 onions"). Only the last
// word changes; names that are not plain nouns are left alone.
export function pluralFoodName(name) {
  const words = String(name ?? '').split(' ')
  const last = words.at(-1)
  const lower = last.toLowerCase()
  let plural = last
  if (!/^[a-z]+$/i.test(last) || lower.length < 3 || INVARIANT.has(lower) || /(?:s|us|is)$/.test(lower)) return name
  if (PLURAL_IRREGULAR[lower]) plural = matchCase(last, PLURAL_IRREGULAR[lower])
  else if (ADD_ES.has(lower) || /(?:ch|sh|x|z)$/.test(lower)) plural = `${last}es`
  else if (/[^aeiou]y$/.test(lower)) plural = `${last.slice(0, -1)}ies`
  else plural = `${last}s`
  words[words.length - 1] = plural
  return words.join(' ')
}

// Words for one piece of a food that a name may end with: "garlic clove" and
// "celery stalk" are garlic and celery.
const PIECE_WORDS = new Set(['clove', 'bulb', 'head', 'stalk', 'sprig', 'pod', 'knob', 'stick'])

// Dried spices sold ground: "ground turmeric" is turmeric. Not ginger,
// coriander, mustard or chili, whose plain names mean another product.
const GROUND_SPICES = new Set([
  'turmeric', 'cumin', 'cinnamon', 'nutmeg', 'cardamom', 'paprika', 'allspice', 'clove', 'mace',
  'sumac', 'fenugreek', 'cayenne', 'cayenne pepper', 'black pepper', 'white pepper', 'fennel', 'star anise'
])

// How the pantry recognises one food under two names, lowercase. Lookups
// only: the catalog keeps every name as written. instruction.md 10.
export function foodMatchKey(name) {
  const words = foodCoreName(name).toLowerCase().split(' ').filter(Boolean)
  if (words.length > 1 && PIECE_WORDS.has(words.at(-1))) words.pop()
  if (words.length > 1 && words[0] === 'ground' && GROUND_SPICES.has(words.slice(1).join(' '))) words.shift()
  return normalizeFoodName(words.join(' '))
}

// The foods a line's note offers instead: "1 can, or passata" -> ["passata"],
// "or olive oil or butter" -> ["olive oil", "butter"]. Only parts that start
// with "or", so "1 red or orange, chopped" offers nothing.
export function noteAlternatives(note) {
  const names = []
  for (const part of String(note ?? '').split(',')) {
    const text = part.trim()
    if (!/^or\s/i.test(text)) continue
    for (const name of text.replace(/^or\s+/i, '').split(/\s+or\s+/i)) {
      const clean = name.replace(/\s+of your choice$/i, '').replace(/[^\p{L}\d]+$/u, '').trim()
      if (clean) names.push(clean)
    }
  }
  return names
}
