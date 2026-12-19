import { test } from "node:test";
import assert from "node:assert/strict";
import { vacationActive, vacationReply, VACATION_GROUP } from "../lib/dsu/vacation";
import type { Incoming } from "../lib/dsu/protocol";

test("férias coletivas seguem o calendário de Brasília", () => {
  assert.equal(vacationActive(new Date("2026-12-21T02:59:59Z")), false);
  assert.equal(vacationActive(new Date("2026-12-21T03:00:00Z")), true);
  assert.equal(vacationActive(new Date("2027-01-04T02:59:59Z")), true);
  assert.equal(vacationActive(new Date("2027-01-04T03:00:00Z")), false);
});

test("coleta cliente e resumo e encaminha ao grupo informado", () => {
  const event: Incoming = {instance:"BotDemandas",phone:"5547999999999",id:"1",text:"Preciso de assistência urgente"};
  let state = vacationReply(event, {}).state;
  assert.equal(state.step, "name");
  assert.equal(state.firstMessage, event.text);
  state = vacationReply({...event,id:"2",text:"Maria - Empresa ABC"}, state).state;
  assert.equal(state.step, "summary");
  const result = vacationReply({...event,id:"3",text:"Compressor parou"}, state);
  assert.equal(result.replies[0].body.number, VACATION_GROUP);
  assert.match(result.replies[0].body.text, /Maria - Empresa ABC/);
  assert.match(result.replies[0].body.text, /5547999999999/);
  assert.match(result.replies[0].body.text, /Preciso de assistência urgente/);
  assert.match(result.replies[0].body.text, /Compressor parou/);
  assert.equal(result.replies[1].body.number, event.phone);
});
