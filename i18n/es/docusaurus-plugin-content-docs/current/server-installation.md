---
sidebar_position: 0.9
description: "Instala un nodo standalone de CamusDB con la herramienta de NuGet, Homebrew en macOS o Linux, un archivo para Windows o Docker."
translation_source: e6e9cc6021db06ac36c1e62d248f7a1fa412f16a
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# Instalación del servidor

Instala un nodo standalone de CamusDB para ejecutar SQL en tu máquina o junto a
tu aplicación.

| Método | Requisitos | Elígelo cuando |
| --- | --- | --- |
| Herramienta de NuGet | El SDK de .NET 10 para instalar la herramienta | Ya usas .NET y quieres un comando global `camusdb`. |
| Homebrew | Homebrew en macOS o Linux | Quieres un comando nativo o un servicio en segundo plano, con el runtime incluido. |
| Archivo para Windows | Windows con soporte para x64 | Quieres ejecutar el servidor en una terminal con el runtime incluido. |
| Docker | Un motor de Docker en ejecución | Quieres un contenedor que guarda sus datos en un volumen con nombre. |

## Instala e inicia el nodo {#install-and-start}

Elige un método. Los ejemplos inician un nodo standalone con la API REST en el
puerto `5095` y gRPC en el puerto `5096`. Detén cualquier nodo que use estos
puertos antes de iniciar otro.

<Tabs groupId="camusdb-install" defaultValue="nuget">
<TabItem value="nuget" label="Herramienta de NuGet">

Instala el [SDK de .NET 10](https://dotnet.microsoft.com/en-us/download/dotnet/10.0).
El servidor es la herramienta `CamusDB.Server` de NuGet, y su comando es
`camusdb`.

```bash
dotnet tool install --global CamusDB.Server
camusdb
```

Si no hay un archivo de configuración, el nodo usa los valores por defecto
integrados y guarda los datos en tu directorio de datos de usuario. Las primeras
líneas de la salida indican la configuración y el directorio de datos. Detén un
nodo en primer plano con Ctrl+C.

`camusdb init` escribe un archivo de configuración inicial y crea el directorio
de datos por defecto.

```bash
camusdb init
```

Edita el archivo y reinicia `camusdb`. Si el archivo ya existe, `init` devuelve
un error. Para sobrescribirlo, ejecuta `camusdb init --force`. Para las rutas,
consulta [Configuración y datos](#configuration-and-data).

Detén el nodo antes de actualizar la herramienta.

```bash
dotnet tool update --global CamusDB.Server
camusdb
```

</TabItem>
<TabItem value="homebrew" label="Homebrew">

En macOS o Linux, instálalo con [Homebrew](https://brew.sh). El paquete incluye
el runtime de .NET. Esto significa que no necesitas instalar .NET.

```bash
brew install camusdb/tap/camusdb
camusdb
```

El comando `camusdb` inicia el nodo en primer plano con tu configuración de
usuario. Detenlo con Ctrl+C. Homebrew también puede ejecutar el nodo como un
servicio en segundo plano.

```bash
brew services start camusdb
```

El servicio lee `$(brew --prefix)/var/camusdb/config.yml` y guarda sus datos en
`$(brew --prefix)/var/camusdb/data`. No lee tu configuración de usuario.
Homebrew escribe la configuración del servicio cuando instalas el paquete, y una
actualización no cambia tus ediciones.

Los comandos `brew services` también detienen y reinician el servicio.

```bash
brew services stop camusdb
brew services restart camusdb
```

Después de una actualización, reinicia el servicio para cargar la nueva versión.

```bash
brew upgrade camusdb
brew services restart camusdb
```

Si usas el comando en primer plano, detenlo antes de la actualización y vuelve a
iniciarlo después.

</TabItem>
<TabItem value="windows-archive" label="Archivo para Windows">

Descarga un archivo cuyo nombre termine en `-win-x64.zip` de las
[versiones de CamusDB](https://github.com/camusdb/camusdb/releases) y
descomprímelo. El archivo incluye el runtime de .NET. En Windows con Arm,
el servidor se ejecuta con emulación de x64.

En PowerShell, abre el directorio donde descomprimiste el archivo e inicia
el servidor.

```powershell
.\CamusDB.exe
```

El comando se ejecuta en primer plano. Para actualizar, detén el servidor y
descomprime la nueva versión en otro directorio. Inicia el nuevo ejecutable.
Usa los mismos directorios de configuración y datos del usuario.

</TabItem>
<TabItem value="docker" label="Docker">

La imagen `camusdb/camusdb` incluye el runtime. Este comando la inicia con los
archivos de la base de datos en el volumen `camus-data`.

```bash
docker run --rm \
  -p 5095:5095 \
  -p 5096:5096 \
  -v camus-data:/data \
  --name camusdb camusdb/camusdb:latest
```

`--rm` elimina el contenedor cuando se detiene. El volumen `camus-data` se
conserva para la siguiente ejecución. Detén el nodo con Ctrl+C, o ejecuta
`docker stop camusdb` desde otra terminal.

Para actualizar, detén el contenedor y descarga la imagen. Después vuelve a
iniciar el contenedor con el mismo volumen.

```bash
docker pull camusdb/camusdb:latest
```

Para fijar una versión del servidor, usa una etiqueta de versión, como `0.18.5`,
en lugar de `latest`.

</TabItem>
</Tabs>

## Comprueba el nodo {#check-the-node}

Desde otra terminal, comprueba que el nodo responde.

```bash
curl --fail http://localhost:5095/health
```

`/health` responde cuando el listener HTTP se inicia. El almacenamiento puede
necesitar unos segundos más antes de que el nodo pueda ejecutar sentencias.

Para ejecutar SQL, conéctate con [camus-cli](/docs/camus-cli) o con la
[Web Console](/docs/web-console). Se instalan por separado. Para crear una base
de datos y ejecutar tus primeras consultas, sigue el
[tutorial](/docs/intro#connect-with-the-sql-shell). Debes crear una base de
datos antes de usarla.

## Configuración y datos {#configuration-and-data}

La tabla muestra las ubicaciones por defecto. Algunas ubicaciones tienen
prioridad, como un archivo `camusdb.yml` en el directorio de trabajo. Para el
orden completo, consulta
[Búsqueda de la configuración](/docs/configuration#configuration-discovery).

| Instalación | Configuración | Datos |
| --- | --- | --- |
| Comando en primer plano en macOS o Linux | `~/.camusdb/config.yml` | `$XDG_DATA_HOME/camusdb` si está definida; si no, `~/.local/share/camusdb` |
| Comando en primer plano en Windows | `%APPDATA%\camusdb\config.yml` | `%LOCALAPPDATA%\camusdb` |
| Servicio de Homebrew | `$(brew --prefix)/var/camusdb/config.yml` | `$(brew --prefix)/var/camusdb/data` |
| El comando de Docker de arriba | Los valores por defecto integrados y la línea de comandos de la imagen | `/data`, en el volumen `camus-data` |

`camusdb init` escribe el archivo de configuración de esta tabla. `CAMUS_HOME`
mueve la configuración de usuario a `$CAMUS_HOME/config.yml` y el directorio de
datos por defecto a `$CAMUS_HOME/data`. El servicio de Homebrew usa
`CAMUS_HOME` para sus rutas.

El servicio de Homebrew escribe su log en `$(brew --prefix)/var/log/camusdb.log`.
Un nodo en primer plano escribe en su consola. Para el contenedor de Docker, usa
`docker logs camusdb` mientras el contenedor exista.

Para los ajustes, como los puertos y TLS, consulta la
[referencia de ajustes](/docs/settings-reference).

## Ejecuta un clúster {#run-a-cluster}

Los comandos de esta página ejecutan un solo nodo standalone. Para un clúster
local, empieza con [el ejemplo de Aspire](/docs/aspire#try-the-three-node-notes-example),
o sigue la página [Modo clúster](/docs/cluster) para una configuración manual.
Para Kubernetes, usa el [operador de Kubernetes](/docs/kubernetes-operator).
