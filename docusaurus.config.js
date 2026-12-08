// @ts-check
// `@type` JSDoc annotations allow editor autocompletion and type checking
// (when paired with `@ts-check`).
// There are various equivalent ways to declare your Docusaurus config.
// See: https://docusaurus.io/docs/api/docusaurus-config

import fs from 'node:fs/promises';
import path from 'node:path';
import camusTheme from './src/prism/camusTheme.js';

// The Google Fonts subsets of JetBrains Mono leave out box-drawing characters,
// arrows, and triangles. Query results in code blocks draw their tables with
// box-drawing characters. Without the extra subset below, the browser takes
// these characters from a fallback font with a different width (Consolas on
// Windows), and the table borders don't line up with the rows.
const codePointRange = (first, last) =>
  Array.from({length: last - first + 1}, (_, i) => String.fromCodePoint(first + i)).join('');
const monoSymbols =
  codePointRange(0x2500, 0x257f) + // box drawing
  codePointRange(0x2190, 0x2199) + // arrows
  '▲▶▼◀'; // triangles

// Docusaurus copies static/ into the output of each locale. The playground
// loads its engine from /playground-engine/, and docs/book.md links to /book/,
// so a locale under its own path, such as /es/, does not need these copies.
// A single-locale build (`docusaurus build --locale es`) is served from the
// root and keeps them.
const ROOT_ONLY_STATIC_DIRS = ['book', 'playground-engine'];

function rootOnlyStaticPlugin() {
  return {
    name: 'root-only-static',
    async postBuild({outDir, baseUrl, i18n}) {
      if (!baseUrl.endsWith(`/${i18n.currentLocale}/`)) {
        return;
      }
      await Promise.all(
        ROOT_ONLY_STATIC_DIRS.map((dir) =>
          fs.rm(path.join(outDir, dir), {recursive: true, force: true}),
        ),
      );
    },
  };
}

// DOCUSAURUS_GENERATED_FILES_DIR_NAME changes the folder for generated code, for
// example to .docusaurus-es in scripts/start.mjs. The webpack disk cache stores
// paths into that folder, but Docusaurus gives the cache the same name for every
// folder. With a shared cache, a later build fails with "Module not found" when
// the other folder is deleted. Each non-default folder gets its own cache here.
function generatedDirCachePlugin(context) {
  const dirName = path.basename(context.generatedFilesDir);
  return {
    name: 'generated-dir-cache',
    configureWebpack(config) {
      if (dirName === '.docusaurus' || !config.cache || typeof config.cache !== 'object') {
        return {};
      }
      return {cache: {name: `${config.cache.name}-${dirName}`}};
    },
  };
}

// A Docusaurus dev server serves one locale. `npm run start` (scripts/start.mjs)
// runs one dev server per locale and sets CAMUSDB_DOCS_DEV_ES_PORT. The
// English server forwards /es/ to the Spanish server, so both languages and
// the language menu work on one URL. The Spanish hot-reload socket uses
// /es/ws, so that it goes through the same forward.
function devLocalesPlugin(context) {
  const esPort = process.env.CAMUSDB_DOCS_DEV_ES_PORT;
  return {
    name: 'dev-locales',
    configureWebpack(_config, isServer) {
      if (!esPort || isServer) {
        return {};
      }
      if (context.i18n.currentLocale === 'es') {
        return {
          devServer: {
            client: {webSocketURL: {pathname: '/es/ws'}},
            webSocketServer: {type: 'ws', options: {path: '/es/ws'}},
          },
        };
      }
      return {
        devServer: {
          proxy: [
            {
              context: (pathname) => pathname === '/es' || pathname.startsWith('/es/'),
              target: `http://localhost:${esPort}`,
              ws: true,
            },
          ],
        },
      };
    },
  };
}

/** @type {import('@docusaurus/types').Config} */
const config = {
  title: 'CamusDB',
  tagline: 'Open-source SQL distributed database',
  favicon: 'img/favicon.ico',

  // Set the production url of your site here
  url: 'https://camusdb.github.io',
  // Set the /<baseUrl>/ pathname under which your site is served
  // For GitHub pages deployment, it is often '/<projectName>/'
  baseUrl: '/',
  trailingSlash: true,

  // GitHub pages deployment config.
  // If you aren't using GitHub pages, you don't need these.
  organizationName: 'camusdb', // Usually your GitHub org/user name.
  projectName: 'docs', // Usually your repo name.

  onBrokenLinks: 'throw',
  markdown: {
    mermaid: true,
    hooks: {
      onBrokenMarkdownLinks: 'warn',
    },
  },
  themes: ['@docusaurus/theme-mermaid'],

  stylesheets: [
    'https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,400;0,500;0,600;1,400&display=swap',
    `https://fonts.googleapis.com/css2?family=JetBrains+Mono:ital,wght@0,400;0,500;0,600;1,400&text=${encodeURIComponent(monoSymbols)}&display=swap`,
  ],

  // English is served from the root and Spanish from /es/. A page with no
  // Spanish file in i18n/es/ shows the English text, with a notice. To see the
  // translation status, run `python3 scripts/translation-status.py`.
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'es'],
    localeConfigs: {
      en: {label: 'English', htmlLang: 'en'},
      es: {label: 'Español', htmlLang: 'es'},
    },
  },

  headTags: [
    {
      tagName: 'meta',
      attributes: {
        name: 'algolia-site-verification',
        content: 'CCAE52A1C7A7537A',
      },
    },
    {
      tagName: 'meta',
      attributes: {
        name: 'google-site-verification',
        content: 'AQsqzw7OZO96ezK1TSD9OX4bGaznkyiGh64Ru9-n5yM',
      },
    },
  ],

  plugins: [
    rootOnlyStaticPlugin,
    generatedDirCachePlugin,
    devLocalesPlugin,
    [
      '@docusaurus/plugin-client-redirects',
      {
        redirects: [
          // Merged into the SELECT and joins pages during the SQL section rewrite.
          {from: '/docs/query-features', to: '/docs/sql-queries'},
          {from: '/docs/set-operations', to: '/docs/sql-queries'},
          // Folded into the SQL overview.
          {from: '/docs/sql-comments', to: '/docs/sql'},
          // Merged into the prepared statements page.
          {from: '/docs/sql-parameters', to: '/docs/prepared-statements'},
          // Merged into the date/time functions page.
          {from: '/docs/functions-date-patterns', to: '/docs/functions-datetime'},
          // Folded into the cluster page during the operations section rewrite.
          {from: '/docs/multi-active-availability', to: '/docs/cluster'},
        ],
      },
    ],
  ],

  presets: [
    [
      'classic',
      /** @type {import('@docusaurus/preset-classic').Options} */
      ({
        docs: {
          sidebarPath: './sidebars.js',
          editUrl:
            'https://github.com/camusdb/camusdb.github.io/tree/main/',
          // A translated page links to its file in i18n/<locale>/.
          editLocalizedFiles: true,
        },
        blog: {
          showReadingTime: true,
          editUrl:
            'https://github.com/camusdb/camusdb.github.io/tree/main/',
          editLocalizedFiles: true,
        },
        theme: {
          customCss: './src/css/custom.css',
        },
      }),
    ],
  ],

  themeConfig:
    /** @type {import('@docusaurus/preset-classic').ThemeConfig} */
    ({
      image: 'img/camusdb-social-card.png',
      docs: {
        sidebar: {
          hideable: true,
        },
      },
      algolia: {
        appId: 'SPBBUBI3JT',
        // Search-only key. Safe to commit; never put the crawler key here.
        apiKey: '4bce7f90e4896c3f699731e08db06a09',
        indexName: 'camusdb_github_io_spbbubi3jt_pages',
        // Filters results by the language of the page (language:en or
        // language:es). The docs are unversioned, so the docusaurus_tag filter
        // matches every record.
        contextualSearch: true,
      },
      navbar: {
        title: 'CamusDB',
        logo: {
          alt: 'CamusDB logo',
          src: 'img/camusdb-logo.png',
        },
        items: [
          {
            type: 'docSidebar',
            sidebarId: 'tutorialSidebar',
            position: 'left',
            label: 'Docs',
          },
          {
            to: '/docs/why-camusdb',
            label: 'Why CamusDB?',
            position: 'left',
          },
          {
            to: '/blog',
            label: 'Blog',
            position: 'left',
          },
          {
            to: '/playground',
            label: 'Playground',
            position: 'left',
          },
          {
            type: 'localeDropdown',
            position: 'right',
          },
          {
            href: 'https://github.com/camusdb/camusdb',
            label: 'GitHub',
            position: 'right',
          },
        ],
      },
      footer: {
        style: 'dark',
        links: [
          {
            title: 'Get started',
            items: [
              {label: 'Install CamusDB', to: '/docs/intro'},
              {label: 'Why CamusDB?', to: '/docs/why-camusdb'},
              {label: 'Try it in the browser', to: '/playground'},
              {label: 'Kubernetes Operator', to: '/docs/kubernetes-operator'},
              {label: 'Architecture', to: '/docs/architecture'},
            ],
          },
          {
            title: 'Features',
            items: [
              {label: 'Serializable transactions', to: '/docs/serializable-transactions'},
              {label: 'Cluster mode', to: '/docs/cluster'},
              {label: 'Query planning', to: '/docs/query-planning'},
              {label: 'Database branching', to: '/docs/database-branching'},
              {label: 'Time-travel reads', to: '/docs/time-travel-reads'},
              {label: 'Vector search', to: '/docs/vector-search'},
            ],
          },
          {
            title: 'Connect',
            items: [
              {label: '.NET driver', to: '/docs/dotnet-driver'},
              {label: 'EF Core provider', to: '/docs/ef-core'},
              {label: 'TypeScript connector', to: '/docs/typescript-connector'},
              {label: 'Python driver', to: '/docs/python-driver'},
              {label: 'HTTP API', to: '/docs/http-api'},
              {label: 'MCP server', to: '/docs/mcp-server'},
            ],
          },
          {
            title: 'Project',
            items: [
              {label: 'GitHub', href: 'https://github.com/camusdb/camusdb'},
              {label: 'Caraxes fault tests', to: '/docs/caraxes'},
              {label: 'Blog', to: '/blog'},
            ],
          },
        ],
        copyright: `Copyright © 2021-${new Date().getFullYear()} CamusDB.`,
      },
      // Colors per color mode live in src/theme/Mermaid/index.js.
      mermaid: {
        theme: {light: 'base', dark: 'base'},
        options: {
          // Flat boxes without the drop shadows of the 'neo' look.
          look: 'classic',
          // Keep short node labels on one line.
          // The extra margin keeps a subgraph title clear of its first node.
          flowchart: {padding: 16, wrappingWidth: 220, subGraphTitleMargin: {top: 6, bottom: 10}},
          // Narrow, wrapped sequence diagrams keep their text legible when
          // scaled to the content column.
          sequence: {
            wrap: true,
            width: 130,
            actorMargin: 40,
            mirrorActors: false,
            actorFontSize: 15,
            messageFontSize: 15,
            noteFontSize: 14,
          },
        },
      },
      prism: {
        theme: camusTheme,
        darkTheme: camusTheme,
        additionalLanguages: ['bash', 'csharp', 'json'],
      },
    }),
};

export default config;
