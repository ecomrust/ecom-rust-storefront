import { connection } from "next/server";
import { getConfig } from "@/lib/config";

export async function GET() {
  await connection();
  try {
    getConfig();
    return Response.json({ ok: true });
  } catch {
    return Response.json({ ok: false }, { status: 503 });
  }
}
