import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'

import { decodeEntities, plainText } from '../src/server/imports/html-text.js'
import { extractJsonLd, findRecipes } from '../src/server/imports/json-ld.js'
import { mapCategory, parseDuration, parseYield, recipeToDraft } from '../src/server/imports/schema-org.js'

const page = (name) => fs.readFileSync(new URL(`./fixtures/pages/${name}`, import.meta.url), 'utf8')
const draftOf = (name, sourceUrl = 'https://site.example/recipe') => {
  const [node] = findRecipes(extractJsonLd(page(name)))
  return recipeToDraft(node, { sourceUrl })
}
const lines = (draft) => draft.ingredients.map((line) => [line.quantity, line.unit, line.food])

test('ISO 8601 durations', () => {
  assert.equal(parseDuration('PT1H30M'), 90)
  assert.equal(parseDuration('PT90M'), 90)
  assert.equal(parseDuration('P0DT0H50M'), 50)
  assert.equal(parseDuration('PT1H30M30S'), 91)
  assert.equal(parseDuration('PT14H'), 840)
  assert.equal(parseDuration('P1D'), 1440)
  assert.equal(parseDuration('pt20m'), 20)
  assert.equal(parseDuration('45'), 45)
  assert.equal(parseDuration(30), 30)
  assert.equal(parseDuration('PT'), null)
  assert.equal(parseDuration('P30D'), null)
  assert.equal(parseDuration('about an hour'), null)
  assert.equal(parseDuration(undefined), null)
})

test('recipeYield in any shape', () => {
  assert.deepEqual(parseYield('4'), { servings: 4, yieldText: null })
  assert.deepEqual(parseYield(6), { servings: 6, yieldText: null })
  assert.deepEqual(parseYield('4 servings'), { servings: 4, yieldText: null })
  assert.deepEqual(parseYield('Serves 2'), { servings: 2, yieldText: null })
  assert.deepEqual(parseYield(['8', '1 loaf cake']), { servings: 8, yieldText: '1 loaf cake' })
  assert.deepEqual(parseYield('Makes 24 cookies'), { servings: 24, yieldText: 'Makes 24 cookies' })
  assert.deepEqual(parseYield('6-8'), { servings: 6, yieldText: null })
  assert.deepEqual(parseYield('1 loaf'), { servings: 1, yieldText: '1 loaf' })
  assert.deepEqual(parseYield(undefined), { servings: null, yieldText: null })
  assert.deepEqual(parseYield('0'), { servings: null, yieldText: null })
})

test('categories map onto Platai categories', () => {
  assert.equal(mapCategory('Main Course'), 'main')
  assert.equal(mapCategory(['Dessert', 'Baking']), 'dessert')
  assert.equal(mapCategory('Dinner'), 'main')
  assert.equal(mapCategory('Bread'), 'baking')
  assert.equal(mapCategory('Appetizer'), 'snack')
  assert.equal(mapCategory('Something else'), 'other')
  assert.equal(mapCategory(undefined), 'other')
})

test('HTML entities and tags become plain text', () => {
  assert.equal(decodeEntities('Fish &amp; Chips &#8211; &#x2013; &frac12; &unknown;'), 'Fish & Chips – – ½ &unknown;')
  assert.equal(decodeEntities('&amp;amp;'), '&')
  assert.equal(decodeEntities('&#0; &#xD800;'), ' ')
  assert.equal(plainText('<p>One<br>two</p><script>alert(1)</script> &nbsp;three'), 'One two three')
  assert.equal(plainText('<p>One</p><p>Two</p>', { keepLines: true }), 'One\nTwo')
  assert.equal(plainText(null), '')
})

test('JSON-LD is found in @graph, lists, nested entities and messy blocks', () => {
  assert.equal(findRecipes(extractJsonLd(page('wordpress-graph.html'))).length, 1)
  assert.equal(findRecipes(extractJsonLd(page('nested-main-entity.html'))).length, 1)
  assert.equal(findRecipes(extractJsonLd(page('messy-blocks.html'))).length, 1)
  assert.equal(findRecipes(extractJsonLd(page('no-recipe.html'))).length, 0)
  assert.equal(findRecipes({ '@type': 'https://schema.org/Recipe', name: 'X' }).length, 1)
  const loop = { '@type': 'Thing' }
  loop.self = loop
  assert.deepEqual(findRecipes(loop), [])
})

test('a WordPress recipe with sections, entities and a yield list', () => {
  const { draft, warnings, imageUrl } = draftOf('wordpress-graph.html')
  assert.equal(draft.name, 'Lemon Drizzle Cake')
  assert.equal(draft.description, 'A light sponge soaked in lemon syrup & topped with a crunchy glaze.')
  assert.equal(draft.servings, 8)
  assert.equal(draft.yieldText, '1 loaf cake')
  assert.deepEqual([draft.prepMinutes, draft.cookMinutes, draft.totalMinutes], [15, 45, 60])
  assert.equal(draft.category, 'dessert')
  assert.equal(draft.cuisine, 'British')
  assert.deepEqual(draft.tags, ['lemon', 'cake', 'loaf', 'afternoon tea'])
  assert.equal(draft.sourceName, 'site.example')
  assert.equal(draft.ingredients.length, 9)
  assert.deepEqual(lines(draft)[0], [225, 'g', 'unsalted butter'])
  assert.deepEqual(lines(draft)[8], [1.5, null, 'lemons'])
  assert.equal(draft.ingredients[0].original, '225 g unsalted butter, softened')
  assert.deepEqual(draft.steps.map((step) => step.group), ['Cake', 'Cake', 'Cake', 'Drizzle'])
  assert.equal(draft.steps[0].text, 'Heat the oven to 180C and line a loaf tin.')
  assert.equal(imageUrl, 'https://blog.example/wp-content/uploads/cake-1200x1200.jpg')
  assert.deepEqual(warnings, [])
})

test('a single Recipe block with an ImageObject and a publisher', () => {
  const { draft, imageUrl } = draftOf('single-recipe.html')
  assert.equal(draft.description, 'Smoky, quick and good the next day.')
  assert.equal(draft.servings, 6)
  assert.equal(draft.totalMinutes, 50)
  assert.equal(draft.category, 'main')
  assert.equal(draft.sourceName, 'Weeknight Kitchen')
  assert.deepEqual(draft.tags, ['beef', 'chili', 'make ahead'])
  assert.deepEqual(lines(draft).slice(0, 3), [[1, 'tbsp', 'vegetable oil'], [1, null, 'large onion'], [500, 'g', 'lean beef mince']])
  assert.deepEqual(lines(draft)[4], [1, 'can', 'crushed tomatoes'])
  assert.deepEqual(lines(draft)[6], [null, 'to-taste', 'salt and pepper'])
  assert.equal(draft.steps[2].text, 'Simmer for 40 minutes. Season.')
  assert.equal(imageUrl, '/images/chili.png', 'relative image URLs are resolved by the importer')
})

test('a nested recipe with instructions as one string', () => {
  const { draft, imageUrl } = draftOf('nested-main-entity.html')
  assert.equal(draft.servings, 2)
  assert.equal(draft.category, 'breakfast')
  assert.deepEqual(draft.steps.map((step) => step.text), [
    'Mix the oats, milk and yogurt in a jar.', 'Leave in the fridge overnight.', 'Top with honey and berries.'
  ])
  assert.deepEqual(lines(draft)[2], [0.5, 'cup', 'yogurt'])
  assert.equal(draft.ingredients[3].optional, true)
  assert.equal(imageUrl, 'https://breakfasts.example/oats.webp')
})

test('a recipe in a commented block next to invalid JSON', () => {
  const { draft } = draftOf('messy-blocks.html')
  assert.equal(draft.name, 'Tomato & Basil Pasta')
  assert.deepEqual([draft.servings, draft.yieldText], [4, null])
  assert.equal(draft.category, 'main')
  assert.deepEqual(draft.tags, ['pasta', 'quick', 'vegetarian'])
  assert.deepEqual(lines(draft)[2], [4, null, 'garlic cloves'])
})

test('sections holding plain strings, and empty fields', () => {
  const { draft } = draftOf('sections-and-strings.html')
  assert.equal(draft.category, 'baking')
  assert.equal(draft.cuisine, null)
  assert.deepEqual(draft.tags, [])
  assert.equal(draft.totalMinutes, 840)
  assert.deepEqual(draft.steps.map((step) => [step.group, step.text]), [
    ['Day 1', 'Mix the starter, water and flour. Rest for 1 hour.'],
    ['Day 1', 'Add the salt and fold every 30 minutes for 2 hours.'],
    ['Day 2', 'Shape the loaf.'],
    ['Day 2', 'Bake at 240C for 45 minutes.']
  ])
})

test('incomplete recipes get warnings and limits are applied', () => {
  const { draft, warnings } = recipeToDraft({
    '@type': 'Recipe',
    recipeIngredient: [...Array(105).fill('1 egg'), '(see notes)'],
    recipeInstructions: Array(61).fill('Stir.')
  })
  assert.equal(draft.name, 'Untitled recipe')
  assert.equal(draft.ingredients.length, 100)
  assert.equal(draft.steps.length, 60)
  assert.deepEqual(warnings, [
    'The recipe has no name',
    'Only the first 100 of 106 ingredient lines were kept',
    'Only the first 60 of 61 steps were kept'
  ])
  const empty = recipeToDraft({ '@type': 'Recipe', name: 'Air', recipeIngredient: ['(see notes)'] })
  assert.deepEqual(empty.warnings, ['1 ingredient line could not be parsed', 'The recipe has no steps'])
})
