import { test } from "node:test";
import assert from "node:assert/strict";
import { readTaskResponse } from "../lib/tasks/api-response";

test("task responses preserve data and validation errors", async () => {
  assert.deepEqual(await readTaskResponse(Response.json({ tasks: [] }), "Falha"), { tasks: [] });
  await assert.rejects(readTaskResponse(Response.json({ error: "Tarefa alterada por outro usuário." }, { status: 409 }), "Falha"), /Tarefa alterada/);
});

test("HTML, empty and invalid responses never leak parser errors", async () => {
  for (const text of ["<html>Bad gateway</html>", "", "null", "[]", "{broken"]) {
    await assert.rejects(readTaskResponse(new Response(text), "Falha"), /resposta inválida/);
  }
  await assert.rejects(readTaskResponse(new Response("Bad gateway", { status: 502 }), "Falha ao anexar"), /Falha ao anexar.*HTTP 502/);
  await assert.rejects(readTaskResponse(new Response("Timeout", { status: 504 }), "Falha"), /excedeu o tempo/);
  await assert.rejects(readTaskResponse(new Response("Unauthorized", { status: 401 }), "Falha"), /Sessão expirada/);
});
