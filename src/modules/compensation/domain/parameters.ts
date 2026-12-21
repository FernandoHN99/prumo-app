// Tabelas e constantes da calculadora CLT × PJ (spec 114). Todas valem para o
// ano de referência abaixo; quando a Receita, o INSS ou o FGTS mudarem as regras,
// troca-se este arquivo. Fontes oficiais conferidas em 2026-11-16: gov.br (INSS e
// Receita Federal), Lei 15.270/2025, LC 123/2006 com a LC 155/2016, Lei 8.036/1990
// e o portal do FGTS. As ressalvas não confirmadas estão na spec, em "A verificar".

export const REFERENCE_YEAR = 2026;

/** Salário mínimo de 2026 (Decreto 12.797). Base mínima do pró-labore. */
export const MINIMUM_WAGE = 1621;

export type Bracket = { upTo: number; rate: number };

/** INSS do empregado: alíquota progressiva, cada uma só sobre a sua faixa. */
export const INSS_BRACKETS: readonly Bracket[] = [
  { upTo: 1621, rate: 0.075 },
  { upTo: 2902.84, rate: 0.09 },
  { upTo: 4354.27, rate: 0.12 },
  { upTo: 8475.55, rate: 0.14 },
];

/** Teto do salário de contribuição de 2026. */
export const INSS_CEILING = 8475.55;

export type TaxBracket = { upTo: number; rate: number; deduction: number };

/** IRRF mensal de 2026 sobre a base de cálculo (alíquota e parcela a deduzir). */
export const IRRF_BRACKETS: readonly TaxBracket[] = [
  { upTo: 2428.8, rate: 0, deduction: 0 },
  { upTo: 2826.65, rate: 0.075, deduction: 182.16 },
  { upTo: 3751.05, rate: 0.15, deduction: 394.16 },
  { upTo: 4664.68, rate: 0.225, deduction: 675.49 },
  { upTo: Number.POSITIVE_INFINITY, rate: 0.275, deduction: 908.73 },
];

export const IRRF_DEPENDENT_DEDUCTION = 189.59;
export const IRRF_SIMPLIFIED_DEDUCTION = 607.2;

/**
 * Redutor da Lei 15.270/2025, calculado sobre o rendimento bruto: R$ 312,89 até
 * R$ 5.000 (isenção na prática) e, até R$ 7.350, `978,62 − 0,133145 × rendimento`.
 */
export const IRRF_REDUCER = {
  fullUntil: 5000,
  fullAmount: 312.89,
  phaseOutUntil: 7350,
  phaseOutBase: 978.62,
  phaseOutSlope: 0.133145,
};

export const FGTS_DEPOSIT_RATE = 0.08;

/** Saque-aniversário: `saldo × alíquota + parcela adicional`, pela faixa do saldo. */
export const FGTS_BIRTHDAY_BRACKETS: readonly { upTo: number; rate: number; extra: number }[] = [
  { upTo: 500, rate: 0.5, extra: 0 },
  { upTo: 1000, rate: 0.4, extra: 50 },
  { upTo: 5000, rate: 0.3, extra: 150 },
  { upTo: 10000, rate: 0.2, extra: 650 },
  { upTo: 15000, rate: 0.15, extra: 1150 },
  { upTo: 20000, rate: 0.1, extra: 1900 },
  { upTo: Number.POSITIVE_INFINITY, rate: 0.05, extra: 2900 },
];

/** Rendimento anual do FGTS usado como padrão: 3% + TR + distribuição (estimativa; em 2025 foi 6,90%). */
export const FGTS_DEFAULT_ANNUAL_RETURN = 0.05;

/** INSS do sócio sobre o pró-labore: 11% até o teto (R$ 932,31). */
export const PRO_LABORE_INSS_RATE = 0.11;

/** Fator R: com 28% ou mais da receita em folha, o Simples usa o Anexo III. */
export const FATOR_R = 0.28;

export type SimplesBracket = { upTo: number; rate: number; deduction: number };

/** Simples Nacional, Anexo III (serviços), pela receita bruta dos últimos 12 meses. */
export const SIMPLES_ANNEX_III: readonly SimplesBracket[] = [
  { upTo: 180000, rate: 0.06, deduction: 0 },
  { upTo: 360000, rate: 0.112, deduction: 9360 },
  { upTo: 720000, rate: 0.135, deduction: 17640 },
  { upTo: 1800000, rate: 0.16, deduction: 35640 },
  { upTo: 3600000, rate: 0.21, deduction: 125640 },
  { upTo: 4800000, rate: 0.33, deduction: 648000 },
];

/** Simples Nacional, Anexo V (serviços sem Fator R suficiente). */
export const SIMPLES_ANNEX_V: readonly SimplesBracket[] = [
  { upTo: 180000, rate: 0.155, deduction: 0 },
  { upTo: 360000, rate: 0.18, deduction: 4500 },
  { upTo: 720000, rate: 0.195, deduction: 9900 },
  { upTo: 1800000, rate: 0.205, deduction: 17100 },
  { upTo: 3600000, rate: 0.23, deduction: 62100 },
  { upTo: 4800000, rate: 0.305, deduction: 540000 },
];

/**
 * Sublimite do Simples em 2026: acima de R$ 3,6 milhões por ano o ISS passa a ser recolhido fora do DAS (a 6ª faixa
 * da tabela não o inclui), então a conta deixa de valer antes do limite de R$ 4,8 milhões.
 */
export const SIMPLES_ISS_SUBLIMIT = 3_600_000;

/** Renda anual a partir da qual o imposto mínimo (IRPFM, Lei 15.270/2025) pode incidir; a calculadora só avisa. */
export const IRPFM_ANNUAL_THRESHOLD = 600_000;

/** Receita anual máxima do Simples Nacional. */
export const SIMPLES_ANNUAL_LIMIT = 4_800_000;

/** Lei 15.270/2025: 10% de retenção quando a mesma PJ paga mais que isto por mês à mesma pessoa. */
export const DIVIDEND_WITHHOLDING = { monthlyThreshold: 50000, rate: 0.1 };

/** Limites da busca da equivalência, por mês. */
export const SEARCH_LIMIT_MONTHLY = 10_000_000;
