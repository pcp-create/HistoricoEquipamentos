import type { Incoming } from "./protocol";

export const VACATION_GROUP = "120363431573017770@g.us";

export function vacationActive(now = new Date()): boolean {
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  return day >= "2026-12-19" && day < "2027-01-04";
}

type VacationState = { step?: "name" | "summary" | "sent"; name?: string; firstMessage?: string };

export function vacationReply(event: Incoming, state: VacationState): {
  replies: { endpoint: "sendText"; body: { number: string; text: string } }[];
  state: VacationState;
} {
  const reply = (number: string, text: string) => ({ endpoint: "sendText" as const, body: { number, text } });
  const input = event.text.trim();
  if (!state.step) {
    state.step = "name";
    if (input && !/^(menu|oi|olá|ola|bom dia|boa tarde|boa noite)$/i.test(input)) state.firstMessage = input.slice(0, 2000);
    return { state, replies: [reply(event.phone, "Olá! Estamos em férias coletivas até 03/01/2027. Sua solicitação será direcionada à equipe de plantão. Para encaminhá-la, informe seu nome e o nome da empresa/cliente, por favor.")] };
  }
  if (state.step === "name") {
    if (!input || input.length < 2) return { state, replies: [reply(event.phone, "Informe seu nome e o nome da empresa/cliente para continuarmos.")] };
    state.name = input.slice(0, 150);
    state.step = "summary";
    return { state, replies: [reply(event.phone, `Obrigado, ${state.name}. Descreva em uma mensagem um breve resumo da sua solicitação para a equipe de plantão.${state.firstMessage ? " Sua primeira mensagem também será incluída." : ""}`)] };
  }
  if (!input) return { state, replies: [reply(event.phone, "Envie um breve resumo em texto da solicitação para encaminharmos ao plantão.")] };
  const summary = [state.firstMessage, input].filter(Boolean).join("\n").slice(0, 3000);
  state.firstMessage = undefined;
  state.step = "sent";
  const phone = event.phone;
  const contact = /^55\d{10,11}$/.test(phone) ? `+55 (${phone.slice(2, 4)}) ${phone.slice(4, -4)}-${phone.slice(-4)}` : `+${phone}`;
  return { state, replies: [
    reply(VACATION_GROUP, `*📩 Solicitação recebida no plantão*\n\nCliente: ${state.name || event.senderName || "Não informado"}\nContato: ${contact}\nResumo: ${summary}\n\nResponder: https://wa.me/${phone}`),
    reply(event.phone, "Recebemos sua solicitação e a encaminhamos à equipe de plantão. Ela entrará em contato pelo número informado. O atendimento normal retorna em 04/01/2027."),
  ] };
}
