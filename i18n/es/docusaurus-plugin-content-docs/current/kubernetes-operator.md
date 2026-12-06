---
sidebar_position: 6.1
description: "Ejecuta un clúster de CamusDB autogestionado en Kubernetes. Describe el clúster en un archivo YAML corto, y el Operador de Kubernetes de CamusDB lo crea y lo mantiene en ese estado."
translation_source: 1dc773e628bab2d29fee28430eea8dafa654b12a
---

# Operador de Kubernetes

Con el Operador de Kubernetes de CamusDB, puedes operar tu propio clúster de
CamusDB en Kubernetes. Describes el clúster en un archivo YAML corto. El
operador crea el clúster y mantiene ese estado. Cambia los nodos uno a la vez,
y puede hacer backups programados.

[Kubernetes](https://kubernetes.io/) es una plataforma para contenedores en un
grupo de máquinas. Un operador es un programa en Kubernetes que gestiona un tipo
de aplicación. El
[Operador de Kubernetes de CamusDB](https://github.com/camusdb/camusdb-k8s-operator)
agrega el recurso personalizado (*custom resource*) `CamusDBCluster`, un nuevo
tipo de objeto de Kubernetes que describe un clúster de CamusDB.

:::caution Etapa temprana

El operador y la API `camusdb.io/v1alpha1` son jóvenes. Revisa las
[limitaciones actuales](#current-limitations) antes de usarlos con datos de
producción.

:::

## El operador sigue las reglas de pertenencia de CamusDB {#the-operator-follows-camusdbs-membership-rules}

Kubernetes puede iniciar y detener contenedores, pero no conoce las reglas de
clúster de CamusDB.

Un clúster de CamusDB tiene una lista de miembros (*roster*): la lista de nodos
que el clúster acordó a través de [Raft](/docs/concepts#raft). El clúster debe
admitir un nodo nuevo en la lista antes de que el nodo sirva datos. Un nodo que
se va debe salir de la lista de forma controlada. Si quitas dos nodos de un
clúster de tres nodos al mismo tiempo, las
[particiones](/docs/concepts#partition) pierden su
[mayoría](/docs/concepts#majority), y el clúster no puede hacer commit.

Esto significa que un cambio de nodos necesita un cambio en la lista de
miembros, además de un nuevo número de réplicas en Kubernetes. El operador lee
la lista de miembros con commit confirmado, y hace un cambio de pertenencia a la
vez. Como resultado:

- Un recurso YAML crea un clúster completo, incluidos el almacenamiento y TLS.
- Un cambio en el número de nodos agrega o quita un nodo a la vez. El operador
  espera hasta que el clúster aplicó cada cambio y los datos se movieron.
- Una actualización reemplaza un nodo a la vez, y el clúster sigue sirviendo.
- El escalado automático, que es opcional, agrega y quita nodos cuando cambia la
  carga.

Usa el operador cuando ya ejecutas Kubernetes y quieres ejecutar CamusDB en tu
propia infraestructura. No lo necesitas en estos casos:

- Desarrollo local o una prueba rápida. Ejecuta un nodo standalone, o un clúster
  local con Aspire, como describe [Modo clúster](/docs/cluster#run-a-local-cluster).
- Servidores o máquinas virtuales que no usan Kubernetes. Ejecuta cada nodo
  directamente, como describe
  [Modo clúster](/docs/cluster#run-a-cluster-node-manually).

## Antes de empezar {#before-you-start}

Necesitas:

- Un clúster de Kubernetes, y acceso a él con `kubectl`.
- [Helm](https://helm.sh/), el gestor de paquetes de Kubernetes. El operador se
  instala desde un chart de Helm.
- Una clase de almacenamiento (*storage class*) que pueda aprovisionar volúmenes
  persistentes. Cada nodo de CamusDB guarda sus datos en un volumen persistente.
- Una fuente de certificados TLS: [cert-manager](https://cert-manager.io/), o un
  Secret de Kubernetes con un certificado. TLS es obligatorio.

## Lo que gestiona el operador {#what-the-operator-manages}

El operador crea un StatefulSet, que le da a cada nodo de CamusDB un nombre y
una identidad estables. Cada nodo tiene uno o dos PVC (PersistentVolumeClaims),
discos que sobreviven al reinicio de un pod. El operador también crea los
Services, la configuración de CamusDB y un PodDisruptionBudget que permite un
nodo no disponible.


## Instala el operador {#install-the-operator}

Clona el repositorio del operador e instala su chart de Helm:

```bash
git clone https://github.com/camusdb/camusdb-k8s-operator.git
cd camusdb-k8s-operator

helm install camusdb-operator \
  ./charts/camusdb-operator \
  --namespace camusdb-system \
  --create-namespace
```

El chart instala el controlador y el CRD `CamusDBCluster`, con sus reglas de
RBAC. No crea un clúster de base de datos.

Por defecto, una réplica del operador observa todos los namespaces. Los
siguientes valores del chart son los más útiles:

| Valor | Valor por defecto | Descripción |
| --- | --- | --- |
| `replicaCount` | `1` | Réplicas del operador. Con más de una, la elección de líder deja activo un solo reconciliador. |
| `watchNamespace` | vacío | Si está vacío, observa todos los namespaces. Con un nombre, observa solo ese namespace. Las reglas de RBAC tienen alcance de clúster en los dos casos. |
| `leaderElection.enabled` | `true` | Debe seguir activado cuando se ejecutan varias réplicas del operador. |
| `metrics.enabled` | `true` | Expone las métricas del controlador en el puerto 8443, detrás de la autenticación y la autorización de Kubernetes. |
| `metrics.serviceMonitor.enabled` | `false` | Crea un ServiceMonitor. Necesita los CRD del Prometheus Operator. |
| `rbac.create` | `true` | Crea el ClusterRole y su binding. |

## Crea un clúster {#create-a-cluster}

Cada clúster necesita almacenamiento persistente y TLS. En este ejemplo, un
`Issuer` existente de cert-manager llamado `camusdb-ca` emite el certificado:

```yaml
apiVersion: camusdb.io/v1alpha1
kind: CamusDBCluster
metadata:
  name: camusdb
  namespace: databases
spec:
  replicas: 3
  image: camusdb/camusdb:0.18.3
  partitions: 3
  auth: {}
  storage:
    data:
      size: 100Gi
  tls:
    certManager:
      issuerRef:
        name: camusdb-ca
        kind: Issuer
  resources:
    requests:
      cpu: 250m
      memory: 512Mi
```

```bash
kubectl create namespace databases
kubectl apply -f camusdb-cluster.yaml
kubectl -n databases get camusdbcluster camusdb -w
```

Tres [votantes](/docs/concepts#learner-and-voter) (miembros que cuentan para la
mayoría) toleran un nodo no disponible. La API devuelve un error para dos
réplicas: dos votantes necesitan los dos nodos para tener una mayoría. Se admite
una réplica para desarrollo. Sin embargo, el operador no puede ampliar un clúster
de un nodo, ni reducir un clúster a un nodo. Crea otro `CamusDBCluster`, y mueve
los datos.

El Service de clientes tiene el nombre del recurso personalizado. Las
aplicaciones dentro del clúster de Kubernetes pueden usar los siguientes
endpoints por defecto:

| Protocolo | Endpoint |
| --- | --- |
| REST | `http://camusdb.databases.svc:5095` |
| REST con TLS | `https://camusdb.databases.svc:7141` |
| gRPC | `camusdb.databases.svc:5096` |

El Service de clientes enruta a los pods listos. El Service headless
`<name>-peer` publica las direcciones de todos los pods, también las de los pods
que no están listos. Esto significa que los nodos fundadores pueden encontrarse
entre sí antes de que exista el primer quórum.

```mermaid
flowchart TD
    CR["Recurso CamusDBCluster"] --> OP[Operador]
    OP --> PS["Service de pares: camusdb-peer<br/>headless"]
    OP --> SS["StatefulSet<br/>camusdb-0, camusdb-1, camusdb-2<br/>cada pod con su PVC"]
    OP --> CS["Service de clientes: camusdb<br/>ClusterIP"]
    App[Aplicación] --> CS
    PS -->|direcciones de todos los pods| SS
    CS -->|pods listos| SS
```

## TLS {#tls}

TLS es obligatorio. Define `spec.tls.certManager` o `spec.tls.secretRef`. El
certificado se usa para el puerto interno del clúster (Raft), para gRPC de
clientes y para HTTPS. Los nodos verifican el certificado del otro nodo en las
conexiones internas del clúster. El TLS mutuo entre nodos, en el que cada nodo
también presenta su certificado, se activa cuando defines `spec.auth`.

CamusDB reenvía algunas solicitudes de administración entre nodos, como los
cambios de esquema, por el puerto HTTP. Este tráfico no está cifrado, y lleva un
secreto compartido en un encabezado. Deberías mantener el tráfico entre pods en
una red de confianza, o restringirlo con una NetworkPolicy.

CamusDB lee su certificado al arrancar. Cuando el certificado cambia, el
operador reinicia los nodos uno a la vez.

### cert-manager {#cert-manager}

El chart no instala cert-manager. El `Issuer` o el `ClusterIssuer` debe
proporcionar una CA estable, y debe escribir `ca.crt` en el Secret emitido. Los
issuers ACME no escriben `ca.crt`. Usa un issuer de CA. Un issuer autofirmado
crea una nueva raíz de confianza en cada renovación, y entonces los nodos
antiguos y los nuevos no confían entre sí durante el rollout.

El operador crea un certificado con los nombres del Service de clientes y un
comodín para los pods. Esto significa que un escalado no emite un certificado
nuevo. El operador convierte el resultado en un keystore PKCS#12 sin cifrar, en
el Secret `<name>-keystore`.

### Secret existente {#existing-secret}

Crea un Secret con un keystore PKCS#12 sin cifrar, y la CA en formato PEM que lo
firmó:

```bash
kubectl -n databases create secret generic camusdb-tls \
  --from-file=certificate.pfx=/path/to/certificate.pfx \
  --from-file=ca.crt=/path/to/ca.crt
```

```yaml
spec:
  tls:
    secretRef:
      name: camusdb-tls
    keystoreKey: certificate.pfx
    caKey: ca.crt
```

Para un keystore autofirmado, `ca.crt` es el propio certificado. Con
autenticación, los nodos también presentan este keystore como certificado de
cliente. Debe permitir la autenticación de servidor y de cliente. El operador
detecta un cambio en el Secret en aproximadamente un minuto.

## Autenticación {#authentication}

Define `auth: {}` para activar la autenticación de CamusDB. El operador genera
las credenciales:

```yaml
spec:
  auth: {}
```

El operador crea los siguientes Secrets:

- `<name>-admin`, con el nombre de usuario y la contraseña del administrador
  inicial (*bootstrap*).
- `<name>-auth-keys`, con la clave compartida de los tokens y el secreto de los
  nodos.

Si gestionas las credenciales en otro lugar, proporciona un Secret de
administrador con `username` y `password`:

```yaml
spec:
  auth:
    adminSecretRef:
      name: camusdb-operator-admin
```

El administrador se crea como superusuario inicial cuando el catálogo de
usuarios está vacío, en el primer arranque. Si después cambias su contraseña con
`ALTER USER`, actualiza también el Secret. Si no lo haces, el operador no puede
iniciar sesión, y la condición `RosterConverged` lo indica.

La autenticación activa el TLS mutuo para el tráfico interno del clúster.
Necesita CamusDB 0.15.2 o posterior. Si la autenticación está desactivada,
CamusDB solo acepta llamadas de administración desde la misma máquina. Las
siguientes funcionalidades necesitan `spec.auth`:

- Una salida ordenada antes de que se elimine un pod. Si está desactivada, el
  clúster quita el nodo después de unos 10 minutos, y los datos del nodo no se
  mueven antes.
- [Backups programados](#scheduled-backups).
- [Escalado automático](#autoscale-with-load).

Si agregas `auth` a un clúster en ejecución, los nodos se reinician uno a la
vez. Hasta que se reinician todos los nodos, los nodos que todavía no se
reiniciaron no exigen iniciar sesión.

## Almacenamiento {#storage}

El PVC de datos se monta en `/storage`. El key/value store, el
[write-ahead log (WAL)](/docs/concepts#wal) y los archivos temporales de spill a
disco están bajo `/storage/data`. El siguiente ejemplo pone los dos en
[RocksDB](/docs/concepts#rocksdb), el motor de almacenamiento por defecto:

```yaml
spec:
  storage:
    backend: rocksdb
    walBackend: rocksdb
    data:
      size: 100Gi
      storageClassName: fast-data
    wal:
      size: 20Gi
      storageClassName: fast-wal
    syncWrites: true
    pvcRetentionPolicy: Retain
```

`backend` y `walBackend` pueden ser `rocksdb` (por defecto), `sqlite` o
`memory`. [Solarium](https://solariumdb.github.io/) está disponible a través de
la [configuración del servidor](/docs/configuration#solarium-storage-engine),
pero estos campos del operador todavía no lo aceptan.

El PVC opcional del WAL se monta en `/storage/data/wal`. Las escrituras del WAL
esperan a fsync. Esto significa que un volumen separado de baja latencia puede
reducir la latencia de escritura.

`pvcRetentionPolicy` decide cuándo se eliminan los volúmenes de un nodo quitado:

- `Retain` (por defecto): los volúmenes se conservan, y puedes leerlos. Si un
  escalado hacia arriba vuelve a agregar ese nodo, el operador los elimina antes
  de que arranque el pod nuevo. Un nodo que salió no puede volver a unirse con
  sus datos antiguos.
- `Delete`: los volúmenes se eliminan cuando se quita el nodo.

Cuando eliminas el `CamusDBCluster`, sus PVC se conservan. Un cambio en
`storage.data.size` no cambia el tamaño de los PVC existentes.

`spec.partitions` y los dos backends de almacenamiento no pueden cambiar después
de la creación. La API de Kubernetes devuelve un error para un cambio.

## Configuración y planificación {#configuration-and-scheduling}

El CRD tiene campos tipados para los ajustes habituales. Si no defines un campo,
se aplica el valor por defecto del servidor:

| Campo | Propósito |
| --- | --- |
| `spec.ports` | Los puertos del servidor. |
| `spec.raft` | Los tiempos de los heartbeats y de las elecciones. |
| `spec.transactions` | Los timeouts de las transacciones y los límites de admisión. |
| `spec.workers` | Los tamaños de los pools de workers. |
| `spec.replication` | El número de nodos que guardan cada partición de datos. |
| `spec.logLevel` | El nivel de log del servidor. Por defecto, `Information`. |
| `spec.resources` | Las solicitudes y los límites del contenedor de CamusDB. |
| `spec.nodeSelector`, `tolerations`, `affinity`, `topologySpreadConstraints` | La ubicación de los pods. |
| `spec.podAnnotations`, `podLabels` | Metadatos adicionales de los pods. |
| `spec.podDisruptionBudget` | Un PodDisruptionBudget que permite un nodo no disponible. Activado por defecto con 3 réplicas o más. |
| `spec.env` | Variables de entorno adicionales. |
| `spec.extraArgs` | Argumentos de línea de comandos adicionales de CamusDB. No pueden cambiar un flag que define el operador. |

Usa `spec.config` para otros ajustes de CamusDB. Las claves usan los nombres
YAML en snake case del servidor, y sobrescriben los valores generados:

```yaml
spec:
  config:
    slow_query_log_enabled: true
    kahuna:
      backup_dir: /storage/data/backups
```

Un cambio en la imagen o en la configuración reinicia los nodos uno a la vez. Un
keystore nuevo también. Un cambio en el número de réplicas no reinicia los nodos
existentes. Una clave de configuración o un flag de línea de comandos
desconocidos hacen que el servidor se detenga al arrancar, y el pod no logra
arrancar.

La afinidad por defecto prefiere repartir los nodos entre hosts de Kubernetes,
pero no lo exige. Si necesitas separación por dominios de fallo, define una
afinidad explícita o restricciones de distribución por topología.

## Inspecciona el clúster {#inspect-the-cluster}

```bash
kubectl -n databases get camusdbcluster
kubectl -n databases get camusdbcluster camusdb -o yaml
kubectl -n databases get pods,pvc,services
kubectl -n databases logs camusdb-0 --tail=100
```

La fase es un resumen, como `Running` o `ScalingUp`. Las condiciones del estado
dan el motivo:

| Condición | Significado |
| --- | --- |
| `Available` | Una mayoría de los votantes está lista y sirviendo. |
| `Progressing` | El operador está cambiando los nodos, por ejemplo en un escalado o en un rolling restart. Mientras un paso espera, el mensaje dice por qué. |
| `RosterConverged` | La lista de miembros de CamusDB con commit confirmado coincide con los nodos solicitados. Si no se puede leer la lista de miembros, el mensaje dice por qué. |
| `KeystoreReady` | El keystore y la CA están disponibles. |
| `Degraded` | El clúster no puede alcanzar o mantener el estado solicitado. |
| `AutoscalingLimited` | Algo impide que el autoscaler siga su recomendación, como un límite o un nodo atascado. |
| `BackupFailing` | Falló el último intento de backup. |
| `BackupVolumeReady` | El volumen de backups está vinculado, y todos los nodos pueden montarlo. |

`status.members` relaciona cada miembro de la lista con commit confirmado con su
pod, con el rol `Voter`, `Learner`, `Leaving` o `NotMember`. Un pod en ejecución
no siempre es un miembro. Cuando diagnostiques un escalado, usa la condición
`RosterConverged` y los conteos de votantes y de learners de `status`.

## Escala manualmente {#scale-manually}

Cambia `spec.replicas` en un clúster de tamaño fijo:

```bash
kubectl -n databases patch camusdbcluster camusdb --type=merge \
  -p '{"spec":{"replicas":5}}'
```

El operador agrega o quita un nodo a la vez. Antes de cada paso, espera hasta
que la lista de miembros con commit confirmado coincida con el tamaño actual, y
no haya datos en movimiento ni datos que queden en un nodo quitado. Los nodos
nuevos se unen como [learners](/docs/concepts#learner-and-voter), que copian
datos pero no votan. Se convierten en votantes después de ponerse al día. Al
escalar hacia abajo, el nodo con el ordinal más alto sale primero. No edites el
StatefulSet gestionado ni fuerces la eliminación de un miembro activo para
terminar un escalado detenido.

```mermaid
flowchart TD
    S["Cambia spec.replicas"] --> C["Compara el estado de Kubernetes<br/>con la lista de miembros con commit confirmado"]
    C -->|se quieren más nodos| A["Agrega un nodo<br/>como learner"]
    A --> V["El learner se pone al día<br/>y se convierte en votante"]
    C -->|se quieren menos nodos| L["El ordinal más alto<br/>sale de la lista de miembros"]
    V --> W["Espera a que la lista de miembros converja<br/>y a que los datos se muevan"]
    L --> W
    W --> C
    C -->|la lista de miembros coincide| D[RosterConverged]
```

Si `spec.replication` no está definido, todos los nodos guardan todas las
particiones de datos. Entonces, más nodos agregan
[réplicas](/docs/concepts#replica-and-replication-factor) y votantes, pero no
capacidad de escritura. Para repartir el trabajo cuando escalas, define un
factor de replicación.

## Backups programados {#scheduled-backups}

Con `spec.backup`, el operador hace backups completos según un horario, y
opcionalmente backups incrementales. Todos los nodos escriben en un volumen
compartido:

```yaml
spec:
  auth: {}
  backup:
    schedule: "0 2 * * *"               # backups completos (cron, UTC)
    incrementalSchedule: "*/15 * * * *" # opcional
    volume:
      claim:
        size: 100Gi
        storageClassName: filestore     # debe admitir ReadWriteMany
    retention:
      maxChains: 7
```

Los backups tienen los siguientes requisitos:

- `spec.auth`. Las llamadas de backup necesitan un administrador con la sesión
  iniciada.
- Un volumen ReadWriteMany cuando el clúster tiene más de un nodo. El
  almacenamiento en bloque, como EBS o Persistent Disk, no puede hacerlo. Usa
  almacenamiento de archivos, como NFS o EFS. También puedes nombrar tu propio
  claim con `volume.claimName`.
- CamusDB 0.16.0 o posterior cuando el clúster puede tener más nodos que el
  factor de replicación. En ese caso, el operador no permite versiones
  anteriores.

El primer backup completo empieza cuando el clúster está listo. Los backups
posteriores siguen los horarios, y las ejecuciones que se perdieron se
convierten en una sola. Un backup espera hasta que todos los nodos estén listos
con la imagen y la configuración actuales. El escalado y las actualizaciones no
esperan a un backup. Cuando activas los backups, los nodos se reinician uno a la
vez. Los ajustes de retención eliminan los backups antiguos, y la cadena más
nueva siempre se conserva.

`status.backup` muestra el último backup y los fallos. Después de un fallo, el
operador reintenta al cabo de 1 minuto, y luego espera más cada vez, hasta 30
minutos. El claim `<name>-backup` y la clave de firma `<name>-backup-mac` se
conservan cuando eliminas el clúster o quitas `backup`. Necesitas la clave para
restaurar un backup. La restauración es manual. Consulta
[Backup y restauración](/docs/backup-and-restore).

## Escala automáticamente con la carga {#autoscale-with-load}

El autoscaler integrado usa hasta tres señales, y necesita `spec.auth` y
`spec.replication`:

```yaml
spec:
  replicas: 4
  partitions: 16
  auth: {}
  replication:
    factor: 3
  autoscaling:
    minReplicas: 4
    maxReplicas: 9
    targetLogEntriesPerSecond: 4000
    targetQueueDepth: 32
    targetCPUPercent: 70
    scaleUpStabilizationSeconds: 60
    scaleDownStabilizationSeconds: 300
    tolerancePercent: 10
```

Cada 15 segundos, el operador lee cada nodo listo, y calcula el promedio de cada
señal por nodo:

| Objetivo | Señal |
| --- | --- |
| `targetLogEntriesPerSecond` | Entradas de escritura de key/value (`kahuna.kv.write.entries`). Una transacción escribe varias entradas. |
| `targetQueueDepth` | Solicitudes de clientes que esperan en los ejecutores de las particiones (`raft.executor.client_queue_depth`). |
| `targetCPUPercent` | La proporción de CPU del proceso del servidor. Es la única señal que refleja la carga de lectura. |

Define al menos un objetivo. Los valores de arriba son ejemplos. Deberías medir
tu workload para elegirlos. `minReplicas` es como mínimo 3.

El operador calcula un tamaño a partir de la mayor razón entre una señal y su
objetivo. La recomendación debe quedar fuera de la banda de tolerancia durante
la ventana de estabilización: por defecto, 60 segundos para escalar hacia arriba
y 300 segundos para escalar hacia abajo. Después, el tamaño cambia en un nodo, y
el siguiente paso espera hasta que la lista de miembros converja y los datos se
muevan. Si no se puede leer una señal, el autoscaler no escala hacia abajo. El
nodo que falta puede estar llevando la carga.

Una partición que se creó cuando el clúster no tenía más nodos que el factor
está en todos los nodos. CamusDB 0.16.0 y posteriores reducen esas particiones
al factor en unos pocos minutos. Mientras una partición de datos está en todos
los nodos, el autoscaler se detiene en 3 nodos, y `AutoscalingLimited` dice por
qué.

Inspecciona `status.autoscaling` y la condición `AutoscalingLimited` para ver
las mediciones y las decisiones. No conectes un Horizontal Pod Autoscaler al
StatefulSet gestionado. Entra en conflicto con el operador.

Mientras el escalado automático está activado, `spec.replicas` es solo el tamaño
inicial. Para volver a un número fijo, quita `autoscaling`:

```bash
kubectl -n databases patch camusdbcluster camusdb --type=merge \
  -p '{"spec":{"autoscaling":null,"replicas":4}}'
```

## Actualización {#upgrade}

Cambia `spec.image` para actualizar CamusDB un nodo a la vez. El operador pausa
el rollout mientras no se puede leer la lista de miembros o no coincide. Usa un
tag exacto de la imagen, y no `latest`. Un pod que se detiene sigue sirviendo
durante 5 segundos antes de que CamusDB se detenga. En ese tiempo, el Service de
clientes deja de enviarle conexiones nuevas.

Algunas versiones cambian la revisión del almacenamiento. Un servidor de una
revisión nueva arranca con un almacén vacío, y no lee el anterior. No despliegues
una versión así en un clúster activo. Mueve los datos con un
[dump lógico y reimportación](/docs/logical-dump-and-reimport).

Helm instala los CRD en la primera instalación, pero no actualiza los archivos
del directorio `crds/` de un chart. Antes de actualizar el operador a una
versión que cambia el CRD, aplica el CRD nuevo desde un checkout actualizado.
Después actualiza el release:

```bash
git pull
kubectl apply -f charts/camusdb-operator/crds/camusdbclusters.yaml
helm upgrade camusdb-operator \
  ./charts/camusdb-operator \
  --namespace camusdb-system
```

`helm uninstall` deja el CRD y sus recursos en su lugar. Si eliminas el CRD, se
eliminan todos los recursos `CamusDBCluster`.

## Limitaciones actuales {#current-limitations}

- El Service de clientes es un Service `ClusterIP`. Exponlo por separado para
  los clientes de fuera del clúster de Kubernetes.
- Las solicitudes de administración entre nodos por HTTP no están cifradas.
  Restringe el tráfico de los pods con una NetworkPolicy.
- La restauración no está disponible a través del operador.
- Los nodos nuevos copian sus datos del clúster. El operador todavía no puede
  iniciar un nodo desde un backup.
- Un PVC conservado no garantiza una puesta al día solo con el log después de
  una ausencia larga. El clúster puede eliminar el log que necesita el nodo.
- Los PVC existentes no se amplían después de un cambio en el tamaño del
  almacenamiento.
- El autoscaler solo usa las tres señales de arriba. Por ejemplo, no usa la
  memoria ni la latencia.

## Páginas relacionadas {#related-pages}

- [Modo clúster](/docs/cluster)
- [Autenticación y autorización](/docs/sql-authentication)
- [Backup y restauración](/docs/backup-and-restore)
