---
sidebar_position: 3.69
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# Operator dashboard

Open a CamusDB node's HTTP port in a browser to check its health and see what
is executing. In **Activity**, you can cancel a slow read or roll back an idle
transaction that blocks other work.

<Screenshot
  name="dashboard"
  width="3232"
  height="2226"
  alt="The Overview of the operator dashboard, with the health of the node, its open transactions, and its newest slow queries"
/>

## View activity {#view-activity}

Open **Activity** and select **Transactions** or **Statements**. Pick a row
to open its details. A running statement links to its open transaction when
one is available. Idle transactions that hold writes or a schema lock are
marked in the list.

<Tabs>
<TabItem value="transactions" label="Transactions">

<Screenshot
  name="dashboard-transactions"
  width="3232"
  height="1746"
  alt="Four open transactions. One is marked as idle with writes, and one as the holder of a DDL lock"
/>

</TabItem>
<TabItem value="statements" label="Statements">

<Screenshot
  name="dashboard-statements"
  width="3232"
  height="2146"
  alt="Two running statements. The details of one show the buttons Cancel query and Kill its transaction"
/>

</TabItem>
</Tabs>

**This node** refreshes at five-second intervals. Select **Cluster** to query
all nodes. The cluster list also updates after an action. To update it on
demand, click **Refresh**. If a peer doesn't answer, its error appears in the list.
Superusers see all activity. Other authenticated users see their own rows.

### Cancel a query or kill a transaction {#cancel-a-query-or-kill-a-transaction}

1. Select the statement or transaction in **Activity**.
2. In the detail drawer, choose **Cancel query** to stop a cancellable read
   or **Kill transaction** to roll back an open transaction.
3. Check the details and confirm the action.

<Screenshot
  name="dashboard-kill"
  width="3232"
  height="2146"
  alt="The confirmation before a kill. It shows the owner of the transaction, how long it was idle, and the number of keys that are rolled back"
/>

Cancelling stops the statement and leaves an explicit transaction open.
Killing a transaction rolls back its writes and releases its locks. If the
rollback is pending, you may see `CADB0568`. For more information, see
[Query activity](/docs/query-activity#kill-a-transaction).

## Dashboard views {#what-it-shows}

| View | What it shows | Refresh |
| --- | --- | --- |
| Overview | Node health and load, with summaries of activity and slow queries | Activity: 5 seconds. Slow queries: 15 seconds. |
| Activity | Open transactions and running statements | 5 seconds for this node. On demand for the cluster. |
| Slow queries | Recent entries in the [slow query log](/docs/slow-query-log) | 15 seconds |
| Metrics | Request rates and engine metrics | 5 seconds |
| Cluster | The cluster membership roster | 10 seconds |
| Databases | Databases and branch parents, plus relations for the selected database | Databases: 30 seconds. Relations: on selection. |
| Backups | The backups visible to this node | 60 seconds |
| Settings | Node settings and the cluster settings overlay | When opened |

The top bar and the open view poll while the browser tab is visible. The list
views support search and column sorting. Metrics and slow-query entries are
node-local. Use the Prometheus or OpenTelemetry export for history and alerts.

<Tabs>
<TabItem value="slow-queries" label="Slow queries">

The selected query read 200,000 rows to return 40. The **Full scan** mark
means that it read a full table. An index on `order_id` will help this query.

<Screenshot
  name="dashboard-slow-queries"
  width="3232"
  height="2146"
  alt="The slow query log, with the details of a query that did a full scan"
/>

</TabItem>
<TabItem value="databases" label="Databases">

Select a database to list its tables and views. `shop_staging` is a
[branch](/docs/database-branching) of `shop`.

<Screenshot
  name="dashboard-databases"
  width="3232"
  height="2146"
  alt="Four databases, with the tables and the view of the selected one"
/>

</TabItem>
<TabItem value="metrics" label="Metrics">

A counter shows its total first, and a rate per second after the next refresh.
A histogram shows the average since the node started.

<Screenshot
  name="dashboard-metrics"
  width="3232"
  height="2146"
  alt="Engine metrics, with a rate per second for counters and an average for histograms"
/>

</TabItem>
</Tabs>

## Enable or disable it {#enable-or-disable-it}

The dashboard is enabled by default.

```yaml
dashboard_enabled: true
dashboard_refresh_seconds: 2
```

Set `dashboard_enabled: false` and restart the node to make the dashboard
pages and endpoints return 404. The live setting
`dashboard_refresh_seconds` controls the top bar's refresh interval. The
server clamps it to 1–300 seconds.

## Authentication and permissions {#authentication}

With [authentication](/docs/sql-authentication) enabled, the dashboard
redirects you to `/SignIn` and stores the short-lived session token in a
Secure, HttpOnly, SameSite=Strict cookie. Use HTTPS for remote sign-in.
The cookie applies to the dashboard pages and `/v1/dashboard/*`. Signing out
revokes the token. The SQL and row APIs use bearer tokens.

With authentication off, connect from the node itself using `localhost` or a
loopback address. Remote callers and requests with a different host name
receive HTTP 403.

The **Databases** view applies your database grants. A superuser can also
open **Metrics** and **Settings**. The same privilege is required for
**Slow queries** and **Cluster**.

### Browser security headers {#browser-security-headers}

Dashboard pages send `X-Frame-Options: DENY` and
`X-Content-Type-Options: nosniff`. The content security policy requires a
per-request nonce for inline scripts.

### Action endpoints {#action-endpoints}

| Endpoint | JSON body |
| --- | --- |
| `POST /v1/dashboard/queries/cancel` | `{"queryId": "…"}` |
| `POST /v1/dashboard/transactions/kill` | `{"transactionId": "…"}` |

Both endpoints require `application/json`. The `Origin` header must match the
request host and port. If the request omits `Origin`, it must send
`Sec-Fetch-Site: same-origin`. The node logs the action and outcome at
Information level. The entry identifies the target and the caller. For scripts, use the
[SQL commands and bound IDs](/docs/query-activity#bind-an-id).
