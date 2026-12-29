import { redirect } from "next/navigation";
import { connection } from "next/server";
import { defaultRegion, prefix } from "@/i18n/routing";

export default async function Root() {
  await connection();
  redirect(prefix(defaultRegion()));
}
