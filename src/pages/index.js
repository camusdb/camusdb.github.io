import clsx from 'clsx';
import {useEffect, useRef, useState} from 'react';
import Link from '@docusaurus/Link';
import Translate, {translate} from '@docusaurus/Translate';
import useDocusaurusContext from '@docusaurus/useDocusaurusContext';
import useBaseUrl, {useBaseUrlUtils} from '@docusaurus/useBaseUrl';
import Layout from '@theme/Layout';
import CodeBlock from '@theme/CodeBlock';
import Heading from '@theme/Heading';
import ThemedImage from '@theme/ThemedImage';
import PyramidEntrance from '../components/PyramidEntrance';
import styles from './index.module.css';

// The hero shows one message at a time. The first message is the one in the
// static HTML, so it is the headline that search engines read.
const heroMessages = [
  {
    id: 'correctness',
    title: translate({
      id: 'homepage.hero.correctness.title',
      message: 'Correctness by default. Performance by design',
    }),
    subtitle: translate({
      id: 'homepage.hero.correctness.subtitle',
      message: 'CamusDB uses serializable transactions by default to keep concurrent updates consistent across partitions. Its cost-based optimizer uses table statistics to choose efficient query plans.',
    }),
    link: '/docs/why-camusdb',
  },
  {
    id: 'scale',
    title: translate({id: 'homepage.hero.scale.title', message: 'Scale with your traffic, without giving up transactions'}),
    subtitle:
      translate({id: 'homepage.hero.scale.subtitle', message: 'CamusDB partitions data, replicates every write by consensus, and runs Serializable transactions by default, while your application uses familiar SQL'}),
    link: '/docs/why-camusdb',
  },
  {
    id: 'availability',
    title: translate({id: 'homepage.hero.availability.title', message: 'Keep your database online when a server fails'}),
    subtitle:
      translate({id: 'homepage.hero.availability.subtitle', message: 'A CamusDB cluster has no primary server to lose: any node serves requests, and when one node fails, the others continue to serve reads and writes'}),
    link: '/docs/cluster',
  },
  {
    id: 'branching',
    title: translate({id: 'homepage.hero.branching.title', message: 'Branch your database to test risky changes'}),
    subtitle:
      translate({id: 'homepage.hero.branching.subtitle', message: 'One SQL statement creates an isolated branch of a database without copying rows, so you can rehearse a migration on real data while the source stays unchanged'}),
    link: '/docs/database-branching',
  },
  {
    id: 'recovery',
    title: translate({id: 'homepage.hero.recovery.title', message: 'Undo a wrong DROP TABLE without a backup restore'}),
    subtitle:
      translate({id: 'homepage.hero.recovery.subtitle', message: 'A dropped table or database stays recoverable for a retention window, seven days by default, and time-travel queries show your data as it was minutes ago'}),
    link: '/docs/recover-dropped-objects',
  },
  {
    id: 'extensions',
    title: translate({id: 'homepage.hero.extensions.title', message: 'Run your C# business logic inside the database'}),
    subtitle:
      translate({id: 'homepage.hero.extensions.subtitle', message: 'Write functions, triggers, and procedures in modern C# and call them from SQL; a trigger runs in the same transaction as the write that fires it, so every writer follows the same rule'}),
    link: '/docs/csharp-extensions',
  },
];

// Time that each hero message stays on screen.
const HERO_ROTATION_MS = 8000;

const heroProofs = [
  {
    title: translate({id: 'homepage.proof.multiActive.title', message: 'Multi-active access'}),
    detail: translate({id: 'homepage.proof.multiActive.detail', message: 'Every cluster node can expose the database API.'}),
  },
  {
    title: translate({id: 'homepage.proof.serializable.title', message: 'Serializable by default'}),
    detail: translate({id: 'homepage.proof.serializable.detail', message: 'Transactions coordinate atomic writes across partitions.'}),
  },
  {
    title: translate({id: 'homepage.proof.branches.title', message: 'Copy-on-write branches'}),
    detail: translate({id: 'homepage.proof.branches.detail', message: 'Test changes without writing to the source database.'}),
  },
  {
    title: translate({id: 'homepage.proof.extensions.title', message: 'In-process C# extensions'}),
    detail: translate({id: 'homepage.proof.extensions.detail', message: 'Define C# functions and triggers inline, or load reviewed .NET assemblies.'}),
  },
];

const outcomes = [
  {
    label: translate({id: 'homepage.outcome.scale.label', message: 'Scale'}),
    title: translate({id: 'homepage.outcome.scale.title', message: 'Spend less time on sharding logic'}),
    detail:
      translate({id: 'homepage.outcome.scale.detail', message: 'CamusDB partitions data and routes each write to the leader of the partition that owns its key range.'}),
    link: '/docs/cluster',
    linkLabel: translate({id: 'homepage.outcome.scale.linkLabel', message: 'Explore cluster mode'}),
  },
  {
    label: translate({id: 'homepage.outcome.correctness.label', message: 'Correctness'}),
    title: translate({id: 'homepage.outcome.correctness.title', message: 'Keep concurrency rules in the database'}),
    detail:
      translate({id: 'homepage.outcome.correctness.detail', message: 'Committed reads, conflict detection, and Serializable transactions help protect application invariants.'}),
    link: '/docs/serializable-transactions',
    linkLabel: translate({id: 'homepage.outcome.correctness.linkLabel', message: 'Review transaction guarantees'}),
  },
  {
    label: translate({id: 'homepage.outcome.safety.label', message: 'Safety'}),
    title: translate({id: 'homepage.outcome.safety.title', message: 'Make risky changes easier to reverse'}),
    detail:
      translate({id: 'homepage.outcome.safety.detail', message: 'Branch a database before an experiment, or relink a root database or table while its drop is still retained.'}),
    link: '/docs/database-branching',
    linkLabel: translate({id: 'homepage.outcome.safety.linkLabel', message: 'See database branching'}),
    secondaryLink: '/docs/recover-dropped-objects',
    secondaryLinkLabel: translate({id: 'homepage.outcome.safety.secondaryLinkLabel', message: 'See drop recovery'}),
  },
  {
    label: translate({id: 'homepage.outcome.extensibility.label', message: 'Extensibility'}),
    title: translate({id: 'homepage.outcome.extensibility.title', message: 'Run business logic next to the data'}),
    detail:
      translate({id: 'homepage.outcome.extensibility.detail', message: 'Define C# functions and triggers directly in SQL, or deploy reviewed assemblies for functions, triggers, and procedures. Keep shared business rules close to the data.'}),
    link: '/docs/csharp-extensions',
    linkLabel: translate({id: 'homepage.outcome.extensibility.linkLabel', message: 'See C# extensions'}),
  },
];

const sqlExamples = [
  {
    id: 'consistency',
    label: translate({id: 'homepage.sql.consistency.label', message: 'Consistency'}),
    title: translate({id: 'homepage.sql.consistency.title', message: 'Commit related writes together'}),
    detail:
      translate({id: 'homepage.sql.consistency.detail', message: 'Serializable is the default. Make it explicit when two updates must behave as one atomic transaction.'}),
    link: '/docs/serializable-transactions',
    linkLabel: translate({id: 'homepage.sql.consistency.linkLabel', message: 'Read the consistency guide'}),
    code: `BEGIN;
SET TRANSACTION ISOLATION LEVEL SERIALIZABLE;

UPDATE accounts SET balance = balance - 100 WHERE id = "A";
UPDATE accounts SET balance = balance + 100 WHERE id = "B";

COMMIT;`,
  },
  {
    id: 'extensions',
    label: translate({id: 'homepage.sql.extensions.label', message: 'C# assemblies'}),
    title: translate({id: 'homepage.sql.extensions.title', message: 'Call an external C# assembly from SQL'}),
    detail:
      translate({id: 'homepage.sql.extensions.detail', message: 'Deploy a reviewed .NET assembly to add SQL functions, row triggers, and transactional procedures. Functions and triggers can also be defined inline in SQL, without deploying a DLL.'}),
    link: '/docs/csharp-extensions',
    linkLabel: translate({id: 'homepage.sql.extensions.linkLabel', message: 'Read the extensions guide'}),
    code: `-- slugify() is a C# method marked [CamusFunction].
SELECT slugify(title) FROM posts;

-- Fire a C# class for every changed row,
-- inside the same transaction.
CREATE TRIGGER audit ON orders
AFTER INSERT, UPDATE, DELETE
EXTERNAL NAME 'MyCompany.Ext.AuditTrigger';

-- Run a multi-statement C# procedure atomically.
CALL transfer('alice', 'bob', 30);`,
  },
  {
    id: 'inline-trigger',
    label: translate({id: 'homepage.sql.inline-trigger.label', message: 'Inline trigger'}),
    title: translate({id: 'homepage.sql.inline-trigger.title', message: 'Normalize every product write'}),
    detail:
      translate({id: 'homepage.sql.inline-trigger.detail', message: 'Define a C# trigger body directly in SQL. This BEFORE trigger derives a product slug on every insert or update, so every client gets the same normalization without an extension assembly.'}),
    link: '/docs/csharp-extensions#inline-triggers',
    linkLabel: translate({id: 'homepage.sql.inline-trigger.linkLabel', message: 'Read the inline trigger guide'}),
    code: `-- Set inline_triggers_enabled: true and restart the server.
CREATE TABLE products (
  sku STRING PRIMARY KEY,
  title STRING NOT NULL,
  slug STRING
);

CREATE TRIGGER product_slug ON products
BEFORE INSERT, UPDATE LANGUAGE csharp AS $$
    if (NEW!.title is { } title)
        NEW.slug = title.Trim().ToLowerInvariant().Replace(' ', '-');
$$;

INSERT INTO products (sku, title) VALUES ('book-1', 'New Book');
SELECT sku, slug FROM products; -- book-1, new-book`,
  },
  {
    id: 'optimizer',
    label: translate({id: 'homepage.sql.optimizer.label', message: 'Query optimizer'}),
    title: translate({id: 'homepage.sql.optimizer.title', message: 'Let the optimizer plan a complex query'}),
    detail:
      translate({id: 'homepage.sql.optimizer.detail', message: 'The cost-based optimizer uses table statistics to pick the join order, the access path for each table, and the join algorithm. Prefix the query with EXPLAIN to see the plan.'}),
    link: '/docs/query-planning',
    linkLabel: translate({id: 'homepage.sql.optimizer.linkLabel', message: 'Read the query-planning guide'}),
    code: `-- Join order, access paths, and join algorithms
-- come from statistics, not from the text order.
SELECT c.region,
       COUNT(*)      AS paid_orders,
       SUM(o.total)  AS revenue,
       AVG(li.items) AS avg_items
FROM orders o
JOIN customers c ON c.id = o.customer_id
JOIN (
  SELECT order_id, COUNT(*) AS items
  FROM order_items
  GROUP BY order_id
) li ON li.order_id = o.id
WHERE o.status = "paid"
  -- Eligible for an anti-join rewrite.
  AND c.id NOT IN (SELECT customer_id FROM fraud_flags)
  -- Eligible for an indexed seek per order.
  AND EXISTS (
    SELECT * FROM shipments s
    WHERE s.order_id = o.id AND s.delivered = true
  )
GROUP BY c.region
HAVING SUM(o.total) > 10000
ORDER BY revenue DESC
LIMIT 10;`,
  },
  {
    id: 'recovery',
    label: translate({id: 'homepage.sql.recovery.label', message: 'Recover tables'}),
    title: translate({id: 'homepage.sql.recovery.title', message: 'Relink a retained table'}),
    detail:
      translate({id: 'homepage.sql.recovery.detail', message: 'A normal drop can be reversed during the configured retention window using the orphan id returned by CamusDB.'}),
    link: '/docs/recover-dropped-objects',
    linkLabel: translate({id: 'homepage.sql.recovery.linkLabel', message: 'Read the recovery guide'}),
    code: `DROP TABLE orders;
SHOW ORPHAN TABLES;

-- "A0" comes from SHOW ORPHAN TABLES.
CREATE TABLE orders_recovered RELINK TO "A0";
SELECT * FROM orders_recovered LIMIT 5;`,
  },
  {
    id: 'time-travel',
    label: translate({id: 'homepage.sql.time-travel.label', message: 'Time travel'}),
    title: translate({id: 'homepage.sql.time-travel.title', message: 'Read a historical snapshot'}),
    detail:
      translate({id: 'homepage.sql.time-travel.detail', message: 'Inspect what a query returned before a change, without restoring a backup or blocking current writers.'}),
    link: '/docs/time-travel-reads',
    linkLabel: translate({id: 'homepage.sql.time-travel.linkLabel', message: 'Read the time-travel guide'}),
    code: `SELECT id, status, total
FROM orders AS OF SYSTEM TIME '-10m'
WHERE status = "paid"
ORDER BY total DESC
LIMIT 10;

-- Compare with the latest committed data.
SELECT id, status, total
FROM orders
WHERE status = "paid"
ORDER BY total DESC
LIMIT 10;`,
  },
  {
    id: 'branching',
    label: translate({id: 'homepage.sql.branching.label', message: 'Branching'}),
    title: translate({id: 'homepage.sql.branching.title', message: 'Test without changing the source'}),
    detail:
      translate({id: 'homepage.sql.branching.detail', message: 'Create a point-in-time copy-on-write branch, then keep its schema and data changes isolated from the source.'}),
    link: '/docs/database-branching',
    linkLabel: translate({id: 'homepage.sql.branching.linkLabel', message: 'Read the branching guide'}),
    code: `CREATE DATABASE checkout_test BRANCH FROM shop;
USE checkout_test;

ALTER TABLE orders ADD COLUMN audit_note STRING;
UPDATE orders SET audit_note = "migration test";

-- The shop database is unchanged.`,
  },
  {
    id: 'query-cache',
    label: translate({id: 'homepage.sql.query-cache.label', message: 'Query cache'}),
    title: translate({id: 'homepage.sql.query-cache.title', message: 'Opt repeated reads into the cache'}),
    detail:
      translate({id: 'homepage.sql.query-cache.detail', message: 'Cache an eligible single-table autocommit query in memory on each node, with an explicit family and TTL.'}),
    link: '/docs/query-result-cache',
    linkLabel: translate({id: 'homepage.sql.query-cache.linkLabel', message: 'Read the query-cache guide'}),
    code: `SELECT id, total
FROM orders {cache=recent_orders, ttl=30s}
WHERE status = "paid"
ORDER BY total DESC
LIMIT 20;

EVICT CACHE 'recent_orders';`,
  },
];

// Captured by `npm run screenshots` (scripts/screenshots). The terminal shots have one theme only.
const screenshots = [
  {
    id: 'web-console',
    label: translate({id: 'homepage.shot.web-console.label', message: 'Web Console'}),
    title: translate({id: 'homepage.shot.web-console.title', message: 'Query from the browser'}),
    detail:
      translate({id: 'homepage.shot.web-console.detail', message: 'Browse schemas, run SQL, and inspect results in the Web Console, without a SQL client on each machine.'}),
    light: '/img/screenshots/webconsole-query-light.webp',
    dark: '/img/screenshots/webconsole-query-dark.webp',
    link: '/docs/web-console',
    linkLabel: translate({id: 'homepage.shot.web-console.linkLabel', message: 'Read the Web Console guide'}),
  },
  {
    id: 'query-plan',
    label: translate({id: 'homepage.shot.query-plan.label', message: 'Query plans'}),
    title: translate({id: 'homepage.shot.query-plan.title', message: 'Read a plan as a graph'}),
    detail:
      translate({id: 'homepage.shot.query-plan.detail', message: 'Run EXPLAIN in the Web Console to see the rows flow from the tables to the result. Findings point to the costly operators.'}),
    light: '/img/screenshots/webconsole-plan-light.webp',
    dark: '/img/screenshots/webconsole-plan-dark.webp',
    link: '/docs/web-console#query-plans',
    linkLabel: translate({id: 'homepage.shot.query-plan.linkLabel', message: 'Read about query plans'}),
  },
  {
    id: 'dashboard',
    label: translate({id: 'homepage.shot.dashboard.label', message: 'Dashboard'}),
    title: translate({id: 'homepage.shot.dashboard.title', message: 'Check a node at a glance'}),
    detail:
      translate({id: 'homepage.shot.dashboard.detail', message: 'Open the HTTP port of a node to see its health, open transactions, and slow queries. You can also cancel a query or roll back an idle transaction.'}),
    light: '/img/screenshots/dashboard-light.webp',
    dark: '/img/screenshots/dashboard-dark.webp',
    link: '/docs/operator-dashboard',
    linkLabel: translate({id: 'homepage.shot.dashboard.linkLabel', message: 'Read the dashboard guide'}),
  },
  {
    id: 'cli',
    label: 'camus-cli',
    title: translate({id: 'homepage.shot.cli.title', message: 'Work from the terminal'}),
    detail:
      translate({id: 'homepage.shot.cli.detail', message: 'camus-cli runs SQL with syntax highlighting, autocompletion, and multiline statements.'}),
    light: '/img/screenshots/cli.webp',
    dark: '/img/screenshots/cli.webp',
    link: '/docs/camus-cli',
    linkLabel: translate({id: 'homepage.shot.cli.linkLabel', message: 'Read the camus-cli guide'}),
  },
  {
    id: 'tui',
    label: translate({id: 'homepage.shot.tui.label', message: 'Full-screen mode'}),
    title: translate({id: 'homepage.shot.tui.title', message: 'Keep the catalog, editor, and results in view'}),
    detail:
      translate({id: 'homepage.shot.tui.detail', message: 'camus-cli --tui shows the catalog, the SQL editor, and the results on one screen.'}),
    light: '/img/screenshots/tui.webp',
    dark: '/img/screenshots/tui.webp',
    link: '/docs/camus-cli#full-screen-mode',
    linkLabel: translate({id: 'homepage.shot.tui.linkLabel', message: 'Read about full-screen mode'}),
  },
];

// A link between two nodes. One packet travels in each direction.
function DataBeam({className}) {
  return (
    <div className={clsx(styles.dataBeam, className)} aria-hidden="true">
      <span className={styles.beamLink} />
      <span className={styles.beamPacketOut} />
      <span className={styles.beamPacketBack} />
    </div>
  );
}

// The cluster animation in index.module.css stops the right node, then brings it back.
const pyramids = [
  {id: 'top', className: styles.pyramidTop},
  {id: 'left', className: styles.pyramidLeft},
  {id: 'right', className: styles.pyramidRight, canStop: true},
];

function PyramidNetwork({className}) {
  const pyramidUrl = useBaseUrl('/img/pyramid.png');
  const networkRef = useRef(null);
  const pyramidRefs = useRef([]);
  const [isAssembling, setIsAssembling] = useState(false);

  return (
    <div
      ref={networkRef}
      className={clsx(styles.pyramidNetwork, className, isAssembling && styles.pyramidAssembling)}
      role="group"
      aria-label={translate({
        id: 'homepage.network.ariaLabel',
        message: 'Three database nodes that replicate writes and continue when one node stops',
      })}>
      <DataBeam className={styles.dataBeamLeft} />
      <DataBeam className={styles.dataBeamRight} />
      <DataBeam className={styles.dataBeamBase} />
      {pyramids.map((pyramid, index) => (
        <div className={clsx(styles.pyramidNode, pyramid.className)} key={pyramid.id} aria-hidden="true">
          <span className={styles.nodeRing} />
          <img
            ref={(node) => { pyramidRefs.current[index] = node; }}
            className={styles.pyramidImage}
            src={pyramidUrl}
            alt=""
          />
          {/* Copies of the artwork: a bright copy for a write, a dark copy for a stopped node. */}
          <img className={styles.nodeGlow} src={pyramidUrl} alt="" />
          {pyramid.canStop && <img className={styles.nodeDown} src={pyramidUrl} alt="" />}
          <span className={styles.nodeRequest} />
        </div>
      ))}
      <PyramidEntrance targetRefs={pyramidRefs} networkRef={networkRef} onActiveChange={setIsAssembling} />
    </div>
  );
}

function HomepageHeader() {
  const [activeIndex, setActiveIndex] = useState(0);
  // Rotation starts after hydration, so the timer and the progress bar start together.
  const [autoRotate, setAutoRotate] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [hasFocus, setHasFocus] = useState(false);
  const activeMessage = heroMessages[activeIndex];
  const isRotating = autoRotate && !isHovered && !hasFocus;

  useEffect(() => {
    // Visitors who ask for reduced motion change the message with the pager only.
    setAutoRotate(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }, []);

  useEffect(() => {
    if (!isRotating) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        setActiveIndex((index) => (index + 1) % heroMessages.length);
      }
    }, HERO_ROTATION_MS);
    return () => window.clearInterval(timer);
  }, [isRotating]);

  // A visitor who picks a message keeps it: the rotation stops.
  const selectMessage = (index) => {
    setActiveIndex(index);
    setAutoRotate(false);
  };

  return (
    <header className={styles.heroBanner}>
      <div className={styles.heroClouds} aria-hidden="true" />
      <div className="container">
        <div className={styles.heroLayout}>
          <div
            className={styles.heroCopy}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') {
                setIsHovered(true);
              }
            }}
            onPointerLeave={() => setIsHovered(false)}
            onFocus={() => setHasFocus(true)}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setHasFocus(false);
              }
            }}>
            <div className={styles.eyebrowRow}>
              <span className={styles.eyebrow}>
                <Translate id="homepage.hero.eyebrow">Open-source distributed SQL</Translate>
              </span>
            </div>
            <div className={styles.heroMessages} aria-live={autoRotate ? 'off' : 'polite'}>
              {heroMessages.map((message, index) => {
                const isActive = index === activeIndex;
                // Only the visible title is the page heading.
                const Title = isActive ? 'h1' : 'p';
                return (
                  <div
                    className={clsx(styles.heroMessage, isActive && styles.heroMessageActive)}
                    key={message.id}
                    aria-hidden={!isActive}>
                    <Title className={styles.title}>{message.title}</Title>
                    <p className={styles.subtitle}>{message.subtitle}</p>
                  </div>
                );
              })}
            </div>
            <div
              className={styles.heroPager}
              role="group"
              aria-label={translate({id: 'homepage.hero.pager.ariaLabel', message: 'Hero messages'})}
              style={{'--hero-rotation': `${HERO_ROTATION_MS}ms`}}>
              {heroMessages.map((message, index) => {
                const isActive = index === activeIndex;
                return (
                  <button
                    className={clsx(
                      styles.heroPagerItem,
                      isActive && styles.heroPagerItemActive,
                      isActive && isRotating && styles.heroPagerItemRunning,
                    )}
                    key={message.id}
                    type="button"
                    aria-label={translate(
                      {id: 'homepage.hero.pager.itemAriaLabel', message: 'Show message {index} of {count}: {title}'},
                      {index: index + 1, count: heroMessages.length, title: message.title},
                    )}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => selectMessage(index)}>
                    <span />
                  </button>
                );
              })}
            </div>
            <div className={styles.buttons}>
              <Link className={clsx('button button--lg', styles.playgroundAction)} to="/playground">
                <Translate id="homepage.hero.tryInBrowser">Try in browser</Translate>
              </Link>
              <Link className="button button--primary button--lg" to="/docs/intro">
                <Translate id="homepage.hero.installLocally">Install locally</Translate>
              </Link>
              <Link className={styles.secondaryAction} to={activeMessage.link}>
                <Translate id="homepage.hero.seeHowItWorks">See how it works</Translate> <span aria-hidden="true">→</span>
              </Link>
            </div>
            <p className={styles.statusNote}>
              <span className={styles.statusDot} aria-hidden="true" />
              <span className={styles.statusText}>
                <Translate
                  id="homepage.hero.status.faultTested"
                  values={{
                    caraxesLink: (
                      <Link className={styles.statusLink} href="https://github.com/camusdb/camusdb-caraxes">
                        <Translate id="homepage.hero.status.faultTested.link">Fault-tested with Caraxes</Translate>
                      </Link>
                    ),
                  }}>
                  {'{caraxesLink} and the Elle checker from Jepsen'}
                </Translate>
              </span>
              <span aria-hidden="true">·</span>
              <span className={styles.statusText}>
                <Translate
                  id="homepage.hero.status.production"
                  values={{
                    productionLink: (
                      <Link className={styles.statusLink} to="/blog/camusdb-in-production-at-bacon-games">
                        <Translate id="homepage.hero.status.production.link">Used in production</Translate>
                      </Link>
                    ),
                  }}>
                  {'{productionLink}, some features are young'}
                </Translate>
              </span>
            </p>
          </div>
          <PyramidNetwork className={styles.heroNetwork} />
        </div>

        <div
          className={styles.proofGrid}
          aria-label={translate({id: 'homepage.proof.ariaLabel', message: 'CamusDB highlights'})}>
          {heroProofs.map((proof) => (
            <div className={styles.proofItem} key={proof.title}>
              <span className={styles.proofMark} aria-hidden="true">✓</span>
              <div>
                <strong>{proof.title}</strong>
                <span>{proof.detail}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </header>
  );
}

function OutcomeSection() {
  return (
    <section className={styles.outcomes}>
      <div className="container">
        <div className={styles.sectionIntro}>
          <p className={styles.sectionEyebrow}>
            <Translate id="homepage.outcome.eyebrow">Benefits</Translate>
          </p>
          <Heading as="h2">
            <Translate id="homepage.outcome.heading">Four practical reasons to explore CamusDB</Translate>
          </Heading>
        </div>
        <div className={styles.outcomeGrid}>
          {outcomes.map((outcome) => (
            <article className={styles.outcomeCard} key={outcome.title}>
              <span className={styles.outcomeLabel}>{outcome.label}</span>
              <Heading as="h3">{outcome.title}</Heading>
              <p>{outcome.detail}</p>
              <div className={styles.cardLinks}>
                <Link to={outcome.link}>{outcome.linkLabel} <span aria-hidden="true">→</span></Link>
                {outcome.secondaryLink && (
                  <Link to={outcome.secondaryLink}>
                    {outcome.secondaryLinkLabel} <span aria-hidden="true">→</span>
                  </Link>
                )}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function FamiliarSqlSection() {
  const [activeExampleId, setActiveExampleId] = useState(sqlExamples[0].id);
  const activeExample =
    sqlExamples.find((example) => example.id === activeExampleId) ?? sqlExamples[0];

  return (
    <section className={styles.sqlSection}>
      <div className="container">
        <div className={styles.sqlGrid}>
          <div className={styles.sqlCopy}>
            <p className={styles.sectionEyebrow}>
              <Translate id="homepage.sql.eyebrow">See it in SQL</Translate>
            </p>
            <Heading as="h2">
              <Translate id="homepage.sql.heading">Explore real CamusDB workflows</Translate>
            </Heading>
            <p className={styles.exampleSummary}>{activeExample.detail}</p>
            <div className={styles.exampleTabs} role="tablist"
              aria-label={translate({id: 'homepage.sql.tabs.ariaLabel', message: 'SQL examples'})}>
              {sqlExamples.map((example) => {
                const isActive = example.id === activeExample.id;
                return (
                  <button
                    className={clsx(styles.exampleTab, isActive && styles.exampleTabActive)}
                    id={`sql-tab-${example.id}`}
                    key={example.id}
                    type="button"
                    role="tab"
                    aria-controls={`sql-panel-${example.id}`}
                    aria-selected={isActive}
                    onClick={() => setActiveExampleId(example.id)}>
                    {example.label}
                  </button>
                );
              })}
            </div>
            <Link className={styles.exampleLink} to={activeExample.link}>
              {activeExample.linkLabel} <span aria-hidden="true">→</span>
            </Link>
          </div>
          <div
            className={styles.sqlSnippet}
            id={`sql-panel-${activeExample.id}`}
            role="tabpanel"
            aria-labelledby={`sql-tab-${activeExample.id}`}>
            <div className={styles.exampleHeader}>
              <i className={styles.windowDots} aria-hidden="true" />
              <strong>{activeExample.title}</strong>
              <span>{activeExample.label}</span>
            </div>
            <CodeBlock key={activeExample.id} language="camussql">
              {activeExample.code}
            </CodeBlock>
          </div>
        </div>
      </div>
    </section>
  );
}

function ScreenshotGallery() {
  const [activeShotId, setActiveShotId] = useState(screenshots[0].id);
  const {withBaseUrl} = useBaseUrlUtils();

  return (
    <section className={styles.gallerySection}>
      <div className="container">
        <div className={styles.sectionIntro}>
          <p className={styles.sectionEyebrow}>
            <Translate id="homepage.shot.eyebrow">See the tools</Translate>
          </p>
          <Heading as="h2">
            <Translate id="homepage.shot.heading">Query and operate from the browser or the terminal</Translate>
          </Heading>
        </div>
        <div
          className={styles.galleryTabs}
          role="tablist"
          aria-label={translate({id: 'homepage.shot.tabs.ariaLabel', message: 'Screenshots'})}>
          {screenshots.map((shot) => {
            const isActive = shot.id === activeShotId;
            return (
              <button
                className={clsx(styles.exampleTab, isActive && styles.exampleTabActive)}
                id={`shot-tab-${shot.id}`}
                key={shot.id}
                type="button"
                role="tab"
                aria-controls={`shot-panel-${shot.id}`}
                aria-selected={isActive}
                onClick={() => setActiveShotId(shot.id)}>
                {shot.label}
              </button>
            );
          })}
        </div>
        {screenshots.map((shot, index) => (
          <figure
            className={styles.galleryPanel}
            id={`shot-panel-${shot.id}`}
            key={shot.id}
            role="tabpanel"
            aria-labelledby={`shot-tab-${shot.id}`}
            hidden={shot.id !== activeShotId}>
            <ThemedImage
              className={styles.galleryImage}
              alt={`${shot.label}: ${shot.title}`}
              loading={index === 0 ? 'eager' : 'lazy'}
              sources={{light: withBaseUrl(shot.light), dark: withBaseUrl(shot.dark)}}
            />
            <figcaption className={styles.galleryCaption}>
              <div>
                <strong>{shot.title}</strong>
                <span>{shot.detail}</span>
              </div>
              <Link to={shot.link}>
                {shot.linkLabel} <span aria-hidden="true">→</span>
              </Link>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}

function FinalCallToAction() {
  return (
    <section className={styles.finalCta}>
      <div className={clsx('container', styles.finalCtaInner)}>
        <div>
          <p className={styles.sectionEyebrow}>
            <Translate id="homepage.cta.eyebrow">Evaluate it for yourself</Translate>
          </p>
          <Heading as="h2">
            <Translate id="homepage.cta.heading">See whether CamusDB fits your use case</Translate>
          </Heading>
          <p>
            <Translate
              id="homepage.cta.body"
              values={{
                operatorLink: (
                  <Link to="/docs/kubernetes-operator">
                    <Translate id="homepage.cta.body.operatorLink">Kubernetes Operator</Translate>
                  </Link>
                ),
              }}>
              {'Run the server locally from NuGet or Docker, or deploy a cluster with the {operatorLink}. Then follow the tutorial and review the current scope.'}
            </Translate>
          </p>
        </div>
        <div className={styles.finalActions}>
          <Link className={clsx('button button--lg', styles.playgroundAction)} to="/playground">
            <Translate id="homepage.cta.openPlayground">Open the playground</Translate>
          </Link>
          <Link className="button button--primary button--lg" to="/docs/intro">
            <Translate id="homepage.cta.startTutorial">Start the tutorial</Translate>
          </Link>
          <Link to="/docs/why-camusdb#current-scope">
            <Translate id="homepage.cta.reviewScope">Review current scope</Translate>
          </Link>
        </div>
      </div>
    </section>
  );
}

export default function Home() {
  const {siteConfig} = useDocusaurusContext();
  return (
    <Layout
      title={siteConfig.title}
      description={translate({
        id: 'homepage.meta.description',
        message:
          'Explore CamusDB, an open-source distributed SQL database with partitioned writes, Serializable transactions, database branching, recoverable drops, and C# functions and triggers defined inline or loaded from assemblies.',
      })}>
      <HomepageHeader />
      <main>
        <OutcomeSection />
        <FamiliarSqlSection />
        <ScreenshotGallery />
        <FinalCallToAction />
      </main>
    </Layout>
  );
}
