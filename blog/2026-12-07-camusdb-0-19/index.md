---
slug: camusdb-0-19
title: "CamusDB 0.19: transactional schema changes, KILL TRANSACTION, and time zones"
date: 2026-12-07
authors: [andresgutierrez]
tags: [camusdb, release, transactions, schema-changes]
description: "CamusDB 0.19 commits and rolls back schema changes with their transaction, lists and ends open transactions, waits for row locks, and adds time zones to date functions."
---

# CamusDB 0.19: transactional schema changes, KILL TRANSACTION, and time zones

CamusDB 0.19 makes a database migration atomic. Schema statements such as
`CREATE TABLE` and `CREATE INDEX` now commit and roll back with the row writes
of their transaction, as they do in PostgreSQL. You can also list the open
transactions and end one that blocks other work. A write now waits for a
locked row, and date functions take a time zone.

This post explains each change with an example that we ran on version 0.19.1.
It also lists what to check before you upgrade from 0.18.

<!-- truncate -->

## A migration commits or rolls back as one unit

A migration usually has several steps. The example below creates a table,
indexes it, and copies rows into it. In 0.18, each schema statement committed
at once, also in an explicit transaction. If the copy failed, the table and
the index were already in the database, and you removed them by hand.

In 0.19, `COMMIT` publishes the new schema and the rows together.

```camussql
BEGIN;

CREATE TABLE shipments (
  id UUID PRIMARY KEY NOT NULL DEFAULT (gen_uuid_v7()),
  order_id INT64 NOT NULL,
  status STRING NOT NULL DEFAULT ('pending')
);

CREATE INDEX shipments_order_id ON shipments (order_id);

INSERT INTO shipments (order_id)
SELECT id FROM orders WHERE status = 'paid';

COMMIT;
```

The `INSERT` uses the new table before the commit. If a statement returns an
error, or if you send `ROLLBACK`, the database has neither the table nor the
rows.

Until `COMMIT`, other sessions don't see the new table. In this diagram,
session B reads `shipments` before and after session A commits.

```mermaid
sequenceDiagram
    participant A as Session A (migration)
    participant DB as CamusDB
    participant B as Session B
    A->>DB: BEGIN
    A->>DB: CREATE TABLE shipments
    A->>DB: INSERT INTO shipments
    B->>DB: SELECT count(*) FROM shipments
    DB-->>B: CADB0011 Table 'shipments' doesn't exist
    A->>DB: COMMIT
    B->>DB: SELECT count(*) FROM shipments
    DB-->>B: 3
```

In a cluster, `COMMIT` makes the schema change and the rows visible together
on all live nodes.

Most schema objects can change in a transaction, for example indexes and
views. An [EF Core](/docs/ef-core) migration that creates a table and seeds its
rows is atomic too. For the list of supported statements, see
[Transactional schema changes](/docs/sql-transactions#transactional-schema-changes).

### Limits of transactional schema changes

- One transaction with schema changes can be open in a database at a time. A
  second one waits. A wait longer than 30 seconds returns `CADB0504`, and you
  can retry the transaction.
- Six statements, such as `TRUNCATE` and `REFRESH MATERIALIZED VIEW`, return
  `CADB0538` in an explicit transaction. Run them outside `BEGIN ... COMMIT`.
- On a table that existed before the transaction, run `CREATE INDEX` before
  you change the schema of that table or write its rows.
- If your scripts expect each schema statement to commit at once, set
  `transactional_ddl_enabled: false`. Note that version 0.19.0 had `false` as
  the default.

## Find and end a transaction that blocks other writes

An explicit transaction locks each row that it writes until it ends. If its
client hangs between two statements, the locks remain. Other writes to those
rows return a conflict. In 0.18, you waited for the idle timeout, which is 5
minutes by default.

`SHOW TRANSACTIONS` lists the open explicit transactions of a node, and
`SHOW CLUSTER TRANSACTIONS` asks all nodes.

```camussql
SHOW CLUSTER TRANSACTIONS;
```

The result has 18 columns. This table shows five of them for a transaction
that updated one order and then went idle.

| `transaction_id` | `state` | `idle_ms` | `modified_keys` | `last_sql` |
| --- | --- | --- | --- | --- |
| `b71a901e34-t1796664356436.0` | `idle` | 5308 | 1 | `UPDATE orders SET status = 'shipped' WHERE id = 1` |

An idle row with `modified_keys` above 0 is a transaction that has row locks
and waits for its client. `KILL TRANSACTION` ends it.

```camussql
KILL TRANSACTION 'b71a901e34-t1796664356436.0';
```

The kill rolls the transaction back and releases its locks. The blocked write
succeeds on its next attempt, and the client of the killed transaction
receives `CADB0565` on its next statement. With authentication on, a regular
user sees and kills their transactions only. A superuser sees all of them.

The [operator dashboard](/docs/operator-dashboard) has a new **Activity** view
with the same data. From the browser, you can cancel a running read or kill a
transaction. For more information, see [Query activity](/docs/query-activity).

## A write waits for a locked row

By default, a write locks its row before it changes the row. In 0.18, a write
to a row that another transaction had locked returned a conflict at once, and
the application had to retry. In 0.19, the write can wait for the lock for up
to `lock_wait_deadline_ms`, which is 500 ms by default. If the other
transaction ends in that time, the write continues. Your application sees a
short delay and no error.

The age of a transaction decides if it waits. A transaction waits if it is
older than the lock holder, or if it didn't lock or write a row yet. A younger
transaction that already has a lock returns `CADB0502` at once, and you retry
it from `BEGIN`. `NOWAIT` and `SKIP LOCKED` reads don't wait. For more
information, see
[Row-lock waits](/docs/serializable-transactions#row-lock-waits).

## Date functions take a time zone

`date_trunc`, `date_part`, and `to_char` take an IANA time zone name, such as
`America/Bogota`, as an optional last argument. This means that you can group
orders by the local business day in SQL. In 0.18, these functions worked in
UTC.

```camussql
SELECT date_trunc('day', created, 'America/Bogota') AS local_day,
       count(*) AS orders
FROM orders
GROUP BY date_trunc('day', created, 'America/Bogota')
ORDER BY local_day;
```

Our test table has four orders, two on December 1 and two on December 2 in
UTC. The first order was placed at 03:30 UTC on December 1, which is 22:30 on
November 30 in Bogotá. The query counts it in the local day.

| `local_day` | `orders` |
| --- | --- |
| `2026-11-30T05:00:00.0000000Z` | 1 |
| `2026-12-01T05:00:00.0000000Z` | 2 |
| `2026-12-02T05:00:00.0000000Z` | 1 |

`local_day` is the UTC instant at which the local day starts. A numeric offset
such as `'+05:30'` returns `CADB0400`. `AT TIME ZONE` isn't supported, and an
expression index can't use a zone argument. For more information, see
[Time zones](/docs/functions-datetime#time-zones).

## Other changes in 0.19

| Area | Change |
| --- | --- |
| Column defaults | A `DEFAULT` takes an expression, such as `DEFAULT (1 + 2)`. A default of the wrong type returns an error at `CREATE TABLE`. In 0.18, the error came with the first `INSERT` that used the default. |
| HTTP API | Client errors return HTTP 400 or 404. Duplicate keys and retryable transaction conflicts return 409. In 0.18, most of these errors returned 500. This means that a load balancer doesn't count a conflict as a node failure. |
| Large drops | `DROP INDEX` and `DROP TABLE ... FORCE` return before their data is removed. A background job removes it. In 0.18, the drop of a large table could exceed the 10-second commit timeout. |
| Operator dashboard | A sidebar gives access to eight views, such as Slow queries and Backups. |
| Standalone throughput | The release notes give 9,315 transactions per second at 8 workers on a standalone node, up from 8,136. The node uses 26% more CPU per transaction. |
| Index builds | In a three-node cluster with twelve concurrent writers, the median build of an index on 20,000 rows fell from 16.1 s to 7.4 s. `CREATE INDEX` on a small idle table is slower, at 74 ms, up from 39 ms. |
| Windows | The release has a `win-x64` archive that includes the .NET runtime. |

## Upgrade from 0.18

The data format on disk is the same. A 0.18 data directory opens in 0.19, and
you don't need a dump and reimport.

1. In a cluster, upgrade all nodes before you run schema statements in an
   explicit transaction. A node on an older build stops at a schema log entry
   that it doesn't know.
2. Check scripts that put schema statements in a transaction and expect each
   one to commit at once. A `ROLLBACK` now undoes them.
3. Check clients and proxies that read the HTTP status. Client errors and
   retryable conflicts returned 500 in 0.18.
4. Check client timeouts that assume an immediate answer from a write to a
   locked row. The write now waits before it returns a conflict.

The [release notes](https://github.com/camusdb/camusdb/releases/tag/v0.19.1)
list the other behavior changes, such as the result of a sized `CAST`. To
install or update a node, see [Server installation](/docs/server-installation).
