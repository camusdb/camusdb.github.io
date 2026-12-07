# Spanish translation guide

This guide covers the Spanish (`es`) translation of the CamusDB docs site. The
terms and the vocabulary come from the Spanish edition of the CamusDB book, and
the author approved them. Use them in docs pages and in UI text.

## Files

| What | English source | Spanish file |
| --- | --- | --- |
| A docs page | `docs/<page>.md` | `i18n/es/docusaurus-plugin-content-docs/current/<page>.md` |
| Sidebar labels | `sidebars.js` | `i18n/es/docusaurus-plugin-content-docs/current.json` |
| Navbar and footer | `docusaurus.config.js` | `i18n/es/docusaurus-theme-classic/navbar.json`, `footer.json` |
| Blog title and description | `docusaurus.config.js` | `i18n/es/docusaurus-plugin-content-blog/options.json` |
| Text in React code (`translate()`, `<Translate>`) | `src/` | `i18n/es/code.json` |

A page with no Spanish file shows the English text under `/es/`, with a notice
at the top. This means that you can translate one page at a time.

After you add a `translate()` call or a `<Translate>` element in `src/`, run
`npm run write-translations -- --locale es`. It adds the new IDs to
`i18n/es/code.json` with the English text, and it keeps the translations that
are already there. Then translate the new entries. It also adds the
`copyright` entry back to `i18n/es/docusaurus-theme-classic/footer.json`.
Delete that entry, because `docusaurus.config.js` computes the year at build
time and a copy in the JSON file keeps the year fixed.

## Translate a page

1. Make sure that each heading of the English page has an explicit ID, such as
   `## Create a sequence {#create-a-sequence}`. If a heading has none, run
   `npx docusaurus write-heading-ids . docs/<page>.md`. Don't do this for
   `docs/why-camusdb.md`: in its Spanish file, add the IDs that the English
   headings get from their text. `--check` (step 3) shows them.
2. Copy the English page to the Spanish path, and translate it. Translate the
   `title`, `sidebar_label`, and `description` front matter, and keep the other
   front matter keys.
3. Run `python3 scripts/translation-status.py --check docs/<page>.md`. It
   compares the code blocks and the heading IDs with the English page. It also
   reports the Spanish words that this guide replaces with an English term,
   words used only in Spain, "usted", dashes used as punctuation, and lines
   that look like English. A line marked `check` is correct in some senses
   only: read it and decide.
4. Run `python3 scripts/translation-status.py --mark docs/<page>.md`. It writes
   `translation_source` to the front matter of the Spanish page. This records
   the English text that the translation matches.
5. Look at the page with `npm run start`, at http://localhost:3000/es/.

## Update a page

`python3 scripts/translation-status.py` lists the translated pages. A `stale`
page has an English page that changed after the translation. Run
`python3 scripts/translation-status.py --diff docs/<page>.md` to see the
English changes, apply them to the Spanish page, then run `--check` and
`--mark` again.

## Voice

- Write neutral Latin American Spanish, and address the reader as "tú". Avoid
  regional slang and words used only in Spain ("computadora", not "ordenador";
  "archivo", not "fichero").
- Keep the voice of the English page: short sentences, the active voice, and
  plain words. Don't make the Spanish more formal or longer than it needs to be.
- Translate the facts of the English page, and add or remove none. The English
  page is the source. If you find an error, fix the English page first. For
  example, don't add a note that a video is in English.
- Use Spanish punctuation, with opening marks (¿ ¡), and no em dashes.

## What not to translate

- Code, SQL keywords, identifiers, table and column names, setting names, error
  codes, command output, and file paths.
- Notation in `text` code blocks, such as the invariants `balance >= 0` and
  `one seat -> one reservation` on the why-camusdb page.
- Link targets. A link such as `/docs/cluster` gets the `/es/` prefix
  automatically.
- The keyword of an admonition, such as `:::note`. The theme translates its
  title.
- The labels of tools that have no Spanish interface, such as the Web Console
  buttons **Run statement**, **Run script**, and **Configure**.
- Language names in a list of languages, such as the table on the book page.
  Each language keeps its own name: "English", "Español".

Use the title of the Spanish edition when a page names the book:
*CamusDB: De PostgreSQL y MySQL al SQL distribuido*.

Translate the comments inside code blocks, the labels of Mermaid diagrams, and
the `label`, `sub`, `center`, and `title` props of the `ArchDiagram` and
`ReplicaRing` diagrams. When a page names a UI control, such as the **Run**
button of the playground, use its Spanish label from `i18n/es/code.json`.

## Terms

Use one term for one concept. The table gives the Spanish term for each concept.

| Concept | English term | Spanish term |
| --- | --- | --- |
| The product | CamusDB | CamusDB |
| Its SQL dialect | CamusDB SQL | SQL de CamusDB |
| One server process | node | nodo |
| A group of nodes | cluster | clúster |
| One node, no peers | standalone mode | modo standalone |
| Unit of replication | partition | partición |
| A node's copy of a partition | replica | réplica |
| Consensus algorithm | Raft | Raft |
| The replica that orders writes | leader | líder |
| Other replicas | follower | follower |
| More than half the voters | majority (quorum) | mayoría (quórum) |
| Non-voting replica | learner | learner |
| Voting replica | voter | votante |
| Keys that share a prefix | key space | espacio de claves |
| Continuous part of a key space | range | rango |
| Run of keys between bounds | span | span |
| Placement by hash | hash routing | enrutamiento por hash |
| Placement by key order | key-range sharding | sharding por rangos de claves |
| Write-ahead log | write-ahead log (WAL) | write-ahead log (WAL) |
| Multiversion concurrency control | MVCC | MVCC |
| Stored version of a key | revision | revisión |
| Hybrid logical clock | hybrid logical clock (HLC) | reloj lógico híbrido (HLC) |
| Atomic commit protocol | two-phase commit (2PC) | commit en dos fases (2PC) |
| Provisional write and lock | write intent | write intent |
| A claim that expires | lease | lease |
| Retry the whole transaction | retry from `BEGIN` | reintentar desde `BEGIN` |
| A copy-on-write fork | database branch | rama de base de datos |
| Reads of the past | time-travel read | lectura histórica (*time travel*) |
| A dropped object kept for recovery | orphan | objeto huérfano |
| Bring an orphan back | relink | revincular (`RELINK`) |
| Fault injection tool | Caraxes | Caraxes |
| C# code in the server | C# extension | extensión de C# |
| Busy key that limits throughput | hot spot, hot row | hot spot, hot row |
| Operations per second | throughput | throughput |
| A configuration value | setting | ajuste (the page: "referencia de ajustes") |
| The value used when none is given | default | valor por defecto, por defecto |
| Give a new name | rename | cambiar el nombre |
| A SQL command | statement | sentencia |
| A read request in SQL | query | consulta |
| A product capability | feature | funcionalidad |
| A client call | request | solicitud |
| Something that stops working | failure | fallo |
| Can run again after a conflict | retryable | reintentable |
| A new row that matches a query | phantom | fantasma |
| Read of uncommitted data | dirty read | lectura sucia |
| A write that another write overwrites | lost update | actualización perdida |
| Locks by mode | read lock, range lock, shared lock | lock de lectura, lock de rango, lock compartido |
| Time allowed for a wait | wait budget | presupuesto de espera |
| Token for read-your-writes | causal token | token causal |
| State that the database decides | authoritative state | estado autoritativo |
| The `` ` `` quote character | backticks | acentos graves |
| Items for sale | stock | inventario |
| Index with extra columns | covering index | índice de cobertura |
| Generated key column | identity column | columna de identidad |
| Rule on rows | constraint, foreign key | restricción, clave foránea |
| A printed summary | report | reporte |
| A table, view, or subquery in `FROM` | source | origen (el) |
| The unique index that `ON CONFLICT` uses | conflict target | destino del conflicto |
| An index on an expression | expression index | índice de expresiones |
| Recompute a materialized view | refresh | refrescar; the noun: el refresh |
| A limit on what is supported | restriction | limitación (not "restricción", which is a constraint) |
| Compute an aggregate | aggregate | calcular agregados (not "agregar", which means "add") |
| The API names | HTTP API, gRPC API | API HTTP, API gRPC |
| A process or a node stops suddenly | crash | caída |
| Apply the log again at startup | replay | reproducir el log |
| The steps of a request in the server | read path, write path, commit path | camino de lectura, de escritura, de commit ("ruta" is a file path) |
| Ordered values in one value | array | array |
| A marker for a parameter value | placeholder | placeholder |
| Break a range in two | range split | división de rango, dividir un rango |
| Remove old log entries or versions | compaction | compactación |
| A hash that identifies a query or a dataset | fingerprint | huella |
| Remove a cache entry | eviction | desalojo, desalojar |
| Add faults on purpose | fault injection | inyección de fallos |
| End an injected fault (Caraxes) | heal | sanar |
| The code that calls an API | caller | quien llama |
| Another node of the same kind | peer | par |
| A table with much traffic | busy table | tabla muy usada |
| Remove a table, an index, or a database | drop | eliminar; a dropped object: objeto eliminado |
| Remove all rows of a table | truncate, empty | vaciar (the statement stays `TRUNCATE`) |
| Stop a transaction from outside | kill | terminar (the statement stays `KILL TRANSACTION`) |
| A privilege given with `GRANT` | grant | privilegio |
| Where a setting or a privilege applies | scope | alcance |
| Not encrypted in transit | plaintext | sin cifrar ("texto plano" is a stored value that isn't hashed) |
| A parameter with a value | bound, unbound | vinculado, sin vincular |
| A branch that isn't dropped | live branch | rama viva |
| How long dropped data stays recoverable | retention window | periodo de retención |
| A part of a distributed query plan | fragment | fragmento (not a shard) |
| The time limit of a gRPC call | deadline | plazo |
| A signal that slows a sender | backpressure | contrapresión |
| Input and output | I/O | E/S |
| A UTF-16 code unit in a pair | surrogate | sustituto, par sustituto |
| A unit of concurrency | slot | slot |
| A transaction ends after no activity | idle timeout | timeout por inactividad |
| A part whose failure stops the system | single point of failure | punto único de fallo |
| The nodes in a cluster or a Raft group | membership | membresía ("pertenencia" is for a value in a set, as in `IN`) |
| The results that later runs are compared with | baseline | línea base |
| The account that owns a view, a function, or a trigger | owner | propietario |
| The tables of a foreign key | parent table, child table | tabla padre, tabla hija |
| A check that a service works | health check | comprobación de salud |
| One condition of an `AND` | conjunct | conjunct (el) |
| Extra cost of a feature | overhead | overhead ("sobrecarga" is an overload) |
| The difference from UTC | offset (time zone) | desfase horario, desfase |
| A position in bytes | offset (bytes) | desplazamiento |
| The act of sorting rows | sort (noun) | ordenamiento |
| A limit on rows or memory | bound, bounded | cota, acotado |
| A value that starts an action | threshold | umbral |
| The side of a join that is searched | probe side, probe | lado de sondeo, sondeo |
| Read text into a structure | parse, parser | analizar, analizador |
| Confirm the receipt of a message | acknowledge, acknowledgement | acusar recibo, acuse de recibo |

Write an English term in italics after the Spanish term at its first use on a
page, when the reader is likely to meet the English term in tools or other
docs: "réplica seguidora (*follower*)".

## Phrases

The table gives the Spanish form of phrases that the English pages use often.

| English | Spanish |
| --- | --- |
| For more information, see X. | Para más información, consulta X. |
| See X. | Consulta X. |
| Note that ... | Ten en cuenta que ... |
| This means that ... | Esto significa que ... |
| However, ... | Sin embargo, ... |
| you should | deberías |
| by default | por defecto |
| A heading with an imperative, such as "Create an index" | The imperative with "tú": "Crea un índice" |
| A heading with a noun, such as "Isolation levels" | A noun: "Niveles de aislamiento" |

## English words that Spanish-speaking developers use

Spanish-speaking developers say many technical terms in English. Use the term in
the "Use" column, in the sense that the first column gives.

| Spanish in the first draft | Use | Gender |
| --- | --- | --- |
| bloqueo, bloqueos | lock, locks | el |
| bloqueo optimista / pesimista (the mode) | locking optimista / pesimista | el |
| interbloqueo | deadlock | el |
| trabajador, trabajadores | worker, workers | el |
| registro (in the sense of a log) | log | el |
| registro de escritura anticipada | write-ahead log (WAL) | el |
| instantánea | snapshot | el |
| volcado | dump | el |
| disparador | trigger | el |
| almacén de clave/valor | key/value store | el |
| tramo | span | el |
| panel, tablero (a dashboard) | dashboard | el |
| rendimiento (operations per second) | throughput | el |
| prueba de rendimiento | benchmark | el |
| particionado por rangos de claves | sharding por rangos de claves | el |
| conmutación por error | failover | el |
| copia de seguridad, copias de seguridad | backup, backups | el |
| marca de tiempo | timestamp | el |
| tiempo de espera (a timeout) | timeout | el |
| lote, lotes | batch, batches | el |
| punto caliente | hot spot | el |
| fila caliente | hot row | la |
| concesión temporal | lease | el |
| intención de escritura | write intent | el |
| aprendiz | learner | el |
| seguidor, réplica seguidora | follower | el |
| modo autónomo | modo standalone | el |
| recolector de basura | garbage collector | el |
| en línea (inline code, inline functions) | inline | (adjective) |
| recorrido, escaneo (a scan) | scan | el |
| hilo, hilos | thread, threads | el |
| carga de trabajo | workload | el |
| fragmento (a shard of a database or of a counter) | shard | el |
| fragmentación, fragmentar (sharding) | sharding, hacer sharding | el |
| redistribución de fragmentos (*resharding*) | resharding | el |
| manual de operación (*runbook*) | runbook | el |
| retraso de replicación (*replication lag*) | lag de replicación | el |
| actualización escalonada (*rolling upgrade*) | rolling upgrade | el |
| tabla de clasificación (a leaderboard) | leaderboard | el |
| reinicio escalonado (*rolling restart*) | rolling restart | el |
| retención de instantánea (*snapshot hold*) | snapshot hold | el |
| token de portador | bearer token | el |
| token de renovación | refresh token | el |
| malla de servicios | service mesh | el |
| límite de frecuencia (a rate limit) | rate limit | el |
| cerebro dividido (*split brain*) | split brain | el |
| bifurcación (the fork point of a branch) | fork | el |
| fusión (*merge*) | merge | el |
| cambio de base (*rebase*) | rebase | el |
| capa privada (*overlay*) | overlay | el |
| lápida (*tombstone*) | tombstone | el |
| piso de snapshots (*snapshot floor*) | snapshot floor | el |
| punto de control (a database checkpoint) | checkpoint | el |
| revertir, reversión (a transaction rollback) | hacer rollback, rollback | el |
| corte (*cutover*) | cutover | el |
| sesgo de lectura | read skew | el |
| espera-muere | wait-die | el |
| recolección de basura | garbage collection | el |
| plazo de elección | timeout de elección | el |
| sonda (a health probe) | probe | el |
| compilación (a build) | build | el |
| confirmar, confirmación (commit) | hacer commit, commit | el |
| espera creciente o exponencial (*backoff*) | backoff | el |
| variación aleatoria (*jitter*) | jitter | el |
| latidos (*heartbeats*) | heartbeats | el |
| relleno (*backfill*) | backfill | el |
| tabla de salida (*outbox*) | tabla outbox | la |
| tabla de preparación (*staging*) | tabla de staging | la |
| prueba de resistencia (*soak*) | soak test | el |
| agrupador de conexiones (*pooler*) | pooler de conexiones | el |
| confirmación automática (*autocommit*) | autocommit | el |
| sesgo de escritura (*write skew*) | write skew | el |
| derrame, desborde o volcado a disco (*spill*) | spill a disco | el |
| copia en escritura (*copy-on-write*) | copy-on-write | (noun or adjective) |
| operaciones en vivo (*live ops*) | live ops | las |
| pista (*hint*) | hint | el |
| función auxiliar (in a driver) | helper | el |

Keep these Spanish terms: consulta, esquema, índice, líder, réplica, partición, clúster,
caché, rango, espacio de claves, enrutamiento por hash, votante, rama, reintento,
despliegue, biblioteca, de guardia, simulacro, lectura histórica (*time travel*), trazas,
protocolo de red, objeto huérfano, revisión, reloj lógico híbrido, commit en dos fases.

- **Roman type.** Write these English terms in roman type, with no italics.
  Form the plural with "-s" or "-es" as in English (locks, batches).
- **No double terms.** Write "failover", not "conmutación por error
  (*failover*)".
- **Only that sense.** "registro" for a record stays. "rendimiento" for
  performance in general stays. "tiempo de espera" for a wait, not a timeout,
  stays. "en línea" for online stays.
- **Verbs.** Write "hacer commit" (not "confirmar"), "hacer rollback", "tomar un
  lock", "liberar el lock", "hacer un dump", "hacer un backup", "el cliente
  recibe un timeout". Don't make Spanish verbs from English words ("lockear",
  "commitear"). For "committed" as an adjective, write "commit confirmado" or
  "que hizo commit". For "confirm" in the sense of "check", write "comprobar":
  "Comprueba el cambio".
