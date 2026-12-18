import { redirect } from "next/navigation";
import { loadAspire } from "./load";
import AspireWorkspace from "./workspace";

export const dynamic = "force-dynamic";

export default async function AspirePage() {
  const { userId, snapshot } = await loadAspire();
  if (!userId) redirect("/login");
  return <AspireWorkspace snapshot={snapshot} />;
}
