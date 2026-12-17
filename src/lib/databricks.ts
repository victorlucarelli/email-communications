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
 *   customer_id, customer_email, customer_name, subject,
 *   send_date (or date / sent_at), status, opened, opened_at
 */
const TABLE_NAME_RE =
  /^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/;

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
    pick(row, ["customer_id", "customerid", "user_id", "userid"]) ||
    `unknown_${index}`;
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

export async function searchCustomers(
  query: string,
): Promise<EmailHistoryResult> {
  const config = readConfig();
  if (!config) {
    return {
      source: "sample",
      customers: searchMockCustomers(query),
      message:
        "Showing sample data. Bind DATABRICKS_HOST, DATABRICKS_TOKEN, and DATABRICKS_HTTP_PATH to query Unity Catalog.",
    };
  }

  const q = query.trim().toLowerCase();

  // Pull a bounded recent window, then filter/group in-process so we don't
  // depend on exact column names existing for COALESCE/LIKE in SQL.
  const statement = `
    SELECT *
    FROM ${config.table}
    ORDER BY 1 DESC
    LIMIT 2000
  `;

  try {
    const { columns, rows } = await runStatement(config, statement, []);
    const emails = rows.map((row, index) =>
      mapEmailRow(rowToObject(columns, row), index),
    );
    let customers = summarizeCustomersFromEmails(emails);
    if (q) {
      customers = customers.filter(
        (c) =>
          c.customerId.toLowerCase().includes(q) ||
          c.customerEmail.toLowerCase().includes(q) ||
          c.customerName.toLowerCase().includes(q),
      );
    }
    return { source: "databricks", customers: customers.slice(0, 50) };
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
    return {
      source: "sample",
      emails: getMockEmailsForCustomer(customerId),
      message:
        "Showing sample data. Bind Databricks secrets to load live email history.",
    };
  }

  try {
    // Discover a customer_id-like column, then filter with a parameter.
    const probe = await runStatement(
      config,
      `SELECT * FROM ${config.table} LIMIT 1`,
      [],
    );
    const customerCol =
      firstExistingColumn(probe.columns, [
        "customer_id",
        "customerid",
        "user_id",
        "userid",
      ]) || "customer_id";

    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(customerCol)) {
      throw new Error("Invalid customer column");
    }

    const statement = `
      SELECT *
      FROM ${config.table}
      WHERE CAST(${customerCol} AS STRING) = :customer_id
      LIMIT 500
    `;

    const { columns, rows } = await runStatement(config, statement, [
      { name: "customer_id", value: customerId, type: "STRING" },
    ]);
    const emails = rows
      .map((row, index) => mapEmailRow(rowToObject(columns, row), index))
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
