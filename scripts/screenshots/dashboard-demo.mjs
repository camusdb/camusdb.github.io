// Gives the operator dashboard something to show: users, a few databases, open transactions,
// running statements, slow queries and a steady load of small requests. All of it runs through
// the HTTP API of a throwaway node, so each number in the captures is one that the node measured.

import http from 'node:http';

// The node listens on this machine only and its data is deleted at the next run.
export const admin = {user: 'admin', password: 'screenshots-only'};

export const demoEnv = {
  CAMUSDB_AUTH_ENABLED: 'true',
  CAMUSDB_AUTH_TOKEN_KEY: 'screenshots-only-token-key-0123456789abcdef',
  CAMUSDB_BOOTSTRAP_USER: admin.user,
  CAMUSDB_BOOTSTRAP_PASSWORD: admin.password,
};

// One node in cluster mode: the dashboard then shows the Raft endpoint and the partitions.
export const demoConfig = (dataDir) => `mode: cluster
node_name: camus1
data_dir: ${dataDir}
initial_partitions: 3
slow_query_log_threshold_ms: 100
`;

const users = ['checkout_api', 'billing_job', 'reporting', 'migrator'];
const userPassword = 'screenshots-only-app';
const eventRows = 200_000;
const eventChunk = 10_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function login(endpoint, user, password) {
  const response = await fetch(`${endpoint}/login`, {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({user, password}),
  });
  const body = await response.json();
  if (!body.token)
    throw new Error(`Login as ${user} failed: ${body.code} ${body.message}`);
  return body.token;
}

class Client {
  constructor(endpoint, token) {
    this.endpoint = endpoint;
    this.headers = {'Content-Type': 'application/json', Authorization: `Bearer ${token}`};
  }

  async post(route, body) {
    const response = await fetch(this.endpoint + route, {method: 'POST', headers: this.headers, body: JSON.stringify(body)});
    const result = await response.json();
    if (result.status !== 'ok')
      throw new Error(`${body.sql ?? route} failed: ${result.code} ${result.message}`);
    return result;
  }

  query(databaseName, sql, txn) { return this.post('/execute-sql-query', {databaseName, sql, ...txn}); }
  write(databaseName, sql, txn) { return this.post('/execute-sql-non-query', {databaseName, sql, ...txn}); }
  ddl(databaseName, sql, txn) { return this.post('/execute-sql-ddl', {databaseName, sql, ...txn}); }

  async begin(databaseName, options = {}) {
    const {txnIdPT, txnIdCounter} = await this.post('/start-transaction', {databaseName, ...options});
    return {txnIdPT, txnIdCounter};
  }

  // Streams a result and reads it slowly, as an export job does. The statement stays in the
  // activity list until the reader ends. Returns the function that ends it.
  readSlowly(databaseName, sql, txn) {
    const request = http.request(`${this.endpoint}/execute-sql-query-stream`, {method: 'POST', headers: this.headers});
    request.on('error', () => {});
    request.on('response', (response) => {
      response.on('error', () => {});
      response.on('data', () => {
        response.pause();
        setTimeout(() => response.resume(), 3000);
      });
    });
    request.end(JSON.stringify({databaseName, sql, ...txn}));
    return () => request.destroy();
  }
}

async function createData(root) {
  await root.ddl('', 'CREATE DATABASE IF NOT EXISTS analytics');
  await root.ddl('', 'CREATE DATABASE IF NOT EXISTS billing');

  await root.ddl('billing', 'CREATE TABLE invoices (id INT64 PRIMARY KEY NOT NULL, order_id INT64 NOT NULL, status STRING NOT NULL, amount NUMERIC NOT NULL)');
  await root.write('billing', `INSERT INTO invoices (id, order_id, status, amount)
    SELECT i, 1000 + i, 'open', 25 FROM generate_series(1, 2000) AS i`);

  await root.ddl('shop', 'CREATE TABLE order_events (id INT64 PRIMARY KEY NOT NULL, order_id INT64 NOT NULL, kind STRING NOT NULL)');
  for (let from = 1; from <= eventRows; from += eventChunk) {
    await root.write('shop', `INSERT INTO order_events (id, order_id, kind)
      SELECT i, 1000 + i % 5000, CASE WHEN i % 7 = 0 THEN 'refunded' WHEN i % 3 = 0 THEN 'shipped' ELSE 'created' END
      FROM generate_series(${from}, ${from + eventChunk - 1}) AS i`);
  }
  await root.ddl('shop', "CREATE VIEW paid_orders AS SELECT id, customer_id, total FROM orders WHERE status = 'paid'");
  await root.ddl('', 'CREATE DATABASE shop_staging BRANCH FROM shop');

  for (const user of users) {
    await root.ddl('', `CREATE USER ${user} IDENTIFIED BY '${userPassword}'`);
    for (const database of ['shop', 'shop_staging', 'billing', 'analytics'])
      await root.ddl('', `GRANT ALL PRIVILEGES ON ${database}.* TO ${user}`);
  }
}

/** Creates the data, opens the transactions and starts the load. Returns the function that stops it. */
export async function startDashboardDemo(endpoint) {
  const root = new Client(endpoint, await login(endpoint, admin.user, admin.password));
  await createData(root);

  // Only now, so that the inserts above stay out of the log.
  await root.ddl('', 'SET CLUSTER SETTING slow_query_log_enabled = true');

  const [checkout, billing, reporting, migrator] = await Promise.all(
    users.map(async (user) => new Client(endpoint, await login(endpoint, user, userPassword))));

  // The blocker: a checkout that wrote rows and then went quiet.
  const blocker = await checkout.begin('shop');
  await checkout.write('shop', "INSERT INTO orders (id, customer_id, status, total) VALUES (1011, 3, 'pending', 349.99)", blocker);
  await checkout.write('shop', 'UPDATE products SET stock = stock - 1 WHERE id = 3', blocker);
  await sleep(4000);

  // A migration that holds the DDL lock of the staging branch.
  const migration = await migrator.begin('shop_staging');
  await migrator.ddl('shop_staging', 'ALTER TABLE customers ADD COLUMN phone STRING', migration);
  await sleep(3000);

  // A report that only reads, so it blocks nobody.
  const report = await reporting.begin('billing', {transactionMode: 'ReadOnly'});
  await reporting.query('billing', 'SELECT status, COUNT(*) FROM invoices GROUP BY status', report);

  // Two statements that stay in the list while a client reads their rows.
  const invoiceRun = await billing.begin('shop');
  const stops = [
    billing.readSlowly('shop', 'SELECT order_id, id, kind FROM order_events ORDER BY order_id', invoiceRun),
    reporting.readSlowly('shop', 'SELECT id, order_id, kind FROM order_events'),
  ];

  // Full scans and large sorts, for the slow query log.
  await reporting.query('shop', 'SELECT kind, COUNT(*) AS events FROM order_events GROUP BY kind ORDER BY events DESC');
  await billing.query('shop', "SELECT order_id, COUNT(*) AS refunds FROM order_events WHERE kind = 'refunded' GROUP BY order_id ORDER BY refunds DESC LIMIT 20");
  await checkout.query('shop', 'SELECT id, kind FROM order_events WHERE order_id = 4211');
  await reporting.query('shop', 'SELECT DISTINCT order_id FROM order_events ORDER BY order_id');

  // A steady load of small requests, so that the metrics have rates.
  let running = true;
  const workers = [0, 1, 2, 3].map(async (worker) => {
    for (let i = 0; running; i++) {
      const id = 1 + (worker * 500 + i) % 2000;
      try {
        await billing.query('billing', `SELECT id, status, amount FROM invoices WHERE id = ${id}`);
        if (i % 4 === 0)
          await billing.write('billing', `UPDATE invoices SET status = 'sent' WHERE id = ${id}`);
      } catch {
        // A conflict between two workers is part of the load.
      }
      await sleep(40);
    }
  });

  return async () => {
    running = false;
    for (const stop of stops)
      stop();
    await Promise.all(workers);
  };
}
