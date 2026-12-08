import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { readFileSync } from "node:fs";
import { chromium, expect } from "@playwright/test";
import {
  aggregateCrmAnalytics,
  type AnalyticsProposal,
} from "../lib/crm/analytics-model";
const fixture = aggregateCrmAnalytics(
  [
    {
      id: "o",
      day: "2026-12-01",
      type_id: "1",
      type_name: "Venda de equipamentos",
      seller: "ana",
      seller_name: "Ana",
      converted: true,
      creator: "origem",
      creator_name: "Originador",
    },
  ],
  Array.from(
    { length: 4 },
    (_, i) =>
      ({
        id: "p" + i,
        number: String(i),
        title: "Compressor industrial",
        day: "2026-12-01",
        type_id: "1",
        type_name: "Venda de equipamentos",
        seller: "ana",
        seller_name: "Ana",
        creator: "criador",
        creator_name: "Criador",
        estimator: "bia",
        estimator_name: "Bia",
        status: i === 3 ? "cancelled" : "creating",
        total_cents: 100000,
        stage_since: "2026-11-01T12:00:00Z",
        creation_limit_minutes: 60,
        opportunity_status: "open",
      }) satisfies AnalyticsProposal,
  ),
  {},
  { start: "2026-11-03", end: "2026-12-02" },
  "",
  Date.parse("2026-12-02T15:00:00Z"),
);
test("CRM insights filters, chart interaction, retry, source links and responsive layouts", async () => {
  const bundle = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import Analytics from './components/crm-analytics';import './components/crm.css';createRoot(document.getElementById('root')).render(<main className="crm-overview"><Analytics/></main>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({
        viewport: { width: 1440, height: 1000 },
      }),
      errors: string[] = [],
      requests: string[] = [];
    let legacy = false;
    let fail = false,
      empty = false;
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("https://crm.test/**", async (route) => {
      const url = route.request().url();
      if (url.includes("/api/crm")) {
        requests.push(url);
        await route.fulfill({
          status: fail ? 503 : 200,
          contentType: "application/json",
          body: JSON.stringify(
            fail
              ? { error: "Falha de teste" }
              : empty
                ? aggregateCrmAnalytics([], [], {}, fixture.range)
                : legacy ? {...fixture,byCreator:undefined} : fixture,
          ),
        });
      } else
        await route.fulfill({
          contentType: "text/html",
          body: `<meta name="viewport" content="width=device-width,initial-scale=1"><style>${readFileSync("app/globals.css", "utf8")} ${bundle.outputFiles.find((f) => f.path.endsWith(".css"))!.text}</style><div id="root"></div><script>${bundle.outputFiles.find((f) => f.path.endsWith(".js"))!.text}</script>`,
        });
    });
    await page.goto("https://crm.test/");
    await expect(
      page.getByRole("heading", {
        name: "Ticket médio por tipo de oportunidade",
      }),
    ).toBeVisible();
    await expect(
      page.getByText("R$ 1.000,00", { exact: true }).first(),
    ).toBeVisible();
    await expect(page.locator(".crm-insight-activity > button small")).toHaveCount(30);
    assert.ok((await page.locator(".crm-insight-activity > button small").allTextContents()).every(label=>/^\d{2}\/\d{2}$/.test(label.trim())));
    assert.ok(await page.locator(".crm-insight-activity").evaluate(el=>el.scrollLeft>0&&Math.abs(el.scrollWidth-el.clientWidth-el.scrollLeft)<2));
    const proposalList = page.getByRole("region", {name:"Lista de propostas",exact:true});
    await expect(proposalList.locator("li")).toHaveCount(4);
    await expect(proposalList.locator("a").first()).toHaveAttribute("href","/crm/propostas/p0");
    await expect(proposalList).toContainText("Compressor industrial");
    const creatorCard=page.locator(".crm-insight-card").filter({has:page.getByRole("heading",{name:"Propostas por criador",exact:true})});
    const sellerCard=page.locator(".crm-insight-card").filter({has:page.getByRole("heading",{name:"Propostas por vendedor",exact:true})});
    const opportunityCreatorCard=page.locator(".crm-insight-card").filter({has:page.getByRole("heading",{name:"Oportunidades por criador",exact:true})});
    expect((await opportunityCreatorCard.boundingBox())!.x).toBeLessThan((await creatorCard.boundingBox())!.x);
    await page.getByRole("button",{name:"Filtrar por Originador",exact:true}).click();
    await expect.poll(()=>requests.at(-1)).toContain("analyticsOpportunityCreator=origem");
    await page.getByRole("button",{name:"Criador da oportunidade: Originador ×",exact:true}).click();
    await expect(sellerCard.locator(".crm-insight-bars")).toHaveCSS("max-height","none");
    await page.getByRole("button",{name:"Filtrar por Criador",exact:true}).click();
    await expect.poll(()=>requests.at(-1)?.includes("analyticsCreator=criador")).toBe(true);
    await page.getByRole("button",{name:"Criador: Criador ×",exact:true}).click();
    await page
      .getByRole("button", {
        name: "01/12/2026: 1 oportunidades e 4 propostas",
        exact: true,
      })
      .click();
    await expect(page.locator(".crm-insight-selection")).toContainText(
      "4 propostas",
    );
    await expect.poll(()=>requests.at(-1)?.includes("analyticsDay=2026-12-01")).toBe(true);
    await expect(page.getByRole("button",{name:"Data: 01/12/2026 ×"})).toBeVisible();
    await page.getByRole("button",{name:"01/12/2026: 1 oportunidades e 4 propostas",exact:true}).click();
    await expect(page.getByRole("button",{name:"Data: 01/12/2026 ×"})).toHaveCount(0);
    await expect.poll(()=>new URL(requests.at(-1)!).searchParams.get("analyticsDay")).toBe("");
    await page
      .getByLabel("Período de criação", { exact: true })
      .selectOption("90");
    await expect(
      page.getByRole("button", { name: "Atualizar indicadores" }),
    ).toBeEnabled();
    assert.ok(requests.at(-1)?.includes("days=90"));
    await page
      .getByLabel("Vendedor responsável", { exact: true })
      .selectOption("ana");
    await expect(
      page.getByRole("button", { name: "Atualizar indicadores" }),
    ).toBeEnabled();
    assert.ok(requests.at(-1)?.includes("seller=ana"));
    await expect(
      page.locator(".crm-insight-overdue a").first(),
    ).toHaveAttribute("href", "/crm/propostas/p0");

    await expect(
      page.locator(".crm-insight-data-label").filter({ hasText: "4" }),
    ).toHaveCount(1);
    await page
      .getByRole("button", { name: "Filtrar por Em criação", exact: true })
      .first()
      .click();
    await expect(
      page.getByRole("button", { name: "Situação: Em criação ×", exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => requests.at(-1)?.includes("analyticsStatus=creating"))
      .toBe(true);
    await expect(
      page.getByRole("button", { name: "Atualizar indicadores" }),
    ).toBeEnabled();
    await page
      .getByRole("button", {
        name: "Filtrar por Venda de equipamentos",
        exact: true,
      })
      .first()
      .click();
    await expect(
      page.getByRole("button", {
        name: "Tipo: Venda de equipamentos ×",
        exact: true,
      }),
    ).toBeVisible();
    await expect
      .poll(
        () =>
          requests.at(-1)?.includes("analyticsType=1") &&
          requests.at(-1)?.includes("analyticsStatus=creating") &&
          requests.at(-1)?.includes("seller=ana"),
      )
      .toBe(true);
    await expect(
      page.getByRole("button", { name: "Atualizar indicadores" }),
    ).toBeEnabled();
    await page
      .getByRole("button", {
        name: "Tipo: Venda de equipamentos ×",
        exact: true,
      })
      .click();
    await expect(
      page.getByRole("button", {
        name: "Tipo: Venda de equipamentos ×",
        exact: true,
      }),
    ).toHaveCount(0);
    await page.getByRole("button", { name: "Limpar filtros" }).click();
    await expect(
      page.getByLabel("Período de criação", { exact: true }),
    ).toHaveValue("30");
    for (const width of [1440, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
        `overflow at ${width}`,
      );
    }
    await page.screenshot({
      path: "/tmp/crm-insights-mobile.png",
      fullPage: true,
    });
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.screenshot({
      path: "/tmp/crm-insights-desktop.png",
      fullPage: true,
    });
    legacy = true;
    await page.getByRole("button", { name: "Atualizar indicadores" }).click();
    await expect(page.getByText("Atualize os indicadores para carregar as propostas por criador.")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Propostas por vendedor", exact: true })).toBeVisible();
    legacy = false;
    await page.getByRole("button", { name: "Atualizar indicadores" }).click();
    await expect(page.getByRole("button", { name: "Filtrar por Criador", exact: true })).toBeVisible();
    fail = true;
    await page.getByRole("button", { name: "Atualizar indicadores" }).click();
    await expect(page.getByRole("alert")).toContainText("Falha de teste");
    fail = false;
    empty = true;
    await page.getByRole("button", { name: "Tentar novamente" }).click();
    await expect(
      page.getByText("Nenhuma proposta ultrapassou o prazo configurado."),
    ).toBeVisible();
    await expect(page.locator(".crm-insight-kpis")).toContainText("—");
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
