"use client";
import {MODULE_SECTIONS} from "@/lib/module-sections";
import {relocatedModuleLinks} from "@/lib/module-navigation";
import {canOpenPath} from "@/lib/user-modules";

import {useSessionAccess} from "./session-access";
import Link from "next/link";
import {equipmentSections} from "@/lib/equipment-sections";
import {
  CalendarDays,
  ArrowLeft,
  Users,
  Wrench,
  PackageSearch,
  Factory,
  ClipboardList,
  Settings,
} from "lucide-react";
import SiteHeader from "./site-header";
import ModuleHeaderActions from "./module-header-actions";
import SubmoduleCard from "./submodule-card";

const modules = [
  {
    id: "crm",
    title: "Comercial",
    icon: Users,
    description: "Vendas, propostas e relacionamento com clientes.",
    links: [
      ["Projeção de Vendas", "/comercial/projecao"],
      ["Gráfico de Evolução", "/comercial/evolucao"],
      ["Contratos", "/comercial/contratos"],
      ["Vendas", "/comercial/vendas"],
      ["Histórico Orçamentos M8", "/orcamentos"],
      ["Rascunhos de propostas", "/orcamentos/novo"],
      ["CRM", "/crm"],
      ["Catálogo do fabricante", "/fabricante"],
    ],
    next: "Oportunidades e propostas locais vinculadas às ordens de serviço.",
  },
  {
    id: "assistencia-tecnica",
    title: "Assistência Técnica",
    icon: Wrench,
    description: "Atendimentos, manutenções e gestão da oficina.",
    links: [
      ["Ordens de Serviço", "/historico"],
      ["Programação de OSs", "/programacao"],
      ["B.O", "/bo"],
      ["Portal do técnico", "/tecnico"],
      ["Gerar Relatório Análise de Vibração", "/analise-vibracao"],
      ["Gerar Relatório Caça Vazamento", "/caca-vazamento"],
      ["Catálogo do fabricante", "/fabricante"],
      ["Controle de Manutenções", "/equipamentos/preventivas"],
      ["Controle de Inspeções", "/equipamentos/inspecoes"],
    ],
    next: "Próximas etapas: agenda, atendimento e apontamentos de campo.",
  },
  {
    id: "suprimentos",
    title: "Suprimentos",
    icon: PackageSearch,
    description: "Materiais, estoques e movimentações do almoxarifado.",
    links: [
      ["Análise e consulta de materiais", "/analise-materiais"],
      ["Catálogo do fabricante", "/fabricante"],
    ],
    next: "Próximas etapas: solicitações, cotações e compras.",
  },
  {
    id: "equipamentos",
    title: "Gestão de Equipamentos",
    icon: Factory,
    description: "Máquinas de clientes, frota própria e planos preventivos.",
    links: Object.values(equipmentSections).map(section => [section.title, section.href]),
    next: "Inclui locação, empréstimos, situação da frota e preventivas.",
  },
  {
    id: "tarefas",
    title: "Tarefas",
    icon: ClipboardList,
    description: "Alertas, responsáveis e acompanhamento das tratativas.",
    links: [["Últimas tarefas, minhas tarefas e calendário", "/tarefas"]],
    next: "Notas, anexos e histórico de cada ocorrência.",
  },
  {id:"calendario",title:"Calendário geral",icon:CalendarDays,description:"Operações, visitas e tarefas em uma agenda única.",links:[["Todos os meus eventos","/calendario"],["Operações de OSs","/calendario?source=operations"],["Visitas","/calendario?source=visits"],["Tarefas","/calendario?source=tasks"]],next:"Filtre os compromissos por módulo, situação e período."},
  {id:"configuracoes",title:"Configurações",icon:Settings,description:"Cadastros e parâmetros utilizados no sistema.",links:[["Cadastros","/configuracoes/cadastros"],["Listas","/configuracoes/listas"]],next:"Cadastros integrados ao M8 e listas manuais."},
];

export default function ModuleHome({ moduleId }: { moduleId?: string }) {
  const {visitManager,modules:allowed} = useSessionAccess();
  const visibleModules=modules.filter(module=>!allowed||canOpenPath(allowed,"/modulos/"+module.id));
  const selected = visibleModules.find((module) => module.id === moduleId);
  const selectedLinks = selected ? [
    ...(MODULE_SECTIONS[selected.id]?.map(section => [section.name, section.paths[0]]) || selected.links),
    ...(selected.id === 'assistencia-tecnica' ? [["Portal técnico", "/tecnico"], ["Apontamentos e produtividade", "/programacao/produtividade"]] : []),
    ...(relocatedModuleLinks[selected.id] || []),
  ].sort((a, b) => selected.id === 'crm'
    ? (a[1] === '/crm' ? 0 : a[1] === '/visitas' ? 1 : 2) - (b[1] === '/crm' ? 0 : b[1] === '/visitas' ? 1 : 2)
    : 0).filter(([, href]) => !allowed || (href === '/visitas' ? allowed.includes('visitas') : canOpenPath(allowed, href)))
    .filter(([, href]) => href !== '/visitas/gestao' || visitManager) : [];
  return (
    <div className="module-home">
      <SiteHeader active="home" moduleId={selected?.id} />
      {selected && (
        <ModuleHeaderActions>
          <Link prefetch={false} className="module-back-action" href="/" aria-label="Todos os módulos" title="Todos os módulos">
            <ArrowLeft size={18} aria-hidden="true" /> Todos os módulos
          </Link>
        </ModuleHeaderActions>
      )}
      <main className="module-home-main">
        <div className="module-home-heading">
          <span className="module-eyebrow">PORTAL DA EMPRESA</span>
          <h1>{selected ? selected.title : "Módulos"}</h1>
          <p>
            {selected
              ? selected.description
              : "Escolha uma área para acessar suas ferramentas."}
          </p>
        </div>
        {selected ? (
          <nav
            className="module-menu-grid"
            aria-label={"Menus de " + selected.title}
          >
            {selectedLinks.map(([label, href]) => (
              <SubmoduleCard key={href} label={label} href={href} moduleId={selected.id} />
            ))}
          </nav>
        ) : (
          <nav className="module-tile-grid" aria-label="Módulos do sistema">
            {visibleModules.map(({ id, title, icon: Icon, description }) => (
              <Link
                prefetch={false}
                className="module-tile"
                key={id}
                href={id === "tarefas" ? "/tarefas" : "/modulos/" + id}
              >
                <span className="module-icon">
                  <Icon size={27} aria-hidden="true" />
                </span>
                <span>
                  <h2>{title}</h2>
                  <p>{description}</p>
                </span>
              </Link>
            ))}
          </nav>
        )}
      </main>
    </div>
  );
}
