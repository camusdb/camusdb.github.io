---
sidebar_position: 4
description: "Ejecuta CamusDB en varios nodos que actúan como una sola base de datos. Cada escritura se guarda en más de un nodo, así que las lecturas y las escrituras continúan cuando falla un nodo."
translation_source: c356c877fb5595a08f4243f020857e82d1cd0608
---

# Modo clúster

En modo clúster, varios nodos de CamusDB actúan como una sola base de datos.
Cada escritura se guarda en más de un nodo. Esto significa que la base de datos
sigue sirviendo lecturas y escrituras cuando falla un nodo, y no se pierde
ninguna escritura con commit confirmado.

Por defecto, CamusDB es standalone: un proceso en una máquina. Un nodo
standalone es simple, pero es un punto único de fallo. Si la máquina se detiene,
la base de datos se detiene. Si el disco falla, se pierden los datos que no
están en un backup.

## Cuándo usar el modo clúster {#when-to-use-cluster-mode}

Usa el modo clúster cuando tengas una de estas necesidades:

- **Sin punto único de fallo.** Con un solo servidor de base de datos, una
  máquina o un enlace de red que falla detiene la aplicación. Un clúster no
  tiene un nodo primario que perder: cualquier nodo atiende solicitudes, y cada
  partición tiene copias en varios nodos. Cuando un nodo falla o se reinicia por
  mantenimiento, las réplicas restantes eligen líderes nuevos para las
  particiones que lideraba. Un clúster de tres nodos sigue haciendo commit
  mientras un nodo está caído.
- **Durabilidad en más de una máquina.** Una escritura debe sobrevivir a la
  pérdida de un disco o de un servidor. Un commit se confirma después de que una
  [mayoría](/docs/concepts#majority) de los nodos tenga el cambio. Por defecto,
  cada nodo tiene una copia de todas las particiones. Cuando defines
  `kahuna.replication_factor`, cada partición vive en esa cantidad de nodos, y la
  mayoría es de esas
  [réplicas](/docs/concepts#replica-and-replication-factor).
- **Espacio para crecer.** Una máquina tiene un límite en sus recursos. Un
  clúster puede crecer más allá de tres nodos para sobrevivir a más fallos, o
  para repartir los datos y el trabajo entre más máquinas. Consulta
  [Elige el número de nodos](#choose-the-number-of-nodes).

No necesitas el modo clúster para el desarrollo local ni para las pruebas. Un
nodo standalone es suficiente, y arranca con un comando. El SQL y las garantías
transaccionales son las mismas en los dos modos. Esto significa que una
aplicación puede pasar de standalone a un clúster con las mismas consultas.

Si esperas crecer más allá de una máquina, empieza ahora en modo clúster. Otros
nodos no pueden unirse a un nodo standalone. El SQL no cambia cuando migras,
pero los datos necesitan una exportación y una reimportación. Consulta
[Amplía un clúster de un nodo](/docs/growing-a-one-node-cluster) para ver la
secuencia para unir nodos y las consideraciones sobre el quórum.

### Elige el número de nodos {#choose-the-number-of-nodes}

Tres nodos es el clúster más pequeño que sobrevive al fallo de un nodo. Ningún
ajuste limita el número de nodos. Dimensiona el clúster para tu workload, y haz
pruebas de carga con el tamaño que planeas usar.

Lo que te dan más nodos depende de `kahuna.replication_factor`. Las siguientes
distribuciones son ejemplos:

| Clúster | Réplicas por partición | Nodos que pueden fallar | Lo que obtienes |
| --- | --- | --- | --- |
| 3 nodos, por defecto | 3 | 1 | La distribución más pequeña sin punto único de fallo. |
| 5 nodos, por defecto | 5 | 2 | Sobrevive a más fallos. Cada nodo guarda todos los datos, y cada escritura espera a 3 de las 5 réplicas. |
| 5 nodos o más, `replication_factor: 3` | 3 | 1. Si fallan 2 juntos, solo se detienen las particiones con 2 réplicas en esos nodos. | Cada nodo nuevo toma una parte de las particiones, y cada nodo guarda menos. |

Así que elige según tu objetivo:

- **Para sobrevivir a más fallos, agrega réplicas.** Mantén un número impar:
  cuatro réplicas toleran un fallo, igual que tres.
- **Para agregar capacidad, agrega nodos y define un factor de replicación menor
  que el número de nodos.** Con la replicación completa por defecto, un nodo
  nuevo es una copia más de todos los datos. No agrega capacidad de
  almacenamiento ni de escritura.

Para un clúster más grande con un factor de replicación, define estas claves en
cada nodo:

```yaml
kahuna:
  replication_factor: 3
  enable_placement_rebalancer: true
  zone: rack-1
```

- `replication_factor` es el número de réplicas de cada partición. Si lo defines
  en un clúster que ya usa replicación completa, el rebalanceador reduce las
  particiones existentes a ese número. Si el rebalanceador está desactivado, las
  particiones siguen en todos los nodos.
- `enable_placement_rebalancer` mueve réplicas a los nodos nuevos y repara los
  rangos que perdieron una réplica. Está desactivado por defecto.
- `zone` es el rack o la zona de disponibilidad del nodo. CamusDB intenta
  repartir las réplicas de cada rango entre zonas. Entonces, la caída de una
  zona deja una mayoría. El reparto es de mejor esfuerzo: el equilibrio de
  réplicas entre nodos puede tener prioridad. Comprueba el resultado con
  [`SHOW RANGES`](/docs/show-ranges). Usa tres zonas o más: con dos, una zona
  debe tener una mayoría de las réplicas.

El número de particiones también limita hasta dónde se reparte un clúster. Con
un factor de 3, tres particiones tienen nueve réplicas en total. Entonces, un
décimo nodo no tiene datos que alojar. `initial_partitions` queda fijo cuando se
crea el clúster. Planifica para el tamaño que esperas. Por defecto, una tabla
está en una partición. Esto significa que más nodos no ayudan a una sola tabla
muy usada. Consulta
[Sharding por rangos de claves](/docs/key-range-sharding) y
[Consultas distribuidas](/docs/distributed-queries).

Dos puntos más evitan que un fallo detenga tu aplicación:

- Pon los nodos en máquinas separadas, y preferiblemente en racks o zonas
  separados. Los nodos que comparten una máquina o una fuente de alimentación
  fallan juntos.
- Dale a la aplicación más de una forma de llegar al clúster. Lista varios
  endpoints en la cadena de conexión del driver, o usa un balanceador de carga.
  Una sola dirección fija de un nodo también es un punto único de fallo. Una
  solicitud que estaba en curso en el nodo que falló puede fallar. Maneja ese
  error en la aplicación. Consulta
  [El modelo de conexión](/docs/connection-model).

Puedes agregar nodos a un clúster en ejecución. Un nodo nuevo se une como
[learner](/docs/concepts#learner-and-voter). Cuando se pone al día, se convierte
en votante. Consulta
[Amplía un clúster de un nodo](/docs/growing-a-one-node-cluster), o
[escala con el Operador de Kubernetes](/docs/kubernetes-operator#scale-manually).

## Cómo funciona el modo clúster {#how-cluster-mode-works}

En modo clúster, CamusDB:

1. Divide los datos entre los nodos en
   [particiones](/docs/concepts#partition). Una partición es una parte del
   [espacio de claves](/docs/concepts#key-space) de la base de datos.
2. Elige un [líder](/docs/concepts#leader) para cada partición. El líder
   coordina las escrituras en esa partición.
3. Replica cada escritura a través del algoritmo de consenso
   [Raft](/docs/concepts#raft). Consenso significa que una mayoría de las copias
   de una partición está de acuerdo con cada cambio antes de que CamusDB haga
   commit de él.

[Cómo funciona la distribución](#how-distribution-works) y
[Disponibilidad multiactiva](#multi-active-availability) dan los detalles.

Para ejecutar un clúster en Kubernetes, usa el
[Operador de Kubernetes](/docs/kubernetes-operator). Crea los nodos y gestiona
su membresía por ti.

CamusDB está [en producción en Bacon Games](/blog/camusdb-in-production-at-bacon-games).
El modo clúster sigue evolucionando, y las API y los formatos de almacenamiento
pueden cambiar entre versiones.

## Ejecuta un nodo standalone {#run-a-standalone-node}

Standalone es el valor por defecto. No necesita configuración de clúster:

```bash
dotnet tool install --global CamusDB.Server
camusdb
```

Usa el modo standalone para tutoriales y para el desarrollo en un nodo.

## Ejecuta un clúster local {#run-a-local-cluster}

### Empieza con Aspire {#start-with-aspire}

Para probar un clúster de forma fácil o desarrollar una aplicación contra él,
usa las [integraciones de .NET Aspire](/docs/aspire#run-a-local-cluster). El
AppHost inicia tres contenedores con sus pares y sus certificados de Raft.
También crea tu base de datos y le da los endpoints de los nodos a tu servicio.
Puedes inspeccionar la salud de los nodos, y detenerlos o reiniciarlos, desde el
dashboard de Aspire.

El ejemplo Notes, listo para ejecutar, necesita Docker y el SDK de .NET 10:

```bash
git clone https://github.com/camusdb/camusdb-aspire.git
cd camusdb-aspire
dotnet run --project examples/ClusterExample/ClusterExample.AppHost
```

En el dashboard, abre la URL **Notes** de la API cuando los recursos estén
sanos. Agrega notas y detén un nodo. Los otros dos nodos siguen atendiendo
solicitudes. Reinicia el nodo para ver cómo se pone al día. Cada nodo tiene un
volumen persistente aparte. Sin embargo, todos los nodos están en tu
computadora. Usa esta configuración solo para desarrollo. Para más información,
consulta el [ejemplo de Aspire](/docs/aspire#try-the-three-node-notes-example).

### Ejecuta nodos manualmente {#run-nodes-manually}

Para probar la replicación en una máquina, inicia tres nodos de la herramienta
`CamusDB.Server`, cada uno en una terminal aparte. Instala la herramienta como
se muestra en [Ejecuta un nodo standalone](#run-a-standalone-node).

Los nodos se conectan entre sí por TLS. El puerto de Raft necesita un
certificado en el que confíen los demás nodos. Si falta, los nodos no pueden
conectarse, y ninguna partición elige un líder. En una máquina de desarrollo,
confía en el certificado de desarrollo de .NET y expórtalo como archivo PFX:

```bash
mkdir -p ~/camus-cluster && cd ~/camus-cluster
dotnet dev-certs https --trust
dotnet dev-certs https -ep localhost.pem --format PEM --no-password
openssl pkcs12 -export -in localhost.pem -inkey localhost.key \
  -out localhost.pfx -passout pass:
```

CamusDB carga el archivo PFX, que no debe tener contraseña. `dotnet dev-certs`
pone la clave privada en un archivo PFX si le das una contraseña. Por eso, estos
comandos exportan PEM y lo convierten con OpenSSL. En Linux, `--trust` solo
funciona en algunas distribuciones. Si falla, agrega `localhost.pem` al almacén
de confianza del sistema.

Inicia los nodos. Cada nodo tiene un nombre, un ID, un conjunto de puertos y un
directorio de datos propios. Cada uno lista los otros dos nodos en
`--initial-cluster` y `--http-peers`. Usa rutas absolutas para los archivos:

```bash
# Terminal 1
camusdb \
  --mode=cluster \
  --raft-nodename=camus1 --raft-nodeid=1 \
  --raft-host=localhost --raft-port=7070 \
  --raft-certificate=$HOME/camus-cluster/localhost.pfx \
  --http-port=5095 --grpc-port=6095 \
  --https-port=7141 --https-certificate=$HOME/camus-cluster/localhost.pfx \
  --data-dir=$HOME/camus-cluster/node1-data \
  --initial-cluster-partitions=3 \
  --initial-cluster localhost:7072 localhost:7074 \
  --http-peers localhost:5096 localhost:5097

# Terminal 2
camusdb \
  --mode=cluster \
  --raft-nodename=camus2 --raft-nodeid=2 \
  --raft-host=localhost --raft-port=7072 \
  --raft-certificate=$HOME/camus-cluster/localhost.pfx \
  --http-port=5096 --grpc-port=6096 \
  --https-port=7142 --https-certificate=$HOME/camus-cluster/localhost.pfx \
  --data-dir=$HOME/camus-cluster/node2-data \
  --initial-cluster-partitions=3 \
  --initial-cluster localhost:7070 localhost:7074 \
  --http-peers localhost:5095 localhost:5097

# Terminal 3
camusdb \
  --mode=cluster \
  --raft-nodename=camus3 --raft-nodeid=3 \
  --raft-host=localhost --raft-port=7074 \
  --raft-certificate=$HOME/camus-cluster/localhost.pfx \
  --http-port=5097 --grpc-port=6097 \
  --https-port=7143 --https-certificate=$HOME/camus-cluster/localhost.pfx \
  --data-dir=$HOME/camus-cluster/node3-data \
  --initial-cluster-partitions=3 \
  --initial-cluster localhost:7070 localhost:7072 \
  --http-peers localhost:5095 localhost:5096
```

Los nodos escuchan en estos puertos:

| Nodo | Endpoint SQL HTTP | Endpoint HTTPS | Endpoint gRPC | Puerto de Raft |
| --- | --- | --- | --- | --- |
| `camus1` | `localhost:5095` | `localhost:7141` | `localhost:6095` | `7070` |
| `camus2` | `localhost:5096` | `localhost:7142` | `localhost:6096` | `7072` |
| `camus3` | `localhost:5097` | `localhost:7143` | `localhost:6097` | `7074` |

Cuando cada partición tenga un líder, escribe a través de un nodo y lee a través
de otro:

```bash
camus-cli -c "Endpoint=http://localhost:5095" -e "CREATE DATABASE shop"
camus-cli -c "Endpoint=http://localhost:5095;Database=shop" \
  -e "CREATE TABLE orders (id INT64 PRIMARY KEY NOT NULL, total FLOAT64); INSERT INTO orders (id, total) VALUES (1, 42.5)"
camus-cli -c "Endpoint=http://localhost:5097;Database=shop" -e "SELECT * FROM orders"
```

El puerto gRPC de clientes usa el certificado de Raft. Conéctate a él con
`https://`, por ejemplo
`Endpoint=https://localhost:6096;Database=shop;Protocol=grpc`. Presiona `Ctrl+C`
en cada terminal para detener los nodos. Para detenerlos desde un script, envía
`SIGTERM`. Consulta [Apagado ordenado](#graceful-shutdown).

Esta configuración es solo para pruebas locales. El tráfico HTTP entre pares va
sin cifrar, y los nodos no se autentican entre sí. Para producción, consulta
[Configuración](/docs/configuration).

## Ejecuta un nodo de clúster manualmente {#run-a-cluster-node-manually}

Cada nodo necesita los siguientes valores, en un archivo `config.yml` o como
flags:

- `--mode=cluster` y un nombre de nodo único.
- Su host y su puerto de Raft.
- El número de particiones.
- La dirección de Raft de cada uno de los demás nodos. No listes el propio nodo.

Los nodos se conectan entre sí por TLS. Esto significa que cada nodo necesita un
certificado para su puerto de Raft. El certificado debe nombrar el host de Raft
del nodo, y todos los demás nodos deben confiar en él. Por ejemplo, usa un
certificado firmado por una CA en la que confían todos los nodos. Este es el
primero de tres nodos, uno por máquina:

```bash
camusdb \
  --mode=cluster \
  --raft-nodename=camus-1 \
  --raft-host=192.168.1.10 \
  --raft-port=7070 \
  --raft-certificate=/etc/camusdb/node.pfx \
  --http-port=5095 \
  --initial-cluster-partitions=3 \
  --initial-cluster 192.168.1.11:7070 192.168.1.12:7070 \
  --http-peers 192.168.1.11:5095 192.168.1.12:5095
```

Los otros dos nodos ejecutan el mismo comando con su propio nombre y su propio
host, y listan las dos direcciones restantes.

| Flag | Propósito |
| --- | --- |
| `--config` | Archivo de configuración YAML explícito. Un archivo explícito que falta es un error de arranque. |
| `--mode` | `standalone` o `cluster`. |
| `--raft-nodename` | Nombre único del nodo en el clúster. |
| `--raft-nodeid` | ID numérico del nodo de Raft. |
| `--raft-host` | Dirección del host para la comunicación de Raft. |
| `--raft-port` | Puerto para la comunicación de Raft. |
| `--raft-certificate` | Certificado PFX para el puerto de Raft. No debe tener contraseña. El puerto gRPC de clientes también lo usa, salvo que `grpc_certificate` esté definido. |
| `--http-port` | Puerto en el que escucha la API HTTP. |
| `--grpc-port` | Puerto de la API gRPC de clientes. |
| `--initial-cluster` | Dirección de Raft de cada uno de los demás nodos, en la forma `host:port`. No incluyas el propio nodo. |
| `--initial-cluster-partitions` | Número de particiones de Raft que se inicializan. |
| `--http-peers` | Endpoint HTTP de cada par, en el mismo orden que `--initial-cluster`. |

Un flag que pasas tiene prioridad sobre el valor YAML equivalente. Los mismos
ajustes en YAML se ven así:

```yaml
data_dir: /data/
mode: cluster
node_name: camus-1
raft_host: 192.168.1.10
raft_port: 7070
raft_certificate: /etc/camusdb/node.pfx
initial_partitions: 3
http_port: 5095
peers:
  - 192.168.1.11:7070
  - 192.168.1.12:7070
http_peers:
  - 192.168.1.11:5095
  - 192.168.1.12:5095
```

Dale a cada nodo un `data_dir` persistente aparte.

Para todas las claves YAML y los flags, consulta
[Configuración](/docs/configuration).

## Cómo funciona la distribución {#how-distribution-works}

- CamusDB divide los datos entre las particiones de Raft.
- Cada partición elige un líder.
- Todos los nodos sirven la API de la base de datos.
- CamusDB enruta las lecturas y las escrituras a la partición dueña del rango de
  claves de destino.
- Las lecturas solo ven versiones de filas con commit confirmado. Se guardan
  varias versiones de cada fila ([MVCC](/docs/concepts#mvcc)). Esto significa
  que una lectura ve un snapshot consistente.
- Las escrituras usan locks, [write intents](/docs/concepts#write-intent)
  (valores provisionales que solo se vuelven visibles en el commit) y un commit
  atómico.
- Una escritura en más de una partición usa el
  [commit en dos fases](/docs/concepts#two-phase-commit).

Todas las filas de una tabla están bajo el mismo prefijo de clave. Esto
significa que los scans ordenados de una tabla funcionan. La capa de
almacenamiento se encarga de la propiedad de las particiones y de la
replicación.

Por defecto, el nodo que recibe una consulta la ejecuta, y lee las páginas
remotas por la red. Con las [consultas distribuidas](/docs/distributed-queries)
activadas, un scan elegible se divide en un fragmento para cada
[span](/docs/concepts#ranges-and-spans), un rango contiguo de las claves de la
tabla. Cada fragmento se ejecuta en el nodo dueño de las filas. Esto significa que los
filtros se aplican y los agregados se calculan antes de que los datos crucen la
red.

## Disponibilidad multiactiva {#multi-active-availability}

No hay un único proceso activo que pueda fallar. Una aplicación habla con
cualquier nodo al que puede llegar, y CamusDB enruta cada escritura al líder que
puede hacer commit de ella de forma segura.

Compáralo con modelos más antiguos:

| Modelo | Camino de escritura | Comportamiento ante un fallo |
| --- | --- | --- |
| Activo/standby | Un nodo activo | Un standby debe volverse activo antes de que continúen las escrituras |
| Activo-activo clásico | Cualquier nodo | Necesita resolución de conflictos para evitar un estado divergente |
| CamusDB | Cualquier nodo, enrutado al líder de la partición | Los miembros restantes de la partición eligen un líder nuevo |

Una escritura en un clúster de tres nodos con una partición sigue estos pasos:

1. El nodo A es el líder de la partición.
2. Un cliente envía una escritura al nodo B.
3. CamusDB enruta la escritura al nodo A.
4. El nodo A replica el cambio a través de Raft.
5. La transacción puede hacer commit después de que una mayoría tenga el cambio.
6. Los nodos B y C eligen un líder nuevo si el nodo A falla más tarde.

```mermaid
sequenceDiagram
    participant C as Cliente
    participant B as Nodo B
    participant A as Nodo A (líder)
    participant N as Nodo C
    C->>B: Escritura
    B->>A: Enruta la escritura al líder de la partición
    A->>B: Replica el cambio a través de Raft
    A->>N: Replica el cambio a través de Raft
    B-->>A: Acepta
    N-->>A: Acepta
    Note over A: Una mayoría aceptó el cambio, así que la transacción puede hacer commit
    A-->>B: Commit confirmado
    B-->>C: Resultado
    Note over B,N: Si el nodo A falla más tarde, los nodos B y C eligen un líder nuevo
```

### Una partición sin mayoría deja de hacer commit {#a-partition-without-a-majority-stops-committing}

Una partición necesita suficientes miembros sanos para llegar a un consenso.
Cuando no puede llegar a un consenso, detiene todos los commits. Nunca se acepta
un cambio que podría entrar en conflicto con otra copia de los mismos datos.

El aislamiento Serializable es el valor por defecto en un clúster, igual que en
un nodo. Consulta [Transacciones y aislamiento](/docs/serializable-transactions)
para ver las garantías, y
[Transacciones distribuidas y HLC](/docs/distributed-transactions) para ver el
protocolo de commit entre particiones.

Los ajustes del clúster usan el mismo mecanismo. Cada cambio con
[`SET CLUSTER SETTING`](/docs/runtime-cluster-settings) hace commit a través de
Raft en una partición aparte. Esto significa que todos los nodos aplican los
ajustes en el mismo orden, y un nodo que estaba caído se pone al día cuando se
reinicia. No necesitas un rolling restart.

## Comprueba la salud del almacenamiento {#check-storage-health}

Usa `GET /v1/cluster/health` para mantener fuera de servicio un nodo con daños
detectados en el almacenamiento. Un fallo reportado del almacén o del
almacenamiento de una partición hace que `ready` sea false, y el endpoint
devuelve HTTP 503. Inspecciona el cuerpo de la respuesta además de su estado.

La respuesta tiene los siguientes campos:

| Campo | Significado |
| --- | --- |
| `ready`, `initialized` | `initialized` es `true` cuando el nodo terminó la inicialización del clúster. `ready` es `true` cuando el nodo está inicializado, es miembro del clúster y no lo está dejando, y su almacenamiento no reporta ningún fallo. No muestra si las particiones del nodo tienen una mayoría. Un nodo que no puede llegar a la mayor parte del clúster puede responder `ready: true`, y entonces sus escrituras esperan o fallan. |
| `commitStalled` | `true` cuando una partición de este nodo tiene una réplica que no puede ponerse al día, ni con backfill ni con un snapshot. Úsalo para alertas. |
| `stalledPartitions` | Las particiones con una réplica así. |
| `storageFault` | El mensaje de fallo del motor de almacenamiento. |
| `partitionStorageFaults` | Los fallos de almacenamiento de las particiones que aloja el nodo. |

Los mensajes de fallo pueden incluir rutas de archivos. Con la autenticación
activada, un usuario que no es superusuario solo ve `ready`, `initialized` y
`commitStalled`.

Una lectura que encuentra daños devuelve `CADB0837 StorageCorrupted`, con HTTP
500 o gRPC `DATA_LOSS`. El error no es reintentable. No lo trates como un
resultado vacío. La detección y el reporte cubren RocksDB y Solarium; consulta
[los límites de cada backend y la política de recuperación](/docs/configuration#storage-damage-and-lost-log-entries).
Este endpoint no hace un scan de integridad ni repara el almacenamiento dañado.

## Apagado ordenado {#graceful-shutdown}

Cuando un nodo de un clúster se detiene de forma normal, por ejemplo después de
`Ctrl+C` o `SIGTERM`, entrega el liderazgo de sus particiones de datos a otros
nodos. En ese momento, las conexiones con los pares están abiertas. Esto
significa que las particiones no esperan una elección, y un rolling restart
tiene pausas más cortas. El log muestra el resultado:

```text
info: CamusDB.App.Services.LeadershipHandoffService[0] Handed off leadership of 1 of 1 partitions before stopping
info: CamusDB.App.Services.LeadershipHandoffService[0] Closed 8 peer connections before stopping
```

La entrega tiene un límite de tiempo de 8 segundos. Una partición que no se
entrega a tiempo elige un líder nuevo, igual que la partición del sistema.
Después, el nodo espera hasta 10 segundos a que se cierren sus conexiones de
clientes, y cierra las conexiones con los pares. Estos pasos tienen un límite de
15 segundos. Después, el nodo cierra sus bases de datos.

Dale tiempo al proceso para que se detenga de forma normal. Sin embargo, el
último nodo que detienes en un clúster no puede llegar a una mayoría para sus
particiones. Puede esperar varios minutos después de registrar
`Graceful shutdown started`. Si no se detiene, usa `kill -9`. Ten en cuenta que
una parada forzada, como `kill -9`, se salta la entrega. Entonces las
particiones eligen líderes nuevos, y el nodo usa la recuperación ante caídas en
el siguiente inicio.

## Transfiere el liderazgo de una partición {#transfer-partition-leadership}

Los operadores y las pruebas de confiabilidad pueden pedirle al líder actual de
una partición de datos que entregue el liderazgo a otra réplica:

```http
POST /v1/cluster/transfer-leadership
Content-Type: application/json

{ "partitionId": 1, "targetEndpoint": "10.0.0.3:7072" }
```

La solicitud pide una entrega planificada. Envíala al nodo que lidera la
partición en ese momento. `GET /v1/cluster/placement` muestra `leaderLocal` para
cada partición en el nodo al que le preguntas. `targetEndpoint` es la dirección
de Raft (`raft_host:raft_port`) de un nodo que aloja la partición como
[votante](/docs/concepts#learner-and-voter), una réplica que participa en las
elecciones y en los commits.

La respuesta es `200` cuando el destino es el líder antes de que la llamada
regrese:

```json
{"success":true,"status":"Success","partitionId":2,"targetEndpoint":"localhost:7072","reason":null}
```

Una entrega que no tiene éxito devuelve `409`, con un `status` y un `reason`:

| `status` | Causa |
| --- | --- |
| `NodeIsNotLeader` | El nodo no lidera la partición. Envía la solicitud a su líder. |
| `LeaderAlreadyElected` | El liderazgo pasó a otra réplica durante la entrega. |
| `Refused`, `Errored` | El destino no puede tomar el liderazgo. Por ejemplo, no aloja la partición. |

Con la autenticación activada, el endpoint requiere un superusuario. Con la
autenticación desactivada, solo acepta llamadas de loopback, como las demás
rutas del clúster que hacen cambios.
