export type EmailStatus =
  | "sent"
  | "delivered"
  | "rejected"
  | "bounced"
  | "failed"
  | "queued"
  | "unknown";

export type EmailRecord = {
  id: string;
  customerId: string;
  customerEmail: string;
  customerName: string;
  subject: string;
  sendDate: string;
  status: EmailStatus;
  opened: boolean;
  openedAt: string | null;
};

export type CustomerSummary = {
  customerId: string;
  customerEmail: string;
  customerName: string;
  emailCount: number;
  lastSendDate: string;
};

export type DataSource = "databricks" | "sample";
