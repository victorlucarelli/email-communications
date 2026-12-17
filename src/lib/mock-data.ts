import type { CustomerSummary, EmailRecord } from "./types";

const mockEmails: EmailRecord[] = [
  {
    id: "msg_1001",
    customerId: "cust_4821",
    customerEmail: "ana.silva@example.com",
    customerName: "Ana Silva",
    subject: "Your February statement is ready",
    sendDate: "2026-02-12T14:22:00.000Z",
    status: "delivered",
    opened: true,
    openedAt: "2026-02-12T18:04:12.000Z",
  },
  {
    id: "msg_1002",
    customerId: "cust_4821",
    customerEmail: "ana.silva@example.com",
    customerName: "Ana Silva",
    subject: "Payment confirmation #88421",
    sendDate: "2026-02-01T09:11:00.000Z",
    status: "sent",
    opened: true,
    openedAt: "2026-02-01T10:02:44.000Z",
  },
  {
    id: "msg_1003",
    customerId: "cust_4821",
    customerEmail: "ana.silva@example.com",
    customerName: "Ana Silva",
    subject: "Security alert: new device signed in",
    sendDate: "2026-01-18T21:40:00.000Z",
    status: "delivered",
    opened: false,
    openedAt: null,
  },
  {
    id: "msg_1004",
    customerId: "cust_4821",
    customerEmail: "ana.silva@example.com",
    customerName: "Ana Silva",
    subject: "Welcome to Relay notifications",
    sendDate: "2025-12-03T16:05:00.000Z",
    status: "rejected",
    opened: false,
    openedAt: null,
  },
  {
    id: "msg_2001",
    customerId: "cust_9130",
    customerEmail: "bruno.costa@example.com",
    customerName: "Bruno Costa",
    subject: "Limit increase approved",
    sendDate: "2026-02-14T11:30:00.000Z",
    status: "delivered",
    opened: true,
    openedAt: "2026-02-14T12:01:09.000Z",
  },
  {
    id: "msg_2002",
    customerId: "cust_9130",
    customerEmail: "bruno.costa@example.com",
    customerName: "Bruno Costa",
    subject: "Receipt for Pix transfer",
    sendDate: "2026-02-08T08:45:00.000Z",
    status: "bounced",
    opened: false,
    openedAt: null,
  },
  {
    id: "msg_2003",
    customerId: "cust_9130",
    customerEmail: "bruno.costa@example.com",
    customerName: "Bruno Costa",
    subject: "Monthly insights digest",
    sendDate: "2026-01-31T13:00:00.000Z",
    status: "sent",
    opened: true,
    openedAt: "2026-02-01T07:22:51.000Z",
  },
  {
    id: "msg_3001",
    customerId: "cust_7744",
    customerEmail: "camila.mendes@example.com",
    customerName: "Camila Mendes",
    subject: "Card shipped — tracking enclosed",
    sendDate: "2026-02-10T17:18:00.000Z",
    status: "delivered",
    opened: false,
    openedAt: null,
  },
  {
    id: "msg_3002",
    customerId: "cust_7744",
    customerEmail: "camila.mendes@example.com",
    customerName: "Camila Mendes",
    subject: "Complete your profile",
    sendDate: "2026-01-22T12:00:00.000Z",
    status: "failed",
    opened: false,
    openedAt: null,
  },
  {
    id: "msg_3003",
    customerId: "cust_7744",
    customerEmail: "camila.mendes@example.com",
    customerName: "Camila Mendes",
    subject: "Holiday travel tips",
    sendDate: "2025-12-20T15:40:00.000Z",
    status: "queued",
    opened: false,
    openedAt: null,
  },
];

function summarizeCustomers(emails: EmailRecord[]): CustomerSummary[] {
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

export function searchMockCustomers(query: string): CustomerSummary[] {
  const customers = summarizeCustomers(mockEmails);
  const q = query.trim().toLowerCase();
  if (!q) return customers;

  return customers.filter(
    (c) =>
      c.customerId.toLowerCase().includes(q) ||
      c.customerEmail.toLowerCase().includes(q) ||
      c.customerName.toLowerCase().includes(q),
  );
}

export function getMockEmailsForCustomer(customerId: string): EmailRecord[] {
  return mockEmails
    .filter((e) => e.customerId === customerId)
    .sort((a, b) => b.sendDate.localeCompare(a.sendDate));
}

export { mockEmails };
