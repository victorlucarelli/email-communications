import { getMockEmailsForCustomer, searchMockCustomers } from "./mock-data";
import type {
  CustomerSummary,
  DataSource,
  EmailRecord,
  EmailStatus,
} from "./types";

/**
 * Assumed Unity Catalog table (override with DATABRICKS_TABLE):
 *   catalog.schema.email_communications
 *
 * Preferred columns (aliases accepted in mapping):
 *   customer_id / cid, customer_email, customer_name, subject,
 *   send_date (or date / sent_at), status, opened, opened_at
 */
const TABLE_NAME_RE =
  /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/;
const IDENT_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CUSTOMER_ID_CANDIDATES = [
  "customer_id",
  "cid",
  "customerid",
  "user_id",
  "userid",
  "customer_uuid",
];

type DatabricksConfig = {
  host: string;
  token: string;
  table: string;
  warehouseId: string;
};

export type EmailHistoryResult = {
  source: DataSource;
  customers?: CustomerSummary[];
  emails?: EmailRecord[];
  message?: string;
};

function readConfig(): DatabricksConfig | null {
  const host = process.env.DATABRICKS_HOST?.trim();
  const token = process.env.DATABRICKS_TOKEN?.trim();
  const httpPath = process.env.DATABRICKS_HTTP_PATH?.trim();
  const table =
    process.env.DATABRICKS_TABLE?.trim() ||
    "catalog.schema.email_communications";

  if (!host || !token || !httpPath) return null;

  const warehouseMatch = httpPath.match(/warehouses\/([^/?]+)/i);
  if (!warehouseMatch) return null;
  if (!TABLE_NAME_RE.test(table)) return null;

  return {
    host: host.replace(/\/+$/, "").replace(/^https?:\/\//, ""),
    token,
    table,
    warehouseId: warehouseMatch[1],
  };
}

export function hasDatabricksConfig(): boolean {
  return readConfig() !== null;
}

type StatementResponse = {
  status?: { state?: string; error?: { message?: string } };
  manifest?: {
    schema?: { columns?: Array<{ name?: string }> };
  };
  result?: { data_array?: Array<Array<string | null>> };
};

async function runStatement(
  config: DatabricksConfig,
  statement: string,
  parameters: Array<{ name: string; value: string; type: string }>,
): Promise<{ columns: string[]; rows: Array<Array<string | null>> }> {
  const url = `https://${config.host}/api/2.0/sql/statements`;
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      warehouse_id: config.warehouseId,
      statement,
      wait_timeout: "30s",
      disposition: "INLINE",
      format: "JSON_ARRAY",
      parameters,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Databricks HTTP ${response.status}: ${text.slice(0, 200)}`,
    );
  }

  const payload = (await response.json()) as StatementResponse;
  const state = payload.status?.state;
  if (state === "FAILED" || state === "CANCELED" || state === "CLOSED") {
    throw new Error(
      payload.status?.error?.message || `Databricks statement ${state}`,
    );
  }
  if (state && state !== "SUCCEEDED") {
    throw new Error(`Databricks statement not ready: ${state}`);
  }

  const columns =
    payload.manifest?.schema?.columns?.map((c) =>
      (c.name || "").toLowerCase(),
    ) ?? [];
  const rows = payload.result?.data_array ?? [];
  return { columns, rows };
}

function rowToObject(
  columns: string[],
  row: Array<string | null>,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  columns.forEach((colName, i) => {
    out[colName] = row[i] ?? null;
  });
  return out;
}

function pick(
  row: Record<string, string | null>,
  names: string[],
): string | null {
  for (const name of names) {
    const value = row[name];
    if (value != null && value !== "") return value;
  }
  return null;
}

function normalizeStatus(raw: string | null): EmailStatus {
  const value = (raw || "unknown").toLowerCase();
  if (
    value === "sent" ||
    value === "delivered" ||
    value === "rejected" ||
    value === "bounced" ||
    value === "failed" ||
    value === "queued"
  ) {
    return value;
  }
  return "unknown";
}

function normalizeOpened(raw: string | null): boolean {
  if (!raw) return false;
  const v = raw.toLowerCase();
  return v === "true" || v === "1" || v === "yes" || v === "y";
}

function mapEmailRow(
  row: Record<string, string | null>,
  index: number,
): EmailRecord {
  const customerId =
    pick(row, CUSTOMER_ID_CANDIDATES) || `unknown_${index}`;
  const customerEmail =
    pick(row, [
      "customer_email",
      "email",
      "to_email",
      "recipient_email",
      "recipient",
    ]) || "";
  const sendDate =
    pick(row, [
      "send_date",
      "sent_at",
      "sent_date",
      "date",
      "created_at",
      "event_time",
    ]) || new Date(0).toISOString();

  return {
    id:
      pick(row, ["id", "message_id", "email_id", "communication_id"]) ||
      `${customerId}_${sendDate}_${index}`,
    customerId,
    customerEmail,
    customerName:
      pick(row, ["customer_name", "name", "recipient_name"]) || customerEmail,
    subject: pick(row, ["subject", "title", "template_name"]) || "(no subject)",
    sendDate,
    status: normalizeStatus(pick(row, ["status", "delivery_status", "state"])),
    opened: normalizeOpened(pick(row, ["opened", "is_opened", "was_opened"])),
    openedAt: pick(row, ["opened_at", "open_at", "first_opened_at"]),
  };
}

function firstExistingColumn(
  columns: string[],
  candidates: string[],
): string | null {
  for (const candidate of candidates) {
    if (columns.includes(candidate)) return candidate;
  }
  return null;
}

function existingColumns(columns: string[], candidates: string[]): string[] {
  return candidates.filter((c) => columns.includes(c));
}

function summarizeCustomersFromEmails(
  emails: EmailRecord[],
): CustomerSummary[] {
  const byId = new Map<string, CustomerSummary>();
  for (const email of emails) {
    const existing = byId.get(email.customerId);
    if (!existing) {
      byId.set(email.customerId, {
        customerId: email.customerId,
        customerEmail: email.customerEmail,
        customerName: email.customerName,
        emailCount: 1,
        lastSendDate: email.sendDate,
      });
      continue;
    }
    existing.emailCount += 1;
    if (email.sendDate > existing.lastSendDate) {
      existing.lastSendDate = email.sendDate;
    }
  }
  return [...byId.values()].sort((a, b) =>
    b.lastSendDate.localeCompare(a.lastSendDate),
  );
}

function sampleMissingSecretsMessage(query: string): string {
  const base =
    "Showing sample data — Databricks secrets are bound but not filled yet (DATABRICKS_HOST, DATABRICKS_TOKEN, DATABRICKS_HTTP_PATH, DATABRICKS_TABLE). Add them under Apps → App Secrets.";
  if (query.trim() && UUID_RE.test(query.trim())) {
    return `${base} This CID/UUID is not in the sample set, so search returns empty until live data is connected.`;
  }
  return base;
}

async function probeColumns(config: DatabricksConfig): Promise<string[]> {
  const probe = await runStatement(
    config,
    `SELECT * FROM ${config.table} LIMIT 1`,
    [],
  );
  return probe.columns;
}

export async function searchCustomers(
  query: string,
): Promise<EmailHistoryResult> {
  const config = readConfig();
  if (!config) {
    const customers = searchMockCustomers(query);
    return {
      source: "sample",
      customers,
      message: sampleMissingSecretsMessage(query),
    };
  }

  const q = query.trim();

  try {
    const columns = await probeColumns(config);
    const idCols = existingColumns(columns, CUSTOMER_ID_CANDIDATES);
    const emailCols = existingColumns(columns, [
      "customer_email",
      "email",
      "to_email",
      "recipient_email",
      "recipient",
    ]);
    const nameCols = existingColumns(columns, [
      "customer_name",
      "name",
      "recipient_name",
    ]);

    const searchCols = [...idCols, ...emailCols, ...nameCols].filter((c) =>
      IDENT_RE.test(c),
    );

    let statement: string;
    let parameters: Array<{ name: string; value: string; type: string }>;

    if (!q) {
      statement = `
        SELECT *
        FROM ${config.table}
        LIMIT 500
      `;
      parameters = [];
    } else if (searchCols.length === 0) {
      // Fallback: pull a window and filter in process.
      statement = `
        SELECT *
        FROM ${config.table}
        LIMIT 2000
      `;
      parameters = [];
    } else if (UUID_RE.test(q) || idCols.length > 0) {
      // Exact match on id-like columns (CID/UUID), plus LIKE on email/name.
      // If the probe row didn't expose id columns, still try documented defaults.
      const exactIdCols =
        idCols.length > 0
          ? idCols
          : ["customer_id", "cid"].filter((c) => IDENT_RE.test(c));
      const exactParts = exactIdCols.map(
        (col) => `lower(CAST(${col} AS STRING)) = lower(:q)`,
      );
      const likeParts = [...emailCols, ...nameCols].map(
        (col) => `lower(CAST(${col} AS STRING)) LIKE lower(:like)`,
      );
      const whereParts = [...exactParts, ...likeParts];
      if (whereParts.length === 0) {
        throw new Error("No searchable customer columns found on table");
      }
      statement = `
        SELECT *
        FROM ${config.table}
        WHERE ${whereParts.join(" OR ")}
        LIMIT 500
      `;
      parameters = [{ name: "q", value: q, type: "STRING" }];
      if (likeParts.length > 0) {
        parameters.push({
          name: "like",
          value: `%${q.replace(/[%_]/g, "")}%`,
          type: "STRING",
        });
      }
    } else {
      const likeParts = searchCols.map(
        (col) => `lower(CAST(${col} AS STRING)) LIKE lower(:like)`,
      );
      statement = `
        SELECT *
        FROM ${config.table}
        WHERE ${likeParts.join(" OR ")}
        LIMIT 500
      `;
      parameters = [
        {
          name: "like",
          value: `%${q.replace(/[%_]/g, "")}%`,
          type: "STRING",
        },
      ];
    }

    const { columns: resultCols, rows } = await runStatement(
      config,
      statement,
      parameters,
    );
    let emails = rows.map((row, index) =>
      mapEmailRow(rowToObject(resultCols, row), index),
    );

    // In-process filter when we had to use the window fallback.
    if (q && searchCols.length === 0) {
      const needle = q.toLowerCase();
      emails = emails.filter(
        (e) =>
          e.customerId.toLowerCase().includes(needle) ||
          e.customerEmail.toLowerCase().includes(needle) ||
          e.customerName.toLowerCase().includes(needle),
      );
    }

    const customers = summarizeCustomersFromEmails(emails).slice(0, 50);
    return {
      source: "databricks",
      customers,
      message:
        customers.length === 0 && q
          ? `No customers matched “${q}” in ${config.table}.`
          : undefined,
    };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Databricks query failed";
    return {
      source: "sample",
      customers: searchMockCustomers(query),
      message: `Databricks unavailable (${message}). Showing sample data.`,
    };
  }
}

export async function listEmailsForCustomer(
  customerId: string,
): Promise<EmailHistoryResult> {
  const config = readConfig();
  if (!config) {
    const emails = getMockEmailsForCustomer(customerId);
    return {
      source: "sample",
      emails,
      message:
        emails.length === 0
          ? sampleMissingSecretsMessage(customerId)
          : "Showing sample data. Bind Databricks secrets to load live email history.",
    };
  }

  try {
    const columns = await probeColumns(config);
    const idCols = existingColumns(columns, CUSTOMER_ID_CANDIDATES);
    const customerCols =
      idCols.length > 0
        ? idCols
        : [
            firstExistingColumn(columns, CUSTOMER_ID_CANDIDATES) ||
              "customer_id",
          ];

    for (const col of customerCols) {
      if (!IDENT_RE.test(col)) throw new Error("Invalid customer column");
    }

    const where = customerCols
      .map((col) => `CAST(${col} AS STRING) = :customer_id`)
      .join(" OR ");

    const statement = `
      SELECT *
      FROM ${config.table}
      WHERE ${where}
      LIMIT 500
    `;

    const { columns: resultCols, rows } = await runStatement(config, statement, [
      { name: "customer_id", value: customerId, type: "STRING" },
    ]);
    const emails = rows
      .map((row, index) => mapEmailRow(rowToObject(resultCols, row), index))
      .sort((a, b) => b.sendDate.localeCompare(a.sendDate));
    return { source: "databricks", emails };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Databricks query failed";
    return {
      source: "sample",
      emails: getMockEmailsForCustomer(customerId),
      message: `Databricks unavailable (${message}). Showing sample data.`,
    };
  }
}
