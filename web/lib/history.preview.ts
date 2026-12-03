import {companyHistoryIds} from "./company-names";
import {searchWords} from "@/lib/filters";
import { productAverageCostSql } from "./product-average-cost";
import { approvedMaterialSql } from "./material-approval";
import { linkedOrder, linkedSerial } from "./equipment";
import { currentProducts } from "./product-current";
import "server-only";
import {m8UpdateInstant} from "./order-detail-dates";
import { database } from "./db";
import { escapeLike, fold, type Filters } from "./filters";

const normalized = (sql: string) =>
  `translate(lower(COALESCE(${sql},'')), 'áàâãäåéèêëíìîïóòôõöúùûüçñ', 'aaaaaaeeeeiiiiooooouuuucn')`;
const equipmentLink =
  "e.company_id=o.company_id AND e.ordem_servico_id=o.id_m8";
const productLink = "p.company_id=o.company_id AND p.ordem_servico_id=o.id_m8";
const dateColumn = "COALESCE(o.emissao,o.data_abertura)";

export function buildWhere(filters: Filters) {
  const values: unknown[] = [];
  const bind = (value: unknown) => {
    values.push(value);
    return `$${values.length}`;
  };
  const clauses = ["o.company_id IN (1,2,27404,29164,29165)"];
  const like = (column: string, input: string) =>
    "(" + searchWords(input).map(term => `${normalized(column)} LIKE ${bind(`%${escapeLike(fold(term))}%`)}`).join(" AND ") + ")";
  if (filters.company)
    clauses.push(`o.company_id=ANY(${bind(companyHistoryIds(filters.company))}::bigint[])`);
  if (filters.orderNumber)
    clauses.push(
      `COALESCE(o.numero_sequencia,o.id_m8)=${bind(filters.orderNumber)}`,
    );
  if (filters.status) clauses.push(`o.status=${bind(filters.status)}`);
  if (filters.from)
    clauses.push(
      `${dateColumn} >= (${bind(filters.from)}::date::timestamp AT TIME ZONE 'America/Sao_Paulo')`,
    );
  if (filters.to)
    clauses.push(
      `${dateColumn} < ((${bind(filters.to)}::date + 1)::timestamp AT TIME ZONE 'America/Sao_Paulo')`,
    );
  if (filters.client)
    clauses.push(
      like(
        "concat_ws(' ',o.cliente_nome,o.cliente_razao_social,o.cliente_cpf_cnpj,o.cliente_id)",
        filters.client,
      ),
    );
  if (filters.equipment)
    clauses.push(
      "(" +
        like(
          "concat_ws(' ',o.equipamento,o.produto_equipamento_id)",
          filters.equipment,
        ) +
        " OR EXISTS(SELECT 1 FROM public.m8_equipment_linked l WHERE " +
        linkedOrder +
        " AND " +
        like("l.name", filters.equipment) +
        "))",
    );
  if (filters.model)
    clauses.push(
      `(${like("o.modelo_equipamento", filters.model)} OR EXISTS (SELECT 1 FROM public.m8_equipamentos e WHERE ${equipmentLink} AND ${like("e.equipamento_modelo", filters.model)}) OR EXISTS(SELECT 1 FROM public.m8_equipment_linked l WHERE ${linkedOrder} AND ${like("l.model", filters.model)}))`,
    );
  if (filters.exactSerial) {
    const serial = bind(filters.exactSerial);
    const exact = (column: string) =>
      `regexp_replace(upper(COALESCE(${column},'')),'[^A-Z0-9]','','g')=${serial}`;
    clauses.push(
      `(${exact("o.numero_serie")} OR ${exact("o.serie")} OR EXISTS (SELECT 1 FROM public.m8_equipamentos e WHERE ${equipmentLink} AND ${exact("e.numero_serie")}) OR ${linkedSerial(serial)})`,
    );
  }
  if (filters.serial)
    clauses.push(
      `(${like("concat_ws(' ',o.numero_serie,o.serie)", filters.serial)} OR EXISTS (SELECT 1 FROM public.m8_equipamentos e WHERE ${equipmentLink} AND ${like("e.numero_serie", filters.serial)}) OR EXISTS(SELECT 1 FROM public.m8_equipment_linked l WHERE ${linkedOrder} AND ${like("l.serial", filters.serial)}))`,
    );
  if (filters.product) {
    const match = like(
      "concat_ws(' ',p.produto_nome,p.produto_id,p.referencia_fabricante,p.codigo_similaridade)",
      filters.product,
    );
    clauses.push(
      filters.view === "materials"
        ? match
        : `EXISTS (SELECT 1 FROM public.m8_os_produtos p WHERE ${productLink} AND ${match})`,
    );
  }
  if (filters.productId) {
    const match = `p.produto_id=${bind(filters.productId)}`;
    clauses.push(
      filters.view === "materials"
        ? match
        : `EXISTS (SELECT 1 FROM public.m8_os_produtos p WHERE ${productLink} AND ${match})`,
    );
  }
  for (const term of filters.q.split(/\s+/).filter(Boolean)) {
    const match = bind(`%${escapeLike(fold(term))}%`);
    clauses.push(`(EXISTS (SELECT 1 FROM public.web_history_search search WHERE search.company_id=o.company_id AND search.ordem_servico_id=o.id_m8 AND search.document LIKE ${match}
      ${filters.view === "materials" ? "AND (search.kind IN ('order','equipment') OR (search.kind='product' AND search.id_m8=p.id_m8))" : ""}) OR EXISTS(SELECT 1 FROM public.m8_equipment_linked l WHERE ${linkedOrder} AND ${normalized("concat_ws(' ',l.name,l.model,l.serial)")} LIKE ${match}))`);
  }
  return { sql: clauses.join(" AND "), values };
}

export async function history(filters: Filters, exporting = false) {
  const db = database();
  const { sql, values } = buildWhere(filters);
  const from = `FROM public.m8_ordens_servico o ${filters.view === "materials" ? `JOIN public.m8_os_produtos p ON ${productLink}` : ""}`;
  const count = await db.query(
    `SELECT count(*)::int AS total ${from} WHERE ${sql}`,
    values,
  );
  const total: number = count.rows[0].total;
  if (exporting && total > 20000) throw new Error("EXPORT_LIMIT");
  const size = exporting ? 20000 : filters.size;
  const page = exporting
    ? 1
    : Math.min(filters.page, Math.max(1, Math.ceil(total / size)));
  const rows = await db.query(
    `SELECT o.company_id, o.id_m8::text AS id, COALESCE(o.numero_sequencia,o.id_m8)::text AS number,
    ${dateColumn} AS date, o.cliente_nome AS client, o.cliente_cpf_cnpj AS document,
    customer.payload->>'municipioNome' AS customer_city, customer.payload->>'ufSigla' AS customer_state,
    COALESCE(NULLIF(o.equipamento,''),registered.names) AS equipment, COALESCE(NULLIF(o.modelo_equipamento,''),eq.models,registered.models) AS model,
    COALESCE(NULLIF(o.numero_serie,''),NULLIF(o.serie,''),eq.serials,registered.serials) AS serial, registered.methods AS equipment_origin,
    o.status, o.tipo_nome AS type_name, o.situacao_nome AS situation, s.last_detail_at AS detail_at,
    ${filters.view === "materials" ? `p.id_m8::text AS item_id, p.produto_nome AS material, p.referencia_fabricante AS reference, p.produto_id::text AS product_id, p.quantidade AS quantity, p.unidade_nome AS unit, p.valor_total AS amount, COALESCE(p.esta_excluido,false) AS is_excluded, p.aprovado AS approval, CASE WHEN p.esta_excluido IS TRUE THEN 'Excluído da OS' WHEN NOT (${approvedMaterialSql("p")}) THEN 'Reprovado' ELSE 'Ativo'  END AS item_status` : `o.total_geral AS amount, (SELECT count(*)::int FROM public.m8_os_produtos p WHERE ${productLink}) AS materials, (SELECT count(*)::int FROM public.m8_os_produtos p WHERE ${productLink} AND p.esta_excluido IS TRUE) AS excluded_materials, (SELECT count(*)::int FROM public.m8_os_produtos p WHERE ${productLink} AND p.esta_excluido IS NOT TRUE AND NOT (${approvedMaterialSql("p")})) AS rejected_materials`}
    ${from}
    LEFT JOIN public.m8_customer_directory customer ON customer.company_id=o.company_id AND customer.person_id=o.cliente_id
    LEFT JOIN public.integracao_m8_os_sync s ON s.company_id=o.company_id AND s.ordem_servico_id=o.id_m8
    LEFT JOIN LATERAL (SELECT string_agg(DISTINCT NULLIF(e.numero_serie,''),', ') AS serials, string_agg(DISTINCT NULLIF(e.equipamento_modelo,''),', ') AS models FROM public.m8_equipamentos e WHERE ${equipmentLink}) eq ON true
    LEFT JOIN LATERAL(SELECT string_agg(DISTINCT l.name,', ') AS names,string_agg(DISTINCT l.model,', ') AS models,string_agg(DISTINCT l.serial,', ') AS serials,string_agg(DISTINCT l.method,', ') AS methods FROM public.m8_equipment_linked l WHERE ${linkedOrder}) registered ON true
    WHERE ${sql} ORDER BY ${dateColumn} DESC NULLS LAST, o.company_id, o.id_m8 DESC ${filters.view === "materials" ? ", p.id_m8" : ""}
    LIMIT $${values.length + 1} OFFSET $${values.length + 2}`,
    [...values, size, (page - 1) * size],
  );
  const current =
    filters.view === "materials" ? await currentProducts(rows.rows) : new Map();
  return {
    rows: rows.rows.map((row) => ({
      ...row,
      current: current.get(`${row.company_id}:${row.product_id}`),
    })),
    total,
    page,
    size,
    view: filters.view,
  };
}

export async function overview() {
  const response = await database().query(`SELECT
    (SELECT count(*)::int FROM public.m8_ordens_servico WHERE company_id IN (1,2,27404,29164,29165)) AS orders,
    (SELECT count(*)::int FROM public.m8_os_produtos WHERE company_id IN (1,2,27404,29164,29165) AND esta_excluido IS NOT TRUE) AS materials,
    (SELECT count(DISTINCT cliente_id)::int FROM public.m8_ordens_servico WHERE company_id IN (1,2,27404,29164,29165)) AS clients,
    (SELECT count(*)::int FROM public.m8_ordens_servico WHERE company_id IN (1,2,27404,29164,29165) AND status IS DISTINCT FROM 'Excluida') AS importable,
    count(*) FILTER (WHERE last_detail_at IS NOT NULL AND o.status IS DISTINCT FROM 'Excluida')::int AS imported,
    max(last_detail_at) AS updated,
    (SELECT array_agg(DISTINCT status ORDER BY status) FILTER (WHERE status IS NOT NULL) FROM public.m8_ordens_servico WHERE company_id IN (1,2,27404,29164,29165)) AS statuses
    FROM public.integracao_m8_os_sync s
    JOIN public.m8_ordens_servico o ON o.company_id=s.company_id AND o.id_m8=s.ordem_servico_id
    WHERE s.company_id IN (1,2,27404,29164,29165)`);
  return response.rows[0];
}

export async function orderDetail(company: string, id: string) {
  if (!["1", "2", "27404", "29164", "29165"].includes(company) || !/^[1-9]\d{0,17}$/.test(id))
    return null;
  const result = await database().query(
    `SELECT to_jsonb(o)-'payload' AS "order",o.payload->>'dataAtualizacao' AS source_updated_at,
    (SELECT COALESCE(jsonb_agg(to_jsonb(p)-'payload' ORDER BY p.id_m8),'[]'::jsonb) FROM public.m8_os_produtos p WHERE ${productLink}) AS materials,
    (SELECT COALESCE(jsonb_agg((to_jsonb(s)-'payload') || jsonb_build_object('observacao',s.payload->>'observacao','observacao_interna',s.payload->>'observacaoInterna') ORDER BY s.id_m8),'[]'::jsonb) FROM public.m8_os_servicos s WHERE s.company_id=o.company_id AND s.ordem_servico_id=o.id_m8) AS services,
    (SELECT COALESCE(jsonb_agg(to_jsonb(e)-'payload' ORDER BY e.id_m8),'[]'::jsonb) FROM public.m8_equipamentos e WHERE ${equipmentLink}) AS equipment,
    (SELECT COALESCE(jsonb_agg(jsonb_build_object('equipment_id',l.equipment_id::text,'name',c.name,'model',c.model,'serial',c.serial,'serial_source',c.serial_source,'method',l.method,'evidence',l.evidence,'collected_at',c.collected_at) ORDER BY l.equipment_id),'[]'::jsonb) FROM public.m8_order_equipment_links l JOIN public.m8_equipment_catalog c ON c.equipment_id=l.equipment_id WHERE ${linkedOrder} AND NOT l.stale AND c.present) AS equipment_links,
    (SELECT last_detail_at FROM public.integracao_m8_os_sync WHERE company_id=o.company_id AND ordem_servico_id=o.id_m8) AS detail_at
    FROM public.m8_ordens_servico o WHERE o.company_id=$1 AND o.id_m8=$2`,
    [company, id],
  );
  const detail = result.rows[0];
  if (!detail) return null;
  detail.order.data_atualizacao = m8UpdateInstant(detail.source_updated_at) || detail.order.data_atualizacao;
  delete detail.source_updated_at;
  const current = await currentProducts(
    detail.materials.map((p: { produto_id: string }) => ({
      company_id: Number(company),
      product_id: p.produto_id,
    })),
  );
  const costs = (
    await database().query(
      `SELECT product_id::text,
      ${productAverageCostSql} AS average_cost,
      min(collected_at) AS collected_at
     FROM m8_product_stock WHERE company_id=$1 AND product_id=ANY($2::bigint[]) GROUP BY product_id`,
      [
        company,
        detail.materials
          .map((p: { produto_id: string }) => p.produto_id)
          .filter(Boolean),
      ],
    )
  ).rows;
  const costByProduct = new Map(costs.map((c) => [c.product_id, c]));
  detail.materials = detail.materials.map((p: { produto_id: string }) => ({
    ...p,
    current: current.get(`${company}:${p.produto_id}`),
    current_average_cost:
      costByProduct.get(String(p.produto_id))?.average_cost ?? null,
    current_cost_at:
      costByProduct.get(String(p.produto_id))?.collected_at ?? null,
  }));
  const serviceUnits = (
    await database().query(
      `SELECT DISTINCT ON(service_id) service_id::text,unit FROM m8_service_catalog
      WHERE company_id IN ($1,1) AND service_id=ANY($2::bigint[])
      ORDER BY service_id,(company_id=$1) DESC`,
      [
        company,
        detail.services
          .map((s: { servico_id: string }) => s.servico_id)
          .filter(Boolean),
      ],
    )
  ).rows;
  const units = new Map(serviceUnits.map((s) => [s.service_id, s.unit]));
  detail.services = detail.services.map((s: { servico_id: string }) => ({
    ...s,
    service_unit: units.get(String(s.servico_id)) ?? null,
  }));
  return detail;
}
