import ExcelJS from "exceljs";
import { requireRole } from "@/lib/auth/guard";
import { PUSAT_COLUMNS } from "@/lib/staticScore";
import { attachment } from "@/app/admin/report/ekspor/log";

/** Template impor = header persis file penilaian pusat (tetap, tidak bergantung periode/isi DB). */
export async function GET() {
  await requireRole(["ADMIN", "SUPER_ADMIN"]);
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Sheet1");
  ws.addRow([...PUSAT_COLUMNS]);
  ws.getRow(1).font = { bold: true };
  ws.views = [{ state: "frozen", ySplit: 1 }];
  return attachment(await wb.xlsx.writeBuffer(), "template-data-pusat-iplm.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
}
