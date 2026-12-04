# ADR 006: The meal plan may read the pantry

## Status

Accepted

## Context

Meal suggestions (instruction.md 8.4) fill empty plan slots with recipes from
the library and prefer the ones the pantry can already make. The dependency
table allowed `meal-plan` -> `recipes` and `profile`, not `pantry`.

Options considered:

- Ask recipes for "can make now" and keep `meal-plan` away from the pantry.
  Recipes would need a pantry-coverage function made only for suggestions.
- Pass pantry food ids into `meal-plan` from `app.js`. The coupling is the
  same, only less visible.
- Allow `meal-plan` -> `pantry`.

## Decision

`meal-plan` may depend on `pantry`, read only: it calls `listFoodIds`.
`pantry` depends only on `ingredients`, so there is no cycle.

Suggestions are rules, not AI, and write nothing: the user accepts them, and
the accepted entries are created like any others.

## Consequences

- Suggestions can rank recipes by the foods the pantry is missing.
- A change to `listFoodIds` can now affect the meal plan.
