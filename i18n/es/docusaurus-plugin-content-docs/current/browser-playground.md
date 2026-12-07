---
sidebar_position: 1.15
translation_source: 9bd14f35d542242d348f705290091d0d5a30b837
---

# Playground del navegador

Puedes probar CamusDB sin instalar nada. El playground es el motor real de
CamusDB, compilado a WebAssembly, en tu navegador. Es el mismo motor SQL que el
del servidor. Tu SQL y tus datos no se envían a un servidor.

El playground también inicia un clúster pequeño. Puedes detener un nodo y ver
cómo las demás réplicas eligen líderes nuevos. También puedes agregar un nodo y
ver cómo CamusDB mueve réplicas a él. Después, ejecuta tus consultas otra vez, y
comprueba que los datos están ahí.

Abre el [Playground](/playground) para tener un solo espacio de trabajo: una
escena interactiva en 3D de servidores junto a una consola SQL. Cuando
seleccionas un servidor, se convierte en el coordinador de las consultas, y el
inspector de nodos lo muestra. El
[tutorial](/docs/intro#try-it-in-your-browser) también tiene un editor SQL
integrado.

## Centro de datos {#data-center}

Cuando abres el centro de datos, se inician cuatro motores de CamusDB, con ocho
[particiones](/docs/concepts#partition) de datos y un
[factor de replicación](/docs/concepts#replica-and-replication-factor) de tres.
Esto significa que cada partición tiene tres copias. Los racks son visibles
mientras WebAssembly se carga y los motores eligen
[líderes](/docs/concepts#leader). Todo el estado de la escena, como la ubicación
de las réplicas, viene de los motores. Haz clic en un rack para inspeccionar ese
nodo.

**+** inicia un motor nuevo, con el clúster en ejecución como semillas. El
clúster lo agrega como [learner](/docs/concepts#learner-and-voter), un miembro
que recibe el log pero no vota. Después de que el learner se pone al día, se
convierte en votante, y el rebalanceador de ubicación mueve réplicas a él.

**−** le pide al nodo con el ordinal más alto que deje el clúster. El motor se
quita después de que sus réplicas se movieron y la eliminación hizo commit. El
centro de datos admite de cuatro a nueve nodos. Estas operaciones no restablecen
los demás motores ni la base de datos.

El panel de SQL envía las consultas a través del rack seleccionado a la base de
datos `playground`. Crea una tabla e inserta filas. Después, agrega o quita un
nodo, y lee las filas otra vez: los datos sobreviven a los cambios de
membresía. Un nodo nuevo o reiniciado puede necesitar tiempo para ponerse al
día con el esquema antes de atender una consulta. Después de quitar un nodo, los
hints de líder también pueden tardar en actualizarse. Si una consulta falla en
ese tiempo, reinténtala.

**Simular un fallo del nodo** detiene un servidor. Puedes detener varios
servidores para explorar interrupciones más grandes:

- Una partición que tiene una [mayoría](/docs/concepts#majority) (más de la
  mitad) de sus réplicas elige un líder nuevo en segundos. El playground
  reintenta las sentencias durante la elección.
- Una partición que no tiene una mayoría no tiene un líder. No puede atender
  lecturas ni hacer commit de escrituras. Una sentencia que la necesita falla
  después de unos 15 segundos. Los datos de las demás particiones siguen
  disponibles, a veces después de unos segundos.

**Reiniciar nodo** trae de vuelta un servidor vacío, que se pone al día desde los
demás nodos. Si el clúster no puede recuperarse, usa
**Restablecer el centro de datos**. Un cambio en el número de nodos, también por
el escalado automático, espera hasta que todos los servidores sean votantes en
ejecución. Tres réplicas toleran una réplica no disponible en cada partición.
Más nodos no aumentan la tolerancia a fallos de una partición.

**Seguir la demanda simulada** elige un tamaño del clúster a partir de unidades
de tráfico sintético. El objetivo es de 4,000 unidades por nodo, con una
tolerancia del 10%, y los límites son 4 y 9 nodos. Una recomendación debe durar
cuatro segundos para ampliar el clúster, y diez segundos para reducirlo.
Entonces, el tamaño cambia mediante un cambio de membresía real. La entrada es
sintética, y no mide los motores. La puesta al día y el drenaje ocurren a la
velocidad del motor.

Los enlaces y los LED ilustran la topología, y no muestran paquetes medidos.
Cuando un nodo muestra que es líder, eso es lo que el nodo afirma localmente. No
prueba que una mayoría esté de acuerdo, ni que las réplicas estén al día. La
escena se actualiza una vez por segundo mientras no hay ninguna operación de los
motores en curso. Los datos están en memoria, y una recarga o
**Restablecer el centro de datos** los elimina.

## SQL y datos {#sql-and-data}

La consola SQL está disponible de inmediato. Cuando los motores están listos, usa
**Ejecutar consulta** o **Cmd/Ctrl + Enter** para ejecutar SQL a través del
servidor seleccionado. Un servidor detenido no puede ejecutar consultas. La
consola te ofrece cambiar a un servidor en ejecución, o reiniciar el que está
detenido.

La consola tiene ejemplos, como las ramas y los documentos JSONB. Puedes ejecutar
el ejemplo de JSONB más de una vez. Crea un índice GIN y actualiza un campo. La
biblioteca de ejemplo, de 15 libros y 7 autores, se carga al iniciar y al
restablecer.

El ejemplo **Crear una tabla** crea una tabla `quick_notes` e inserta una fila.
**Leer filas** consulta esa tabla. Ejecuta el primer ejemplo una vez en una sesión
nueva. Los resultados y los errores de SQL aparecen debajo del editor.

Las consultas usan la base de datos `playground`. Un script puede tener varias
sentencias. Cada sentencia se ejecuta en autocommit, y el script se detiene en el
primer error. Para listar las bases de datos, usa `SHOW DATABASES;`. La consola
no tiene una sentencia `USE`.

## Notas sobre WebAssembly {#webassembly-notes}

El playground usa el runtime de WebAssembly de .NET por defecto, que tiene un solo
thread. Un host estático puede servirlo, y no necesita encabezados de aislamiento
especiales. Todos los nodos comparten una pestaña y un transporte en memoria. No
se conectan a otras pestañas ni a otros hosts.

No hay sockets de red ni archivos de base de datos durables. Esto significa que
los backups no están disponibles, y tampoco lo están otras funcionalidades que
necesitan archivos, como el spill a disco.
