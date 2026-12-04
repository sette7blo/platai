# ADR 005: Recipes may use the pantry

## Status

Accepted

## Context

Two parts of the specification need recipes to read or change the pantry:

- instruction.md 8.3: marking a meal cooked can take the used amounts out of
  the pantry (profile setting `removeUsedFromPantry`: ask, always, never);
- instruction.md 5.2: the library's "can make now" filter, recipes whose every
  required food is in the pantry.

The dependency table allowed `pantry` -> `ingredients` and `groceries` ->
`pantry`, but not `recipes` -> `pantry`, so both were left out of v0.3.0.

Options considered:

- Let the client do it: after Cooked, the page sends the recipe's amounts to a
  pantry endpoint; "can make now" is worked out in the browser. No rule
  changes, but cooking through the API or an agent would not touch the
  pantry, and the filter would need every recipe's ingredients in the browser.
- Pass pantry functions into recipes from `app.js`, as `today` is. The
  coupling is the same, only less visible.
- Allow `recipes` -> `pantry`.

## Decision

`recipes` may depend on `pantry`. `pantry` depends only on `ingredients`, so
there is no cycle. `meal-plan` marks entries cooked through the recipes
service and keeps its dependencies.

The profile setting reaches recipes from `app.js`, as `today` does: recipes
still does not depend on `profile`.

Failure rule: taking amounts from the pantry runs after the cook is logged. A
pantry error is reported with the cook and never undoes or blocks it.

## Consequences

- Cooking takes amounts out of the pantry on the server, for the web app, the
  API and agents alike.
- The library can filter by the pantry in SQL with the pantry's food ids.
- A pantry change can now affect recipes; the pantry service contract
  (`useStock`, `listFoodIds`, `coverage`) is what recipes may call.
