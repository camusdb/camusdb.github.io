/**
 * Creating a sidebar enables you to:
 - create an ordered group of docs
 - render a sidebar for each doc of that group
 - provide next/previous navigation

 The sidebars can be generated from the filesystem, or explicitly defined here.

 Create as many sidebars as you want.
 */

// @ts-check

/** @type {import('@docusaurus/plugin-content-docs').SidebarsConfig} */
const sidebars = {
  tutorialSidebar: [
    {
      type: 'category',
      label: 'Start here',
      collapsed: false,
      items: [
        'why-camusdb',
        'intro',
        'book',
        'concepts',
        {
          type: 'link',
          label: 'Playground',
          href: '/playground',
        },
        'databases',  
        'database-branching',        
        'recover-dropped-objects',
        'advanced-samples',
      ],
    },
    {
      type: 'category',
      label: 'SQL',
      collapsed: false,
      items: [
        {
          type: 'doc',
          id: 'sql',
          label: 'SQL overview',
        },
        'data-types',
        {
          type: 'doc',
          id: 'json',
          label: 'JSON documents',
        },
        {
          type: 'category',
          label: 'Schema',
          collapsed: false,
          items: [
            {
              type: 'doc',
              id: 'sql-schema',
              label: 'Tables and columns',
            },
            'sql-indexes',
            'check-constraints',
            'foreign-keys',
            'sequences',
            {
              type: 'doc',
              id: 'comment-on',
              label: 'Schema comments',
            },
          ],
        },
        {
          type: 'category',
          label: 'Writing data',
          collapsed: false,
          items: [
            {
              type: 'doc',
              id: 'sql-writes',
              label: 'Insert, update, delete',
            },
            {
              type: 'doc',
              id: 'insert-select-and-ctas',
              label: 'Copying query results',
            },
            {
              type: 'doc',
              id: 'truncate-table',
              label: 'Emptying a table',
            },
          ],
        },
        {
          type: 'category',
          label: 'Reading data',
          collapsed: false,
          items: [
            {
              type: 'doc',
              id: 'sql-queries',
              label: 'SELECT',
            },
            'joins-and-subqueries',
            'vector-search',
            'time-travel-reads',
            {
              type: 'doc',
              id: 'sql-fromless-select',
              label: 'SELECT without FROM',
            },
          ],
        },
        {
          type: 'category',
          label: 'Views',
          collapsed: false,
          items: [
            'views',
            'materialized-views',
          ],
        },
        {
          type: 'category',
          label: 'Functions',
          collapsed: true,
          items: [
            {
              type: 'doc',
              id: 'functions',
              label: 'Overview',
            },
            'functions-session',
            'functions-string',
            'functions-bytes',
            'functions-math',
            'functions-hash',
            'functions-datetime',
            {
              type: 'doc',
              id: 'functions-set-returning',
              label: 'Set-returning functions',
            },
            'functions-json',
            'functions-regex',
            'functions-conversion',
            'functions-null',
            'functions-uuid',
            'functions-object-id',
            'functions-array',
          ],
        },
        {
          type: 'doc',
          id: 'csharp-extensions',
          label: 'C# extensions',
        },
        {
          type: 'doc',
          id: 'sql-transactions',
          label: 'Transactions in SQL',
        },
        {
          type: 'category',
          label: 'Query performance',
          collapsed: false,
          items: [
            'query-planning',
            {
              type: 'doc',
              id: 'explain',
              label: 'EXPLAIN',
            },
            {
              type: 'doc',
              id: 'show-statistics',
              label: 'SHOW STATISTICS',
            },
            {
              type: 'doc',
              id: 'query-result-cache',
              label: 'Result cache',
            },
            {
              type: 'doc',
              id: 'query-result-cache-internals',
              label: 'Result cache internals',
            },
            {
              type: 'doc',
              id: 'query-activity',
              label: 'Query activity',
            },
            {
              type: 'doc',
              id: 'sql-routing-advice',
              label: 'SQL routing advice',
            },
            {
              type: 'doc',
              id: 'distributed-queries',
              label: 'Distributed queries',
            },
            {
              type: 'doc',
              id: 'show-ranges',
              label: 'SHOW RANGES',
            },
          ],
        },
        {
          type: 'doc',
          id: 'prepared-statements',
          label: 'Parameters and prepared statements',
        },
        {
          type: 'doc',
          id: 'sql-inspection',
          label: 'Inspecting the database',
        },
        'best-practices'
      ],
    },
    {
      type: 'category',
      label: 'Operations',
      collapsed: false,
      items: [
        {
          type: 'category',
          label: 'Transactions',
          collapsed: false,
          items: [
            {
              type: 'doc',
              id: 'serializable-transactions',
              label: 'Transactions and isolation',
            },
            {
              type: 'doc',
              id: 'serializable-retries',
              label: 'Retries and conflicts',
            },
            'transaction-limits',
            'transaction-priority',
            'distributed-transactions',
          ],
        },
        {
          type: 'category',
          label: 'Deployment',
          collapsed: false,
          items: [
            'server-installation',
            'cluster',
            'growing-a-one-node-cluster',
            'kubernetes-operator',
            'key-range-sharding',
            'configuration',
            {
              type: 'doc',
              id: 'settings-reference',
              label: 'Settings reference',
            },
            {
              type: 'doc',
              id: 'runtime-cluster-settings',
              label: 'Runtime cluster settings',
            },
            {
              type: 'doc',
              id: 'sql-authentication',
              label: 'Authentication and authorization',
            },
            {
              type: 'doc',
              id: 'backup-and-restore',
              label: 'Backup and restore',
            },
            {
              type: 'doc',
              id: 'logical-dump-and-reimport',
              label: 'Logical dump and reimport',
            },
          ],
        },
        {
          type: 'category',
          label: 'Background jobs',
          collapsed: false,
          items: [
            'automatic-analyze',
            'row-level-ttl',
          ],
        },
        {
          type: 'category',
          label: 'Monitoring',
          collapsed: false,
          items: [
            'performance-diagnostics',
            'operator-dashboard',
            'engine-stats',
            {
              type: 'doc',
              id: 'node-stats',
              label: 'Node resource stats',
            },
            'slow-query-log',
            'statement-stats',
            'index-usage',
            {
              type: 'doc',
              id: 'show-variables',
              label: 'SHOW VARIABLES',
            },
          ],
        },
      ],
    },
    {
      type: 'category',
      label: 'Internals',
      collapsed: true,
      items: [
        'engineering-manifesto',
        'architecture',
        'connection-model',
        {
          type: 'category',
          label: 'Storage and durability',
          collapsed: false,
          items: [
            'storage',
            'wal-recovery',
            'spill-to-disk',
          ],
        },
        {
          type: 'category',
          label: 'Execution and concurrency',
          collapsed: false,
          items: [
            'query-planner-internals',
            'transactions-locking-internals',
            'distributed-schema',
            {
              type: 'doc',
              id: 'plan-quality-testing',
              label: 'Plan quality testing',
            },
          ],
        },
      ],
    },
    {
      type: 'category',
      label: 'Reference',
      collapsed: false,
      items: [
        'browser-playground',
        'mcp-server',
        'agent-skills',
        'web-console',
        'camus-cli',        
        'camus-dump',
        {
          type: 'category',
          label: '.NET',
          collapsed: false,
          items: [
            'dotnet-driver',
            'dapper',
            'ef-core',
          ],
        },
        {
          type: 'category',
          label: 'TypeScript',
          collapsed: false,
          items: [
            {
              type: 'doc',
              id: 'typescript-connector',
              label: 'TypeScript driver',
            },
            'prisma',
          ],
        },
        'python-driver',
        'aspire',
        'testcontainers',
        'workload-utility',
        'caraxes',
        'error-codes',
        {
          type: 'category',
          label: 'Protocol reference',
          collapsed: true,
          items: [
            {type: 'doc', id: 'http-api', label: 'HTTP/JSON protocol'},
            {type: 'doc', id: 'grpc-api', label: 'gRPC protocol'},
          ],
        },
      ],
    },
  ],
};

export default sidebars;
