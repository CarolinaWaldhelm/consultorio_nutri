// Faixas de referência da composição corporal (adultos), por idade e sexo. Cálculo em código, nunca por IA.
// IMC: OMS (18,5–24,9) para adultos; Lipschitz (22–27) a partir de 60 anos (critério adotado pelo Ministério da Saúde).
// Peso: a faixa de IMC aplicada à altura.
// Gordura (%): Gallagher et al., Am J Clin Nutr 2000 (faixas "saudáveis" por sexo e idade, ligadas aos cortes de IMC).
// Massa muscular esquelética (% do peso): Janssen et al., J Am Geriatr Soc 2002 — abaixo de 37% (homens) ou
// 27,6% (mulheres) é massa muscular reduzida (1 desvio-padrão abaixo de adultos jovens). Não há teto.

/** Faixa de IMC para a idade; null para menores de 18 (usar curvas de IMC por idade). */
export function bmiRange(age) {
  if (age == null || age < 18) return null;
  return age >= 60 ? { lo: 22, hi: 27, src: 'Lipschitz (60 anos ou mais)' } : { lo: 18.5, hi: 24.9, src: 'OMS (adultos)' };
}

/** Faixa de peso (kg) pela faixa de IMC e a altura (cm). */
export function weightRange(heightCm, age) {
  const b = bmiRange(age);
  if (!b || !heightCm) return null;
  const m2 = (heightCm / 100) ** 2;
  return { lo: b.lo * m2, hi: b.hi * m2, src: `IMC ${b.src}` };
}

const FAT = { // [idade mínima, idade máxima, faixa saudável]
  F: [[20, 39, 21, 32.9], [40, 59, 23, 33.9], [60, 200, 24, 35.9]],
  M: [[20, 39, 8, 19.9], [40, 59, 11, 21.9], [60, 200, 13, 24.9]],
};
/** Faixa saudável de % de gordura; null sem sexo ou abaixo de 20 anos. */
export function fatRange(sex, age) {
  const row = (FAT[sex] || []).find(([a, b]) => age != null && age >= a && age <= b);
  return row ? { lo: row[2], hi: row[3], src: 'Gallagher et al. 2000' } : null;
}

/** Mínimo de massa muscular esquelética (% do peso); null sem sexo ou abaixo de 18 anos. */
export function muscleMinPct(sex, age) {
  if (age == null || age < 18) return null;
  return sex === 'M' ? { lo: 37, hi: null, src: 'Janssen et al. 2002' } : sex === 'F' ? { lo: 27.6, hi: null, src: 'Janssen et al. 2002' } : null;
}

/** 'abaixo' | 'dentro' | 'acima' */
export function rangeStatus(v, r) {
  if (v == null || !r) return null;
  if (v < r.lo) return 'abaixo';
  if (r.hi != null && v > r.hi) return 'acima';
  return 'dentro';
}
