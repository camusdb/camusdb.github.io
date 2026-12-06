---
sidebar_position: 3.69
translation_source: 63ff87b703523c3ea31f4dbf03feed12b05cb134
---

# Dashboard del operador

Abre el puerto HTTP de un nodo de CamusDB en un navegador para comprobar su
estado y ver qué se está ejecutando. En **Activity**, puedes cancelar una
lectura lenta o hacer rollback de una transacción inactiva que bloquea otro
trabajo.

## Revisa la actividad {#view-activity}

Abre **Activity** y selecciona **Transactions** o **Statements**. Elige una fila
para abrir sus detalles. Una sentencia en ejecución enlaza con su transacción
abierta cuando hay una disponible. Las transacciones inactivas que tienen
escrituras o un lock de esquema aparecen marcadas en la lista.

**This node** se actualiza a intervalos de cinco segundos. Selecciona
**Cluster** para consultar todos los nodos. La lista del clúster también se
actualiza después de una acción. Para actualizarla bajo demanda, haz clic en
**Refresh**. Si un par no responde, su error aparece en la lista. Los
superusuarios ven toda la actividad. Los otros usuarios autenticados ven sus
propias filas.

### Cancela una consulta o termina una transacción {#cancel-a-query-or-kill-a-transaction}

1. Selecciona la sentencia o la transacción en **Activity**.
2. En el panel de detalles, elige **Cancel query** para detener una lectura
   cancelable o **Kill transaction** para hacer rollback de una transacción
   abierta.
3. Comprueba los detalles y confirma la acción.

Cancelar detiene la sentencia y deja abierta una transacción explícita.
Terminar (*kill*) una transacción hace rollback de sus escrituras y libera sus
locks. Si el rollback está pendiente, puedes ver `CADB0568`. Para más
información, consulta [Actividad de consultas](/docs/query-activity#kill-a-transaction).

## Vistas del dashboard {#what-it-shows}

| Vista | Qué muestra | Actualización |
| --- | --- | --- |
| Overview | El estado y la carga del nodo, con resúmenes de la actividad y de las consultas lentas | Actividad: 5 segundos. Consultas lentas: 15 segundos. |
| Activity | Las transacciones abiertas y las sentencias en ejecución | 5 segundos para este nodo. Bajo demanda para el clúster. |
| Slow queries | Las entradas recientes del [log de consultas lentas](/docs/slow-query-log) | 15 segundos |
| Metrics | Las tasas de solicitudes y las métricas del motor | 5 segundos |
| Cluster | La lista de miembros del clúster | 10 segundos |
| Databases | Las bases de datos y las bases de datos padre de las ramas, y las relaciones de la base de datos seleccionada | Bases de datos: 30 segundos. Relaciones: al seleccionar una base de datos. |
| Backups | Los backups visibles para este nodo | 60 segundos |
| Settings | Los ajustes del nodo y el overlay de ajustes del clúster | Al abrir la vista |

La barra superior y la vista abierta se actualizan periódicamente mientras la
pestaña del navegador está visible. Las vistas de lista permiten buscar y
ordenar por columna. Las métricas y las entradas de consultas lentas son locales
del nodo. Usa la exportación a Prometheus o a OpenTelemetry para el historial y
las alertas.

## Actívalo o desactívalo {#enable-or-disable-it}

El dashboard está activado por defecto.

```yaml
dashboard_enabled: true
dashboard_refresh_seconds: 2
```

Define `dashboard_enabled: false` y reinicia el nodo para que las páginas y los
endpoints del dashboard devuelvan 404. El ajuste dinámico
`dashboard_refresh_seconds` controla el intervalo de actualización de la barra
superior. El servidor ajusta el valor para que quede entre 1 y 300 segundos.

## Autenticación y permisos {#authentication}

Con la [autenticación](/docs/sql-authentication) activada, el dashboard te
redirige a `/SignIn` y guarda el token de sesión de corta duración en una
cookie Secure, HttpOnly, SameSite=Strict. Usa HTTPS para iniciar sesión de
forma remota. La cookie se aplica a las páginas del dashboard y a
`/v1/dashboard/*`. Cerrar la sesión revoca el token. Las API de SQL y de filas
usan bearer tokens.

Con la autenticación desactivada, conéctate desde el mismo nodo con `localhost`
o con una dirección de loopback. Quienes llaman de forma remota y las
solicitudes con otro nombre de host reciben HTTP 403.

La vista **Databases** aplica tus privilegios sobre bases de datos. Un
superusuario también puede abrir **Metrics** y **Settings**. El mismo privilegio
es necesario para **Slow queries** y **Cluster**.

### Encabezados de seguridad del navegador {#browser-security-headers}

Las páginas del dashboard envían `X-Frame-Options: DENY` y
`X-Content-Type-Options: nosniff`. La política de seguridad de contenido
(*Content Security Policy*) exige un nonce por solicitud para los scripts
inline.

### Endpoints de acciones {#action-endpoints}

| Endpoint | Cuerpo JSON |
| --- | --- |
| `POST /v1/dashboard/queries/cancel` | `{"queryId": "…"}` |
| `POST /v1/dashboard/transactions/kill` | `{"transactionId": "…"}` |

Los dos endpoints requieren `application/json`. El encabezado `Origin` debe
coincidir con el host y el puerto de la solicitud. Si la solicitud omite
`Origin`, debe enviar `Sec-Fetch-Site: same-origin`. El nodo escribe la acción y
su resultado en el log con el nivel Information. La entrada identifica el
objetivo y a quien llama. Para scripts, usa los
[comandos SQL con IDs vinculados](/docs/query-activity#bind-an-id).
