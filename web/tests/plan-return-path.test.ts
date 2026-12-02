import { test } from "node:test";
import assert from "node:assert/strict";
import { planReturnPath } from "../lib/plan-return-path";
test("login preserves plan/quote targets and rejects external redirects", () => {
  const id = "12345678-1234-1234-1234-123456789abc";
  assert.equal(
    planReturnPath(`/equipamentos?equipment=100&plan=${id}`),
    `/equipamentos?equipment=100&plan=${id}`,
  );
  assert.equal(planReturnPath(`/orcamentos?id=${id}`), `/orcamentos?id=${id}`);
  assert.equal(
    planReturnPath(`/orcamentos/novo?id=${id}`),
    `/orcamentos/novo?id=${id}`,
  );
  assert.equal(
    planReturnPath(
      "/OrdemServico/editar?empresa=2&id=800&next=https://evil.test",
    ),
    "/OrdemServico/editar?empresa=2&id=800",
  );
  assert.equal(
    planReturnPath("/OrdemServico/editar?empresa=3&id=800"),
    "/historico",
  );
  for (const unsafe of [
    "https://evil.test",
    "//evil.test",
    "/\\evil.test",
    "javascript:alert(1)",
    "/login?next=x",
    null,
  ])
    assert.equal(planReturnPath(unsafe), "/");
  assert.equal(
    planReturnPath("/equipamentos?equipment=invalid&x=secret"),
    "/equipamentos",
  );
});

test('equipment submodules preserve authorized deep links on login',()=>{
 for(const section of ['preventivas','locacao','clientes'])assert.equal(planReturnPath(`/equipamentos/${section}?equipment=100&ignored=1`),`/equipamentos/${section}?equipment=100`);
 assert.equal(planReturnPath('/equipamentos/externo?equipment=100'),'/');
});

test('WhatsApp CRM proposal and opportunity links return to the original record after login', () => {
 const id='12345678-1234-1234-1234-123456789abc';
 assert.equal(planReturnPath(`/crm/propostas/${id}`), `/crm/propostas/${id}`);
 assert.equal(planReturnPath(`/crm?opportunity=${id}`), `/crm?opportunity=${id}`);
 assert.equal(planReturnPath(`/tarefas?task=2493`), '/tarefas?task=2493');
 for(const path of [`/crm/propostas/${id}?next=https://evil.test`, `/crm/propostas/${id}#ignored`])assert.equal(planReturnPath(path),`/crm/propostas/${id}`);
 for(const path of ['/crm/propostas/invalid','/crm/../../login','/\n/evil.test','/%2f%2fevil.test'])assert.equal(planReturnPath(path),'/');
});
