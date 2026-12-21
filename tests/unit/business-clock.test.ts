import assert from "node:assert/strict";
import { test } from "node:test";

import { BUSINESS_TIME_ZONE, businessToday, currentCompetence } from "@/lib/competence";
import { localToday } from "@/modules/income/application/get-overtime-view";
import { BUSINESS_TIME_ZONE as calendarZone, calendarDay, currentReferenceMonth, toDateKey } from "@/modules/quotes/domain/calendar";

// Spec 119: o dia e o mês "de hoje" das áreas pessoais são os de São Paulo, como os de Investimentos (spec 117),
// qualquer que seja o fuso do processo. Na Vercel o processo roda em UTC.

/** O jeito antigo: o relógio do processo. */
const processClock = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

function withProcessTimeZone<T>(timeZone: string, work: () => T): T {
  const previous = process.env.TZ;
  process.env.TZ = timeZone;
  try {
    return work();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
}

test("o último dia do mês às 23h30 em Brasília ainda é o mês corrente", () => {
  const night = new Date("2026-11-30T23:30:00-03:00"); // 2026-12-01T02:30Z

  assert.equal(businessToday(night), "2026-11-30");
  assert.equal(currentCompetence(night), "2026-11");
  assert.equal(localToday(night), "2026-11-30");
});

test("a virada do mês e a do ano acontecem à meia-noite de Brasília", () => {
  assert.equal(currentCompetence(new Date("2026-11-30T23:59:59-03:00")), "2026-11");
  assert.equal(currentCompetence(new Date("2026-12-01T00:00:00-03:00")), "2026-12");
  assert.equal(businessToday(new Date("2026-12-31T22:00:00-03:00")), "2026-12-31");
  assert.equal(currentCompetence(new Date("2026-12-31T23:59:59-03:00")), "2026-12");
  assert.equal(currentCompetence(new Date("2027-01-01T00:00:00-03:00")), "2027-01");
});

test("o resultado não depende do fuso do processo", () => {
  const night = new Date("2026-11-30T23:30:00-03:00");

  for (const zone of ["UTC", "America/Sao_Paulo", "Asia/Tokyo", "Pacific/Kiritimati", "America/Los_Angeles"]) {
    withProcessTimeZone(zone, () => {
      assert.equal(businessToday(night), "2026-11-30", zone);
      assert.equal(currentCompetence(night), "2026-11", zone);
    });
  }
});

test("o relógio antigo do processo errava em UTC, e é isso que o teste acima impede", () => {
  const night = new Date("2026-11-30T23:30:00-03:00");

  assert.equal(withProcessTimeZone("UTC", () => processClock(night)), "2026-12-01");
});

test("Investimentos e as áreas pessoais usam o mesmo fuso e o mesmo dia", () => {
  const night = new Date("2026-11-30T23:30:00-03:00");

  assert.equal(BUSINESS_TIME_ZONE, "America/Sao_Paulo");
  assert.equal(calendarZone, BUSINESS_TIME_ZONE);
  assert.equal(toDateKey(calendarDay(night)), businessToday(night));
  assert.equal(currentReferenceMonth(night).toISOString().slice(0, 7), currentCompetence(night));
});
