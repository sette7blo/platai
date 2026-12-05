# ADR 008: Recipes show calories per serving

## Status

Accepted

## Context

"Nutrition tracking or calorie counting" was an explicit non-goal
(instruction.md 20). The user asked to see the calories of a recipe on its
card: how heavy a dish is, when choosing what to cook. Recipe pages often
publish calories in their schema.org data, and the AI can estimate them.

Options considered:

- Full nutrition (protein, carbohydrate, fat and more). More fields to show
  and keep right, and estimates of each are rough.
- A food database to compute calories from the ingredients. A large data set
  to ship and keep current, and every food would need matching.
- One number per recipe: calories per serving, from the source, the user or
  an AI estimate, marked when estimated.

## Decision

A recipe has optional `calories` (whole kcal per serving, 1 to 5000) and
`caloriesEstimated`. Imports read schema.org `nutrition.calories` (kJ is
converted); AI imports read calories only when the source prints them. Chef's
own recipes carry its estimate, and "Estimate calories" asks the AI for any
recipe; both are marked estimated and shown as "about". A number the user
types is not an estimate. Exports write the value back to `nutrition`.

Calories stay per serving: changing the servings on a recipe page does not
change them.

Still out of scope: other nutrients, daily or weekly totals, goals, and any
tracking of what was eaten.
