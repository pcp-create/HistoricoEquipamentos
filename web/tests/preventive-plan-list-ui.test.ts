import { test } from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { createServer } from "node:http";
import { chromium, expect } from "@playwright/test";
import { canOpenPath } from "../lib/user-modules";
test("Listas permissions protect both the page and API", () => {
  for (const path of [
    "/configuracoes/listas/planos-preventivos",
    "/api/preventive-plan-list",
  ]) {
    assert.equal(canOpenPath(["configuracoes:listas"], path), true);
    assert.equal(canOpenPath(["configuracoes"], path), true);
    assert.equal(canOpenPath(["crm"], path), false);
  }
});
test("bulk edits share settings, preserve unrelated fields and retain failed changes", async () => {
  const bundle = await build({
    stdin: {
      contents: `import React from 'react';import{createRoot}from'react-dom/client';import Table from './components/preventive-plan-list';createRoot(document.getElementById('root')).render(<Table/>);`,
      resolveDir: process.cwd(),
      loader: "tsx",
    },
    bundle: true,
    write: false,
    outdir: "out",
    jsx: "automatic",
  });
  const html = `<style>${bundle.outputFiles.find((f) => f.path.endsWith(".css"))!.text}</style><div id="root"></div><script>${bundle.outputFiles.find((f) => f.path.endsWith(".js"))!.text}</script>`;
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html");
    res.end(html);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    let rows = [1, 2].map((id) => ({
      id: String(id),
      equipment: "10",
      equipment_name: "Compressor A",
      customer: "Cliente A",
      version: 1,
      settings_version: 3,
      archived: false,
      rental: false,
      settings: {
        operationMode: "manual",
        ownership: "customer",
        hoursDay: 8,
        daysYear: 365,
        meter: 100,
        meterDate: "2026-01-01",
        notes: "Manter observação",
      },
      document: {
        name: "Preventiva " + id,
        hours: 1000 * id,
        months: 12,
        lastDate: "",
        lastMeter: 0,
        lastOrder: "",
        m8Identifier: "PREVENTIVA",
        notes: "Preservar",
        items: [],
      },
    }));
    const writes: any[] = [];
    let fail = true;
    await page.route("**/api/preventive-plan-list", async (route) => {
      if (route.request().method() === "POST") {
        const b = route.request().postDataJSON();
        writes.push(b);
        if (b.action === "plan" && fail)
          return route.fulfill({
            status: 409,
            json: { error: "Plano alterado por outra pessoa." },
          });
        rows = rows.map((r) =>
          b.action === "settings"
            ? {
                ...r,
                settings: b.document,
                settings_version: r.settings_version + 1,
              }
            : r.id === b.id
              ? { ...r, document: b.document, version: r.version + 1 }
              : r,
        );
        return route.fulfill({ json: { saved: true } });
      }
      return route.fulfill({
        json: { rows, attendanceTypes: ["PREVENTIVA", "CORRETIVA"] },
      });
    });
    await page.goto("http://127.0.0.1:" + (server.address() as any).port);
    await page
      .getByRole("button", {
        name: "Filtrar Serviço / nome do plano",
        exact: true,
      })
      .click();
    const plans = page.getByRole("dialog", {
      name: "Filtro de Serviço / nome do plano",
      exact: true,
    });
    await plans
      .getByRole("checkbox", { name: "Selecionar tudo", exact: true })
      .uncheck();
    await plans
      .getByRole("checkbox", { name: "Preventiva 1", exact: true })
      .check();
    await plans.getByRole("button", { name: "Aplicar", exact: true }).click();
    await page
      .getByRole("button", { name: "Filtrar Intervalo em horas", exact: true })
      .click();
    const hours = page.getByRole("dialog", {
      name: "Filtro de Intervalo em horas",
      exact: true,
    });
    await expect(
      hours.getByRole("checkbox", { name: "1000", exact: true }),
    ).toBeVisible();
    await expect(
      hours.getByRole("checkbox", { name: "2000", exact: true }),
    ).toHaveCount(0);
    await hours.getByRole("button", { name: "Cancelar", exact: true }).click();
    await page
      .getByRole("button", {
        name: "Filtrar Serviço / nome do plano",
        exact: true,
      })
      .click();
    await expect(
      plans.getByRole("checkbox", { name: "Preventiva 2", exact: true }),
    ).toBeVisible();
    await plans
      .getByRole("checkbox", { name: "Selecionar tudo", exact: true })
      .check();
    await plans.getByRole("button", { name: "Aplicar", exact: true }).click();
    await page
      .getByRole("button", { name: "Filtrar Intervalo em horas", exact: true })
      .click();
    await expect(
      hours.getByRole("checkbox", { name: "2000", exact: true }),
    ).toBeVisible();
    await hours.getByRole("button", { name: "Cancelar", exact: true }).click();

    await page
      .getByLabel("Horas de operação por dia 1", { exact: true })
      .fill("10");
    await expect(
      page.getByLabel("Horas de operação por dia 2", { exact: true }),
    ).toHaveValue("10");
    await page
      .getByLabel("Serviço / nome do plano 1", { exact: true })
      .fill("Preventiva ajustada");
    await page
      .getByRole("button", { name: "Salvar alterações (2)", exact: true })
      .click();
    await expect(page.getByRole("alert")).toContainText(
      "Plano alterado por outra pessoa",
    );
    assert.equal(writes.filter((w) => w.action === "settings").length, 1);
    assert.equal(writes[0].version, 3);
    assert.equal(writes[0].document.notes, "Manter observação");
    await expect(
      page.getByLabel("Serviço / nome do plano 1", { exact: true }),
    ).toHaveValue("Preventiva ajustada");
    fail = false;
    await page
      .getByRole("button", { name: "Salvar alterações (1)", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Salvar alterações (0)", exact: true }),
    ).toBeDisabled();
    assert.equal(writes.filter((w) => w.action === "settings").length, 1);
    assert.equal(writes.at(-1).document.notes, "Preservar");
    assert.deepEqual(writes.at(-1).document.items, []);
    await page.getByLabel("Pesquisar planos").fill("Inexistente");
    await expect(page.getByText("Nenhum plano encontrado.")).toBeVisible();
  } finally {
    await browser.close();
    await new Promise<void>((r) => server.close(() => r()));
  }
});
