export function GET() {
  return Response.json(
    { status: "ok", service: "moneytrail-web" },
    { headers: { "Cache-Control": "no-store" } },
  );
}
