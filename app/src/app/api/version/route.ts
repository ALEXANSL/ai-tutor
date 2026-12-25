export const dynamic = "force-dynamic";
/** Which release serves the site now, so an app that stayed open can notice a newer one. */
export function GET() {
  return Response.json({ deployment: process.env.VERCEL_DEPLOYMENT_ID ?? null }, { headers: { "cache-control": "no-store" } });
}
