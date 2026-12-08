---
sidebar_position: 4.05
translation_source: 0d106a59190d025f64d6a23807d38808ebe46f62
---

# Amplía un clúster de un nodo

Puedes empezar con una máquina y agregar réplicas después, y tu aplicación sigue
usando la misma base de datos. Para hacerlo, inicia el primer nodo en **modo
clúster**. Un nodo standalone no escucha conexiones de Raft (el protocolo que
replica los datos entre nodos). Otros nodos no pueden unirse a él. Para mover
datos de un nodo standalone a un clúster, usa un
[dump lógico y una reimportación](/docs/logical-dump-and-reimport).

Otros nodos pueden unirse a un clúster de un nodo. Sin embargo, el clúster no
tiene redundancia hasta que los otros nodos hayan copiado los datos. Deberías
crecer hasta tres votantes. Con dos votantes, una mayoría es dos. Esto significa
que el fallo de un nodo detiene todos los commits.

## Elige la distribución inicial {#choose-the-initial-layout}

Define estas claves antes de crear el clúster:

- `initial_partitions` define el número inicial de particiones. Un arranque
  posterior con un valor diferente lo ignora y escribe una advertencia en el
  log. En modo clúster, el valor por defecto es 3. Ten en cuenta que el
  `config.yml` de ejemplo del repositorio del servidor lo define como 1. Revisa
  los archivos de configuración copiados.
- `key_range_sharding` define el modo de enrutamiento. Para cambiar el modo de
  los datos existentes, necesitas un clúster nuevo y una reimportación. Para más
  información, consulta el
  [modo de enrutamiento](/docs/key-range-sharding#the-mode-is-fixed-when-the-cluster-is-created).

Cada nodo necesita un `node_name` y un `raft_node_id` únicos, y un directorio de
datos separado. Deberías usar el mismo puerto HTTP en todos los nodos (consulta
[Mantén accesible el HTTP entre nodos](#keep-node-to-node-http-reachable)).

Los nodos se conectan entre sí por TLS. Esto significa que cada nodo necesita un
certificado para su puerto Raft en `raft_certificate`. El certificado debe
nombrar el `raft_host` del nodo, y los demás nodos deben confiar en él. Si falta,
un nodo nuevo no puede unirse. Para más información, consulta
[Ejecuta un nodo de clúster manualmente](/docs/cluster#run-a-cluster-node-manually).

## Inicia el primer nodo {#start-the-first-node}

```yaml
mode: cluster
node_name: camus-node-1
raft_node_id: 1
raft_host: 10.0.0.1
raft_port: 7070
raft_certificate: /etc/camusdb/node.pfx
http_port: 5095
initial_partitions: 3
peers: []
```

No definas `join_existing` en el primer nodo. Todavía no hay un clúster al que
unirse.

## Une el segundo y el tercer nodo {#join-the-second-and-third-nodes}

En la segunda máquina, usa un nodo del clúster como semilla:

```yaml
mode: cluster
node_name: camus-node-2
raft_node_id: 2
raft_host: 10.0.0.2
raft_port: 7070
raft_certificate: /etc/camusdb/node.pfx
http_port: 5095
peers: [10.0.0.1:7070]
join_existing: true
```

La forma de línea de comandos del ajuste para unirse es `--join-existing true`.

El nodo se une como **learner**. Recibe una copia de cada partición, pero no
vota. Cuando se pone al día, se convierte en votante. Puedes ver el rol de cada
nodo con `GET /v1/cluster/membership`:

```json
{
  "membershipVersion": 3,
  "members": [
    { "endpoint": "10.0.0.1:7070", "nodeId": 1, "role": "Voter", "joinedVersion": 1 },
    { "endpoint": "10.0.0.2:7070", "nodeId": 2, "role": "Voter", "joinedVersion": 2 }
  ],
  "localRole": "Voter",
  "initialized": true
}
```

Con la autenticación activada, esta ruta requiere un superusuario.

Espera hasta que el nodo nuevo sea votante antes de empezar la siguiente unión.
Los cambios de membresía se aplican un nodo a la vez. En una prueba local con
un conjunto de datos pequeño, la promoción tardó unos diez segundos.

Haz lo mismo con el nodo 3, con una identidad y una dirección diferentes. Su
lista `peers` puede contener el nodo 1, el nodo 2 o los dos. Un nodo no debe
incluirse a sí mismo en `peers`. Si lo hace, el arranque falla.

```mermaid
flowchart LR
    A["Un votante<br/>sin redundancia"] --> B["El nodo 2 se une<br/>como learner"]
    B --> C["El nodo 2 se convierte en votante<br/>dos votantes"]
    C --> D["El nodo 3 se une<br/>y se convierte en votante"]
    D --> E["Tres votantes<br/>un nodo puede fallar"]
```

## Mantén accesible el HTTP entre nodos {#keep-node-to-node-http-reachable}

Los nodos usan HTTP para reenviar los cambios de esquema y los ajustes del
clúster, y para ejecutar fragmentos de consultas en otros nodos. Un nodo
encuentra la dirección HTTP de un par de una de estas dos formas:

- Si `http_peers` tiene una dirección para cada entrada de `peers`, el nodo usa
  estas direcciones.
- Para los demás nodos, usa el host de Raft del par y el `http_port` local.

El primer nodo no tiene semillas, y un nodo que se une solo conoce sus semillas.
Esto significa que sus listas `http_peers` están incompletas. Si usas el mismo
`http_port` en todos los nodos, la segunda forma da la dirección correcta para
todos los nodos, también para los que se unen después. Un nodo con una lista
`http_peers` parcial escribe una advertencia en el log cuando busca un nodo que
no está en la lista.

Para los ajustes de replicación, de red y de TLS, consulta
[Modo clúster](/docs/cluster).
