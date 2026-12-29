import Link from "next/link";
import { requireParentAccess } from "@/server/auth/guards";
import Lab from "./Lab";

export default async function AgentLabPage() {
  await requireParentAccess();
  return <>
    <Link href="/parent#jarvis" className="inline-flex min-h-12 items-center text-p-primary">← До огляду</Link>
    <Lab />
  </>;
}
