# Relay — customer email history

Private web app for looking up chronological email communications sent to customers from the Databricks `email-communications` dataset.

## Features

- Search/select a customer by name, email, or id
- Browse send history with **send date**, **status**, **opened**, and **opened_at**
- Server-side Databricks SQL Statement Execution (token never reaches the browser)
- Sample/mock data fallback when Databricks secrets are unset

## Secrets (published app)

Bind these via Cursor App Secrets (never commit values):

| Name | Purpose |
| --- | --- |
| `DATABRICKS_HOST` | Workspace host, e.g. `dbc-xxxx.cloud.databricks.com` |
| `DATABRICKS_TOKEN` | Personal access token or service principal token |
| `DATABRICKS_HTTP_PATH` | SQL warehouse HTTP path, e.g. `/sql/1.0/warehouses/<id>` |
| `DATABRICKS_TABLE` | Full Unity Catalog table name (default placeholder: `catalog.schema.email_communications`) |

## Local development

```bash
npm install
npm run dev
```

Without secrets, the UI serves sample customers and email history.

## Assumed table shape

Preferred columns on `DATABRICKS_TABLE`:

- `customer_id`, `customer_email`, `customer_name`, `subject`
- `send_date` (aliases: `date`, `sent_at`)
- `status`, `opened`, `opened_at`
