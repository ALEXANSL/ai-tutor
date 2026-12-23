import { redirect } from "next/navigation";
import { requireParentAccess } from "@/server/auth/guards";

export default async function JarvisPage() {
  await requireParentAccess();
  redirect("/parent#jarvis");
}
