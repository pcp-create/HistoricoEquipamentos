import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import Link from "next/link";
import SiteHeader from "@/components/site-header";
import styles from "./lists.module.css";
export default async function Page() {
  const jar = await cookies();
  if (!jar.has("m8-access") && !jar.has("m8-refresh")) redirect("/login");
  return (
    <>
      <SiteHeader active="lists" />
      <main className="manual-page">
        <header className="manual-title">
          <h1>Listas</h1>
        </header>
        <Link
          className={`manual-card ${styles.card}`}
          href="/configuracoes/listas/planos-preventivos"
        >
          <h2>Lista de Planos Preventivos</h2>
          <p>
            Consulte e edite em massa os parâmetros dos equipamentos e planos de
            manutenção.
          </p>
        </Link>
      </main>
    </>
  );
}
