// Chaves dos bloqueios consultivos do Postgres que serializam as gravações em
// massa: a virada de mês, a atualização de cotações, a criação das metas padrão
// (spec 048) e quem precisa impedir todas, como a restauração de backup
// (spec 042).
export const QUOTE_REFRESH_LOCK_KEY = 2_026_100_201;
export const MONTH_ROLLOVER_LOCK_KEY = 2_026_100_202;
export const DEFAULT_TARGETS_LOCK_KEY = 2_026_100_203;
// Restauração e carga de Gastos familiares (spec 084): uma de cada vez.
export const FAMILY_EXPENSES_RESTORE_LOCK_KEY = 2_026_100_701;
// Restauração e carga de Recebimentos (spec 092): uma de cada vez.
export const INCOME_RESTORE_LOCK_KEY = 2_026_100_801;
// Restauração de Saúde (spec 120): uma de cada vez.
export const HEALTH_RESTORE_LOCK_KEY = 2_026_112_501;
// Restauração da Dieta (spec 137): uma de cada vez.
export const DIET_RESTORE_LOCK_KEY = 2_026_121_201;
