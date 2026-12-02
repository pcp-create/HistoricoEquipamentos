import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
const event = (id: string, source: string, time: string, title: string) => ({
  id,
  source,
  sourceId: id,
  day: "2026-11-18",
  time,
  title,
  customer: "Cliente São José",
  employee: "Ana Silva",
  description: "Observação do compromisso",
  status: "scheduled",
  state: "pending",
  href:
    source === "operations"
      ? "/tecnico?operation=1"
      : source === "tasks"
        ? "/tarefas?task=42"
        : "/visitas?visit=1",
});
const appointment = {
  ...event("appointment:1", "appointments", "09:00", "Reunião da equipe"),
  appointment: {
    owner: "ana@test",
    kind: "personal",
    start: "2026-11-18T09:00",
    end: "2026-11-18T11:00",
    allDay: false,
    visibility: "team",
    version: 3,
    editable: true,
  },
};
const events = [
  event("o1", "operations", "09:00", "OS 1024 · Operação 01"),
  event("v1", "visits", "09:00", "Visita comercial"),
  event("t1", "tasks", "", "TAR-42 · Retorno ao cliente"),
  appointment,
  {
    ...event("a2", "appointments", "", "Férias de João"),
    employee: "João",
    appointment: {
      ...appointment.appointment,
      owner: "joao@test",
      kind: "vacation",
      allDay: true,
      editable: false,
    },
  },
  event("v2", "visits", "14:30", "Apresentação de proposta"),
];
test("general workspace month, timeline, filters, details, editing, refresh and mobile preserve integrated flows", async () => {
  const compiled = await build({
    stdin: {
      contents: `import React from 'react';import {createRoot} from 'react-dom/client';import Calendar from './components/unified-calendar';createRoot(document.getElementById('root')).render(<main className="general-calendar-page calendar-workspace-page"><Calendar general initialDay="2026-11-18"/></main>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  });
  let fail = false;
  const requests: string[] = [];
  let saved: any;
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await page.clock.setFixedTime(new Date("2026-11-18T15:00:00Z"));
    await page.route("https://calendar.test/**", async (route) => {
      const url = new URL(route.request().url());
      if (url.pathname === "/api/calendar") {
        if (route.request().method() === "POST") {
          saved = route.request().postDataJSON();
          return route.fulfill({ json: { saved: true } });
        }
        requests.push(url.search);
        if (fail)
          return route.fulfill({
            status: 503,
            json: { error: "Falha temporária de conexão" },
          });
        return route.fulfill({
          json: {
            email: "ana@test",
            canManageAppointments: false,
            employees: [
              { id: "ana@test", name: "Ana Silva" },
              { id: "joao@test", name: "João" },
            ],
            updatedAt: "2026-11-18T15:00:00Z",
            events: events.filter(
              (e) =>
                e.day >= url.searchParams.get("start")! &&
                e.day <= url.searchParams.get("end")!,
            ),
          },
        });
      }
      return route.fulfill({
        contentType: "text/html",
        body: '<meta name="viewport" content="width=device-width,initial-scale=1"><div id="root"></div>',
      });
    });
    await page.goto("https://calendar.test/");
    await page.addStyleTag({
      content:
        readFileSync("app/globals.css", "utf8") +
        "\n" +
        compiled.outputFiles.find((f) => f.path.endsWith(".css"))!.text,
    });
    await page.addScriptTag({
      content: compiled.outputFiles.find((f) => f.path.endsWith(".js"))!.text,
    });
    await expect(
      page.getByRole("heading", { name: "Calendário Geral", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".cw-os-period strong")).toContainText("2026");
    await expect(page.locator(".cw-month-cell")).toHaveCount(35);
    await expect(page.locator(".cw-selected .cw-event-chip")).toHaveCount(3);
    await expect(
      page.getByRole("button", { name: "+3 compromissos", exact: true }),
    ).toBeVisible();
    assert.ok(requests.some((r) => r.includes("end=2026-12-05")));
    await page.screenshot({
      path: "/tmp/calendar-redesign-month.png",
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "+3 compromissos", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Dia", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("article")).toHaveCount(6);
    await page
      .getByRole("article")
      .filter({ hasText: "OS 1024" })
      .getByRole("button")
      .click();
    let detail = page.getByRole("dialog", { name: "Detalhes do compromisso" });
    await expect(detail).toContainText("Cliente São José");
    await expect(detail).toContainText("Ana Silva");
    await expect(
      detail.getByRole("link", { name: "Abrir OS" }),
    ).toHaveAttribute("href", "/tecnico?operation=1");
    await page.keyboard.press("Escape");
    await expect(detail).toHaveCount(0);
    await page
      .getByRole("article")
      .filter({ hasText: "Reunião da equipe" })
      .getByRole("button")
      .click();
    await detail.getByRole("button", { name: "Editar compromisso" }).click();
    const form = page.getByRole("dialog", {
      name: "Compromisso do calendário",
    });
    await expect(form.getByLabel("Início", { exact: true })).toHaveValue(
      "2026-11-18T09:00",
    );
    await expect(
      form.getByLabel("Funcionário", { exact: true }),
    ).toBeDisabled();
    await form.getByLabel("Título", { exact: true }).fill("Reunião revisada");
    await form.getByRole("button", { name: "Salvar compromisso" }).click();
    await expect(form).toHaveCount(0);
    assert.equal(saved.version, 3);
    assert.equal(saved.title, "Reunião revisada");
    await page
      .getByRole("article")
      .filter({ hasText: "Férias de João" })
      .getByRole("button")
      .click();
    await expect(
      detail.getByRole("button", { name: "Editar compromisso" }),
    ).toHaveCount(0);
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Semana", exact: true }).click();
    await expect(page.locator(".cw-time-event")).toHaveCount(4);
    const aligned = await page.evaluate(() => {
      const heads = [
        ...document.querySelectorAll(".cw-week-head > button"),
      ].map((e) => e.getBoundingClientRect().x);
      const all = [...document.querySelectorAll(".cw-all-day > div")].map(
        (e) => e.getBoundingClientRect().x,
      );
      const times = [...document.querySelectorAll(".cw-time-column")].map(
        (e) => e.getBoundingClientRect().x,
      );
      return heads.every(
        (x, i) => Math.abs(x - all[i]) < 1 && Math.abs(x - times[i]) < 1,
      );
    });
    assert.ok(aligned, "week header, all-day and hourly columns align");

    const simultaneous = page
      .locator(".cw-time-event")
      .filter({ hasText: "09:00" });
    await expect(simultaneous).toHaveCount(3);
    const boxes = await simultaneous.evaluateAll((nodes) =>
      nodes
        .map((n) => {
          const r = n.getBoundingClientRect();
          return { left: r.left, right: r.right };
        })
        .sort((a, b) => a.left - b.left),
    );
    assert.ok(
      boxes[0].right <= boxes[1].left && boxes[1].right <= boxes[2].left,
    );
    await page.screenshot({
      path: "/tmp/calendar-redesign-week.png",
      fullPage: true,
    });
    await page.getByRole("button", { name: "Visitas", exact: true }).click();
    await expect(page.locator(".cw-time-event")).toHaveCount(2);
    await page.getByLabel("Pesquisar", { exact: true }).fill("APRESENTACAO");
    await expect(page.locator(".cw-time-event")).toHaveCount(1);
    await page
      .getByLabel("Situação dos eventos", { exact: true })
      .selectOption("completed");
    await expect(page.locator(".cw-time-event")).toHaveCount(0);
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(page.getByLabel("Pesquisar", { exact: true })).toHaveValue("");
    await page
      .getByLabel("Funcionário", { exact: true })
      .selectOption("joao@test");
    await expect
      .poll(() => requests.some((r) => r.includes("employee=joao%40test")))
      .toBe(true);
    await page.getByRole("button", { name: "Próximo período" }).click();
    await expect(page.getByLabel("Funcionário", { exact: true })).toHaveValue(
      "joao@test",
    );
    await expect
      .poll(() => requests.some((r) => r.includes("start=2026-11-22")))
      .toBe(true);
    await page.getByRole("button", { name: "Hoje", exact: true }).click();
    await expect(page.locator(".cw-os-period strong")).toContainText("2026");
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await page.getByRole("button", { name: "Mês", exact: true }).click();
    await expect(page.locator(".cw-selected .cw-event-chip")).toHaveCount(3);
    fail = true;
    await page.getByRole("button", { name: "Atualizar calendário" }).click();
    await expect(page.getByRole("alert")).toContainText("Falha temporária");
    await expect(page.locator(".cw-selected .cw-event-chip")).toHaveCount(3);
    fail = false;
    await page.getByRole("button", { name: "Tentar novamente" }).click();
    await expect(
      page.getByRole("button", { name: "Novo compromisso", exact: true }),
    ).toBeEnabled();
    await page
      .locator(".cw-month-cell")
      .filter({
        has: page.getByRole("button", {
          name: "19 de novembro de 2026: 0 compromissos",
          exact: true,
        }),
      })
      .getByRole("button", { name: "Adicionar compromisso", exact: false })
      .click();
    await expect(form.getByLabel("Início", { exact: true })).toHaveValue(
      "2026-11-19T09:00",
    );
    await form.getByRole("button", { name: "Fechar", exact: true }).click();
    for (const width of [1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const view of ["Mês", "Semana", "Dia"]) {
        await page.getByRole("button", { name: view, exact: true }).click();
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          `${width} ${view}`,
        );
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "Hoje", exact: true }).click();
    await page.screenshot({
      path: "/tmp/calendar-redesign-mobile.png",
      fullPage: true,
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
