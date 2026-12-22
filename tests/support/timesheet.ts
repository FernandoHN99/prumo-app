import ExcelJS from "exceljs";

import type { TimesheetFile } from "@/modules/income/application/overtime-import";

const WEEKDAYS = ["domingo", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado"];

/** Uma folha .xlsx como as do usuário. `yearOffset` arrasta o ano das datas, como no erro real. */
export async function timesheet(name: string, start: string, hours: number[], { yearOffset = 0, sheetName = "Versão Dividida" } = {}): Promise<TimesheetFile> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.getCell("D1").value = "Fulano";
  sheet.getCell("A4").value = "Monthly Status Report";
  sheet.getRow(7).values = ["Date", "Week Day", "Worked", "Activities", "Project 1", "Hours"];
  hours.forEach((value, index) => {
    const date = new Date(`${start}T00:00:00.000Z`);
    date.setUTCDate(date.getUTCDate() + index);
    const written = new Date(date);
    written.setUTCFullYear(written.getUTCFullYear() + (index > 0 ? yearOffset : 0));
    sheet.getRow(8 + index).values = [written, WEEKDAYS[date.getUTCDay()], { formula: `IF(F${8 + index}<>0,"Yes","No")` }, value ? "Atividade" : "-", "Cliente Exemplo", value];
  });
  sheet.getRow(8 + hours.length).values = ["Total", null, null, null, "-", { formula: `SUM(F8:F${7 + hours.length})` }];
  return { name, data: new Uint8Array(await workbook.xlsx.writeBuffer()) };
}
