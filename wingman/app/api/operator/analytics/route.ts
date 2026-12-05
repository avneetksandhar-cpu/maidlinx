import { loadOperatorReport, reportToCsv, type ReportPeriod } from "@/lib/analytics/operator-report";
import { isResponse, jsonError, requireOperator } from "@/lib/api/http";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function periodOf(value: string | null): ReportPeriod {
  if (value === "today" || value === "week" || value === "month" || value === "custom") return value;
  return "week";
}

export async function GET(request: Request) {
  const user = await requireOperator();
  if (isResponse(user)) return user;
  const url = new URL(request.url);
  try {
    const report = await loadOperatorReport({
      period: periodOf(url.searchParams.get("period")),
      from: url.searchParams.get("from") ?? "",
      to: url.searchParams.get("to") ?? "",
      category: url.searchParams.get("category") ?? "",
      venueId: url.searchParams.get("venue") ?? "",
    });
    if (url.searchParams.get("format") === "csv") {
      return new NextResponse(reportToCsv(report), {
        status: 200,
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="wingman-report-${report.startDate}-${report.endDate}.csv"`,
          "Cache-Control": "private, no-store",
        },
      });
    }
    return NextResponse.json({ report });
  } catch {
    return jsonError("Reports could not load.", 500);
  }
}
