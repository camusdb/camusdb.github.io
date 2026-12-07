---
sidebar_position: 7.25
description: "Dale a Claude Code, Codex o Cursor orientación específica de CamusDB sobre esquemas, SQL, transacciones, ajuste de consultas y operaciones con las skills para agentes de CamusDB."
translation_source: 34d4033413c0dd79f77aa846721e6625289894c1
---

# Skills para agentes

Un agente de código conoce bien PostgreSQL y MySQL, pero no sabe en qué es
diferente CamusDB. Las
[skills para agentes de CamusDB](https://github.com/camusdb/camusdb-skills) le
dan esa orientación al agente. Por ejemplo, el agente puede elegir buenas claves
primarias para una tabla distribuida, o agregar la lógica de reintentos correcta
para un conflicto de transacciones. Las skills funcionan con Claude Code, Codex
y Cursor.

Las skills y el [servidor MCP de CamusDB](/docs/mcp-server) hacen trabajos
diferentes:

- Las skills le enseñan al agente cómo funcionan el SQL de CamusDB y sus
  funcionalidades.
- El servidor MCP le da al agente herramientas para inspeccionar y usar una base
  de datos en ejecución.

Puedes usar cualquiera de los dos por separado. Si los usas juntos, el agente
puede aplicar la orientación a tus esquemas y planes de consulta reales a través
de MCP.

## Skills disponibles {#available-skills}

| Skill | Úsala para |
| --- | --- |
| `camusdb-schema-design` | Diseñar o revisar un esquema, incluidas las claves y los índices. |
| `camusdb-sql` | Escribir y revisar SQL de CamusDB, o adaptar SQL de PostgreSQL o MySQL. |
| `camusdb-transactions` | Escribir código transaccional, incluidas las lecturas que toman locks y los reintentos. |
| `camusdb-query-performance` | Encontrar por qué una consulta es lenta, y corregirla con índices o estadísticas. |
| `camusdb-troubleshooting` | Explicar un error `CADBxxxx` y corregirlo, o diagnosticar un workload lento o atascado. |
| `camusdb-dotnet` | Usar el driver de .NET y sus paquetes de Dapper y EF Core. |
| `camusdb-typescript` | Usar el conector de TypeScript, o llamar a la API HTTP desde cualquier lenguaje. |
| `camusdb-vector-search` | Guardar embeddings y escribir consultas de vecinos más cercanos. |
| `camusdb-migrations-and-recovery` | Ensayar cambios de esquema en una rama, y recuperar o restaurar datos. |
| `camusdb-csharp-extensions` | Escribir funciones y triggers inline de C#, o compilar e instalar DLL de extensiones de C#. |
| `camusdb-local-dev` | Instalar y ejecutar CamusDB para el desarrollo, y conectar el servidor MCP. |

Un agente lee la descripción corta de cada skill instalada. Carga las
instrucciones completas de una skill cuando una tarea coincide. No necesitas
cargar las skills tú mismo.

La versión actual del plugin es la 0.4.0. Cubre los cambios de CamusDB hasta el
16 de noviembre de 2026.

## Instala las skills para Claude Code {#install-for-claude-code}

Instala el repositorio como un plugin de Claude Code:

```text
/plugin marketplace add camusdb/camusdb-skills
/plugin install camusdb@camusdb
```

También puedes clonar el repositorio y enlazar las skills en `~/.claude/skills`:

```bash
git clone https://github.com/camusdb/camusdb-skills.git
cd camusdb-skills
./install.sh --agent claude
```

## Instala las skills para Codex o Cursor {#install-for-codex-or-cursor}

Codex y Cursor leen las skills de `~/.agents/skills`:

```bash
git clone https://github.com/camusdb/camusdb-skills.git
cd camusdb-skills
./install.sh --agent agents
```

Ejecuta `./install.sh` sin la opción `--agent` para instalar las skills para
todos los agentes compatibles.

## Instala las skills en un proyecto {#install-in-a-project}

Para darle a un equipo los mismos archivos de skills mediante el control de
versiones, copia las skills en el proyecto:

```bash
./install.sh --project ~/code/my-app --copy
```

Esto escribe las skills en `.claude/skills` y `.agents/skills` en el proyecto.
Usa `--copy` para un proyecto. Un enlace simbólico apunta a tu clon local, y no
funciona en la máquina de otro desarrollador.

## Usa las skills con MCP {#use-the-skills-with-mcp}

Instala las skills, y configura el [servidor MCP](/docs/mcp-server) en el mismo
agente. Después describe la tarea con tus propias palabras. Por ejemplo:

- `Review migrations/002_orders.sql against the CamusDB best practices.`
- `Explain why this CamusDB query is slow and verify the plan.`
- `Try this migration on a branch of the prod database first.`
- `Diagnose CADB0502 and fix the transaction retry logic.`

También puedes llamar a una skill por su nombre:

| Agente | Comando |
| --- | --- |
| Claude Code, instalación como plugin | `/camusdb:camusdb-schema-design` |
| Claude Code y Cursor, instalación con `install.sh` | `/camusdb-schema-design` |
| Codex | `$camusdb-schema-design` |

Las skills no limitan lo que puede hacer el agente. El servidor MCP se conecta
como el usuario de CamusDB de su configuración, y los privilegios de ese usuario
deciden qué puede cambiar el agente. Dale a ese usuario solo los privilegios que
el agente necesita. Deberías usar una
[rama de base de datos](/docs/database-branching) para los experimentos.

## Actualiza o elimina las skills {#update-or-remove}

Una instalación enlazada sigue el clon local, así que `git pull` la actualiza.
Después de una instalación por copia, ejecuta el instalador otra vez. Para
eliminar las skills, ejecuta:

```bash
./install.sh --uninstall
```
