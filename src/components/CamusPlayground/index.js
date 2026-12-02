import clsx from 'clsx';
import {useEffect, useMemo, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import Translate, {translate} from '@docusaurus/Translate';
import styles from './styles.module.css';
import {loadEngine} from './runtime';

export const defaultSeedScript = `
CREATE TABLE authors (
  id OID PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  country STRING NOT NULL,
  born INT64 NOT NULL
);

CREATE TABLE books (
  id OID PRIMARY KEY NOT NULL,
  title STRING NOT NULL,
  author STRING NOT NULL,
  year INT64 NOT NULL,
  pages INT64 NOT NULL,
  price FLOAT64 NOT NULL
);

CREATE INDEX books_year ON books (year);

INSERT INTO authors (id, name, country, born) VALUES
  (GEN_ID(), 'Ursula K. Le Guin', 'US', 1929),
  (GEN_ID(), 'Isaac Asimov', 'US', 1920),
  (GEN_ID(), 'Stanislaw Lem', 'PL', 1921),
  (GEN_ID(), 'Arthur C. Clarke', 'UK', 1917),
  (GEN_ID(), 'Octavia E. Butler', 'US', 1947),
  (GEN_ID(), 'Iain M. Banks', 'UK', 1954),
  (GEN_ID(), 'Liu Cixin', 'CN', 1963);

INSERT INTO books (id, title, author, year, pages, price) VALUES
  (GEN_ID(), 'A Wizard of Earthsea', 'Ursula K. Le Guin', 1968, 183, 9.99),
  (GEN_ID(), 'The Left Hand of Darkness', 'Ursula K. Le Guin', 1969, 304, 12.50),
  (GEN_ID(), 'The Dispossessed', 'Ursula K. Le Guin', 1974, 387, 13.25),
  (GEN_ID(), 'Foundation', 'Isaac Asimov', 1951, 255, 8.75),
  (GEN_ID(), 'I, Robot', 'Isaac Asimov', 1950, 253, 7.99),
  (GEN_ID(), 'The Gods Themselves', 'Isaac Asimov', 1972, 288, 10.40),
  (GEN_ID(), 'Solaris', 'Stanislaw Lem', 1961, 204, 11.00),
  (GEN_ID(), 'The Cyberiad', 'Stanislaw Lem', 1965, 295, 12.00),
  (GEN_ID(), 'Childhood''s End', 'Arthur C. Clarke', 1953, 214, 9.25),
  (GEN_ID(), 'Rendezvous with Rama', 'Arthur C. Clarke', 1973, 256, 10.99),
  (GEN_ID(), 'Kindred', 'Octavia E. Butler', 1979, 264, 14.00),
  (GEN_ID(), 'Parable of the Sower', 'Octavia E. Butler', 1993, 345, 15.50),
  (GEN_ID(), 'Consider Phlebas', 'Iain M. Banks', 1987, 471, 16.20),
  (GEN_ID(), 'The Player of Games', 'Iain M. Banks', 1988, 309, 13.75),
  (GEN_ID(), 'The Three-Body Problem', 'Liu Cixin', 2008, 400, 17.99);
`;

export const defaultExamples = [
  {
    label: translate({id: 'playground.sql.example.databases', message: 'Databases'}),
    sql: 'SHOW DATABASES;',
  },
  {
    label: translate({id: 'playground.sql.example.branching', message: 'Branching'}),
    sql: 'CREATE DATABASE IF NOT EXISTS books_lab BRANCH FROM playground;\n\nSHOW DATABASES;\nSHOW BRANCHES FROM playground;',
  },
  {
    label: translate({id: 'playground.sql.example.filterAndSort', message: 'Filter and sort'}),
    sql: 'SELECT title, author, year\nFROM books\nWHERE year < 1970\nORDER BY year;',
  },
  {
    label: translate({id: 'playground.sql.example.joinAndGroup', message: 'Join and group'}),
    sql: 'SELECT a.country, COUNT(*) AS books, AVG(b.price) AS avg_price\nFROM books b\nJOIN authors a ON b.author = a.name\nGROUP BY a.country\nORDER BY books DESC;',
  },
  {
    label: translate({id: 'playground.sql.example.subquery', message: 'Subquery'}),
    sql: "SELECT title, year\nFROM books\nWHERE author IN (SELECT name FROM authors WHERE country = 'UK')\nORDER BY year;",
  },
  {
    label: translate({id: 'playground.sql.example.jsonbDocuments', message: 'JSONB documents'}),
    sql: `CREATE TABLE IF NOT EXISTS book_details (
  id INT64 PRIMARY KEY,
  details JSONB NOT NULL
);

CREATE INDEX IF NOT EXISTS book_details_gin
ON book_details USING GIN (details);

-- UPSERT makes this example safe to run again.
UPSERT INTO book_details (id, details) VALUES
  (1, JSONB '{"title":"Foundation","tags":["science-fiction","classic"],"edition":{"format":"paperback"},"available":true}'),
  (2, JSONB '{"title":"Solaris","tags":["science-fiction"],"edition":{"format":"ebook"},"available":false}'),
  (3, JSONB '{"title":"A Wizard of Earthsea","tags":["fantasy"],"edition":{"format":"paperback"},"available":true}');

-- Change one field while keeping the rest of the document.
UPDATE book_details
SET details = jsonb_set(details, '{available}', 'true')
WHERE id = 2;

-- The GIN index can serve this containment filter.
SELECT details ->> 'title' AS title,
       details #>> '{edition,format}' AS format,
       jsonb_array_length(details -> 'tags') AS tag_count,
       details
FROM book_details
WHERE details @> '{"tags":["science-fiction"],"available":true}'
ORDER BY id;`,
  },
  {
    label: translate({id: 'playground.sql.example.returning', message: 'Returning'}),
    sql: `CREATE TABLE IF NOT EXISTS reading_list (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  title STRING NOT NULL,
  added_at DATETIME NOT NULL DEFAULT (now())
);

INSERT INTO reading_list (title)
VALUES ('The Dispossessed'), ('Kindred')
RETURNING id, title, added_at;`,
  },
  {
    label: translate({id: 'playground.sql.example.foreignKeys', message: 'Foreign keys'}),
    sql: `CREATE TABLE IF NOT EXISTS publishers (
  code STRING PRIMARY KEY NOT NULL,
  name STRING NOT NULL
);

CREATE TABLE IF NOT EXISTS editions (
  id OID PRIMARY KEY NOT NULL DEFAULT (gen_id()),
  publisher STRING NOT NULL,
  title STRING NOT NULL,
  CONSTRAINT editions_publisher_fk
    FOREIGN KEY (publisher) REFERENCES publishers (code)
    ON DELETE RESTRICT
);

DELETE FROM editions WHERE publisher IN ('ace', 'orb');
DELETE FROM publishers WHERE code IN ('ace', 'orb');

INSERT INTO publishers (code, name) VALUES
  ('ace', 'Ace Books'),
  ('orb', 'Orb Books');

INSERT INTO editions (publisher, title) VALUES
  ('ace', 'The Left Hand of Darkness'),
  ('orb', 'Kindred');

SELECT e.title, p.name AS publisher
FROM editions e
JOIN publishers p ON e.publisher = p.code
ORDER BY e.title;

SHOW CREATE TABLE editions;`,
  },
  {
    label: translate({id: 'playground.sql.example.useTheIndex', message: 'Use the index'}),
    sql: 'EXPLAIN SELECT title FROM books WHERE year = 1969;',
  },
  {
    label: translate({id: 'playground.sql.example.updateThenCheck', message: 'Update, then check'}),
    sql: "UPDATE books SET price = price * 0.9 WHERE year < 1960;\n\nSELECT title, price FROM books WHERE year < 1960 ORDER BY title;",
  },
  {
    label: translate({id: 'playground.sql.example.yourOwnTable', message: 'Your own table'}),
    sql: "CREATE TABLE notes (id OID PRIMARY KEY NOT NULL, body STRING NOT NULL, stars INT64);\n\nINSERT INTO notes (id, body, stars) VALUES (GEN_ID(), 'Loved Solaris', 5), (GEN_ID(), 'Read Kindred next', NULL);\n\nSELECT body, stars FROM notes;",
  },
  {
    label: translate({id: 'playground.sql.example.schema', message: 'Schema'}),
    sql: 'SHOW TABLES;\n\nSHOW COLUMNS FROM books;',
  },
  {
    label: translate({id: 'playground.sql.example.functions', message: 'Functions'}),
    sql: "SELECT upper(title) AS shout, length(title) AS chars, md5(title) AS digest\nFROM books\nORDER BY chars DESC\nLIMIT 3;",
  },
];

export const tutorialExamples = [
  {
    label: translate({id: 'playground.sql.tutorial.createDatabase.label', message: 'Create database'}),
    description: translate({
      id: 'playground.sql.tutorial.createDatabase.description',
      message:
        'Creates the `factory` database. `IF NOT EXISTS` makes the statement safe to run again. After it runs, the database selector switches to `factory`, so the next steps run there.',
    }),
    sql: 'CREATE DATABASE IF NOT EXISTS factory;',
  },
  {
    label: translate({id: 'playground.sql.tutorial.createTable.label', message: 'Create table'}),
    description: translate({
      id: 'playground.sql.tutorial.createTable.description',
      message:
        'Creates the `robots` table. `id` is an object ID and the primary key, `name` and `kind` are required strings, and `year` is 2024 when an insert leaves it out.',
    }),
    sql: `CREATE TABLE IF NOT EXISTS robots (
  id OID PRIMARY KEY NOT NULL,
  name STRING NOT NULL,
  kind STRING NOT NULL,
  year INT64 DEFAULT (2024)
);`,
  },
  {
    label: translate({id: 'playground.sql.tutorial.insertRows.label', message: 'Insert rows'}),
    description: translate({
      id: 'playground.sql.tutorial.insertRows.description',
      message:
        'Adds four robots. `GEN_ID()` makes a unique ID for each row, and `DEFAULT` gives K-2SO the default year.',
    }),
    sql: `INSERT INTO robots (id, name, kind, year)
VALUES
  (GEN_ID(), 'R2-D2', 'utility', 1977),
  (GEN_ID(), 'C-3PO', 'protocol', 1977),
  (GEN_ID(), 'T-800', 'android', 1984),
  (GEN_ID(), 'K-2SO', 'security', DEFAULT);`,
  },
  {
    label: translate({id: 'playground.sql.tutorial.queryRows.label', message: 'Query rows'}),
    description: translate({
      id: 'playground.sql.tutorial.queryRows.description',
      message:
        'Reads the robots from 1977 or later, sorted by year and then by name.',
    }),
    sql: `SELECT name, kind, year
FROM robots
WHERE year >= 1977
ORDER BY year, name;`,
  },
  {
    label: translate({id: 'playground.sql.tutorial.addIndex.label', message: 'Add index'}),
    description: translate({
      id: 'playground.sql.tutorial.addIndex.description',
      message:
        'Creates an index on `year`. `EXPLAIN` then shows the plan that CamusDB chooses for a lookup by year.',
    }),
    sql: `CREATE INDEX robots_year ON robots (year);

EXPLAIN SELECT name
FROM robots
WHERE year = 1977;`,
  },
  {
    label: translate({id: 'playground.sql.tutorial.updateAndDelete.label', message: 'Update and delete'}),
    description: translate({
      id: 'playground.sql.tutorial.updateAndDelete.description',
      message:
        'Changes the kind of R2-D2, deletes T-800, and lists the robots that remain. CamusDB requires a `WHERE` clause on `UPDATE` and `DELETE`.',
    }),
    sql: `UPDATE robots
SET kind = 'astromech'
WHERE name = 'R2-D2';

DELETE FROM robots
WHERE name = 'T-800';

SELECT name, kind, year
FROM robots
ORDER BY name;`,
  },
  {
    label: translate({id: 'playground.sql.tutorial.experiment.label', message: 'Experiment'}),
    description: translate({
      id: 'playground.sql.tutorial.experiment.description',
      message:
        'Counts the robots of each kind with `GROUP BY`. Edit the SQL and try your own queries.',
    }),
    sql: `SELECT kind, COUNT(*) AS robots
FROM robots
GROUP BY kind
ORDER BY robots DESC;`,
  },
];

const numericTypes = new Set(['Integer64', 'Float64', 'Float32', 'Numeric']);
const sqlKeywords = new Set([
  'ACTION', 'ADD', 'AFTER', 'ALL', 'ALTER', 'ALWAYS', 'ANALYZE', 'ANCESTORS', 'AND', 'ANY', 'AS',
  'ASC', 'BACKGROUND', 'BEFORE', 'BEGIN', 'BETWEEN', 'BRANCH', 'BRANCHES', 'BY', 'CACHE', 'CALL', 'CALLED',
  'CANCEL', 'CASCADE', 'CASCADED', 'CASE', 'CAST', 'CHECK', 'CLEAR', 'CLUSTER', 'COLUMN', 'COLUMNS',
  'COMMENT', 'COMMIT', 'COMMITTED', 'CONCURRENTLY', 'CONFLICT', 'CONNECTIONS', 'CONSTRAINT',
  'CONTINUE', 'CREATE', 'CRITICAL', 'CROSS', 'CURRENT', 'CYCLE', 'DATA', 'DATABASE', 'DATABASES',
  'DEFAULT', 'DEFERRABLE', 'DEFERRED', 'DELETE', 'DESC', 'DESCRIBE', 'DISTINCT', 'DO', 'DROP',
  'ELSE', 'END', 'ENGINE', 'ESCAPE', 'EVICT', 'EXCEPT', 'EXCLUDED', 'EXISTS', 'EXIT', 'EXPLAIN', 'EXTENDED',
  'EXTENSION', 'EXTENSIONS', 'EXTERNAL', 'FALSE', 'FLUSH', 'FOLLOWING', 'FOR', 'FORCE',
  'FORCE_INDEX', 'FOREIGN', 'FROM', 'FULL', 'FUNCTION', 'FUNCTIONS', 'GENERATED', 'GIN', 'GRANT', 'GRANTS', 'GROUP',
  'HAVING', 'HIGH', 'IDENTIFIED', 'IDENTITY', 'IF', 'ILIKE', 'IMMEDIATE', 'IN', 'INCLUDE',
  'INCREMENT', 'INDEX', 'INDEXES', 'INITIALLY', 'INLINE', 'INNER', 'INPUT', 'INSERT', 'INTERSECT', 'INTO',
  'INVERTED', 'IS', 'ISOLATION', 'JOIN', 'KEY', 'LANGUAGE', 'LATERAL', 'LEFT', 'LEVEL', 'LIKE', 'LIMIT', 'LOCAL', 'LOCKED',
  'LOCKING', 'LOGICAL', 'LOW', 'MAIN', 'MATCH', 'MATERIALIZED', 'MAXVALUE', 'MINVALUE', 'MONITOR',
  'NAME', 'NATURAL', 'NO', 'NORMAL', 'NOT', 'NOTHING', 'NOWAIT', 'NULL', 'OF', 'OFFSET', 'ON',
  'ONLY', 'OPTIMISTIC', 'OPTION', 'OR', 'ORDER', 'ORPHAN', 'OUTER', 'OVER', 'OWNED', 'OWNER',
  'PARTIAL', 'PARTITION', 'PASSWORD', 'PESSIMISTIC', 'PHYSICAL', 'PLAIN', 'PRECEDING', 'PRIMARY',
  'PRIORITY', 'PRIVILEGES', 'QUERIES', 'QUERY', 'QUIT', 'RANGE', 'RANGES', 'READ', 'REFERENCES',
  'REFRESH', 'RELINK', 'RENAME', 'REPLACE', 'RESET', 'RESTART', 'RESTRICT', 'RETURNING', 'RETURNS', 'REVOKE',
  'REWRITE', 'RIGHT', 'ROLLBACK', 'ROW', 'ROWS', 'SELECT', 'SEQUENCE', 'SEQUENCES', 'SERIALIZABLE',
  'SESSIONS', 'SET', 'SETTING', 'SETTINGS', 'SHARE', 'SHOW', 'SIMPLE', 'SKIP', 'SLOW', 'SOME',
  'SOURCE', 'START', 'STATEMENT', 'STATISTICS', 'STATS', 'STORAGE', 'STRICT', 'SYSTEM', 'TABLE',
  'TABLES', 'THEN', 'TIME', 'TO', 'TRANSACTION', 'TRIGGER', 'TRIGGERS', 'TRUE', 'TRUNCATE', 'TTL', 'UNBOUNDED',
  'UNION', 'UNIQUE', 'UPDATE', 'UPSERT', 'USAGE', 'USE', 'USER', 'USERS', 'USING', 'VALID',
  'VALIDATE', 'VALUES', 'VARIABLES', 'VERSION', 'VIEW', 'VIEWS', 'WHEN', 'WHERE', 'WITH', 'WITHOUT',
  'WRITE',
]);
const sqlTypes = new Set([
  'ARRAY', 'BIGINT', 'BIGSERIAL', 'BLOB', 'BOOL', 'BOOLEAN', 'BYTES', 'CHAR', 'DATE', 'DATETIME', 'DECIMAL',
  'DOUBLE', 'DOUBLE PRECISION', 'FLOAT', 'FLOAT32', 'FLOAT64', 'GUID', 'INT', 'INT64', 'INTEGER', 'JSON', 'JSONB',
  'NUMERIC', 'OBJECT_ID', 'OID', 'REAL', 'SERIAL', 'SMALLINT', 'STRING', 'TEXT', 'TIMESTAMP',
  'UUID', 'VARCHAR',
]);
const sqlFunctions = new Set([
  'ACOSD', 'ASIND', 'ATAND', 'ATAN2D', 'COSD', 'COT', 'COTD', 'DEGREES', 'RADIANS', 'SIND', 'TAND',
  'ABS', 'ACOS', 'AGE', 'ARRAY_CONTAINS', 'ARRAY_LENGTH', 'ASIN', 'ATAN', 'ATAN2', 'AVG', 'BIT_COUNT',
  'BIT_LENGTH', 'CARDINALITY', 'CAST', 'CEIL', 'CEILING', 'CLOCK_TIMESTAMP', 'COALESCE', 'CONCAT',
  'CONTAINS', 'CONVERT_FROM', 'CONVERT_TO', 'COS', 'COSINE_DISTANCE', 'COUNT', 'CRC32', 'CUME_DIST',
  'CURRENT_DATABASE', 'CURRENT_DATE', 'CURRENT_ROLE', 'CURRENT_TIMESTAMP', 'CURRENT_USER',
  'CURRVAL', 'DATE_ADD', 'DATE_BIN', 'DATE_DIFF', 'DATE_FORMAT', 'DATE_PARSE', 'DATE_PART', 'DATE_SUB',
  'DATE_TRUNC', 'DAY', 'DAYNAME', 'DAYOFMONTH', 'DAYOFWEEK', 'DAYOFYEAR', 'DECODE', 'DENSE_RANK',
  'DIGEST', 'ENCODE', 'ENDS_WITH', 'EXP', 'EXTRACT', 'FIRST_VALUE', 'FLOOR', 'FROM_BASE64',
  'FROM_UNIXTIME', 'GENERATE_SERIES', 'GEN_ID', 'GEN_RANDOM_BYTES', 'GEN_UUID_V4', 'GEN_UUID_V7',
  'GET_BIT', 'GET_BYTE', 'GREATEST', 'HEX', 'HMAC', 'HOUR', 'IF', 'IFNULL', 'INNER_PRODUCT', 'IS_SUPERUSER',
  'JSONB_AGG', 'JSONB_ARRAY_ELEMENTS', 'JSONB_ARRAY_ELEMENTS_TEXT', 'JSONB_ARRAY_LENGTH',
  'JSONB_BUILD_ARRAY', 'JSONB_BUILD_OBJECT', 'JSONB_EACH', 'JSONB_EACH_TEXT', 'JSONB_EXISTS',
  'JSONB_EXISTS_ALL', 'JSONB_EXISTS_ANY', 'JSONB_EXTRACT_PATH', 'JSONB_EXTRACT_PATH_TEXT',
  'JSONB_INSERT', 'JSONB_OBJECT', 'JSONB_OBJECT_AGG', 'JSONB_OBJECT_KEYS', 'JSONB_PRETTY',
  'JSONB_SET', 'JSONB_SET_LAX', 'JSONB_STRIP_NULLS', 'JSONB_TYPEOF', 'JSON_AGG',
  'JSON_ARRAY_ELEMENTS', 'JSON_ARRAY_ELEMENTS_TEXT', 'JSON_ARRAY_LENGTH', 'JSON_BUILD_ARRAY',
  'JSON_BUILD_OBJECT', 'JSON_CONTAINS', 'JSON_EACH', 'JSON_EACH_TEXT', 'JSON_EXTRACT',
  'JSON_EXTRACT_PATH', 'JSON_EXTRACT_PATH_TEXT', 'JSON_OBJECT', 'JSON_OBJECT_AGG',
  'JSON_OBJECT_KEYS', 'JSON_STRIP_NULLS', 'JSON_TYPE', 'JSON_TYPEOF', 'JSON_VALID', 'JSON_VALUE',
  'JUSTIFY_DAYS', 'JUSTIFY_HOURS', 'JUSTIFY_INTERVAL', 'L2_DISTANCE', 'LAG', 'LASTVAL', 'LAST_DAY', 'LAST_VALUE', 'LEAD', 'LEAST', 'LENGTH', 'LIKE_ESCAPE', 'LN', 'LOG', 'LOG10', 'LOWER',
  'LTRIM', 'MAKEDATE', 'MAKE_DATE', 'MAKE_INTERVAL', 'MAKE_TIMESTAMP', 'MAX', 'MD5', 'MIN', 'MINUTE', 'MOD', 'MONTH',
  'MONTHNAME', 'NEXTVAL', 'NOW', 'NTH_VALUE', 'NTILE', 'NULLIF', 'NVL', 'OCTET_LENGTH',
  'PERCENT_RANK', 'PI', 'POSITION', 'POW', 'POWER', 'QUARTER', 'RAND', 'RANDOM', 'RANK',
  'REGEXP_COUNT', 'REGEXP_INSTR', 'REGEXP_LIKE', 'REGEXP_MATCH', 'REGEXP_MATCHES', 'REGEXP_REPLACE',
  'REGEXP_SPLIT_TO_ARRAY', 'REGEXP_SPLIT_TO_TABLE', 'REGEXP_SUBSTR', 'REPLACE', 'ROUND',
  'ROW_NUMBER', 'RTRIM', 'SECOND', 'SETVAL', 'SET_BIT', 'SET_BYTE', 'SHA1', 'SHA256', 'SHA512',
  'SIGN', 'SIN', 'SQRT', 'STARTS_WITH', 'STATEMENT_TIMESTAMP', 'STRPOS', 'STR_ID', 'STR_TO_DATE',
  'SUBSTR', 'SUBSTRING', 'SUM', 'SYSDATE', 'TAN', 'TO_BASE64', 'TO_BOOL', 'TO_BYTES', 'TO_CHAR',
  'TO_DATE', 'TO_DATETIME', 'TO_FLOAT32', 'TO_FLOAT64', 'TO_ID', 'TO_INT64', 'TO_JSON', 'TO_JSONB',
  'TO_STRING', 'TO_TIMESTAMP', 'TRANSACTION_TIMESTAMP', 'TRIM', 'TRUNC', 'UNHEX',
  'UNIX_MICROSECONDS', 'UNIX_MILLISECONDS', 'UNIX_SECONDS', 'UNIX_TIMESTAMP', 'UNIX_TIMESTAMP_MS',
  'UPPER', 'VECTOR_DIMS', 'WEEK', 'WEEKDAY', 'YEAR',
]);

function readQuoted(sql, start) {
  const quote = sql[start];
  let index = start + 1;
  while (index < sql.length) {
    if (sql[index] === quote) {
      if (sql[index + 1] === quote) {
        index += 2;
        continue;
      }
      index += 1;
      break;
    }
    if ((quote === '"' || quote === "'") && sql[index] === '\\') {
      index += 2;
      continue;
    }
    index += 1;
  }
  return index;
}

function tokenizeSql(sql) {
  const tokens = [];
  let index = 0;

  while (index < sql.length) {
    const rest = sql.slice(index);
    const char = sql[index];

    if (char === '$') {
      const quote = /^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/.exec(rest);
      if (quote) {
        const end = sql.indexOf(quote[0], index + quote[0].length);
        const next = end === -1 ? sql.length : end + quote[0].length;
        tokens.push({kind: 'string', value: sql.slice(index, next)});
        index = next;
        continue;
      }
    }

    if (rest.startsWith('--')) {
      const end = sql.indexOf('\n', index);
      const next = end === -1 ? sql.length : end;
      tokens.push({kind: 'comment', value: sql.slice(index, next)});
      index = next;
      continue;
    }

    if (rest.startsWith('/*')) {
      const end = sql.indexOf('*/', index + 2);
      const next = end === -1 ? sql.length : end + 2;
      tokens.push({kind: 'comment', value: sql.slice(index, next)});
      index = next;
      continue;
    }

    if (char === "'" || char === '"' || char === '`') {
      const next = readQuoted(sql, index);
      tokens.push({kind: char === '`' ? 'identifier' : 'string', value: sql.slice(index, next)});
      index = next;
      continue;
    }

    const parameter = /^@[A-Za-z0-9_]+/.exec(rest);
    if (parameter && !/[A-Za-z0-9_]/.test(sql[index - 1] ?? '')) {
      tokens.push({kind: 'variable', value: parameter[0]});
      index += parameter[0].length;
      continue;
    }

    const number = /^(?:0x[0-9a-f]+|\d[\d_]*(?:\.\d[\d_]*)?(?:e[+-]?\d[\d_]*)?)/i.exec(rest);
    if (number) {
      tokens.push({kind: 'number', value: number[0]});
      index += number[0].length;
      continue;
    }

    const word = /^(?:DOUBLE\s+PRECISION\b|[A-Za-z_][A-Za-z0-9_]*)/i.exec(rest);
    if (word) {
      const value = word[0];
      const upper = value.toUpperCase().replace(/\s+/g, ' ');
      const after = sql.slice(index + value.length).trimStart();
      let kind = 'plain';
      if (upper === 'INTERVAL' && (/::\s*$/.test(sql.slice(0, index))
        || (/\bAS\s*$/i.test(sql.slice(0, index)) && after.startsWith(')')))) kind = 'type';
      else if (upper === 'INTERVAL' && /^['0-9@]/.test(after)) kind = 'keyword';
      else if (sqlTypes.has(upper)) kind = 'type';
      else if (upper === 'RECURSIVE' && /\bWITH\s+$/i.test(sql.slice(0, index))) kind = 'keyword';
      else if (upper === 'PARTITIONS' && /\bSHOW\s+$/i.test(sql.slice(0, index))) kind = 'keyword';
      else if (upper === 'TRANSACTIONS' && /\bSHOW\s+(?:CLUSTER\s+)?$/i.test(sql.slice(0, index))) kind = 'keyword';
      else if (upper === 'KILL' && /^TRANSACTION\b/i.test(after)) kind = 'keyword';
      else if (upper === 'IF' && after.startsWith('(')) kind = 'function';
      else if (sqlKeywords.has(upper)) kind = 'keyword';
      else if (sqlFunctions.has(upper) || after.startsWith('(')) kind = 'function';
      tokens.push({kind, value});
      index += value.length;
      continue;
    }

    const operator = /^(?:->>|->|#>>|#>|#-|@>|<@(?![A-Za-z0-9_])|\?[|&]?|\|\||!~\*|~\*|!~|~|::|<>|!=|<=|>=|<<|>>|[-+*/%=<>#&|^~()[\],.;])/.exec(rest);
    if (operator) {
      tokens.push({kind: 'operator', value: operator[0]});
      index += operator[0].length;
      continue;
    }

    tokens.push({kind: 'plain', value: char});
    index += 1;
  }

  return tokens;
}

export function HighlightedSql({code, highlightRef, light = false}) {
  const tokens = useMemo(() => tokenizeSql(code), [code]);
  return (
    <pre className={clsx(styles.highlightLayer, light && styles.lightHighlight)} aria-hidden="true">
      <code ref={highlightRef}>
        {tokens.map((token, index) => (
          token.kind === 'plain'
            ? token.value
            : <span className={styles[token.kind]} key={index}>{token.value}</span>
        ))}
        {'\n'}
      </code>
    </pre>
  );
}

export function SqlLineNumbers({code, lineNumbersRef}) {
  const lineCount = useMemo(() => code.split('\n').length, [code]);

  return (
    <div className={styles.lineNumbers} aria-hidden="true">
      <div ref={lineNumbersRef}>
        {Array.from({length: lineCount}, (_, index) => (
          <span key={index}>{index + 1}</span>
        ))}
      </div>
    </div>
  );
}

export function syncEditorScroll(target, highlightRef, lineNumbersRef) {
  if (highlightRef.current) {
    highlightRef.current.style.transform =
      `translate(${-target.scrollLeft}px, ${-target.scrollTop}px)`;
  }

  if (lineNumbersRef.current) {
    lineNumbersRef.current.style.transform = `translateY(${-target.scrollTop}px)`;
  }
}

function formatMs(value) {
  return value < 10 ? value.toFixed(1) : Math.round(value);
}

function readyText() {
  return translate({id: 'playground.sql.status.ready', message: 'Ready'});
}

function describeOutcome(outcome) {
  const ms = formatMs(outcome.ms ?? 0);
  if (!outcome.ok) {
    return translate({id: 'playground.sql.outcome.failed', message: 'failed · {ms} ms'}, {ms});
  }
  if (outcome.columns) {
    const count = outcome.rows?.length ?? 0;
    return count === 1
      ? translate({id: 'playground.sql.outcome.oneRow', message: '{count} row · {ms} ms'}, {count, ms})
      : translate({id: 'playground.sql.outcome.rows', message: '{count} rows · {ms} ms'}, {count, ms});
  }
  return translate(
    {id: 'playground.sql.outcome.affected', message: '{count} affected · {ms} ms'},
    {count: outcome.affected ?? 0, ms},
  );
}

function Status({state, text}) {
  return (
    <div className={styles.status} data-state={state} role="status" aria-live="polite">
      <span className={styles.statusDot} aria-hidden="true" />
      <span>{text}</span>
    </div>
  );
}

function InlineCode({text}) {
  return text.split('`').map((part, index) => (
    index % 2 === 1 ? <code key={index}>{part}</code> : part
  ));
}

function EmptyResult({children, kind}) {
  return <p className={clsx(styles.empty, kind && styles[kind])}>{children}</p>;
}

function ResultTable({outcome}) {
  return (
    <div className={styles.tableWrap}>
      <table>
        <thead>
          <tr>
            {outcome.columns.map((column) => (
              <th
                scope="col"
                className={numericTypes.has(column.type) ? styles.num : undefined}
                key={column.name}
                title={column.type}>
                {column.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {outcome.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((value, valueIndex) => {
                const isNumber = typeof value === 'number';
                return (
                  <td
                    className={clsx(
                      isNumber && styles.num,
                      value === null && styles.nullValue,
                    )}
                    key={valueIndex}>
                    {value === null
                      ? 'NULL'
                      : typeof value === 'object'
                        ? JSON.stringify(value)
                        : String(value)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function ResultCard({outcome}) {
  return (
    <article className={clsx(styles.resultCard, !outcome.ok && styles.failed)}>
      <header>
        <code title={outcome.sql}>{outcome.sql}</code>
        <span>{describeOutcome(outcome)}</span>
      </header>
      {!outcome.ok ? (
        <p className={styles.errorText}>
          <strong>{outcome.code}</strong> {outcome.message}
        </p>
      ) : outcome.columns ? (
        outcome.rows?.length ? <ResultTable outcome={outcome} /> : (
          <EmptyResult>
            <Translate id="playground.sql.noRows">No rows.</Translate>
          </EmptyResult>
        )
      ) : null}
      {outcome.warning && <p className={styles.warningText}>{outcome.warning}</p>}
    </article>
  );
}

export default function CamusPlayground({
  className,
  examples = defaultExamples,
  initialSql,
  seedScript = defaultSeedScript,
  compact = false,
  guided = false,
  runExampleOnSelect = true,
  title = translate({id: 'playground.sql.title', message: 'CamusDB playground'}),
  description = translate({
    id: 'playground.sql.description',
    message: 'Run SQL against the real CamusDB engine in this browser tab.',
  }),
}) {
  const [engine, setEngine] = useState(null);
  const [busy, setBusy] = useState(true);
  const [status, setStatus] = useState({
    state: 'loading',
    text: translate({id: 'playground.sql.status.loading', message: 'Loading the engine...'}),
  });
  const [sql, setSql] = useState(initialSql ?? examples[0]?.sql ?? '');
  const [activeIndex, setActiveIndex] = useState(() =>
    examples.findIndex((example) => example.sql === (initialSql ?? examples[0]?.sql)),
  );
  // Guided mode: the number of steps that ran without an error, in order.
  const [completedSteps, setCompletedSteps] = useState(0);
  const [results, setResults] = useState([]);
  const [database, setDatabase] = useState('playground');
  const [databases, setDatabases] = useState(['playground']);
  const [runKey, setRunKey] = useState('Ctrl Enter');
  const [selection, setSelection] = useState({start: 0, end: 0});
  const textareaRef = useRef(null);
  const highlightRef = useRef(null);
  const lineNumbersRef = useRef(null);

  const seed = useMemo(() => seedScript.trim(), [seedScript]);
  const selectedSql = useMemo(() => {
    const start = Math.max(0, Math.min(selection.start, selection.end, sql.length));
    const end = Math.max(0, Math.min(Math.max(selection.start, selection.end), sql.length));
    return start === end ? '' : sql.slice(start, end).trim();
  }, [selection, sql]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        if (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)) {
          setRunKey('Cmd Enter');
        }

        const playground = await loadEngine((loaded, total) => {
          if (!cancelled) {
            setStatus({
              state: 'loading',
              text: translate(
                {id: 'playground.sql.status.downloading', message: 'Downloading engine... {loaded}/{total}'},
                {loaded, total},
              ),
            });
          }
        });
        if (cancelled) return;
        setStatus({
          state: 'loading',
          text: translate({id: 'playground.sql.status.starting', message: 'Starting the engine...'}),
        });

        await playground.InitAsync();
        await playground.ResetAsync();
        if (seed) {
          const loaded = JSON.parse(await playground.ExecuteAsync(seed));
          const failure = loaded.find((outcome) => !outcome.ok);
          if (failure) {
            throw new Error(`${failure.code}: ${failure.message}`);
          }
        }

        if (!cancelled) {
          await refreshDatabases(playground, 'playground');
          setEngine(playground);
          setBusy(false);
          setStatus({state: 'ready', text: readyText()});
        }
      } catch (error) {
        if (!cancelled) {
          setBusy(false);
          setStatus({
            state: 'error',
            text: translate(
              {id: 'playground.sql.status.startFailed', message: 'Engine failed to start: {error}'},
              {error: error.message},
            ),
          });
        }
      }
    }

    load();

    return () => {
      cancelled = true;
    };
  }, [seed]);

  async function execute(engineApi, script, databaseName = database) {
    if (engineApi.ExecuteInDatabaseAsync) {
      return engineApi.ExecuteInDatabaseAsync(script, databaseName);
    }

    return engineApi.ExecuteAsync(script);
  }

  async function refreshDatabases(
    engineApi = engine,
    preferredDatabase = database,
    previousDatabases = databases,
    preferNewDatabase = false,
  ) {
    if (!engineApi) return preferredDatabase;

    const outcomes = JSON.parse(await engineApi.ExecuteAsync('SHOW DATABASES;'));
    const first = outcomes[0];
    if (!first?.ok || !Array.isArray(first.rows)) return preferredDatabase;

    const nextDatabases = first.rows
      .map((row) => row?.[0])
      .filter((value) => typeof value === 'string' && value.length > 0);

    if (!nextDatabases.length) return preferredDatabase;

    setDatabases(nextDatabases);
    const newDatabase = preferNewDatabase
      ? nextDatabases.find((name) => !previousDatabases.includes(name))
      : null;
    let nextDatabase = newDatabase;
    if (!nextDatabase) {
      nextDatabase = nextDatabases.includes(preferredDatabase)
        ? preferredDatabase
        : nextDatabases.includes('playground')
          ? 'playground'
          : nextDatabases[0];
    }
    setDatabase(nextDatabase);
    return nextDatabase;
  }

  async function run(nextSql = sql, {wholeStep = true} = {}) {
    const script = nextSql.trim();
    if (!engine || busy || !script) return;

    setBusy(true);
    setStatus({state: 'loading', text: translate({id: 'playground.sql.status.running', message: 'Running...'})});
    try {
      const previousDatabases = databases;
      const outcomes = JSON.parse(await execute(engine, script, database));
      setResults(outcomes);
      const failed = outcomes.some((outcome) => !outcome.ok);
      if (guided && wholeStep && !failed) {
        // A step counts only when every earlier step is complete.
        setCompletedSteps((count) => (activeIndex === count ? count + 1 : count));
      }
      await refreshDatabases(engine, database, previousDatabases, !failed);
      setStatus({
        state: failed ? 'error' : 'ready',
        text: failed
          ? translate({id: 'playground.sql.status.statementFailed', message: 'A statement failed'})
          : readyText(),
      });
    } catch (error) {
      setResults([{ok: false, sql: script, code: 'EngineError', message: error.message, ms: 0}]);
      setStatus({state: 'error', text: translate({id: 'playground.sql.status.engineError', message: 'Engine error'})});
    } finally {
      setBusy(false);
    }
  }

  function updateSelection(target) {
    setSelection({
      start: target.selectionStart ?? 0,
      end: target.selectionEnd ?? 0,
    });
  }

  function getSelectedSql() {
    const target = textareaRef.current;
    if (!target) return selectedSql;

    const start = Math.max(0, Math.min(target.selectionStart ?? 0, sql.length));
    const end = Math.max(0, Math.min(target.selectionEnd ?? 0, sql.length));
    const currentSelection = start === end ? '' : sql.slice(start, end).trim();
    return currentSelection || selectedSql;
  }

  async function runSelected() {
    await run(getSelectedSql(), {wholeStep: false});
  }

  async function reset() {
    if (!engine || busy) return;

    setBusy(true);
    setStatus({state: 'loading', text: translate({id: 'playground.sql.status.resetting', message: 'Resetting...'})});
    try {
      await engine.ResetAsync();
      if (seed) {
        const loaded = JSON.parse(await execute(engine, seed, 'playground'));
        const failure = loaded.find((outcome) => !outcome.ok);
        if (failure) {
          throw new Error(`${failure.code}: ${failure.message}`);
        }
      }
      await refreshDatabases(engine, 'playground');
      setResults([]);
      if (guided) {
        setCompletedSteps(0);
        if (examples.length) chooseExample(examples[0], 0);
      }
      setStatus({state: 'ready', text: readyText()});
    } catch (error) {
      setStatus({
        state: 'error',
        text: translate(
          {id: 'playground.sql.status.resetFailed', message: 'Reset failed: {error}'},
          {error: error.message},
        ),
      });
    } finally {
      setBusy(false);
    }
  }

  function chooseExample(example, index) {
    setActiveIndex(index);
    setSql(example.sql);
    setSelection({start: 0, end: 0});
    if (runExampleOnSelect) {
      run(example.sql);
    } else {
      setResults([]);
      setStatus((current) => (current.state === 'error' ? {state: 'ready', text: readyText()} : current));
    }
  }

  const activeExample = examples[activeIndex];
  const showGuide = guided || Boolean(activeExample?.description);
  const stepComplete = activeIndex >= 0 && activeIndex < completedSteps;
  const isLastStep = activeIndex >= examples.length - 1;

  function chooseStep(index) {
    if (index >= 0 && index < examples.length) {
      chooseExample(examples[index], index);
    }
  }

  return (
    <section className={clsx(styles.playground, compact && styles.compact, className)}>
      <div className={styles.header}>
        <div>
          <p className={styles.eyebrow}>WebAssembly</p>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <div className={styles.headerControls}>
          <Status state={status.state} text={status.text} />
          <label className={styles.databaseControl}>
            <span>
              <Translate id="playground.sql.database">Database</Translate>
            </span>
            <select
              value={database}
              onChange={(event) => setDatabase(event.target.value)}
              disabled={!engine || busy || !databases.length}>
              {databases.map((name) => (
                <option value={name} key={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className={styles.shell}>
        <div className={styles.editorPane}>
          {!guided && (
            <div
              className={styles.exampleBar}
              aria-label={translate({id: 'playground.sql.exampleQueries', message: 'Example queries'})}>
              {examples.map((example, index) => (
                <button
                  key={example.label}
                  type="button"
                  className={clsx(index === activeIndex && styles.activeExample)}
                  aria-pressed={index === activeIndex}
                  onClick={() => chooseExample(example, index)}
                  disabled={!engine || busy}>
                  {example.label}
                </button>
              ))}
            </div>
          )}

          {showGuide && (
            <div className={styles.stepGuide} aria-live="polite">
              {guided && (
                <div className={styles.stepHeader}>
                  <p className={styles.stepCount}>
                    {activeIndex >= 0 &&
                      translate(
                        {id: 'playground.sql.step.count', message: 'Step {step} of {total}'},
                        {step: activeIndex + 1, total: examples.length},
                      )}
                    {activeExample && <span> · {activeExample.label}</span>}
                  </p>
                  <div className={styles.stepNav}>
                    <button
                      type="button"
                      onClick={() => chooseStep(activeIndex - 1)}
                      disabled={!engine || busy || activeIndex <= 0}>
                      <Translate id="playground.sql.step.prev">← Prev</Translate>
                    </button>
                    <button
                      type="button"
                      className={styles.nextButton}
                      onClick={() => chooseStep(activeIndex + 1)}
                      disabled={!engine || busy || isLastStep || !stepComplete}
                      title={
                        stepComplete
                          ? undefined
                          : translate({id: 'playground.sql.step.runFirst', message: 'Run this step first'})
                      }>
                      <Translate id="playground.sql.step.next">Next →</Translate>
                    </button>
                  </div>
                </div>
              )}
              {activeExample?.description && (
                <p className={styles.stepDescription}>
                  <InlineCode text={activeExample.description} />
                </p>
              )}
              {guided && activeIndex >= 0 && (
                <p className={clsx(styles.stepHint, stepComplete && styles.stepDone)}>
                  {!stepComplete
                    ? translate({
                        id: 'playground.sql.step.hint',
                        message: 'Click Run to finish this step. Next unlocks when it runs without an error.',
                      })
                    : isLastStep
                      ? translate({
                          id: 'playground.sql.step.tutorialComplete',
                          message: '✓ Tutorial complete. Keep experimenting with your own SQL.',
                        })
                      : translate({
                          id: 'playground.sql.step.complete',
                          message: '✓ Step complete. Click Next to continue.',
                        })}
                </p>
              )}
            </div>
          )}

          <label className={styles.visuallyHidden} htmlFor="camus-playground-sql">
            SQL
          </label>
          <div className={styles.editorWrap}>
            <SqlLineNumbers code={sql} lineNumbersRef={lineNumbersRef} />
            <HighlightedSql code={sql} highlightRef={highlightRef} />
            <textarea
              ref={textareaRef}
              id="camus-playground-sql"
              value={sql}
              wrap={compact ? 'soft' : 'off'}
              spellCheck="false"
              autoCapitalize="off"
              autoComplete="off"
              onChange={(event) => {
                setSql(event.target.value);
                updateSelection(event.currentTarget);
              }}
              onScroll={(event) => {
                syncEditorScroll(event.currentTarget, highlightRef, lineNumbersRef);
              }}
              onSelect={(event) => updateSelection(event.currentTarget)}
              onKeyUp={(event) => updateSelection(event.currentTarget)}
              onMouseUp={(event) => updateSelection(event.currentTarget)}
              onKeyDown={(event) => {
                if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
                  event.preventDefault();
                  if (event.shiftKey && !guided) {
                    runSelected();
                  } else {
                    run();
                  }
                }
              }}
            />
          </div>

          <div className={styles.actions}>
            <button
              className={styles.primaryButton}
              type="button"
              onClick={() => run()}
              disabled={!engine || busy || !sql.trim()}>
              <Translate id="playground.sql.run">Run</Translate> <kbd>{runKey}</kbd>
            </button>
            {!guided && (
              <button
                type="button"
                onClick={runSelected}
                disabled={!engine || busy || !selectedSql}>
                <Translate id="playground.sql.runSelected">Run selected</Translate>{' '}
                <kbd>Shift {runKey}</kbd>
              </button>
            )}
            <button type="button" onClick={reset} disabled={!engine || busy}>
              <Translate id="playground.sql.resetData">Reset data</Translate>
            </button>
            {!compact && (
              <Link className={styles.docsLink} to="/docs/sql">
                <Translate id="playground.sql.sqlReference">SQL reference</Translate>
              </Link>
            )}
          </div>
        </div>

        <div
          className={styles.resultsPane}
          aria-label={translate({id: 'playground.sql.results', message: 'Results'})}>
          {results.length ? (
            results.map((outcome, index) => <ResultCard outcome={outcome} key={`${index}-${outcome.sql}`} />)
          ) : (
            <EmptyResult>
              {engine
                ? translate({id: 'playground.sql.emptyResults', message: 'Run a statement to see results here.'})
                : translate({
                    id: 'playground.sql.engineLoading',
                    message: 'The engine is loading. The first load downloads the WebAssembly runtime.',
                  })}
            </EmptyResult>
          )}
        </div>
      </div>

      <p className={styles.note}>
        <Translate id="playground.sql.note">
          Single-node, in-memory engine. Data stays in this tab and resets on reload.
        </Translate>
      </p>
    </section>
  );
}
