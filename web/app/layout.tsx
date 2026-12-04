import TaskLinkDrawer from "@/components/task-link-drawer";
import {redirect} from "next/navigation";
import {planReturnPath} from "@/lib/plan-return-path";
import {headers} from "next/headers";
import {canOpenPath,modulesForPath} from "@/lib/user-modules";
import NumberInputGuard from "@/components/number-input-guard";
import type { Metadata, Viewport } from "next";
import ChangePassword from "@/components/change-password";
import { initialSessionAccess } from "@/lib/initial-access";
import { SessionAccessProvider } from "@/components/session-access";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/manrope/600.css";
import "@fontsource/manrope/700.css";
import "@fontsource/manrope/800.css";
import "./globals.css";
import "./programming-status-colors.css";
import "./form-controls.css";
export const metadata: Metadata = {
  title: "RJ Compressores | Gestão integrada",
  description:
    "Comercial, assistência técnica, suprimentos e gestão de equipamentos.",
  robots: { index: false, follow: false },
  applicationName: "Gestão Integrada",
  openGraph: {
    type: "website",
    locale: "pt_BR",
    title: "RJ Compressores | Gestão integrada",
    description: "Comercial, assistência técnica, suprimentos e gestão de equipamentos.",
    siteName: "Gestão Integrada",
    images: [{
      url: "https://rjcompressores.app/icons/gestao-integrada-512.png",
      width: 512,
      height: 512,
      type: "image/png",
      alt: "Gestão Integrada — RJ Compressores",
    }],
  },
  icons: {
    icon: [
      { url: "/icons/gestao-integrada-rounded-32.png", sizes: "32x32", type: "image/png" },
      { url: "/icons/gestao-integrada-rounded-192.png", sizes: "192x192", type: "image/png" },
    ],
    apple: [{ url: "/icons/gestao-integrada-180.png", sizes: "180x180", type: "image/png" }],
  },
  appleWebApp: { capable: true, title: "Gestão Integrada", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#183554" };
export default async function Layout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const access = await initialSessionAccess();
  const requestHeaders=await headers();
  const path=requestHeaders.get("x-rj-request-path")||"";
  if(modulesForPath(path).length && !access.cacheUser && !("mustChangePassword" in access && access.mustChangePassword)){
    const destination=planReturnPath(requestHeaders.get("x-rj-request-target")||path);
    redirect("/login?next="+encodeURIComponent(destination));
  }
  const denied=modulesForPath(path).length>0&&(!access.checkedAt||!canOpenPath(access.modules,path));
  return (
    <html lang="pt-BR">
      <head>
        <meta name="app-cache-scope" content={access.cacheScope} />
      </head>
      <body className={access.cacheScope ? "operational-ui" : undefined}>
        <NumberInputGuard/>
        <SessionAccessProvider access={access}>
          {access.cacheUser && !denied && <TaskLinkDrawer/>}
          {"mustChangePassword" in access && access.mustChangePassword ? <ChangePassword/> : denied ? <main><h1>Acesso ao módulo indisponível</h1><p>Confira os acessos do seu perfil ou tente novamente.</p><a href="/">Voltar aos módulos</a></main> : children}
        </SessionAccessProvider>
      </body>
    </html>
  );
}
