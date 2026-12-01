/**
 * v2.1 (PLAN_v2.1.md, спринт 2): the trait ids the engine carries, in the words
 * the room reads. The pair «бонус / ограничение» IS the block profile — the
 * card spells it out before the country choice. An unknown id still shows as
 * is: a missing translation must not hide a fact.
 */
export const TRAIT_TEXT: Record<string, string> = {
  resource_power: 'Ресурсная держава — +100 $ к доходу каждый раунд',
  raw_dependency: 'Сырьевая зависимость — кризис и нефтяной шок бьют вдвое сильнее',
  financial_center: 'Финансовый центр — вес в пуле частного капитала +1',
  electoral_cycle: 'Избирательный цикл — народ острее реагирует на перемены (×0,75)',
  diplomatic_tradition: 'Дипломатическая традиция — может выдвигать две резолюции за раунд',
  eco_agenda: 'Экологическая повестка — при экологии ниже 60 % теряет 5 устойчивости каждый раунд',
  sanctions_experience: 'Опыт жизни под санкциями — санкции действуют вдвое слабее',
  capital_limits: 'Ограниченный доступ к капиталу — рейтинг не выше B',
  mobilization_economy:
    'Мобилизационная экономика — бомбы стоят 100 $, санкции не задевают устойчивость, старт 70',
  isolation: 'Изоляция — рейтинг всегда E',
  eco_tradition: 'Экологическая традиция — экологические программы дешевле на 25 %',
  small_market: 'Малый рынок — вес в пуле частного капитала −1',
  agri_export: 'Аграрный экспорт — помощь другим даёт +2 к рейтингу за каждые 100 $',
  price_dependence: 'Зависимость от цен — вес в пуле частного капитала −2',
  young_economy: 'Молодая экономика — инвестиции дают +18 к развитию городов до 100 %',
}

export function traitText(id: string): string {
  return TRAIT_TEXT[id] ?? id
}

/** The block profile of a country: its traits as readable lines. */
export function traitsOf(traits: string[] | null | undefined): string[] {
  return (traits ?? []).map(traitText)
}
