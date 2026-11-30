import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import SiteHeader from "@/components/site-header";
import PreventivePlanList from "@/components/preventive-plan-list";
export default async function Page() {
  const jar = await cookies();
  if (!jar.has("m8-access") && !jar.has("m8-refresh")) redirect("/login");
  return (
    <>
      <SiteHeader active="lists" />
      <main className="manual-page">
        <Link href="/configuracoes/listas">← Todas as listas</Link>
        <PreventivePlanList />
      </main>
    </>
  );
}
