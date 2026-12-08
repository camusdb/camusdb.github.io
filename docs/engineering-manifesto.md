---
title: Engineering Manifesto
description: The commitments that guide CamusDB engineering, from transaction safety and recovery to testing and performance.
---

**Correctness by default. Performance by design**

CamusDB is designed for applications where concurrent requests must agree on
who gets the last item in stock or whether a payment went through. These are
the commitments we use to make engineering decisions about that behavior.

| Principle | Commitment |
| --- | --- |
| Safe by default | Make strong transactional guarantees part of the default configuration. [Serializable isolation](/docs/serializable-transactions) means committed transactions have the same effect as if they ran one at a time. |
| No silent anomalies | If concurrent work can't commit in a valid serial order, abort a conflicting transaction. A [retry](/docs/serializable-retries) lets the application read the current data and make its decision again. |
| Explicit trade-offs | Make weaker guarantees a deliberate choice and document what changes. For example, [Read Committed](/docs/serializable-transactions#isolation-levels) allows successive statements in a transaction to see different committed data. |
| Composable correctness | Preserve transaction guarantees across supported operations that touch multiple tables, indexes, or shards. In a [distributed transaction](/docs/distributed-transactions), the writes commit together even when the data lives on different nodes. |
| Recoverability | Use [branches](/docs/database-branching) to test changes in isolation. If a mistake reaches production, [backups](/docs/backup-and-restore) can restore data and [time-travel reads](/docs/time-travel-reads) can retrieve earlier values within the available history. |
| Verifiable behavior | Back correctness claims with tests. Use [SQL fuzzing](/docs/plan-quality-testing#randomized-sql-testing) to explore combinations of queries and data, cluster tests to check behavior across nodes, and [fault injection](/docs/caraxes) to check what happens during failures. |
| Performance without compromise | Improve the implementation while preserving its guarantees. A faster query plan must return the same results. A faster commit path must preserve the same transaction guarantees. |
