import Link from "next/link";
import {
  ArrowUpRight, TrendingUp, ChartNoAxesCombined, FileCheck2, ShoppingBag,
  History, FilePenLine, Handshake, BookOpen, ClipboardList, CalendarClock,
  TriangleAlert, Activity, Wind, Smartphone, Timer, PackageSearch,
  Wrench, ClipboardCheck, Truck, Factory, MapPin, MapPinned, CalendarDays,
  ListChecks, PackageCheck, Settings2, List, Database, Tags, Users,
  RefreshCw, ContactRound, LayoutGrid, type LucideIcon,
} from "lucide-react";

type CardDetails = {icon: LucideIcon; description: string; tone?: "teal" | "amber" | "violet"};
const details: Record<string, CardDetails> = {
  "/comercial/projecao": {icon: TrendingUp, description: "Planeje metas e acompanhe a previsão de vendas."},
  "/comercial/evolucao": {icon: ChartNoAxesCombined, description: "Visualize a evolução do faturamento por período."},
  "/comercial/contratos": {icon: FileCheck2, description: "Consulte e acompanhe os contratos comerciais.", tone: "teal"},
  "/comercial/vendas": {icon: ShoppingBag, description: "Acompanhe vendas e resultados da operação.", tone: "teal"},
  "/orcamentos": {icon: History, description: "Consulte os orçamentos integrados ao M8."},
  "/orcamentos/novo": {icon: FilePenLine, description: "Prepare e continue suas propostas comerciais.", tone: "amber"},
  "/crm": {icon: Handshake, description: "Gerencie leads, oportunidades e propostas.", tone: "violet"},
  "/fabricante": {icon: BookOpen, description: "Encontre peças, referências e informações técnicas."},
  "/historico": {icon: ClipboardList, description: "Consulte atendimentos e históricos de serviço."},
  "/programacao": {icon: CalendarClock, description: "Organize a agenda e a execução dos serviços.", tone: "teal"},
  "/bo": {icon: TriangleAlert, description: "Registre e acompanhe ocorrências dos equipamentos.", tone: "amber"},
  "/analise-vibracao": {icon: Activity, description: "Prepare relatórios de análise de vibração.", tone: "violet"},
  "/caca-vazamento": {icon: Wind, description: "Documente as análises de vazamentos de ar.", tone: "teal"},
  "/tecnico": {icon: Smartphone, description: "Acesse os atendimentos e registros de campo."},
  "/programacao/produtividade": {icon: Timer, description: "Consulte apontamentos e produtividade da equipe.", tone: "violet"},
  "/analise-materiais": {icon: PackageSearch, description: "Analise consumo, custos e disponibilidade de peças."},
  "/equipamentos/preventivas": {icon: Wrench, description: "Acompanhe planos, vencimentos e manutenções.", tone: "teal"},
  "/equipamentos/inspecoes": {icon: ClipboardCheck, description: "Organize rotas e inspeções dos equipamentos."},
  "/equipamentos/locacao": {icon: Truck, description: "Controle a frota, a disponibilidade e as locações.", tone: "amber"},
  "/equipamentos/clientes": {icon: Factory, description: "Consulte o parque de máquinas de cada cliente.", tone: "violet"},
  "/tarefas": {icon: ListChecks, description: "Acompanhe responsáveis, prazos e pendências."},
  "/visitas": {icon: MapPin, description: "Planeje visitas e acompanhe sua carteira de clientes.", tone: "teal"},
  "/visitas/gestao": {icon: MapPinned, description: "Acompanhe as visitas e os resultados da equipe."},
  "/calendario": {icon: CalendarDays, description: "Visualize seus compromissos em uma única agenda."},
  "/calendario?source=operations": {icon: Wrench, description: "Consulte as operações programadas das OSs."},
  "/calendario?source=visits": {icon: MapPin, description: "Veja as visitas agendadas no calendário.", tone: "teal"},
  "/calendario?source=tasks": {icon: ListChecks, description: "Acompanhe as tarefas e seus prazos na agenda.", tone: "violet"},
  "/almoxarifado": {icon: PackageCheck, description: "Confira e registre as entregas de materiais.", tone: "teal"},
  "/oficina": {icon: Settings2, description: "Acompanhe máquinas, reparos e prazos da oficina."},
  "/configuracoes/listas": {icon: List, description: "Organize as listas utilizadas no sistema."},
  "/configuracoes": {icon: BookOpen, description: "Configure o catálogo e as referências de peças."},
  "/configuracoes/cadastros": {icon: Database, description: "Acesse os cadastros e parâmetros da operação."},
  "/configuracoes/cadastros/crm": {icon: Tags, description: "Configure os tipos de oportunidades e propostas.", tone: "violet"},
  "/configuracoes/cadastros/divisao-comercial": {icon: Users, description: "Organize a divisão de atendimento comercial.", tone: "teal"},
  "/configuracoes/cadastros/sincronismos": {icon: RefreshCw, description: "Acompanhe as pendências de integração com o M8.", tone: "amber"},
  "/configuracoes/cadastros/tipos-cargo": {icon: ContactRound, description: "Gerencie os tipos de cargo dos contatos."},
};

export default function SubmoduleCard({label, href, moduleId}: {label: string; href: string; moduleId: string}) {
  const {icon: Icon, description, tone} = details[href] || {icon: LayoutGrid, description: "Acesse as ferramentas desta área."};
  return (
    <Link prefetch={false} className="module-menu-item submodule-card" data-tone={tone || "blue"}
      aria-label={label} href={href + (href.includes("?") ? "&" : "?") + "module=" + moduleId}>
      <span className="submodule-card-icon"><Icon size={26} strokeWidth={1.7} aria-hidden="true" /></span>
      <span className="submodule-card-content">
        <span className="submodule-card-title">{label}</span>
        <span className="submodule-card-description">{description}</span>
      </span>
      <ArrowUpRight className="submodule-card-arrow" size={19} aria-hidden="true" />
    </Link>
  );
}
