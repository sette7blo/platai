import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import test from 'node:test'

import { parseIngredientLine } from '../src/server/ingredients/parse.js'
import { createIngredientRoutes } from '../src/server/ingredients/routes.js'

// [line, quantity, quantityMax, unit, food, note, optional]
const CASES = [
  // integers, decimals, decimal commas
  ['2 eggs', 2, null, null, 'eggs', null, false],
  ['3 cups flour', 3, null, 'cup', 'flour', null, false],
  ['0.5 kg potatoes', 0.5, null, 'kg', 'potatoes', null, false],
  ['0,5 l milk', 0.5, null, 'l', 'milk', null, false],
  ['1.25 cups water', 1.25, null, 'cup', 'water', null, false],
  ['1,000 g potatoes', 1000, null, 'g', 'potatoes', null, false],
  ['12 oz pasta', 12, null, 'oz', 'pasta', null, false],
  // fractions, unicode fractions, mixed numbers
  ['1/2 cup sugar', 0.5, null, 'cup', 'sugar', null, false],
  ['3/4 tsp salt', 0.75, null, 'tsp', 'salt', null, false],
  ['1 1/2 cups flour, sifted', 1.5, null, 'cup', 'flour', 'sifted', false],
  ['2 1/4 tsp yeast', 2.25, null, 'tsp', 'yeast', null, false],
  ['½ tsp salt', 0.5, null, 'tsp', 'salt', null, false],
  ['1½ cups milk', 1.5, null, 'cup', 'milk', null, false],
  ['1 ½ cups milk', 1.5, null, 'cup', 'milk', null, false],
  ['¼ cup butter', 0.25, null, 'cup', 'butter', null, false],
  ['⅓ cup honey', 0.333333, null, 'cup', 'honey', null, false],
  ['1⁄2 tsp cumin', 0.5, null, 'tsp', 'cumin', null, false],
  // ranges
  ['2-3 cloves garlic', 2, 3, 'clove', 'garlic', null, false],
  ['2 - 3 cloves garlic', 2, 3, 'clove', 'garlic', null, false],
  ['2–3 tbsp oil', 2, 3, 'tbsp', 'oil', null, false],
  ['2 to 3 tbsp water', 2, 3, 'tbsp', 'water', null, false],
  ['1 or 2 chillies', 1, 2, null, 'chillies', null, false],
  ['1 1/2-2 cups stock', 1.5, 2, 'cup', 'stock', null, false],
  ['½-1 tsp chilli flakes', 0.5, 1, 'tsp', 'chilli flakes', null, false],
  // units with and without a space, abbreviations
  ['200g butter', 200, null, 'g', 'butter', null, false],
  ['200 g butter', 200, null, 'g', 'butter', null, false],
  ['500ml stock', 500, null, 'ml', 'stock', null, false],
  ['1kg chicken thighs', 1, null, 'kg', 'chicken thighs', null, false],
  ['2 tbsp. olive oil', 2, null, 'tbsp', 'olive oil', null, false],
  ['2 Tablespoons olive oil', 2, null, 'tbsp', 'olive oil', null, false],
  ['1 T sugar', 1, null, 'tbsp', 'sugar', null, false],
  ['1 t salt', 1, null, 'tsp', 'salt', null, false],
  ['3 fl. oz. cream', 3, null, 'fl-oz', 'cream', null, false],
  ['1 lb ground beef', 1, null, 'lb', 'ground beef', null, false],
  ['2 lbs. carrots', 2, null, 'lb', 'carrots', null, false],
  ['1 pint cream', 1, null, 'pint', 'cream', null, false],
  ['1 qt stock', 1, null, 'quart', 'stock', null, false],
  ['2 cups of rice', 2, null, 'cup', 'rice', null, false],
  ['2 cans chickpeas', 2, null, 'can', 'chickpeas', null, false],
  ['3 slices bread', 3, null, 'slice', 'bread', null, false],
  ['1 bunch parsley', 1, null, 'bunch', 'parsley', null, false],
  ['2 sprigs thyme', 2, null, 'sprig', 'thyme', null, false],
  ['2 large eggs', 2, null, null, 'large eggs', null, false],
  // parenthetical notes and comma notes
  ['1 (14 oz) can tomatoes', 1, null, 'can', 'tomatoes', '14 oz', false],
  ['2 (400 g) tins chickpeas, drained', 2, null, 'can', 'chickpeas', '400 g, drained', false],
  ['1 onion (diced)', 1, null, null, 'onion', 'diced', false],
  ['1 red onion, finely chopped', 1, null, null, 'red onion', 'finely chopped', false],
  ['1 cup flour, plus more for dusting', 1, null, 'cup', 'flour', 'plus more for dusting', false],
  ['4 chicken breasts, skinless, boneless', 4, null, null, 'chicken breasts', 'skinless, boneless', false],
  // optional
  ['1 tbsp olive oil (optional)', 1, null, 'tbsp', 'olive oil', null, true],
  ['fresh basil, optional', null, null, null, 'fresh basil', null, true],
  ['optional: 1 tsp chilli flakes', 1, null, 'tsp', 'chilli flakes', null, true],
  ['2 tbsp parsley, chopped (optional)', 2, null, 'tbsp', 'parsley', 'chopped', true],
  // no quantity, to taste, articles
  ['salt to taste', null, null, 'to-taste', 'salt', null, false],
  ['Salt, to taste', null, null, 'to-taste', 'Salt', null, false],
  ['salt and pepper to taste', null, null, 'to-taste', 'salt and pepper', null, false],
  ['1 tsp salt, or to taste', 1, null, 'tsp', 'salt', 'or to taste', false],
  ['oil as needed', null, null, 'to-taste', 'oil', null, false],
  ['fresh parsley', null, null, null, 'fresh parsley', null, false],
  ['a pinch of salt', 1, null, 'pinch', 'salt', null, false],
  ['pinch of nutmeg', null, null, 'pinch', 'nutmeg', null, false],
  ['an onion', 1, null, null, 'onion', null, false],
  ['one lemon, juiced', 1, null, null, 'lemon', 'juiced', false],
  // vague amounts: no quantity, the phrase becomes the note
  ['a little olive oil', null, null, null, 'olive oil', 'a little', false],
  ['a few berries', null, null, null, 'berries', 'a few', false],
  ['a little bit of butter', null, null, null, 'butter', 'a little bit', false],
  ['a bit of cheese', null, null, null, 'cheese', 'a bit', false],
  ['a couple of eggs', null, null, null, 'eggs', 'a couple', false],
  ['a splash of milk', null, null, null, 'milk', 'a splash', false],
  ['a drizzle of honey', null, null, null, 'honey', 'a drizzle', false],
  ['a small amount of sugar', null, null, null, 'sugar', 'a small amount', false],
  ['some parsley', null, null, null, 'parsley', null, false],
  ['several sprigs thyme', null, null, null, 'thyme', 'several sprigs', false],
  ['a few sprigs of thyme, chopped', null, null, null, 'thyme', 'a few sprigs, chopped', false],
  ['a good pinch of salt', 1, null, 'pinch', 'salt', null, false],
  ['a generous handful of spinach', 1, null, 'handful', 'spinach', null, false],
  ['little gem lettuce', null, null, null, 'little gem lettuce', null, false],
  ['small potatoes', null, null, null, 'small potatoes', null, false],
  ['a good apple', null, null, null, 'a good apple', null, false],
  ['can opener', null, null, null, 'can opener', null, false],
  ['about 2 cups broth', 2, null, 'cup', 'broth', null, false],
  // preparation without a comma, serving notes
  ['4 cloves garlic minced', 4, null, 'clove', 'garlic', 'minced', false],
  ['2 carrots peeled and diced', 2, null, null, 'carrots', 'peeled and diced', false],
  ['1/2 onion finely chopped', 0.5, null, null, 'onion', 'finely chopped', false],
  ['200g chicken breast cut into strips', 200, null, 'g', 'chicken breast', 'cut into strips', false],
  ['300g shrimp peeled and deveined', 300, null, 'g', 'shrimp', 'peeled and deveined', false],
  ['2 eggs beaten', 2, null, null, 'eggs', 'beaten', false],
  ['3 cloves garlic crushed or minced', 3, null, 'clove', 'garlic', 'crushed or minced', false],
  ['1 onion finely chopped, divided', 1, null, null, 'onion', 'finely chopped, divided', false],
  ['1 tbsp olive oil plus extra for frying', 1, null, 'tbsp', 'olive oil', 'plus extra for frying', false],
  ['1 tsp salt plus more to taste', 1, null, 'tsp', 'salt', 'plus more to taste', false],
  ['flour for dusting', null, null, null, 'flour', 'for dusting', false],
  ['rice to serve', null, null, null, 'rice', 'to serve', false],
  ['2 sticks butter at room temperature', 2, null, 'stick', 'butter', 'at room temperature', false],
  // participles that are part of the food
  ['1 cup steel cut oats', 1, null, 'cup', 'steel cut oats', null, false],
  ['1 can fire roasted crushed tomatoes', 1, null, 'can', 'fire roasted crushed tomatoes', null, false],
  ['1 cup shredded mozzarella', 1, null, 'cup', 'shredded mozzarella', null, false],
  ['1 can tuna in oil', 1, null, 'can', 'tuna in oil', null, false],
  // juice and zest of, half
  ['juice of 1 lime', 1, null, null, 'lime', 'juice', false],
  ['juice of half a lemon', 0.5, null, null, 'lemon', 'juice', false],
  ['Juice of ½ lime', 0.5, null, null, 'lime', 'juice', false],
  ['zest and juice of 1 lemon', 1, null, null, 'lemon', 'zest and juice', false],
  ['finely grated zest of 2 limes', 2, null, null, 'limes', 'finely grated zest', false],
  ['1 cup orange juice', 1, null, 'cup', 'orange juice', null, false],
  ['half an onion', 0.5, null, null, 'onion', null, false],
  ['half a cup of milk', 0.5, null, 'cup', 'milk', null, false],
  ['1 cup half and half', 1, null, 'cup', 'half and half', null, false],
  // package sizes, commas between descriptors
  ['1 15-ounce can black beans', 1, null, 'can', 'black beans', '15-ounce', false],
  ['2 x 400g tins tomatoes', 2, null, 'can', 'tomatoes', '400g', false],
  ['1 12 oz jar salsa', 1, null, 'jar', 'salsa', '12 oz', false],
  ['4 boneless, skinless chicken thighs', 4, null, null, 'boneless skinless chicken thighs', null, false],
  ['1 large, ripe avocado, halved', 1, null, null, 'large ripe avocado', 'halved', false],
  // list markers, whitespace
  ['  - 2 cups rice', 2, null, 'cup', 'rice', null, false],
  ['• 1 tsp vanilla', 1, null, 'tsp', 'vanilla', null, false],
  ['▢ 3 eggs', 3, null, null, 'eggs', null, false],
  ['2   cups    flour', 2, null, 'cup', 'flour', null, false],
  // headings and empty lines
  ['For the sauce:', null, null, null, null, 'For the sauce', false],
  ['Topping:', null, null, null, null, 'Topping', false],
  ['', null, null, null, null, null, false],
  ['   ', null, null, null, null, null, false]
]

test(`parses ${CASES.length} ingredient lines`, () => {
  assert.ok(CASES.length >= 60)
  for (const [line, quantity, quantityMax, unit, food, note, optional] of CASES) {
    const parsed = parseIngredientLine(line)
    const actual = { ...parsed, quantity: parsed.quantity === null ? null : Number(parsed.quantity.toFixed(6)) }
    assert.deepEqual(actual, { quantity, quantityMax, unit, food, note, optional, original: line }, line)
  }
})

test('the parser never throws and always keeps the original', () => {
  const inputs = [null, undefined, 42, {}, '((((', ')))', '1/0 cup', '9'.repeat(400), '-', ':', '1 -', 'cup',
    '\u0000\u0001', '½½½', '1 2 3 4', '🍅 tomatoes', 'x'.repeat(1000), '1/', '/2 cup', ', , ,', 'optional']
  for (const input of inputs) {
    const parsed = parseIngredientLine(input)
    assert.equal(typeof parsed.original, 'string')
    assert.equal(parsed.original, typeof input === 'string' ? input : String(input ?? ''))
    assert.equal(typeof parsed.optional, 'boolean')
    assert.ok(parsed.quantity === null || Number.isFinite(parsed.quantity), String(input))
  }
  assert.equal(parseIngredientLine('1/0 cup flour').quantity, null)
})

function request(method, body) {
  const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)])
  return Object.assign(req, { method, headers: { 'content-type': 'application/json' } })
}

function response() {
  return {
    statusCode: 200,
    body: '',
    writeHead(status) { this.statusCode = status },
    end(body = '') { this.body = body }
  }
}

const url = new URL('http://platai.test/api/ingredients/parse')

test('POST /api/ingredients/parse returns one parsed line per input line', async () => {
  const routes = createIngredientRoutes(null)
  const res = response()
  await routes.handle(request('POST', { lines: ['1 1/2 cups flour, sifted', '2-3 cloves garlic', 'salt to taste'] }), res, url)
  assert.equal(res.statusCode, 200)
  const { lines } = JSON.parse(res.body)
  assert.deepEqual(lines.map((line) => [line.quantity, line.unit, line.food]), [
    [1.5, 'cup', 'flour'], [2, 'clove', 'garlic'], [null, 'to-taste', 'salt']
  ])
})

test('POST /api/ingredients/parse validates its input', async () => {
  const routes = createIngredientRoutes(null)
  const bad = [{}, { lines: 'flour' }, { lines: [1] }, { lines: Array(201).fill('x') }, { lines: ['x'.repeat(301)] }]
  for (const body of bad) {
    await assert.rejects(routes.handle(request('POST', body), response(), url), (error) => {
      assert.equal(error.statusCode, 400)
      assert.match(error.message, /lines/)
      return true
    })
  }
  const ok = response()
  await routes.handle(request('POST', { lines: Array(200).fill('x'.repeat(300)) }), ok, url)
  assert.equal(ok.statusCode, 200)

  const get = response()
  await routes.handle(request('GET'), get, url)
  assert.equal(get.statusCode, 405)
  assert.equal(await routes.handle(request('POST'), response(), new URL('http://platai.test/api/other')), false)
})
