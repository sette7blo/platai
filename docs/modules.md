# Platai Module Map

Who owns which behavior, which files a task should read, and which endpoints
each feature serves. Update this file in the same pull request that changes
ownership, dependencies or endpoints.

Endpoints marked *(planned)* are not built yet; their issue defines the exact
contract. Remove the mark when the endpoint ships.

---

## 1. How to use this file

1. Find the feature that owns the behavior in section 3 or 4.
2. Read its entry, then only its directory and the services it depends on.
3. If a task seems to need a feature not listed as a dependency, stop and check
   `docs/architecture.md` section 6 before widening the change.

A normal task reads:

```text
AGENTS.md + the issue + its docs/instruction.md section + its entry here
+ the owning directory + the services it depends on
```

---

## 2. Composition and infrastructure

| Path | Owns |
|---|---|
| `src/server/index.js` | Startup, listening, shutdown |
| `src/server/app.js` | Creating services and routes, request dispatch, error responses |
| `src/server/config/` | `.env` parsing (`config.js`), capabilities (`capabilities.js`) |
| `src/server/db/connection.js` | Opening SQLite, pragmas, running migrations |
| `src/server/db/migrations.js` | The ordered migration list and runner |
| `src/server/db/repositories/` | All SQL, one file (or folder) per table group |
| `src/server/shared/http.js` | JSON responses, body reading, same-origin write check |
| `src/server/shared/static-client.js` | Serving the built web app with cache headers |

Endpoint: `GET /api/capabilities` -> `{ ai, aiVision }`.

---

## 3. Server features

### auth

- Directory: `src/server/auth/`. Repository: `api-keys`.
- Depends on: nothing.
- Endpoints:
  - `GET /api/api-keys` -> `{ apiKeys: [...] }`
  - `POST /api/api-keys` `{ name }` -> `201 { key, apiKey }` (plain key shown once)
  - `DELETE /api/api-keys/:id` -> `204`
  - `GET /api/api-keys/current` (with a key) -> `{ apiKey }`
- `authenticate(req)` runs in `app.js` before any route.

### profile

- Directory: `src/server/profile/`. Repository: `settings`.
- Depends on: nothing.
- Spec: instruction.md section 12.
- Endpoints: `GET /api/profile`, `PATCH /api/profile`.
- Service contract: `getProfile()`, `getTimeZone()`, `getUnitSystem()`,
  `getWeekStart()`, `getMealSlots()`, `today()` (date in the profile time zone).

### ingredients

- Directory: `src/server/ingredients/`. Repository: `foods`.
- Depends on: nothing.
- Spec: instruction.md section 6.
- Pure modules other features may import: `units.js` (dimensions, conversion,
  display), `parse.js` (text line -> structured line), `food-names.js`
  (name normalization, display plurals).
- Unit table: `src/shared/units.json` (also used by the client for display).
- Shopping categories: `src/shared/shopping-categories.json`.
- Endpoints: `POST /api/ingredients/parse` `{ lines }` (preview parsing of
  lines, used by the editor and by agents), `GET /api/foods?q&category`,
  `PATCH /api/foods/:id` (`name`, `category`; `409` on a name clash),
  `POST /api/foods/:id/merge` `{ into }` (moves every recipe line, pantry
  item and grocery line to `into` and deletes the food, in one transaction).
  Listed foods carry `recipes`, how many recipes use them.
- Service contract: `findOrCreateFood(name)`, `getFood(id)`,
  `listFoods({ q, category })`, `updateFood(id, { name, category })`,
  `mergeFood(id, { into })`.
- Merging needs the features that reference foods, which depend on this one:
  `app.js` passes `reassignFood(fromId, intoId)` (calling `reassignFood` on
  recipes, pantry and groceries) and `recipeCounts()` into
  `createIngredientService`, so ingredients imports none of them.

### recipes

- Directory: `src/server/recipes/`. Repositories: `recipes`, `cook-log`.
- Depends on: ingredients, pantry (ADR 005).
- Spec: instruction.md sections 5, 8.3 (cook log), 13 (export).
- Categories: `src/shared/recipe-categories.json`.
- Calories (ADR 008, migration 12): `calories` (kcal per serving) and
  `caloriesEstimated`; a number set without the flag is not an estimate.
- Endpoints:
  - `GET /api/recipes` (`q`, `category`, `tag`, `favourite=1`, `maxMinutes`,
    `canMake=1` for recipes whose required foods all have a pantry item (any
    amount, "have some" or a staple; a recipe without food lines is left out),
    `archived=1` for archived only, `sort=name|newest|recent|most`, `limit`, `offset`;
    returns `{ recipes, total }` summaries), `POST /api/recipes`
  - `GET|PATCH|DELETE /api/recipes/:slug` (`PATCH { archived }` archives)
  - `POST /api/recipes/:slug/image` (raw JPEG, PNG or WebP body, 10 MB),
    `DELETE /api/recipes/:slug/image`; files served at `/media/recipes/<name>`
  - `GET /api/recipes/:slug/export` (schema.org Recipe plus a `platai` object;
    `?notes=1` adds personal notes), `GET /api/recipes/export` (download of all
    non-archived recipes, `?archived=1` for all)
- Media: `media.js` stores images in `<data>/media/recipes/`. Features that keep
  image URLs register them in `imageReferenceSources` in `app.js`; the sweep
  (startup and daily) deletes unreferenced images older than 24 hours.
- Service contract: `createRecipe`, `getRecipe(slug)`, `updateRecipe(slug, input)`,
  `deleteRecipe(slug)`, `listRecipes(query)`, `setImage(slug, buffer)`,
  `removeImage(slug)`, `listImageUrls()`, `exportRecipe(slug, options)`,
  `exportLibrary(options)`, `logCooked(slug, { date?, servings?, note?,
  rating? })`, `cook(slug, input)` (logs; returns `{ entry }`),
  `listCookLog(query)`, `deleteCookLogEntry(id)`, `getRecipeRef(slug)` and `getRecipeRefs(ids)` (the
  short form other features show: `{ id, slug, name, image, totalMinutes,
  servings, archived }`; `getRecipeRefs` returns a map by id), and
  `getIngredientLines(slugs)` for groceries (map by slug of `{ id, servings,
  lines }`, each line `{ foodId, foodText, quantity, quantityMax, unit,
  optional }`).
- Export format: `export.js`; the JSON import reads it back.
- Cook log (`cook-log.js`, repository `cook-log`):
  - `POST /api/recipes/:slug/cooked` `{ date?, servings?, note?, rating? }` ->
    `201 { entry }`. The date defaults to today in the profile time zone
    (`app.js` passes the profile's `today` in; recipes does not depend on
    profile); a future date is `400`. A rating also becomes the recipe's
    rating. Cooking never changes the pantry (ADR 005); a `usePantry` sent by
    an older client is ignored.
  - `GET /api/cook-log?recipe&from&to&limit&offset` -> `{ entries, total }`,
    newest first; `DELETE /api/cook-log/:id`.
  - Summaries carry `lastCooked` and `cookCount`; `GET /api/recipes` also sorts
    by `recent` (never cooked last) and `most`.
  - A recipe with cook log entries cannot be deleted (`409`).

### imports

- Directory: `src/server/imports/`. No repository: nothing is kept but a
  recipe (through the recipes service) and an import's picture.
- Depends on: recipes, ingredients, ai.
- Spec: instruction.md section 7.
- Endpoints:
  - `POST /api/imports/url` `{ url }`, `POST /api/imports/text` `{ text }`
    (at most 20,000 characters), `POST /api/imports/photo` (raw JPEG, PNG or
    WebP body, 10 MB; the client scales it to 2048 px first) -> `200 {
    import: { sourceType, sourceUrl, draft, warnings, image } }`, a draft for
    the editor; it is saved with `POST /api/recipes` (`image` passes the
    downloaded picture on). Text and photo go through the AI service and
    `recipeToDraft`; the photo is not kept.
  - `POST /api/imports/json` `{ json }` (object, list, `@graph`, Platai export,
    or the same as text; 5 MB) adds the recipes at once -> `201 { recipes:
    [{ slug, name, totalMinutes, warnings }], skipped: [{ name, error }] }`.
- Modules: `fetch-page.js` (the only code that fetches remote content; follows
  security.md 6), `json-ld.js`, `schema-org.js` (Recipe node -> draft), `step-times.js`
  (cook time added up from the steps when the source gives none),
  `html-text.js`.
- Uses `recipeService.createRecipe`, `storeImageFile`, `hasImageFile`,
  `findDuplicates`. An import's picture no recipe took is removed by the
  media sweep after its grace period.

### meal-plan

- Directory: `src/server/meal-plan/`. Repository: `meal-plan`.
- Depends on: recipes, profile, pantry (read only, ADR 006).
- Spec: instruction.md sections 8, 9.
- Endpoints:
  - `GET /api/plan?from&to` (both or neither; default the current week in the
    profile time zone; at most 62 days) -> `{ from, to, entries }`
  - `POST /api/plan` `{ date, slot, recipe?: slug, servings?, note? }` -> `201 { entry }`
  - `GET|PATCH|DELETE /api/plan/:id` (`PATCH` moves with `date`/`slot`, edits
    `servings`/`note`; the recipe cannot change)
  - `POST /api/plan/:id/copy` `{ date, slot }` -> `201 { entry }`
  - `POST /api/plan/clear` `{ from, to }` -> `{ removed }`
  - `POST /api/plan/suggest` `{ from, to, slots?, seed? }` -> `{ from, to,
    slots, entries, unfilled }`, writing nothing. An entry is `{ date, slot,
    servings, recipe, reasons, alternatives: [{ recipe, reasons }] }`;
    `unfilled` lists `{ date, slot }` no recipe was left for.
  - `POST /api/plan/batch` `{ entries: [...] }` (1-100, as `POST /api/plan`)
    -> `201 { entries }`, all or none
  - `GET /api/today` -> `{ date, entries, next }` (`next` is the first planned
    day within 14 days when today is empty)
- Entry: `{ id, date, slot, position, servings, note, recipe }`, `recipe` being
  `{ slug, name, image, totalMinutes, servings, archived }` or `null` for a note.
  Sorted by date, the profile's slot order (unknown slots last), then position;
  a new or moved entry goes last in its slot.
  - `GET|POST /api/plan/templates` (`POST { name, from }` saves the 7 days from
    `from`), `GET|PATCH|DELETE /api/plan/templates/:id` (`PATCH { name }`)
  - `POST /api/plan/templates/:id/apply` `{ from, replace? }` -> `{ added,
    skipped }` (entries go after existing ones; `replace` clears the 7 days
    first; archived recipes and slots no longer in the profile are skipped)
- Templates: names unique ignoring case (`409`), at most 100. A template entry
  is `{ day (0-6 from the week's first day), slot, position, servings, note,
  recipe }`. Deleting a recipe removes it from templates.
- Modules: `week.js` (date arithmetic on `YYYY-MM-DD`), `validation.js`,
  `templates.js` and `template-routes.js`, `recipe-view.js`, `suggest.js`
  (the suggestion rules, pure).
- Repository folder `db/repositories/meal-plan/`: `entries.js`, `templates.js`.
  Writes made of several calls use `db/transaction.js` (`inTransaction`, a
  transaction that nests), shared with the recipe and grocery repositories so
  a food merge commits as one.
- Recipes referenced by plan entries cannot be deleted (`ON DELETE RESTRICT`;
  the recipes service answers `409`).
  - `POST /api/plan/:id/cooked` `{ note?, rating? }` -> `201 { entry, cookLog }`
    (logs the entry's recipe and servings on its date, or today if the entry
    is ahead; `400` for a note entry, `409` when already cooked). Entries
    carry `cooked`; deleting the log entry unlinks it.

### pantry

- Directory: `src/server/pantry/`. Repository: `pantry`.
- Depends on: ingredients.
- Spec: instruction.md section 10.
- Files: `service.js`, `validation.js`, `routes.js`; repository
  `db/repositories/pantry.js` (`pantry_items`, one item per food,
  migration 10).
- Endpoints: `GET /api/pantry?q&staple` -> `{ items }` (by shopping category,
  then food); `POST /api/pantry` `{ text }` or `{ food, quantity?, unit?,
  note?, staple? }` -> `201`, or `200` when the food was already there and
  the stock is added to it; `PATCH|DELETE /api/pantry/:id`;
  `POST /api/pantry/remove` `{ ids }` (1 to 500, in one transaction, ids no
  longer there skipped) and `POST /api/pantry/clear` `{ keepStaples? }`,
  both -> `{ removed }`; `POST /api/pantry/batch` `{ items: [{ text } | {
  food, ... }] }` (1 to 100, all or none) -> `201 { items, created }`.
- `matchFoods(names)` -> `[{ food, item }]`: each name as the catalog writes
  it, with its pantry item (by match key) or null; nothing is created (chef's
  pantry photo).
- Service contract for groceries: `addStock({ foodId, quantity, unit })`
  (adds to the food's item, else to one with the same match key; sums amounts
  that convert, otherwise "have some") and
  `coverage({ foodId, quantity, unit, alternatives })` -> `{ covered: 'full' |
  'partial' | 'none', remaining, itemId, staple, have }` (`have`: the item's
  amount in the need's unit when partial). A quantity without a unit is a count; units like
  pinch say nothing about the amount and count as "have some".
- Recipes may read this feature (ADR 005): `listFoodIds()` feeds the
  library's "can make now".

### groceries

- Directory: `src/server/groceries/`. Repository: `groceries`.
- Depends on: meal-plan, recipes, pantry, ingredients, profile.
- Spec: instruction.md section 11.
- Files: `service.js`, `merge.js` (pure merging and amount display),
  `validation.js`, `routes.js`; repository `db/repositories/groceries.js`
  (`grocery_lines` and the one-row `grocery_list` with the last range,
  migration 11; `pantry_item_id` and `pantry_quantity`, migration 15).
- Endpoints: `GET /api/groceries` -> `{ lines, range }` (by shopping
  category, then food; each line has `display` in the profile unit system);
  `POST /api/groceries/generate` `{ from?, to? }` (default today to the end
  of the profile week, at most 62 days); `POST /api/groceries` `{ text }`
  (manual line); `PATCH|DELETE /api/groceries/:id`;
  `POST /api/groceries/clear-checked`; `POST /api/groceries/clear` (every
  line and the range); `GET /api/groceries/export.txt` (lines to buy only);
  `POST /api/groceries/:id/need` -> `{ lines, range }` (a line from the
  pantry: the covering item is removed from the pantry and every line it
  covered becomes an unchecked line to buy; `400` for any other line);
  `POST /api/groceries/confirm-pantry` -> `{ confirmed }` (checks every line
  from the pantry).
- Lines carry `pantry` (a generated line the pantry is assumed to cover; its
  check means "have it") and `pantryHas` (what the pantry has of a line it
  covers in part, as display text, else null). Lines a staple covers are
  left out.
- Uses `recipeService.getIngredientLines(slugs)`, `mealPlanService.listEntries`,
  `pantryService.coverage`, `addStock` and `removeItems`.
- `merge_key` is the food and how its amounts combine (weight, volume, count,
  one count unit, or "some"); generated lines never share one (unique index),
  and a manual line with the same key replaces the generated one. With the
  "as written" unit system a single source keeps its unit and a sum takes
  the largest unit that went into it.
- A generated line keeps the food as the recipes wrote it, without
  preparation words (`stripDescriptors`; a plural when any recipe used one),
  in `text`, and shows it while its core name is still the catalog food;
  counted lines follow their count.
- Checking a line to buy adds it to the pantry when the profile says so, so
  regenerating moves what was bought to the pantry section; checking a line
  from the pantry never adds stock. Editing a line from the pantry makes it
  a manual line to buy.

### backup

- Directory: `src/server/backup/`. No repository: works on a consistent copy of
  the database file and the media folder.
- Depends on: nothing.
- Spec: instruction.md section 13.
- Endpoints: `GET /api/backup` (streamed `.platai` archive: gzipped JSON with
  a manifest, the database and `media/`), `POST /api/backup/restore` (the
  archive as the body, `Content-Type: application/vnd.platai.backup` and
  `X-Platai-Restore-Confirm: replace`). Safety backups go to
  `<data>/backups/`, newest 5 kept.

### ai

- Directory: `src/server/ai/`. No repository.
- Depends on: profile.
- Spec: instruction.md section 14.
- `client.js` is the only code that calls the AI service: `POST
  <AI_BASE_URL>/chat/completions` (`response_format: json_object`) and
  `/images/generations` (`response_format: b64_json`), the key as a Bearer
  token, a 300 s timeout (`AI_TIMEOUT_SECONDS`). `chatJson` sends
  `reasoning_effort` when given; the service passes `AI_REASONING_EFFORT`
  only with the text model, never the vision or image model. Errors are 502
  (504 on a timeout) with the
  provider's message, the key redacted; a refused key says so, and a 403 with
  a message (a declined request) shows that message.
- Service: `createAiService(config.ai)` -> `{ textReady, visionReady,
  imageReady, structureRecipeText(text), structureRecipePhoto({ data,
  mediaType }), askChef({ kitchen, messages }), createRecipe({ kitchen,
  request }), suggestIdeas({ kitchen }), changeRecipe({ kitchen, recipe,
  change }), makePicture(recipe) }`. The structure functions return a
  schema.org Recipe object for imports to convert; 503 when not set up, 422
  when the answer holds no recipe. Chef answers are checked: a recipe needs a
  name and ingredients. Chef prompts are in `chef-prompts.js`.

### chef

- Directory: `src/server/chef/`. No repository.
- Depends on: ai, recipes, pantry, meal-plan, read only (ADR 007); `app.js`
  passes the import service (to save) and the profile's default servings.
- Spec: instruction.md section 14.1.
- Endpoints, all `POST`, 503 without AI:
  - `/api/chef` `{ messages: [{ role, content }], useKitchen?, recipe?: slug }`
    -> `{ reply, recipe }`. Up to 40 messages of 4000 characters, the last
    from the user; the oldest go first past 24000 characters.
  - `/api/chef/create` `{ idea, servings?, maxMinutes?, method?: slow-cooker |
    make-ahead, pantry?: only | mostly | any, avoid?, useKitchen?, exclude?:
    names }` -> `{ recipe, note }`.
  - `/api/chef/ideas` -> `{ ideas: [{ name, why, missing, library, slug }] }`;
    always reads the kitchen; `slug` when the name matches a library recipe.
  - `/api/chef/plan` `{ days: dates (1-14, today to 30 days ahead), slots,
    usePantry?, quickWeeknights?, tryNew?, notes?, swap?: { date, slot },
    keep?: [{ date, slot, name }] }` -> `{ meals: [{ date, slot, kind:
    recipe | new | leftovers, name, why, slug, totalMinutes }], open, note,
    servings, skipped }`, or `{ meal }` for a swap. Writes nothing; the client
    adds meals with `POST /api/plan/batch`. `chef/plan.js` holds the request,
    the context and the answer checks.
  - `/api/chef/change` `{ recipe: slug | Recipe, change, useKitchen? }` ->
    `{ recipe, changes }`.
  - `/api/chef/calories` `{ recipe: slug | Recipe }` -> `{ calories }`, kcal
    per serving, estimated and not saved (422 when the AI cannot tell); the
    client saves it with `caloriesEstimated: true`.
  - `/api/chef/picture` `{ recipe: slug | Recipe }` -> `{ image }`, stored in
    `/media/recipes/` (swept after a day if nothing uses it). 503 without
    `AI_IMAGE_MODEL`.
  - `/api/chef/pantry-photo`, the photo as the raw body (JPEG, PNG or WebP,
    10 MB) -> `{ items: [{ text, food, inPantry }] }`, at most 60 foods, one
    line each; 503 without `AI_VISION_MODEL`, 422 when no food is seen.
    Writes nothing; the client adds the lines kept with `POST
    /api/pantry/batch`. `chef/pantry-photo.js` checks the answer.
  - `/api/chef/save` `{ recipe: Recipe, image? }` -> `201 { recipe: { slug,
    name, totalMinutes, warnings } }`, added to the library
    (`saveChefRecipe`); `image` must be a stored picture.
- `kitchen.js`: the plain-text summary (pantry foods and amounts, up to 200
  recipe names with category, minutes and favourite, the current week's
  plan), the open recipe's details, and a library recipe as schema.org.

---

## 4. Client features

| Directory | Owns | Routes |
|---|---|---|
| `src/client/app/` | Shell, navigation, capabilities, tokens | all primary routes |
| `src/client/recipes/` | Library, recipe page with cook mode, editor | `/recipes`, `/recipes/:slug`, `/recipes/new`, `/recipes/:slug/edit` (`/recipes/:slug/cook` redirects) |
| `src/client/imports/` | Add a recipe (import forms) and an import in the editor | `/recipes/add`, `/recipes/add/import` |
| `src/client/plan/` | Week grid, templates, Today | `/plan`, `/today`, `/` |
| `src/client/groceries/` | Grocery list | `/groceries` |
| `src/client/pantry/` | Pantry list | `/pantry` |
| `src/client/settings/` | Profile, API keys, AI status, backup | `/settings` |
| `src/client/chef/` | The floating Chef button and chat sheet | none (mounted by `app/main.ts` when AI is available) |
| `src/client/shared/` | UI pieces used by two or more features | none |

Each client feature has its own `api.ts` for the endpoints it calls and its own
CSS file imported from `app/main.ts`.

Mounting a page: a feature exports `pages: PageRoute[]` from its `pages.ts`;
`app/main.ts` adds them to the list it passes to `mountShell`. A route is `{ pattern, render(main, context) }` with
`:name` segments (`/recipes/:slug`); literal segments win over parameters.
`render` may return a cleanup function. The `PageContext` (`app/pages.ts`)
gives `params`, `query`, `capabilities`, `navigate`, `setTitle`,
`setLeaveGuard` (unsaved-changes prompt) and `setBack` (the back link the
phone top bar shows in place of the brand).
Primary destinations without a mounted page show a placeholder.

Page kit (`src/client/shared/`): build pages from these rather than ad hoc
markup, so every page has the same look. `page-chrome.ts` has `pageHeading`
(title, eyebrow, back link, actions; it calls `setTitle` and `setBack`),
`iconButton` and `sectionTitle`; `page-states.ts` has `pageEmpty`,
`pageError` and skeletons; `disclosure.ts` the expandable settings row;
`sheet.ts` the bottom sheet and chip choice groups; `icons.ts` the stroke icon
set, `shopping.ts` the shopping categories in aisle order (`groupByCategory`),
`share-text.ts` text sharing (share menu, clipboard, or a sheet to copy by
hand), `image-share.ts` image sharing (share menu, else download) and
`share-canvas.ts` the drawing kit for 1080x1350 share images in the light
palette whatever the theme. Styles are in `shared/page.css`, design tokens and the Archivo font in
`app/styles/tokens.css`. Dark tokens apply under `html[data-theme="dark"]`,
set by `app/theme.ts` (and early by the script in `index.html`) from the
per-device Appearance setting, never from a media query in feature CSS. Ink-black is the primary button; the tomato accent is
kept for the one main action on a page (Save, Import).

Pantry (`src/client/pantry/`): items by shopping category, an add field
that takes a line ("2 kg flour"), search and a staples filter, and a sheet
per item for amount, unit, note and staple. Select mode turns rows into
checkboxes with Select all and Remove; Clear pantry, at the end, empties it
with staples kept unless unticked. With AI vision, Add from a photo
(`photo-sheet.ts`) lists what Chef read from one or more photos as editable,
ticked lines, and adds the ticked ones in one request.

Settings has a Foods row (`settings/foods.ts`): search the catalog, open a
food to rename it or change its category, or merge it into another food
(confirmed by name). A rename that clashes offers to merge instead.

Chef (`src/client/chef/`): `mountChefButton(capabilities)` adds the round
button. `chef-sheet.ts` is the sheet: a start screen with the five choices
and "Use my kitchen" (kept in `localStorage`), and a stack of views with
Back. Views: `create-view.ts`, `ideas-view.ts`, `plan-view.ts` (Plan my meals, kept in `sessionStorage` by `plan-store.ts`; a new dish saved from it becomes a library meal at once; also opened by "Plan with Chef" on the Plan page through `openChef(capabilities, showPlanForm)`), `change-view.ts` (a recipe
picker unless on a recipe page) and `chat-view.ts` (conversation in
`sessionStorage`). `recipe-card.ts` is the full card with its actions; Save
recipe adds it to the library and offers Open recipe. Links close the
sheet and push the URL for the shell. `picture-sheet.ts` makes a picture of a
recipe (a slug, or the recipe as it stands in a form) and hands back the
stored path; the recipe page and the editor's image field upload it as a
file.

Groceries (`src/client/groceries/`): the list by category with checked
lines last in their group (`groups.ts`, pure), each line's recipes from the
plan entries of the list's range, a sheet to make the list for a range,
edit or delete a line, Share (through `shared/share-text.ts`) and Clear checked. Check-offs go through
`check-queue.ts` (pure): the box flips at once, a failed save is retried
with backoff (1 s doubling to 30 s) while the page is open and at once when
the connection or the page comes back, and shows "Not saved" until it is.
A generated line whose plan entries are all gone from the plan shows "No
longer planned" and the page offers to make the list again (`isStale`).
Lines from the pantry are in a folded "From the pantry" section above the
categories (`pantryLines`), with the count still to check: the box means
"have it", Need it moves a line to the list and out of the pantry, All good
checks them all. A line the pantry covers in part says "Pantry has ..."
(`detailText`). Share leaves the pantry section out.

Recipes (`src/client/recipes/`): library (filters kept in the URL) and the
recipe page. Share on the recipe page (`recipe-share.ts`) sends the recipe as
text (`recipe-text.ts`, pure: scaled ingredients and steps, never notes) or as
a picture card drawn in the browser (`recipe-card-image.ts`); there is no
share link and no server route. Amounts are formatted client side from `src/shared/units.json`
with the same rules as the server; scaling is display only. The editor
(`/recipes/new`, `/recipes/:slug/edit`) is `mountRecipeForm` in
`recipe-form.ts`, reused for an import; its state and payload logic is
in `editor-model.ts`, group moves in `groups.ts`. Calories (`calories.ts`,
`calories-field.ts`): on library cards, as a pill on the recipe page (with
Estimate calories when missing and AI is on), and a form field with Estimate.
Cook mode is a switch on the recipe page that keeps the screen on while
pressed and the page is open (`keep-awake.ts`, as Setrai's live session: NoSleep.js,
bundled into the client, with the Wake Lock API or its silent video where the
API is missing, as on plain HTTP; every tap while on retries a refused play,
as does coming back to the page; the video is unloaded when cook mode ends
or the page is hidden, so iOS does not list it on the lock screen). `?cook=1&servings=` opens a recipe with it on and the servings
set (`cook-query.ts`); Today's Cook uses it, and the old
`/recipes/:slug/cook` address redirects there. Ingredient lines are drawn by
`ingredient-item.ts`.

Imports (`src/client/imports/`): `/recipes/add` (`add-page.ts`,
`import-form.ts`: a link, a photo, pasted text, JSON or writing it by hand)
and `/recipes/add/import` (`import-page.ts`: the draft in `mountRecipeForm`
with its source and warnings above; Save creates the recipe, leaving asks
first). The draft is kept for the tab by `pending.ts` until saved. A JSON
import is added at once and summed up on the page. The manifest's
`share_target` opens Add a recipe with a shared page's address filled in; it
is never fetched without a tap. Recipe slugs `new`, `add` and `export` are
reserved.

Plan (`src/client/plan/`): `/plan?week=` (`week-page.ts`; days stacked on
phones, a grid of day cards on wide screens; a week bar with previous, next
and the dates, which go back to this week when another is shown; Suggest
meals and Plan with Chef side by side; the More button opens `week-menu.ts`
with save and apply templates and clear week) and `/today` (also `/`, `today-page.ts`:
today's entries by slot with Open, Cook and Cooked, else the next planned day). Entry cards and their action
sheet (move, copy, servings, cooked, remove; no hover or drag) are in
`entry-view.ts`; adding in `entry-sheet.ts`, which the recipe page also opens
for "Add to plan"; the day and slot picker in `place-sheet.ts`. Date maths
and grouping by slot are pure in `week.ts`, on `YYYY-MM-DD` strings in UTC so
the device time zone never shifts a day.

Settings (`src/client/settings/`): profile form (each change saved on its
own; the time zone is filled from the browser when empty), meal slots, API
keys, AI status, backup and restore, version (`GET /api/version`).

Shared client modules: `shared/dom.ts` (`el`, `append`, `icon`; text only
through `textContent`) and `shared/http.ts` (`request`, `ApiError`), which every
feature's `api.ts` uses. Base controls (`.button`, `.input`, `.field`, `.card`,
`.message`, `.chip`) are in `app/styles/controls.css`.

Icons: `public/icons/platai-icon.svg` is the mark; the PNG sizes are drawn by
`node scripts/render-icons.mjs`.
