// V2 "Γιατί;": the criteria behind a suggestion, computed from the data (reviewer teams 3 and 4:
// "Ασφαλές για την Ελένη" and "Το AI έμαθε" need an explanation you can open).
import { ChatCircleDotsIcon, ClockIcon, CoinsIcon, LeafIcon, ShieldCheckIcon, StarIcon, WarningIcon } from '@phosphor-icons/react'
import { clsx } from 'clsx'
import { useMemo } from 'react'
import type { ReactNode } from 'react'
import { allergenLabels, dayName, explainMeal, feedbackBefore, feedbackHistory, foodTagInfo, getRecipe, ingredients, membersById, slots, storeById } from '../../data'
import type { DayId, L10n, MealSlot, MemberId } from '../../data/types'
import { formatEUR, formatMinutes, joinNames, useLang, useT, useTp } from '../../i18n'
import { useFeedbackEntries, useInsights, usePlan, useToday } from '../../store'
import { EmptyState, FoodImage, Screen } from '../../ui'
import { RATING, W } from './strings'

/** "Ο Νίκος" / "Η Ελένη": nominative with article, for natural Greek sentences. */
const NOM: Record<MemberId, L10n> = {
  nikos: { el: 'Ο Νίκος', en: 'Nikos' },
  eleni: { el: 'Η Ελένη', en: 'Eleni' },
  maria: { el: 'Η Μαρία', en: 'Maria' },
  giorgos: { el: 'Ο Γιώργος', en: 'Giorgos' },
}

/** `?sheet=why&recipeId=…&mealId=…` explains a suggestion; `?sheet=why&insightId=…` explains an "Το AI έμαθε" insight. */
export function WhySheet({ recipeId = '', mealId, insightId }: { recipeId?: string; mealId?: string; insightId?: string }) {
  return insightId ? <InsightWhy insightId={insightId} /> : <MealWhy recipeId={recipeId} mealId={mealId} />
}

function MealWhy({ recipeId, mealId }: { recipeId: string; mealId?: string }) {
  const t = useT()
  const tp = useTp()
  const lang = useLang()
  const plan = usePlan()
  const today = useToday()
  const entries = useFeedbackEntries()
  const ex = useMemo(
    () => explainMeal(plan, recipeId, mealId, [...feedbackBefore(today, feedbackHistory), ...entries]),
    [plan, recipeId, mealId, today, entries],
  )
  const r = getRecipe(recipeId)
  if (!r || !ex) {
    return (
      <Screen title={t(W.title)}>
        <EmptyState emoji="🤔" title={t(W.notFound)} />
      </Screen>
    )
  }

  const members = membersById()
  const meal = mealId ? plan.find((m) => m.id === mealId) : undefined
  const list = (xs: L10n[]) => joinNames(xs.map((x) => t(x)), lang)
  const allSafe = ex.allergic.every((a) => a.safe)
  const lovers = ex.tastes.filter((c) => c.love.length)
  const refusers = ex.tastes.filter((c) => c.refuses.length)

  return (
    <Screen title={t(W.title)}>
      <div className="space-y-4 px-4 pt-1 pb-8">
        <div className="flex items-center gap-3">
          <FoodImage recipeId={recipeId} aspect="auto" rounded="rounded-[12px]" className="size-14 shrink-0" />
          <div className="min-w-0">
            <div className="text-headline text-label">{t(r.name)}</div>
            <p className="text-footnote text-label-2">{t(W.intro)}</p>
          </div>
        </div>

        {/* allergies */}
        <Row icon={allSafe ? <ShieldCheckIcon weight="fill" /> : <WarningIcon weight="fill" />} tone={allSafe ? 'success' : 'danger'} title={t(allSafe ? W.allergyOk : W.allergyBad)}>
          {ex.allergic.map((a) => (
            <p key={a.memberId}>
              {t(W.allergyOf, { name: t(NOM[a.memberId]), list: list(a.allergens.map((x) => allergenLabels[x].label)).toLocaleLowerCase(lang) })}{' '}
              {a.safe ? tp(ex.ingredientCount, W.allergyChecked, { n: ex.ingredientCount }) : t(W.allergyContains)}
            </p>
          ))}
          <ul className="mt-2 divide-y divide-separator/60 overflow-hidden rounded-[10px] bg-fill-4">
            {r.ingredients.map((it) => {
              const ing = ingredients[it.id]
              if (!ing) return null
              const tags = ing.allergens ?? []
              return (
                <li key={it.id} className="flex items-center gap-2 px-2.5 py-1.5 text-footnote">
                  <span aria-hidden className="w-5 text-center">
                    {ing.emoji}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-label">{t(ing.name)}</span>
                  <span className={clsx('shrink-0', tags.length ? 'text-label-2' : 'text-label-3')}>
                    {tags.length ? list(tags.map((x) => allergenLabels[x].label)) : t(W.noAllergen)}
                  </span>
                </li>
              )
            })}
          </ul>
          <p className="mt-2">
            {ex.recipeAllergens.length
              ? t(W.recipeHas, { list: list(ex.recipeAllergens.map((x) => allergenLabels[x].label)) })
              : t(W.recipeHasNone)}
          </p>
        </Row>

        {/* fasting */}
        {ex.fasting.required && meal && (
          <Row icon={<LeafIcon weight="fill" />} tone={ex.fasting.ok ? 'success' : 'danger'} title={t(ex.fasting.ok ? W.fastingOk : W.fastingBad)}>
            <p>{t(W.fastingBody, { day: t(dayName(meal.day)) })}</p>
          </Row>
        )}

        {/* time */}
        <Row icon={<ClockIcon weight="fill" />} tone="primary" title={t(W.timeTitle, { v: formatMinutes(ex.time.active, lang) })}>
          {ex.leftoverOf ? (
            <p>{t(W.timeLeftover)}</p>
          ) : ex.time.limit ? (
            <p>{t(W.timeLimit, { limit: formatMinutes(ex.time.limit, lang), total: formatMinutes(ex.time.total, lang) })}</p>
          ) : (
            <p>{t(W.timeTotal, { total: formatMinutes(ex.time.total, lang) })}</p>
          )}
        </Row>

        {/* tastes */}
        <Row icon={<StarIcon weight="fill" />} tone="accent" title={t(W.tasteTitle)}>
          {lovers.map((c) => (
            <p key={c.memberId}>{t(W.loves, { name: t(NOM[c.memberId]), list: list(c.love.map((x) => foodTagInfo[x]?.label ?? { el: x, en: x })) })}</p>
          ))}
          {refusers.map((c) => (
            <p key={c.memberId}>{t(W.refuses, { name: t(NOM[c.memberId]), list: list(c.refuses.map((x) => foodTagInfo[x]?.label ?? { el: x, en: x })) })}</p>
          ))}
          {!refusers.length && <p>{t(W.nobodyRefuses)}</p>}
          <p className="text-label-3">{t(W.tasteSource)}</p>
        </Row>

        {/* cost + shared ingredients */}
        <Row icon={<CoinsIcon weight="fill" />} tone="primary" title={t(W.costTitle, { v: formatEUR(ex.servingCost, lang) })}>
          <p>{t(W.costBody, { store: storeById(ex.store).name })}</p>
          {ex.shared.length > 0 && (
            <p>{tp(ex.shared.length, W.shared, { n: ex.shared.length, list: list(ex.shared.slice(0, 3).map((id) => ingredients[id].name)) })}</p>
          )}
        </Row>

        {/* last time */}
        <Row icon={<ChatCircleDotsIcon weight="fill" />} tone="neutral" title={t(W.lastTitle)}>
          {ex.last ? (
            <p>
              {t(ex.last.when)}:{' '}
              {joinNames(
                ex.last.ratings.map((x) => `${members[x.memberId] ? t(members[x.memberId].name) : x.memberId} ${RATING[x.rating].emoji} ${t(RATING[x.rating].label).toLowerCase()}`),
                lang,
              )}
            </p>
          ) : (
            <p>{t(W.lastNone)}</p>
          )}
        </Row>

        <p className="px-1 text-footnote text-label-3">{t(W.howItWorks)}</p>
      </div>
    </Screen>
  )
}

const LEFT: Record<'none' | 'little' | 'lots', L10n> = { none: W.leftNone, little: W.leftLittle, lots: W.leftLots }

function InsightWhy({ insightId }: { insightId: string }) {
  const t = useT()
  const lang = useLang()
  const ins = useInsights().find((i) => i.id === insightId)
  if (!ins) {
    return (
      <Screen title={t(W.insightSheet)}>
        <EmptyState emoji="🤔" title={t(W.insightNotFound)} />
      </Screen>
    )
  }
  const b = ins.basis
  const members = membersById()
  const recipe = b?.recipeId ? getRecipe(b.recipeId) : undefined
  const [day, slot] = (b?.mealId?.split('-') ?? []) as [DayId?, MealSlot?]
  const mealLabel = day && slot && slots[slot] ? `${t(dayName(day))} · ${t(slots[slot].label).toLocaleLowerCase(lang)}` : ''
  return (
    <Screen title={t(W.insightSheet)}>
      <div className="space-y-4 px-4 pt-1 pb-8">
        <div className="flex items-start gap-3">
          <span aria-hidden className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-tint text-[22px]">
            {ins.icon}
          </span>
          <div className="min-w-0">
            <p className="text-body text-label">{t(ins.text)}</p>
            <p className="mt-0.5 text-footnote text-label-2">{t(ins.when)}</p>
          </div>
        </div>

        <Row icon={<ChatCircleDotsIcon weight="fill" />} tone="primary" title={t(W.insightTitle)}>
          {recipe ? (
            <>
              <div className="flex items-center gap-3">
                <FoodImage recipeId={recipe.id} aspect="auto" rounded="rounded-[10px]" className="size-12 shrink-0" />
                <p>{t(W.insightFrom, { meal: mealLabel, dish: t(recipe.name) })}</p>
              </div>
              {b?.ratings?.length ? (
                <ul className="mt-2 divide-y divide-separator/60 overflow-hidden rounded-[10px] bg-fill-4">
                  {b.ratings.map((x) => (
                    <li key={x.memberId} className="flex items-center gap-2 px-2.5 py-1.5 text-footnote">
                      <span aria-hidden>{RATING[x.rating].emoji}</span>
                      <span className="flex-1 text-label">{members[x.memberId] ? t(members[x.memberId].name) : x.memberId}</span>
                      <span className="text-label-2">{t(RATING[x.rating].label)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {b?.leftovers && <p className="mt-1">{t(W.insightLeftovers, { v: t(LEFT[b.leftovers]) })}</p>}
            </>
          ) : (
            !b?.note && <p>{t(W.insightNone)}</p>
          )}
        </Row>

        {b?.note && (
          <Row icon={<StarIcon weight="fill" />} tone="accent" title={t(W.insightNote)}>
            <p>{t(b.note)}</p>
          </Row>
        )}

        <p className="px-1 text-footnote text-label-3">{t(W.insightRule)}</p>
      </div>
    </Screen>
  )
}

const TONES = {
  success: 'bg-success text-white',
  danger: 'bg-danger text-white',
  primary: 'bg-primary text-on-primary',
  accent: 'bg-accent text-on-accent',
  neutral: 'bg-fill-2 text-label',
} as const

function Row({ icon, tone, title, children }: { icon: ReactNode; tone: keyof typeof TONES; title: string; children: ReactNode }) {
  return (
    <section className="rounded-[18px] bg-bg-grouped-2 p-4 shadow-card">
      <div className="flex items-center gap-2.5">
        <span className={clsx('flex size-8 shrink-0 items-center justify-center rounded-[9px] text-[17px]', TONES[tone])}>{icon}</span>
        <h2 className="text-headline text-label">{title}</h2>
      </div>
      <div className="mt-2 space-y-1 text-subhead text-label-2">{children}</div>
    </section>
  )
}
