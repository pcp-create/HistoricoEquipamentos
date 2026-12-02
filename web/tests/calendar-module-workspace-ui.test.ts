import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { chromium, expect } from "@playwright/test";
test("visits and tasks share calendar views while retaining authorized rows and original actions", async () => {
  const compiled = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import Visits from './components/visits-calendar';import Calendar from './components/unified-calendar';import Row from './components/visit-list-row';import './components/sales-visits.css';
 const visits=[{id:'v1',customer_key:'c1',scheduled_at:'2026-11-18T17:00:00Z',purpose_name:'Prospecção',contact:'João',phone:'47999',description:'Visita ao cliente',completed_at:null,outcome:'',status:'scheduled',version:1}];
 const task={id:'task:77',source:'tasks',sourceId:'77',day:'2026-11-18',time:'',title:'TAR-77 · Retornar orçamento',customer:'Cliente Alfa',description:'Compressor',status:'not_started',state:'pending',href:'/tarefas?task=77'};
 createRoot(document.getElementById('root')).render(location.pathname==='/visits'?<Visits visits={visits} customerName={()=>'Cliente Alfa'} initialDay="2026-11-18" renderVisit={v=><Row visit={v} customer="Cliente Alfa" date="18/11/2026"><button onClick={()=>window.action=v.id}>Concluir visita</button></Row>}/>:<Calendar workspace initialSource="tasks" initialDay="2026-11-18" taskEvents={[task]} onOpen={e=>window.action=e.sourceId}/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    jsx: "automatic",
    outdir: "out",
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
    });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    let requests = 0;
    await page.clock.setFixedTime(new Date("2026-11-18T15:00:00Z"));
    await page.route("https://modules.test/**", async (route) => {
      if (route.request().url().includes("/api/calendar")) {
        requests++;
        return route.fulfill({
          json: {
            events: [
              {
                id: "task:999",
                source: "tasks",
                sourceId: "999",
                day: "2026-11-18",
                time: "",
                title: "Tarefa fora do filtro",
                customer: "Outro cliente",
                description: "",
                status: "not_started",
                state: "pending",
                href: "/tarefas?task=999",
              },
            ],
            updatedAt: "2026-11-18T15:00:00Z",
          },
        });
      }
      return route.fulfill({
        contentType: "text/html",
        body: `<meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;font-family:Arial}${compiled.outputFiles.find((f) => f.path.endsWith(".css"))!.text}</style><div id="root"></div><script>${compiled.outputFiles.find((f) => f.path.endsWith(".js"))!.text}</script>`,
      });
    });
    await page.goto("https://modules.test/visits");
    await expect(
      page.getByRole("heading", { name: "Calendário de visitas", exact: true }),
    ).toBeVisible();
    assert.equal(requests, 0);
    await expect(page.locator(".cw-event-chip")).toContainText(
      "14:00 Cliente Alfa · Prospecção",
    );
    await expect(page.getByLabel("Funcionário", { exact: true })).toHaveCount(
      0,
    );
    await expect(
      page.getByRole("button", { name: "Novo compromisso" }),
    ).toHaveCount(0);
    await page.locator(".cw-event-chip").click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("summary").click();
    await dialog.getByRole("button", { name: "Concluir visita" }).click();
    assert.equal(await page.evaluate(() => (window as any).action), "v1");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Semana", exact: true }).click();
    await expect(page.locator(".cw-time-event")).toContainText(
      "Cliente Alfa · Prospecção",
    );
    await page.getByRole("button", { name: "Dia", exact: true }).click();
    await expect(page.locator(".sales-visit-row")).toHaveCount(1);
    await page.getByLabel("Situação dos eventos").selectOption("completed");
    await expect(page.locator(".sales-visit-row")).toHaveCount(0);
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await page.goto("https://modules.test/tasks");
    await expect(page.locator(".cw-event-chip")).toContainText(
      "TAR-77 · Cliente Alfa · Retornar orçamento",
    );
    await expect(page.getByText("Tarefa fora do filtro")).toHaveCount(0);
    await page.locator(".cw-event-chip").click();
    assert.equal(await page.evaluate(() => (window as any).action), "77");
    for (const width of [1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      for (const name of ["Mês", "Semana", "Dia"]) {
        await page.getByRole("button", { name, exact: true }).click();
        assert.ok(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth + 1,
          ),
          name + " overflow " + width,
        );
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
