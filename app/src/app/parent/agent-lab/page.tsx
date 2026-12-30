import { notFound } from "next/navigation";
import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import Lab from "./Lab";

export default async function AgentLabPage() {
  if (process.env.AGENT_LAB_DEMO !== "1" || process.env.NODE_ENV === "production") notFound();
  await requireParentAccess();
  return <>
    <Link href="/parent#jarvis" className="inline-flex min-h-12 items-center text-p-primary">← До огляду</Link>
    <Lab />
  </>;
}
