#!/usr/bin/env node
/*
 * Starts the docs site in development with English and Spanish on one URL:
 *   http://localhost:3000/     English
 *   http://localhost:3000/es/  Spanish
 *
 * A Docusaurus dev server serves one locale, so this script runs two: English
 * on PORT (default 3000) and Spanish on PORT + 1. The English server forwards
 * /es/ to the Spanish one (devLocalesPlugin in docusaurus.config.js). Both
 * servers hot-reload. Ctrl+C stops both.
 *
 * Each server writes generated code to its own folder (.docusaurus for English,
 * .docusaurus-es for Spanish). With one shared folder, the second server
 * overwrites the routes and the locale of the first.
 *
 * With arguments, it runs a single `docusaurus start` with them, for example
 * `npm run start -- --locale es`.
 */
import {spawn} from 'node:child_process';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const docusaurus = path.join(root, 'node_modules', '.bin', 'docusaurus');
const args = process.argv.slice(2);

if (args.length > 0) {
  const child = spawn(docusaurus, ['start', ...args], {cwd: root, stdio: 'inherit'});
  child.on('exit', (code) => process.exit(code ?? 1));
} else {
  const enPort = Number(process.env.PORT ?? 3000);
  const esPort = enPort + 1;
  const env = {...process.env, FORCE_COLOR: '1', CAMUSDB_DOCS_DEV_ES_PORT: String(esPort)};
  delete env.PORT;

  const servers = [
    {
      label: 'es',
      args: ['start', '--locale', 'es', '--port', String(esPort), '--no-open'],
      env: {DOCUSAURUS_GENERATED_FILES_DIR_NAME: '.docusaurus-es'},
    },
    {label: 'en', args: ['start', '--port', String(enPort)], env: {}},
  ];

  console.log(`English: http://localhost:${enPort}/`);
  console.log(`Spanish: http://localhost:${enPort}/es/`);

  const children = servers.map(({label, args: cliArgs, env: serverEnv}) => {
    // stdin is ignored: if a port is in use, Docusaurus stops instead of asking.
    const child = spawn(docusaurus, cliArgs, {
      cwd: root,
      env: {...env, ...serverEnv},
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const stream of [child.stdout, child.stderr]) {
      let rest = '';
      stream.on('data', (chunk) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop();
        for (const line of lines) {
          process.stdout.write(`[${label}] ${line}\n`);
        }
      });
    }
    return child;
  });

  // When one server stops, stop the other, so a half-running site doesn't stay up.
  let stopping = false;
  for (const child of children) {
    child.on('exit', (code) => {
      if (stopping) return;
      stopping = true;
      for (const other of children) {
        if (other !== child) other.kill('SIGINT');
      }
      process.exitCode = code ?? 1;
    });
  }
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      stopping = true;
      for (const child of children) child.kill(signal);
    });
  }
}
