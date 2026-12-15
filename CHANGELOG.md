# Changelog

All notable changes to Platai will be documented here.
Versions follow [Semantic Versioning](https://semver.org): `MAJOR.MINOR.PATCH`

- **MAJOR** — breaking changes (e.g. DB schema requires migration)
- **MINOR** — new features, backwards compatible
- **PATCH** — bug fixes, visual tweaks

---

## [Unreleased]

### Added
- The grocery list no longer hides what the pantry covers. Those lines go to a folded "From the pantry" section with a count to check: tick what is there, Need it puts a line on the list and takes the item out of the pantry, All good ticks them all. A line the pantry covers in part says what it has ("Pantry has 200 g"). Staples stay hidden, and Share sends only what is to buy. New endpoints `POST /api/groceries/:id/need` and `POST /api/groceries/confirm-pantry`; lines carry `pantry` and `pantryHas`. Migration 15.

### Removed
- Cooking no longer takes the used amounts out of the pantry, and the "Remove used amounts from pantry when cooked" setting is gone: the pantry was rarely logged closely enough for the result to be right. `POST /api/recipes/:slug/cooked` and `POST /api/plan/:id/cooked` no longer answer a `pantry` field, and `usePantry` sent to them is ignored. Migration 14 drops the stored setting.

### Fixed
- The pantry now counts a food under another name for the same thing: "garlic clove" covers garlic and "turmeric" covers ground turmeric, on the grocery list, when cooking and in "can make now". A recipe line such as "tomato sauce (or passata)" is left off the grocery list when the pantry has passata.
- Adding to the pantry no longer creates a second item for a food it already holds under another name: checking off garlic adds to "garlic clove", and a pantry photo line for cumin starts unticked when "ground cumin" is there.

## [v0.8.0] - 2026-12-08

### Added
- Share a recipe from its page: as text with the ingredients at the servings shown and the steps, or as a picture card with the dish photo and ingredients. Both go to the phone's share menu; on plain HTTP the text is copied and the card downloads. Personal notes are never shared.

## [v0.7.0] - 2026-12-07

### Added
- `AI_REASONING_EFFORT` (`low`, `medium` or `high`) sets how long a reasoning text model thinks before Chef answers: lower is faster with less depth. It is sent only with the text model, so a separate vision model is unaffected. `AI_TIMEOUT_SECONDS` sets how long one AI call may take; the default is now 5 minutes instead of 2. See docs/configuration.md.

### Changed
- On phones, the Chef button slides away while scrolling down a page or typing in a field, and comes back on scrolling up, so it no longer covers recipe cards or form fields.

## [v0.6.0] - 2026-12-06

### Changed
- No more inbox. A link, photo or pasted text now opens straight in the recipe editor with its picture and any warnings (such as a possible duplicate); Save adds it to your recipes, and leaving asks first. JSON is added at once, with any recipe that could not be added named and why. Chef's "Save to inbox" is now "Save recipe", and a new dish written from a Chef plan is ready to add to the plan as soon as it is saved. Approve or discard anything still in your inbox before upgrading: database migration 13 removes it.
- API: `POST /api/imports/url`, `/text` and `/photo` answer `200 { import }` (a draft, not stored); `POST /api/imports/json` answers `{ recipes, skipped }`; `POST /api/chef/save` answers `{ recipe }`; `POST /api/recipes` takes `image`, a picture Platai stored. `/api/inbox` is gone.

## [v0.5.0] - 2026-12-06

- Chef: with AI set up, a round chef button in the corner of every page opens Chef with four choices. Create a recipe (what you feel like, servings, time, how much to use the pantry, what to avoid) gives a full recipe; What can I cook now? gives three ideas from your pantry and recipes; Change a recipe makes one of yours vegetarian, lighter, halved, Instant Pot and more, as a new recipe; Ask a question is a chat. Every recipe can be changed further and saved to the inbox for review. With "Use my kitchen" on (the default) Chef knows your pantry, recipe names and this week's plan. API: `POST /api/chef`, `/api/chef/create`, `/ideas`, `/change`, `/picture`, `/save`.
- Chef's Create a recipe has more time choices (15, 30 and 45 minutes, 1 and 2 hours, any) and a way of cooking: slow cooker (the time is the hands-on work) or make ahead.
- Chef can plan your meals: "Plan my meals" in Chef or "Plan with Chef" on the Plan page. Pick days and meals, and say whether to use what you have, keep weeknights quick or try one new recipe, plus any wishes ("pizza on Friday"). Chef fills the empty meals from your recipes, with a reason for each, Swap and Remove, and can plan leftovers for lunch. Add to plan puts them on the plan; a new dish is written and approved through the inbox first, and approving it brings you back to the plan to add it. The plan is kept while the tab is open (Continue your meal plan). Quick on weeknights means 45 minutes.
- Pictures of dishes: set `AI_IMAGE_MODEL` to an image generation model and Chef's recipes get "Make a picture"; the picture is saved with the recipe. "Make a picture" is also in the recipe editor's Image section (to add or replace a photo), on the inbox review (with Remove picture) and on a recipe page without a photo. Pictures are made only when asked, since each one is billed by the provider.
- AI: a request the AI service declines now says so, instead of reporting a refused API key.
- Pantry: "Select" lets you tick several items and remove them at once, and "Clear pantry" at the end of the list empties it, keeping staples unless you untick that. API: `POST /api/pantry/remove`, `POST /api/pantry/clear`.
- Pantry: "Add from a photo" (with an AI vision model) lists the food Chef sees in a photo of a cupboard, fridge or freezer, as lines like "3 cans chickpeas" or "500 g frozen broccoli" (a weight or volume only when the label prints it). Tick and correct them, add more photos, then add them in one go; foods already in the pantry start unticked so their amounts are kept. API: `POST /api/chef/pantry-photo`, `POST /api/pantry/batch`.
- Calories per serving on recipes: shown on the library cards and the recipe page, read from recipe sites that publish them, typed in the editor, or estimated by Chef (Estimate calories on a recipe page or in the editor, and on Chef's own recipes). Estimates read "about". Exports and imports carry them. API: `calories` and `caloriesEstimated` on recipes, `POST /api/chef/calories`.
- Imports: a recipe that gives no times (a photo of a card, pasted text, a page without them) gets its cook time added up from the steps, such as "5 to 7 minutes" and "about 8 minutes", with about 10 minutes more for a pressure cooker to come up to pressure. A photo or text import also gets the AI's estimate of the prep time. The review flags both to check.
- Plan: a tidier top. The week's dates sit between the arrows (tap them to go back to this week), Suggest meals and Plan with Chef share one row, and Save as template, Apply template and Clear week moved to the ... button beside the title.
- Recipe page: Cook mode, Add to plan and Mark cooked fit on one row on a phone. Cook mode shows it is on by its filled button and a check.
- Recipe editor: each ingredient is one line that reads like the recipe ("2 tbsp flour, sifted"); tap it to change the amount, unit, food or note, then Done. Lines that need attention and new lines start open.
- Plan: a day with nothing planned is one slim row with "+ Dinner" (one button per meal), so an empty week fits on a phone screen and planned meals stand out.
- Today: with nothing planned for today, it offers What can I cook now? (with AI) and Plan the week, and lists up to four of your recipes to cook again: favourites first, those not cooked for longest first, nothing cooked in the last week.
- Recipe page: a long description shows three lines with More; the photo is at most 320px tall, so the ingredients come into view sooner.
- Polish: Add a recipe shows Photo, Paste text and JSON as one row of buttons; Groceries hides Share and Clear checked until they apply and no longer repeats the dates; recipe cards on a phone leave out the category so the time and calories fit; week ranges use an en dash.

## [v0.4.0] - 2026-12-04

- Plan: "Suggest meals" proposes recipes from your library for the week's empty dinners (or any meals you pick), preferring what the pantry can make, favourites, recipes not cooked lately and quick ones on weekdays, without repeating a main meat on consecutive days. Swap or remove proposals, then add them all at once. No AI needed. API: `POST /api/plan/suggest`, `POST /api/plan/batch`.
- Adding a recipe starts from the + on Recipes: one page offers a link, a photo, pasted text, JSON or writing it yourself, and an import opens its review straight away. The inbox now only lists recipes waiting for review. Pages shared from other apps open this page with the link filled in.
- Optional AI, off by default: set `AI_ENABLED`, `AI_BASE_URL`, `AI_API_KEY` and `AI_TEXT_MODEL` (and `AI_VISION_MODEL` for photos) to any OpenAI-compatible service. Add a recipe then offers "Paste recipe text" and "From a photo"; the AI turns either into an inbox item to review like any other import. API: `POST /api/imports/text`, `POST /api/imports/photo`.
- The ingredient reader understands more lines: preparation without a comma ("4 cloves garlic minced", "2 carrots peeled and diced"), "plus extra for frying" and "to serve", "juice of half a lemon" and "zest of 1 orange", "half an onion", can and jar sizes ("1 15-ounce can black beans", "2 x 400g tins tomatoes") and "boneless, skinless chicken thighs". Recipes already saved keep their lines as they are.

## [v0.3.2] - 2026-12-04

- Recipe library: a "Can make now" filter shows the recipes whose every required food is in the pantry (any amount, "have some" or a staple; optional ingredients are ignored). API: `GET /api/recipes?canMake=1`.
- Cooking can take the amounts used out of the pantry, following the "Remove used amounts from the pantry" setting: the Cooked sheet has a "Take from the pantry" option, and the plan's Mark cooked asks when the setting is "Ask each time". Amounts are scaled to the servings cooked; staples, "have some" items and amounts in units that do not compare are left alone, and an item used up is removed. A pantry problem never stops the cook being logged. API: `usePantry` on both cooked endpoints, and a `pantry` field in their response.

## [v0.3.1] - 2026-12-04

- Grocery list: a checked line no longer unchecks itself a moment later. When meals were removed from the plan after the list was made, their lines say "No longer planned" and the page offers to make the list again. New "Clear list" at the end of the list empties it, lines added by hand included (asks first; `POST /api/groceries/clear`).
## [v0.3.0] - 2026-12-04

- Foods in Settings: search the food catalog, see how many recipes use each food, rename a food or change its shopping category, and merge two names of one thing ("scallion" into "green onion"). Merging moves every recipe line, pantry item and grocery line and deletes the merged food, all at once; pantry items of both are added together. Renaming to a name that exists offers to merge instead. `POST /api/foods/:id/merge`.
- Grocery lines name the food as the recipes wrote it, without preparation words: "berries", "2 cans tomatoes", "2 cloves garlic" (from "minced garlic") instead of the catalog's singular "berry" or "tomato". When recipes disagree the plural is used; counted foods follow their count ("4 eggs", "1 onion"); a renamed food shows its new name. Make the list again to update one made before.
- Pantry and Groceries pages. Pantry: add "2 kg flour" or "olive oil", search, show staples, and tap an item to change its amount or note, mark it a staple or remove it. Groceries: make the list from the plan for a range of days, check lines off with large rows (checked lines move to the end and are struck through), add lines by hand, edit or delete a line, see which recipes a line is for, clear checked, and share the list as text. Check-offs made with no signal are kept, marked "Not saved", and saved when the connection returns.
- Vague amounts no longer end up in the food name: "a few berries", "a little olive oil" and "some parsley" link to berries, olive oil and parsley with no amount (the phrase becomes the note), so they combine on the grocery list and match the pantry. "a good pinch of salt" reads as a pinch.
- Grocery list API: generate one list from the meal plan (scaled to the planned servings, merged by food, minus what the pantry has, staples left out), add lines by hand, check off (adds to the pantry), clear checked and export as text: `GET|POST /api/groceries`, `POST /api/groceries/generate`, `PATCH|DELETE /api/groceries/:id`, `POST /api/groceries/clear-checked`, `GET /api/groceries/export.txt`. Regenerating keeps checks and hand-added lines and never duplicates. No page yet. Adds database migration 11.
- Pantry API: keep what is in the kitchen, with optional amounts, notes and staples: `GET|POST /api/pantry`, `PATCH|DELETE /api/pantry/:id`. Adding "500 g flour" to 2 kg of flour makes one item of 2.5 kg. No page yet. Adds database migration 10.
- Preparation and size words no longer make a separate food: "minced garlic", "large eggs" and "chopped fresh parsley" link to garlic, egg and parsley, so they will combine on the grocery list and match the pantry. Recipes still show the words as written. Existing foods are merged on upgrade. Adds database migration 9.
- Recipe lines show the food as the recipe wrote it ("red pepper flakes", "Coconut Aminos") instead of the food catalog's singular name. Existing recipes are updated from their original lines. Adds database migration 8.

## [v0.2.1] - 2026-12-03

- Cook mode keeps an iPhone screen on over plain HTTP, including the home-screen app, using NoSleep.js as Setrai does; any tap on the page restarts it after the phone was locked or another app was opened. Opened from Today, it starts on the first tap. It no longer leaves a "No Sleep" clip on the iPhone lock screen.
- Ingredient amounts now show as each recipe wrote them (cups, tsp, oz), only scaled, instead of being converted to metric. New unit setting "As written", the default; Metric and US still convert. A household that chose Metric or US in Settings keeps it.
- Cook mode is now a switch on the recipe page that keeps the screen on, with the whole recipe in view, instead of a full-screen view with one step at a time. It also works over plain HTTP, where browsers have no wake lock, by playing a tiny silent video. Today's Cook opens the recipe with cook mode on and the planned servings.

## [v0.2.0] - 2026-12-03

- Meal plan API: plan a recipe (with servings) or a note by date and meal slot, move, copy, remove and clear a range: `GET|POST /api/plan`, `GET|PATCH|DELETE /api/plan/:id`, `POST /api/plan/:id/copy`, `POST /api/plan/clear`, and `GET /api/today`. A recipe in the plan can no longer be deleted (`409`), only archived. Adds database migration 5.
- Meal plan templates: save a week as a named template and apply it to any week, added to what is there or replacing it; archived recipes and removed meal slots are skipped and reported. `GET|POST /api/plan/templates`, `GET|PATCH|DELETE /api/plan/templates/:id`, `POST /api/plan/templates/:id/apply`. Adds database migration 6.
- Cook log: mark a recipe cooked from its page (date, servings, note, rating) or a plan entry with `POST /api/plan/:id/cooked`; `POST /api/recipes/:slug/cooked`, `GET /api/cook-log`, `DELETE /api/cook-log/:id`. The library sorts by recently and most cooked, and a recipe with cook log entries can no longer be deleted (`409`), only archived. Adds database migration 7.
- Cook mode: open a recipe full screen with one large step at a time (tap, swipe or arrow keys), the ingredients scaled to the chosen servings with tick-off, and the screen kept awake while it is open.
- Plan and Today pages: plan the week by tapping a meal slot to add a recipe or a note, move, copy, change servings, mark cooked or remove from each entry's menu, save and apply week templates and clear a week. Today, now the start page, shows today's meals with Open, Cook and Cooked, or the next planned day. Recipe pages gain Add to plan.

## [v0.1.0] - 2026-12-03

- Project foundation: Node.js server with SQLite migrations, API keys, capabilities endpoint, web app shell, Docker image and CI.
- Profile settings: `GET` and `PATCH /api/profile` for display name, time zone, unit system, week start, default servings, meal slots and pantry behavior.
- Ingredient units with exact conversion and friendly display, and a deterministic ingredient line parser previewable at `POST /api/ingredients/parse`.
- Food catalog with singular name matching and a guessed shopping category: `GET /api/foods`, `PATCH /api/foods/:id`. Adds database migration 2.
- Recipes API with structured ingredients, search, filters, sorting and archiving: `GET|POST /api/recipes`, `GET|PATCH|DELETE /api/recipes/:slug`. Adds database migration 3.
- Recipe images: upload (JPEG, PNG, WebP up to 10 MB, checked by content), remove, served from `/media/recipes/`; unused images are deleted after 24 hours.
- Recipe export as schema.org JSON with Platai fields: `GET /api/recipes/:slug/export` and `GET /api/recipes/export` for the whole library.
- Inbox with schema.org JSON import (including Platai exports) and recipe URL import from JSON-LD; duplicates are flagged and discarded items purged after 30 days. New setting `IMPORT_ALLOW_PRIVATE_NETWORK`. Adds database migration 4.
- Backup and restore: `GET /api/backup` downloads the database and media as one archive; `POST /api/backup/restore` validates an archive, migrates older ones, and keeps the newest 5 safety backups.
- Web app shell: bottom navigation on phones, top navigation on wide screens, PNG icons and an installable home-screen app.
- Recipe library with search, category, time, favourite and tag filters kept in the URL, and a recipe page with servings scaling, amounts in the profile's unit system, favourite, archive, delete and JSON export. Recipe ingredient lines now include `foodPlural`.
- Recipe editor: paste an ingredient list to parse it, then edit each line's amount, unit, food, note and optional flag; reorder lines and steps, group them, upload or remove the image. Unrecognized lines are highlighted, errors show at the field and leaving with unsaved changes asks first.
- Inbox page: import a recipe from a web page or JSON, review it in the editor, approve or discard it. Pending imports show as a count on Recipes, and the installed app accepts pages shared from other apps. Recipes named "New" or "Inbox" get the slugs `new-2` and `inbox-2`.
- Settings page: household profile, meal slots, pantry behavior, API keys, AI status, backup and restore, and the running version (`GET /api/version`, baked into the image from the release tag).
- New look: warm paper palette with dark mode, self-hosted Archivo font, sidebar on wide screens, recipe cards with images, a filter sheet, loading skeletons, and Settings as expandable rows with a one-line summary each.
- Appearance setting: match the device, or always light or dark. Saved per device and applied before the page draws.
- A data directory Platai cannot write to (such as a `./data` bind mount that Docker created as root) now stops startup with a clear message instead of a SQLite error.

[Unreleased]: https://github.com/sette7blo/platai/compare/v0.8.0...HEAD
[v0.8.0]: https://github.com/sette7blo/platai/compare/v0.7.0...v0.8.0
[v0.7.0]: https://github.com/sette7blo/platai/compare/v0.6.0...v0.7.0
[v0.6.0]: https://github.com/sette7blo/platai/compare/v0.5.0...v0.6.0
[v0.5.0]: https://github.com/sette7blo/platai/compare/v0.4.0...v0.5.0
[v0.4.0]: https://github.com/sette7blo/platai/compare/v0.3.2...v0.4.0
[v0.3.2]: https://github.com/sette7blo/platai/compare/v0.3.1...v0.3.2
[v0.3.1]: https://github.com/sette7blo/platai/compare/v0.3.0...v0.3.1
[v0.3.0]: https://github.com/sette7blo/platai/compare/v0.2.1...v0.3.0
[v0.2.1]: https://github.com/sette7blo/platai/compare/v0.2.0...v0.2.1
[v0.2.0]: https://github.com/sette7blo/platai/compare/v0.1.0...v0.2.0
[v0.1.0]: https://github.com/sette7blo/platai/releases/tag/v0.1.0
