// Compact recipe authoring format → full Recipe objects (image path and allergens are derived, never typed by hand).
import { NUTRITION, ingredients } from '../ingredients.ts'
import type { AllergenId, FoodTag, IngredientId, MealSlot, Recipe, RecipeTag } from '../types.ts'

export type RecipeDef = {
  id: string
  el: string
  en: string
  slots: MealSlot[]
  minutes: number
  /** Hands-on minutes when they differ from the total. */
  active?: number
  difficulty?: 'easy' | 'medium'
  tags: RecipeTag[]
  foodTags: FoodTag[]
  /** Portions the quantities really make, when more than the 4 servings (a full tray, a batch of muffins). Nutrition is per portion. */
  portions?: number
  /** [ingredient id, quantity for 4 servings, note el?, note en?] */
  ing: [IngredientId, number, string?, string?][]
  /** [el, en] */
  steps: [string, string][]
  /** [el, en] */
  tip?: [string, string]
}

/** Share of shallow-frying oil that is actually eaten. */
const FRYING_SHARE = 0.3

/** Per-portion nutrition, added up from the ingredients (V2: shown on every recipe). */
function nutritionOf(d: RecipeDef, servings: number): Recipe['nutrition'] {
  let kcal = 0
  let protein = 0
  let carbs = 0
  let fat = 0
  for (const [id, qty, note] of d.ing) {
    const n = NUTRITION[id]
    if (!n) throw new Error(`Recipe ${d.id}: no nutrition for ${id}`)
    // shallow-frying oil mostly stays in the pan: count ≈ 30 % of it
    const share = note && /τηγάν/.test(note) ? FRYING_SHARE : 1
    const factor = (ingredients[id].unit === 'pcs' ? qty : qty / 100) * share
    kcal += n[0] * factor
    protein += n[1] * factor
    carbs += n[2] * factor
    fat += n[3] * factor
  }
  const per = (x: number, step: number) => Math.round(x / servings / step) * step
  return { kcal: per(kcal, 10), protein: per(protein, 1), carbs: per(carbs, 1), fat: per(fat, 1) }
}

const ALLERGEN_ORDER: AllergenId[] = ['nuts', 'peanuts', 'gluten', 'lactose', 'eggs', 'fish', 'shellfish', 'sesame', 'soy']

export function buildRecipe(d: RecipeDef): Recipe {
  const allergens = new Set<AllergenId>()
  for (const [id] of d.ing) {
    const ing = ingredients[id]
    if (!ing) throw new Error(`Recipe ${d.id}: unknown ingredient ${id}`)
    for (const a of ing.allergens ?? []) allergens.add(a)
  }
  const tags = [...d.tags]
  if (d.minutes <= 30 && !tags.includes('quick')) tags.push('quick')
  const recipe: Recipe = {
    id: d.id,
    name: { el: d.el, en: d.en },
    slots: d.slots,
    image: `/images/food/${d.id}.jpg`,
    minutes: d.minutes,
    activeMinutes: d.active ?? d.minutes,
    difficulty: d.difficulty ?? 'easy',
    servings: 4,
    tags,
    foodTags: d.foodTags,
    ingredients: d.ing.map(([id, qty, nel, nen]) => (nel ? { id, qty, note: { el: nel, en: nen ?? nel } } : { id, qty })),
    steps: d.steps.map(([el, en]) => ({ el, en })),
    nutrition: nutritionOf(d, d.portions ?? 4),
    allergens: ALLERGEN_ORDER.filter((a) => allergens.has(a)),
  }
  if (d.tip) recipe.kidTip = { el: d.tip[0], en: d.tip[1] }
  if (d.portions) recipe.portions = d.portions
  return recipe
}
