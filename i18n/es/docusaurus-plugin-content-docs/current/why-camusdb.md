---
sidebar_position: 2
translation_source: ab1e741ec786817b8b5405bf5cdf1e7f1fbb8f3e
---

# ¿Por qué CamusDB?

CamusDB es una base de datos SQL distribuida de código abierto, escrita en C#
moderno. Sigue atendiendo solicitudes durante los fallos de nodos y las
actualizaciones, te da transacciones serializables en todo el clúster, ejecuta
tu lógica de negocio de .NET dentro de la base de datos, y agrega ramas,
recuperación de objetos eliminados y lecturas históricas (*time travel*) al
flujo de trabajo diario.

Elígela para workloads transaccionales cuando la base de datos guarda el
**estado autoritativo**: dinero, inventario, propiedad, reservas, derechos de
acceso, estado de flujos de trabajo o cuotas. Son datos en los que dos
respuestas en conflicto son caras de conciliar después.

<div className="video-embed">
  <iframe
    src="https://www.youtube.com/embed/DvjAD-x-OFE"
    title="Video: ¿Por qué CamusDB?"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    allowFullScreen
  />
</div>

## Lo que agrega CamusDB {#what-camusdb-adds}

Toda base de datos madura te da SQL, índices, joins y transacciones. CamusDB
también los tiene. Esta página trata de lo que agrega encima.

| Necesitas | Enfoque común | Con CamusDB |
| --- | --- | --- |
| Transacciones en más de una máquina | Hacer sharding en la aplicación, o aceptar un aislamiento más débil | Transacciones Serializable en particiones replicadas, coordinadas por la base de datos |
| Seguir atendiendo durante un fallo de nodo, una actualización o un pico de tráfico | Tiempo de inactividad planificado, un standby para promover o una máquina más grande | Cualquier nodo atiende solicitudes, las réplicas eligen un nuevo líder, y los nodos entran o salen uno a la vez |
| Reglas que cumple todo cliente que escribe | Una copia de la regla en cada servicio, que los operadores se saltan | Triggers y procedimientos de C# que se ejecutan dentro del servidor, en la misma transacción |
| Un lugar seguro para probar una migración con datos reales | Una copia completa de la base de datos | Una rama copy-on-write creada en un punto en el tiempo |
| Deshacer un `DROP TABLE` equivocado | Restaurar un backup | Revincular la tabla durante el periodo de retención |
| Ver los datos como estaban hace una hora | Restaurar un backup, o mantener tablas de auditoría | `AS OF SYSTEM TIME` en cualquier consulta |
| Ejecutar la base de datos en tu stack de .NET | Un runtime y un conjunto de herramientas aparte, y una caja negra | Un solo `dotnet tool install`, proveedores de ADO.NET, Dapper y EF Core, y código fuente de C# que puedes leer y extender |
| Una licencia sobre la que puedes construir un negocio | Términos source-available, obligaciones copyleft o tarifas por núcleo que crecen con el despliegue | Licencia MIT: úsala, modifícala y véndela en productos comerciales de cualquier tamaño, sin pagar por la licencia |

## Transacciones serializables que escalan más allá de una máquina {#serializable-transactions-that-scale-past-one-machine}

Si dos solicitudes reservan el último artículo, gastan el mismo saldo o
reclaman el mismo asiento, la aplicación necesita un solo resultado
autoritativo.

CamusDB usa **transacciones serializables por defecto**. Los datos se dividen en
[particiones](/docs/concepts#partition), y cada partición se replica por
[consenso](/docs/concepts#raft): sus réplicas eligen un líder que ordena las
escrituras, y un cambio hace commit cuando una mayoría de ellas lo acepta. Las
distintas partes de la base de datos avanzan de forma independiente, y tu
aplicación nunca decide qué servidor es dueño de una fila.

Una transacción que abarca varias particiones hace commit con un commit en dos
fases:

```camussql
BEGIN;

UPDATE accounts SET balance = balance - 100 WHERE id = 10;
UPDATE accounts SET balance = balance + 100 WHERE id = 20;

INSERT INTO transfers (source, destination, amount)
VALUES (10, 20, 100);

COMMIT;
```

Las dos cuentas pueden estar en particiones diferentes. La transacción sigue
siendo atómica.

```mermaid
flowchart LR
    subgraph PA["Partición A"]
        A10["cuenta 10"]
    end
    subgraph PB["Partición B"]
        A20["cuenta 20"]
    end
    App[Aplicación] -->|"BEGIN ... COMMIT"| C[CamusDB]
    C -->|commit en dos fases| PA
    C -->|commit en dos fases| PB
```

Esto te permite aplicar invariantes sobre una sola vista consistente de los
datos:

```text
inventory >= 0
balance >= 0
one seat -> one reservation
one asset -> one owner
```

Workloads típicos: saldos y libros contables, inventarios y recompensas de
juegos, pedidos e inventario limitado, reservas y venta de entradas, propiedad
en marketplaces, cuotas de SaaS y estado del plano de control, logística y
aprovisionamiento.

Estas garantías se prueban con [Caraxes](/docs/caraxes), un arnés de inyección
de fallos que ejecuta workloads de transferencias bancarias y un verificador de
consistencia transaccional basado en Jepsen mientras mata procesos, particiona
la red y llena los discos.

Consulta [Transacciones y aislamiento](/docs/serializable-transactions) y
[Transacciones distribuidas y HLC](/docs/distributed-transactions).

## Sigue en servicio durante los fallos y escala con el tráfico {#stay-up-through-failures-scale-with-traffic}

Una base de datos de un solo nodo se cae con su máquina, con su ventana de
mantenimiento y con sus actualizaciones. Un clúster de CamusDB no tiene un único
proceso activo.

- **Cualquier nodo atiende solicitudes.** CamusDB enruta cada escritura a la
  partición dueña de la fila.
- **Un nodo puede fallar.** Un clúster de tres nodos sigue haciendo commit
  mientras un nodo está caído. Las réplicas restantes eligen un nuevo líder.
- **Las actualizaciones se hacen un nodo a la vez**, así que el clúster sigue
  disponible.
- **La capacidad sigue al tráfico.** Los nodos entran y salen uno a la vez, y el
  [operador de Kubernetes](/docs/kubernetes-operator) puede escalar
  automáticamente según la carga.
- **El mismo SQL en un nodo o en un clúster.** Empieza en modo standalone y pasa
  a un clúster sin cambiar las consultas.

La contrapartida: una partición que pierde su mayoría deja de hacer commit en
lugar de aceptar escrituras en conflicto. CamusDB elige la corrección por encima
de la disponibilidad.

Consulta [Modo clúster](/docs/cluster).

## Lógica de negocio dentro de la base de datos {#business-logic-inside-the-database}

Algunas reglas deben estar junto a los datos: un paso de normalización que todo
cliente que escribe debe aplicar, una fila de auditoría que debe hacer commit con
el cambio que registra, o una transferencia que debe mover dinero de forma
atómica.

El código de la aplicación aplica mal esas reglas. Los microservicios que
comparten tablas llevan cada uno su propia copia de la regla, y las copias
divergen. Un operador con acceso directo a la base de datos se salta los
servicios por completo.

CamusDB te permite escribir esas reglas en C# y cargarlas en el servidor. El
código se ejecuta dentro del proceso de la base de datos, sin un servicio extra
y sin un viaje de ida y vuelta por la red. Los triggers y los procedimientos se
ejecutan en la misma transacción que la sentencia que los invocó.

| Extensión | Forma en SQL | Uso típico |
| --- | --- | --- |
| Función escalar | `SELECT slugify(title) FROM posts` | Calcular o transformar un valor. |
| Trigger | `CREATE TRIGGER ... EXTERNAL NAME ...` | Validar, normalizar o auditar cada fila cambiada. |
| Procedimiento | `CALL transfer('alice', 'bob', 30)` | Ejecutar varias sentencias como una sola operación. |

Asocia una clase de trigger de C# a una tabla con SQL:

```camussql
CREATE TRIGGER audit ON orders
AFTER INSERT, UPDATE, DELETE
EXTERNAL NAME 'MyCompany.Ext.AuditTrigger';
```

A partir de ahí, todo cliente que escribe cumple la regla: cada microservicio,
cada script de migración, un operador en `camus-cli` o en la Web Console, y las
API de escritura de HTTP y gRPC.

```mermaid
flowchart LR
    subgraph Node["Proceso del servidor CamusDB"]
        S["Motor SQL"] -->|"misma transacción"| T["Trigger de C#"]
    end
    SvcA["Servicio de pedidos"] -->|"INSERT INTO orders"| S
    SvcB["Servicio de facturación"] -->|"UPDATE orders"| S
    Op["Operador en camus-cli"] -->|"UPDATE orders"| S
```

Los operadores administran las extensiones. Copias la DLL a cada nodo y la
incluyes en la configuración del servidor. CamusDB inspecciona los ensamblados
seguros y rechaza las API de archivos, de procesos, de red y de código nativo.
Aun así, el código se ejecuta con los permisos del proceso de la base de datos,
así que despliega solo código revisado. Por ahora, los procedimientos requieren
que quien los llama sea superusuario.

Consulta [Extensiones de C#](/docs/csharp-extensions).

## Crea ramas de una base de datos como si fuera código {#branch-a-database-like-code}

Crea una rama aislada de una base de datos en un punto en el tiempo:

```camussql
CREATE DATABASE feature_checkout BRANCH FROM prod;
```

La rama comparte el snapshot de origen y diverge a medida que la cambias. Las
escrituras, los borrados y los cambios de esquema nunca llegan al origen.

Usa las ramas para el trabajo en funcionalidades, las pruebas de integración,
los ensayos de migración, la reproducción de problemas de producción y para dar
a los agentes de código un estado de base de datos aislado. Empareja una rama de
Git con una rama de base de datos, haz el trabajo y después descarta la rama.

Consulta [Ramas de base de datos](/docs/database-branching).

## Deshaz un DROP equivocado {#undo-a-wrong-drop}

Alguien ejecuta `DROP TABLE orders;` en la base de datos equivocada.

CamusDB mantiene recuperables las tablas y las bases de datos eliminadas durante
un periodo de retención configurado:

```camussql
SHOW ORPHAN TABLES;

CREATE TABLE orders_recovered RELINK TO "A0";
```

No hace falta restaurar un backup. El borrado permanente sigue siendo explícito,
con `DROP ... FORCE`. Esto no reemplaza a los backups, pero cubre uno de los
errores operativos más comunes.

Consulta [Recuperar objetos eliminados](/docs/recover-dropped-objects).

## Consulta el pasado {#query-the-past}

```camussql
SELECT *
FROM orders
AS OF SYSTEM TIME '2026-08-01T00:00:00Z';
```

Las lecturas históricas ayudan con las auditorías, la investigación de
incidentes, la comparación del estado antes y después de un despliegue, y los
reportes sobre un snapshot anterior.

Consulta [Lecturas históricas](/docs/time-travel-reads).

## .NET nativo, de la laptop al clúster {#native-net-from-laptop-to-cluster}

CamusDB está escrito en C# y se ejecuta sobre .NET. Para un equipo de .NET,
esto significa un solo runtime, un solo conjunto de herramientas y el
funcionamiento interno de una base de datos que puedes leer.

También significa que puedes adaptar la base de datos a tus necesidades con las
habilidades que ya tienes. Agrega comportamiento con extensiones de C# sin salir
del lenguaje, depura el servidor con las herramientas que usas todos los días, y
cambia el propio código abierto cuando una funcionalidad no encaja.

Instálala como herramienta de .NET:

```bash
dotnet tool install --global CamusDB.Server
camusdb
```

Ejecútala con Docker, inicia un clúster de varios nodos con
`docker compose -f docker/local.yml up --build`, o despliégala con el
[operador de Kubernetes](/docs/kubernetes-operator). Cada nodo puede exponer la
API de la base de datos.

Clientes y herramientas:

- Un **proveedor de ADO.NET**, un **adaptador de Dapper** y un **proveedor de EF
  Core**.
- Un **conector de TypeScript** para Node.js.
- Un **driver de Python** con interfaces DB-API 2.0 y asyncio sobre REST.
- Referencias de los protocolos [HTTP](/docs/http-api) y [gRPC](/docs/grpc-api)
  para implementar clientes propios y para diagnósticos.
- [`camus-cli`](/docs/camus-cli), una [Web Console](/docs/web-console) en el
  navegador y `camus-dump` para backup y restauración.

Consulta [Driver de .NET](/docs/dotnet-driver), [Dapper](/docs/dapper),
[Proveedor de EF Core](/docs/ef-core), [TypeScript](/docs/typescript-connector)
y [Python](/docs/python-driver).

## IA junto a los datos transaccionales {#ai-next-to-transactional-data}

CamusDB incluye operaciones de distancia vectorial, así que la búsqueda por
similitud se ejecuta junto a los datos relacionales que describe. Los clientes,
los documentos, los permisos y los embeddings pueden estar en una sola base de
datos en lugar de en un almacén vectorial aparte.

Para los agentes de IA, CamusDB expone un **servidor MCP**. Las
[skills para agentes de CamusDB](https://github.com/camusdb/camusdb-skills)
enseñan a Claude Code, Codex y Cursor a escribir SQL de CamusDB en lugar de
adivinar a partir de otra base de datos:

```text
/plugin marketplace add camusdb/camusdb-skills
/plugin install camusdb@camusdb
```

Consulta [Búsqueda vectorial](/docs/vector-search), [Servidor MCP](/docs/mcp-server)
y [Skills para agentes](/docs/agent-skills).

## Cuándo elegir CamusDB {#when-to-choose-camusdb}

CamusDB encaja bien cuando se cumplen varias de estas condiciones:

- La aplicación es dueña de un estado transaccional o autoritativo
- La consistencia fuerte simplifica reglas de negocio importantes
- La aplicación debe seguir en servicio durante los fallos de máquinas, los
  mantenimientos y las actualizaciones
- La capacidad debe crecer o reducirse con el tráfico, en lugar de con
  actualizaciones de hardware
- Varios servicios u operadores escriben en las mismas tablas, y las reglas se
  deben cumplir para todos ellos
- El stack es .NET, TypeScript, Python o cualquier cosa que pueda usar HTTP o
  gRPC
- El equipo trabaja en .NET y quiere una base de datos que pueda leer, extender y
  adaptar
- Las ramas, las lecturas históricas o la recuperación de objetos eliminados
  simplifican el desarrollo y la operación

CamusDB encaja peor como data warehouse analítico, almacén de objetos, pipeline
de telemetría o almacén de documentos, donde la consistencia débil y el acceso
por clave son suficientes. Una base de datos distribuida tiene sus propios
costos. Debe resolver un problema real.

## Alcance actual {#current-scope}

CamusDB [se ejecuta en producción en Bacon Games](/blog/camusdb-in-production-at-bacon-games).
Algunas funcionalidades son recientes, y las API o los formatos de
almacenamiento pueden cambiar entre versiones.

Además de las funcionalidades anteriores, el motor incluye la maquinaria
relacional habitual: un planificador basado en costos con `EXPLAIN`, índices
secundarios y de cobertura, estadísticas con análisis automático, joins,
subconsultas, agregados, vistas, vistas materializadas, sentencias preparadas,
caché de resultados, ejecución con spill a disco, TTL por fila, write-ahead
logging y recuperación tras caídas.

También guarda [documentos JSON](/docs/json) en columnas `JSONB`, con los
operadores y las funciones de PostgreSQL, e [índices GIN](/docs/json#gin-indexes)
que buscan dentro de ellos. Los datos flexibles pueden estar junto a las
columnas relacionales, en las mismas transacciones.

Las herramientas de operación, el refuerzo para producción y los controles
multirregión siguen evolucionando.

El objetivo es una base de datos en la que **las aplicaciones mantienen un
modelo simple de sus datos más importantes, incluso cuando la infraestructura de
abajo es distribuida**.
