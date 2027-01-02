# Changelog

Novedades de Setto por versión. Lo lee Ajustes → Acerca de → "Ver novedades".

## 3.5.0 (sin publicar)

### Cambios
- Editor: F2, doble clic en la pestaña o clic derecho cambian el nombre de un archivo, y se escribe ahí mismo. Los marcadores pasan de F2 a F4.
- Editor: el árbol de carpetas es nuevo, con íconos por tipo de archivo, líneas que guían y colores para lo modificado y lo nuevo en git.
- Editor: en el árbol se puede duplicar, cortar, copiar, pegar, arrastrar para mover y borrar con Supr. También se maneja con las flechas.
- Editor: clic derecho sobre el código para cortar, copiar, pegar, buscar o comentar, y sobre la lista de abiertos.
- Editor: «Mostrar en el árbol» ubica el archivo de una pestaña, y «Cerrar las guardadas» cierra todo lo que no tiene cambios.
- Terminal: funciona en Mac. Abre la consola del sistema (zsh) y recuerda carpetas y comandos como en Windows.
- Cambiar de módulo desde la barra lateral ya no hace ruido.
- En Mac, la barra lateral les deja el lugar a los botones de la ventana y ya no repite el logo, que está en el Dock.
- En Mac, la app y su instalador llevan el logo nuevo.
- Los interruptores de Ajustes se ven centrados también en modo compacto.
- Ajustes → Sincronización: notas, textos guardados y contraseñas en todas tus computadoras, con tu propio Supabase. Las contraseñas viajan cifradas con una contraseña maestra que sólo sabés vos; las notas y los textos, sin cifrar.
- Consultas SQL funciona en Mac, con usuario y contraseña de SQL Server. La conexión va siempre cifrada. Entrar con la sesión de Windows sigue siendo sólo desde una PC con Windows.
- Claves: avisa si hay contraseñas guardadas desde otra computadora y, si una quedó distinta en las dos, deja elegir cuál vale.
- Repositorios: en Mac y Linux, las palabras con acento también aparecen en los archivos Windows-1252, sea cual sea el idioma del sistema.
- Portapapeles: las claves secretas de Supabase se tapan y no se guardan, como las demás.

## 3.4.0 (sin publicar)

### Cambios
- Repositorios: también encuentra los cambios sin confirmar y los archivos nuevos, y los marca.
- Repositorios: la flecha de cada resultado, o Espacio, muestra las líneas de alrededor sin abrir el archivo.
- Editor: buscar en las carpetas es mucho más rápido, muestra los resultados a medida que aparecen y se puede limitar por tipo de archivo. Reemplazar en archivos ya no traba la app.
- Editor: Ctrl+R va a un método, un procedimiento o un título. Ctrl+F2 marca una línea y F2 salta entre marcadores.
- Editor: filtrar las líneas de un log a una pestaña nueva, armar una lista para SQL con una columna pegada y quitar líneas vacías.
- Editor y Repositorios: una palabra con acento aparece también en los archivos Windows-1252.
- Repositorios: la primera búsqueda del día es mucho más rápida. Setto guarda una copia compacta de la última versión de cada repo y la mantiene al día sola.

## 3.3.1 (sin publicar)

### Cambios
- El oso se ve más grande y claro en la barra de tareas, en la barra lateral y en el widget.

## 3.3.0 (sin publicar)

### Nuevo
- Repositorios: buscar un texto en el código de todos los repos bajados a la vez. Los resultados aparecen a medida que se encuentran, agrupados por repo y archivo, y un clic abre el archivo en el Editor, en esa línea. También desde Ctrl+K.

### Cambios
- Logo nuevo: el oso, en el ícono de la app, la barra lateral y el widget.
- El recorte de pantalla aparece al instante, y la app ya no se traba mientras se saca la foto.
- Esc cancela el recorte, y Enter toma toda la pantalla, aunque el teclado esté en otro programa.

## 3.2.0 (sin publicar)

### Nuevo
- Recorte de pantalla con Ctrl+Alt+C, desde cualquier programa. Arrastrás una zona, hacés clic en una ventana o apretás Enter para todo. Al soltar ya está copiado y guardado en Capturas. Una lupa muestra el borde exacto, y con Espacio se corre la zona.
- Después del recorte queda unos segundos una vista previa en la esquina, para dibujar encima, copiar el texto o arrastrar la imagen a otro programa.

## 3.1.0 (sin publicar)

### Nuevo
- Editar datos desde el resultado: doble clic en una celda, agregar o eliminar filas. Una barra flotante muestra qué cambió y guarda en el lugar (Ctrl+S), con deshacer antes (Ctrl+Z) y después de guardar. Se aplica todo o nada, y si alguien cambió ese dato mientras tanto, no lo pisa.
- La ventanita de Ctrl+Alt+V, hecha de nuevo: una fila de tarjetas en el centro de la pantalla con el contenido a la vista (textos, código, colores y capturas). Se elige con ← →, se pega con Enter y se busca escribiendo. Entra con animación y un sonido propio.
- Las capturas salen mezcladas con lo último copiado, por hora, y una sacada con Setto cerrada se guarda al volver a abrirla.
- Comparar el resultado de una consulta con otra base u otro servidor: qué filas cambian, dato por dato, y cuáles faltan de un lado. Corre en modo lectura y se copia para Excel.
- Elegir cuántas filas traer (1.000, 5.000 o 20.000) en el pie del editor, y traer más desde el aviso del resultado.
- Un clic en el tiempo de la consulta muestra en qué se fue: conectar, el servidor o traer las filas. «Medir lecturas» agrega las páginas leídas por tabla.
- Tablas favoritas y recientes arriba del panel de objetos.
- Vista compacta: menú, botones y filas más chicos en toda la app. Ajustes → Letra y tamaño → Menús y paneles permite volver a la amplia.
- El panel de objetos de Consultas SQL se ensancha o achica arrastrando el borde.
- Pestañas de resultados con ícono, borde y la cantidad de filas.
- Ejecutar en verde, con F5 a la vista. F5 anda también con una celda en edición.
- Historial y favoritas en el panel lateral, por día. Los @parámetros se completan debajo del editor, sin recuadros.
- Resultados con más lugar y menos líneas; los errores muestran el mensaje del servidor y llevan a la línea.
- Consultas SQL renovada: el panel de objetos muestra el servidor como árbol, con todas sus bases para abrir y colapsar, la base en uso marcada y las columnas de cada tabla. Clic derecho para el CREATE TABLE, el SELECT con columnas o preparar un procedimiento.
- Un color por conexión, a la vista en la pestaña, el editor y al guardar datos. Las que tienen la etiqueta Producción o Cliente van en rojo solas.
- Color de detalle para elegir en Consultas SQL: neutro (de fábrica), lila, rosa o amarillo. Los avisos y detalles de toda la app usan esa paleta.
- Resultados: tipo de dato en cada columna y clic derecho para copiar la fila, copiar la columna para un IN o filtrar por ese valor.
- El pie del editor dice en qué base corre la consulta y avisa si F5 va a ejecutar sólo lo seleccionado.

### Correcciones
- La primera consulta después de abrir Setto podía tardar 10 segundos o más: ahora el motor de consultas se prepara al abrir la app y atiende varios pedidos a la vez.

## 3.0.4 (sin publicar)

### Correcciones
- Salir con consolas abiertas en la Terminal podía terminar en un cierre brusco: ahora Setto espera a que terminen.
- Un respaldo hecho justo mientras Setto guardaba un dato podía salir con ese archivo cortado y después no se podía restaurar.

## 3.0.3 (sin publicar)

### Correcciones
- Al pegar desde Ctrl+Alt+V o desde el widget con el teclado, Setto vuelve a la ventana donde estabas antes de mandar el Ctrl+V (a veces no se pegaba nada). Si no puede volver, o si ese programa está abierto como administrador, avisa y el texto queda copiado.
- Ctrl+Alt+V de nuevo cierra la ventanita.

## 3.0.2 (sin publicar)

### Nuevo
- Textos guardados: Ctrl+Alt+V abre un buscador desde cualquier programa y Enter pega. También busca en lo copiado y en las capturas, transforma antes de pegar y pega varios en secuencia. Se administran en Portapapeles → Guardados.
- Ajustes → Atajos: la lista de los que andan desde cualquier programa y dentro de Setto.
- Ajustes → volumen de los sonidos: Bajo, Medio y Alto.

### Correcciones
- Los sonidos se oían demasiado bajo y el primero se podía perder.

## 3.0.1 (sin publicar)

### Nuevo
- Setto se hizo de nuevo: interfaz limpia, liviana y pensada para el teclado, con temas y tamaño de letra a elección. Tus datos siguen siendo los mismos.
- Portapapeles, Claves, Consultas SQL, Notas, Editor con comparación de archivos, Capturas y videos, Gastos y Terminal, más un widget nuevo.
- Consultas SQL → un cartel dice si salió bien y cuántas filas cambió, y avisa si no cambió ninguna, si fue en modo lectura o si falta el COMMIT.
- Ajustes → doce temas: se suman Salvia, Rosa, Nieve, Bosque, Vino y Negro.

### Cambios
- El programa auxiliar de Windows (pega desde el widget y lee los archivos copiados) ahora viene en el instalador; antes se armaba en la PC. Si no arranca, Setto no lo vuelve a intentar hasta que se reabre y pega por otro camino.

## 2.18.0 (sin publicar)

### Nuevo
- Gastos → planes de pago: una factura se puede pagar en 2 o 3 cuotas. Al cargar o editar un pago, "Plan de pago" arma una tablita como la del plan real (cuota, mes, vencimiento, día en que se pagó e importe); el total se recalcula con las cuotas y con la fecha de pago la cuota queda pagada. Cada cuota se guarda en el mes en que se paga y no reemplaza la factura de ese mes. Se puede deshacer.
- Gastos → Tabla: el plan va entero en el mes de la factura que financia, en una sola línea (cuotas pagas y total) que despliega sus cuotas: verde pagada, roja por pagar.
- Gastos → avisos de vencimiento también para las cuotas con vencimiento cargado (el día anterior, el mismo día y una vez vencida).
- Gastos → Tabla: los servicios dados de baja siguen a la vista, tachados y al final de su categoría, con lo que se pagó; no muestran pendientes ni los generan. Se dan de baja o se reactivan desde su fila.
- Gastos → Tabla más clara: sólo muestra y suma lo pagado (los pendientes dicen "a pagar", con el último importe en el tooltip), el mes actual está marcado, los meses que no llegaron van atenuados y la columna Total queda fija a la derecha.

### Correcciones
- Gastos: cargar la fecha de pago en un pendiente lo marca como pagado, y un pendiente que ya tenía fecha abre como pagado.
- Gastos: al abrir un pendiente se propone el último importe pagado, no el que tenía cuando se creó.

### Para actualizar
- Correr `supabase/migrations/005_pagos_cuotas.sql` en el SQL Editor de Supabase (agrega las columnas de los planes de pago; se puede correr más de una vez).

## 2.17.0 (sin publicar)

### Nuevo
- Consultas: cuando un script termina bien (ALTER, CREATE, INSERT, paquetes…) se ve "Comandos ejecutados correctamente" con la hora, la duración y las filas afectadas, como en SSMS; si estabas en Solo lectura avisa que se deshizo.
- Widget: al copiar un video (Recortes → Ctrl+C) aparece "Video copiado" arriba, con Pegar y Ver, y la pestañita avisa.
- Videos: el reproductor ya permite adelantar y saltar.
- Videos copiados: si el video estaba en la carpeta temporal de Recortes (Ctrl+C sin guardarlo), Setto lo guarda en Videos\Setto y el widget avisa "Video guardado".
- Videos: columnas Nombre, Fecha y Tamaño, ordenables; se refresca sola cuando entra un video nuevo.
- Videos: renombrar desde el título del detalle.
- Videos → Marcas: editor para dibujar sobre el video (lápiz, resaltador, flecha, rectángulo, tapar datos y texto, con colores y grosores), cada marca visible en el tramo que elijas; se exporta como un video nuevo "(editado)".
- Videos → Para Claude: Claude no lee videos pero sí imágenes, así que Setto saca los cuadros donde cambia la pantalla (con su minuto). "Copiar resumen" deja una sola imagen en grilla para pegar en el chat con Ctrl+V; "Abrir carpeta" tiene cada cuadro y una nota contexto.md para arrastrar. Se guardan en Videos\Setto\Para Claude.
- Mascotas tejidas: en Inicio (saluda a la mañana, descansa de noche y el fin de semana, se pone curiosa si hay algo para mirar), la bienvenida, el buscador de repos y "Para Claude" mientras buscan, el aviso de actualización (descargando, lista o con error), los errores de un módulo y Videos vacío. Las animadas respetan Animaciones: ninguna; se apagan en Ajustes → Apariencia → Mascotas.
- Consultas: cuando falla la base o la conexión aparece la mascota roja con el error explicado (en los resultados, en el explorador y en "Revisar la conexión").
- Widget: la mascota reemplaza al logo, sin fondo. Abierto se mueve (mira con la lupa y festeja cuando copiás o pegás); en la pestaña del borde se mueve al pasar el mouse y cuando entra algo copiado.
- Mascotas con más vida: cada una suma un gesto de cuerpo al video (la naranja se balancea buscando, la verde salta, la roja se sacude, la violeta flota), las quietas respiran (la que descansa con sus "z"), tienen sombra en el piso y entran con un rebote. En Inicio está sentada abajo a la derecha y salta si la tocás; en el widget festeja completo al copiar y la pestaña del borde se mueve sola cada tanto.
- Barra lateral: el módulo activo es una pastilla oscura (clara en modo oscuro); contadores de lo que conviene mirar (claves débiles o repetidas, consultas con error hoy, videos nuevos sin ver, tickets con actividad hoy), que en la barra compacta son un puntito; y "Tus conexiones" con las últimas usadas, su etiqueta y la mascota según la última prueba (verde respondió, roja falló): un clic abre Consultas con esa conexión.
- Widget → Isla flotante: reemplaza a la pestaña del borde. Plegada es una pastilla negra arriba al centro (como la isla dinámica) con la mascota, la hora y lo nuevo sin ver; se ensancha al pasar el mouse. Al abrirse crece desde la pastilla hacia abajo y a los costados, oscura siempre, con la fila de íconos de las pestañas y la hora arriba; el modo mínimo va en dos columnas (lo copiado y las claves). Se fueron el arrastre por el borde y el cambio de lado.
- Isla: la pastilla dice "Setto" con el puntito verde; las copias y también las capturas de imagen nuevas suman un contador neutro. En la pestaña Capturas las imágenes son más chicas (5 por fila).
- Consultas pasa a llamarse SQL, con el ícono de base de datos. La tarjeta de la conexión (arriba del explorador) abre un selector para cambiar de conexión, con su estado y etiqueta, "Nueva conexión" y los detalles; al lado, un "+" para agregar una. Las pestañas se agrupan por conexión y base, con una etiqueta del color del ambiente que pliega el grupo (la de la pestaña activa no se pliega).
- SQL → Ir a objeto (Ctrl+P o el botón de arriba): busca tablas, vistas, procedimientos y funciones en todas las bases de la conexión (la actual primero; se puede sumar la base: "accounts lps"). Enter abre 100 filas o la definición, en su base.
- SQL → explorador: Favoritos (estrella en cada objeto o clic derecho) y Recientes arriba del árbol, por conexión y base. Color propio por conexión (en Detalles): tiñe la tarjeta, las pestañas, la etiqueta del grupo y la barra de arriba. La tarjeta muestra el estado en vivo ("42 ms · hace 3 min") y vuelve a probar sola cada 5 minutos mientras está a la vista.
- Inicio sin la luz que seguía al mouse en las tarjetas; la pantalla de apertura es neutra (sin manchas ni brillos violetas).
- Cargas: el skeleton tiene un solo destello que cruza la pantalla en todas las barras a la vez, aparece recién a los 180 ms (las cargas rápidas ya no parpadean) y, si tarda más de 1,5 s, muestra la mascota buscando con los segundos que van (por ejemplo, en una consulta lenta).
- Widget: el número de avisos de la pestañita ya no queda cortado contra el borde de la pantalla.
- Utilidades → Ambientes: guardás tus ambientes (IP,puerto, espejo y DBId) y con un clic cambiás los .cfg (DBPrincipal, DBMirror, DBId) y los argumentos de inicio de Visual Studio (/dbprincipal, /dbmirror, /dbid, también _second). Busca los archivos en la carpeta del workspace, muestra qué cambia en cada uno antes de escribir y guarda una copia. Desde Ctrl+K: "Cambiar a QA".
- Portapapeles → Videos: las grabaciones de Recortes (y la Game Bar) con su tamaño; avisa cuáles son pesadas (más de 200 MB) o sin uso (más de 30 días) y cuánto se libera, y se mandan a la Papelera de a una o varias. Reproductor y recorte de inicio y fin: se guarda como video nuevo al lado del original, sin perder calidad (incluye ffmpeg).
- Snippets: cada uno a su módulo. SQL → "Abrir en Consultas"; comandos → "Pegar en la terminal" (sin ejecutar, para revisarlo) además de "Ejecutar"; el resto → "Abrir en el Editor".
- Terminal: clic derecho como en Windows Terminal (con texto seleccionado copia; si no, pega).
- Consultas: si SQL Server niega un permiso (p. ej. INSERT), se explica con qué usuario se conecta y se ofrece "Cambiar usuario" y "Pasar a Escritura".
- SQL → pestañas agrupadas como en Chrome: cada grupo es un contenedor neutro con una línea del color de la conexión abajo; la etiqueta es un chip con flecha para plegar y, plegado, la cantidad de pestañas. Dentro de un grupo las pestañas no repiten el punto de conexión.
- SQL: la barra de pestañas empieza donde empieza el editor; el explorador ocupa todo el alto a la izquierda. "Ir a objeto" e "Historial" son íconos; Reabrir y Favoritas pasan al clic derecho de la pestaña (Ctrl+Shift+T y Ctrl+Shift+D). Si hay pestañas fuera de vista el borde se desvanece, la activa siempre queda a la vista y la rueda del mouse las desplaza.
- SQL más fluido: con más de 300 filas la grilla dibuja sólo las visibles (las columnas mantienen el ancho al desplazar y las flechas llevan la fila a la vista); el reloj de "Ejecutando" ya no redibuja toda la pantalla diez veces por segundo.
- Widget: al abrirse, el despliegue ya no se traba (los datos se refrescan al terminar la animación, salvo lo copiado); al cerrarse se encoge suave hasta la pastilla en vez de desaparecer de golpe.

### Correcciones
- Cerrar la app ya no pregunta por "cambios sin guardar" del Editor cuando se restauran solos al volver a abrir; avisa sólo si algo se perdería (un archivo de más de 1 MB o si no se pudo guardar la sesión).

## 2.16.0 (sin publicar)

### Diseño
- Widget en modo mínimo (nuevo, por defecto): un buscador (copiado y claves a la vez), tus claves más usadas como accesos con su logo (clic copia la contraseña, el ícono el usuario) y el historial de copiado en filas de una línea (clic copia, doble clic o Enter pega). Sin pestañas ni tarjetas arriba. El widget completo queda a un clic con el botón de cuadrícula del encabezado y se recuerda la elección.
- Editor: la barra lateral se moderniza. Íconos de archivo nítidos (Fluent, sin letras chiquitas adentro) con un color sutil por tipo (SQL, JS/TS, Markdown, config, log…); las carpetas con el mismo tamaño de letra que los archivos y la cantidad como etiqueta; agrupado por carpeta, los archivos cuelgan con sangría y una línea fina.
- Ajustes: "Guardar cambios" ya no queda suelto en la página; aparece sólo cuando hay cambios, como barra fija abajo con "Descartar" y "Guardar".
- Consultas: barra más tranquila; "Solo lectura" (lo normal) se ve discreto y sólo "Escritura" se marca en naranja; "Estadísticas" activo es un fondo suave con el ícono en color.
- Claves: en pantallas anchas, al costado de la ficha, la actividad (veces copiada, último uso) y las claves del mismo sitio o categoría, a un clic.
- Gastos: sin la doble línea debajo de las pestañas; los anillos sin dato son un contorno punteado tenue en lugar de "—".
- Portapapeles: cada fila muestra el ícono de su tipo (link, código, ticket, ruta, SQL…), igual que el widget.
- Radios unificados: tarjetas, avisos y menús con la misma curva; barra superior con el subtítulo más legible; cambio de módulo con un deslizamiento más corto (y sólo fundido en Animaciones: sutiles).
- Todas las pantallas usan el ancho completo con el mismo margen: Gastos, Conexiones, Tickets, Ajustes y el detalle de Claves, Notas, Snippets y Utilidades ya no se centran en una columna angosta.
- Menos ruido: el nombre del módulo ya no se repite como título grande dentro de la página (está en la barra superior), se quitó el "Nuevo gasto" duplicado, el detalle de Snippets ya no es una tarjeta dentro del panel, y el "+ Nuevo" genérico de la barra superior es un "+" discreto cuando el módulo no tiene una acción propia.
- Módulos con lista + detalle: las columnas tienen dos anchos fijos (navegación y lista), el mismo fondo que el panel separado por una línea fina, y los encabezados alineados a la misma altura.
- Inicio: los widgets de abajo se reparten todo el ancho, sin hueco al final de la fila.
- Íconos nuevos: Fluent UI System Icons, los de Windows 11 y Office (el módulo activo de la barra lateral se ve relleno, en el color de acento). Los íconos de lenguajes del Editor siguen como estaban.
- Fondo Mica de Windows 11: la barra lateral y la superior toman el tono del escritorio, como el Explorador. Se activa cuando el modo de Setto (claro u oscuro) coincide con el de Windows; se apaga en Ajustes → Apariencia.
- Letra Segoe UI Variable (la de Windows 11) por defecto; Inter sigue disponible en Ajustes → Texto. El código usa JetBrains Mono y, si falta, Cascadia.
- Avisos apilados: el más nuevo adelante y los anteriores asomando detrás; se abren al pasar el mouse, se cierran deslizándolos a la derecha y muestran cuánto les queda.
- Esqueletos de carga con la forma del contenido en lugar de "Cargando…" (resultados y explorador de Consultas, Gastos, historial del Editor).
- Estados vacíos con ilustración en el color de acento.

### Correcciones
- Letra: la migración a Segoe UI Variable no se guardaba y Ajustes seguía mostrando Inter; ahora se aplica de verdad (también a quien ya había instalado la versión anterior).
- Portapapeles: los textos largos se recortaban mal y uno solo podía ocupar toda la pantalla; ahora se ven en 3 líneas como el resto.
- Consultas: "Exportar todo a Excel" en la vista Todos (un archivo con una hoja por resultado). Mientras se lee el explorador se ve un esqueleto con forma de árbol.
- Ajustes: buscador arriba (fuente, mica, respaldo…), sin distinguir tildes.
- Claves, Notas y Tickets: las listas vacías o sin resultados se ven igual que en el resto de la app.
- Texto secundario (subtítulos, fechas) con un poco más de contraste, en claro y en oscuro.
- Widget: el ícono de la pestaña activa se ve relleno, como en la barra lateral.
- Ctrl+K: al escribir rápido y apretar Enter (o hacer clic) se abría un resultado de la búsqueda anterior. Los módulos, acciones y recientes ahora responden al instante; sólo lo externo espera.
- Inicio: el tema oscuro se aplica antes de pintar también en la app instalada (el script estaba bloqueado por la política de seguridad y dejaba un error en el registro).
- Terminal: las pestañas del mismo shell mantienen su número (cmd 1, cmd 2) al reordenarlas.
- Consultas: en la vista apilada cada resultado toma el alto de sus filas y se puede agrandar arrastrando el borde de abajo (doble clic: alto automático).
- Conexiones: pegar "ip,puerto" en el campo Servidor reparte la IP y el puerto en sus campos.
- Widget: el clic ahora **copia** (como Ctrl+C) y el doble clic, Enter o 1–9 pegan en la app de adelante. Al pasar el mouse: botones Copiar y Pegar; la vista previa tiene "Copiar" como principal y las transformaciones (MAYÚSCULAS, sin espacios…) se copian. El historial se agrupa en Fijados / Recién / Hoy / Antes, con una barrita del color del tipo, y la confirmación dice "Copiado" o "Pegado". Ctrl+C copia el elegido.
- Consultas: con varias consultas, los resultados se ven todos juntos, uno debajo del otro como en SSMS (pestaña "Todos"); "Ver solo este" o las pestañas Resultado N muestran uno solo, y se recuerda la preferencia.
- Consultas: si una tabla "no existe" porque la consulta corrió en otra base (conexión sin base elegida → master), se avisa en qué base está y se ofrece "Ejecutar en wgdb_000" con un clic.
- Conexiones: el puerto tiene su propio campo; cambiar la IP ya no obliga a reescribir ",puerto".
- Terminal: renombrar pestañas con doble clic, F2 o clic derecho (antes la terminal se quedaba con el foco y lo escrito iba a la consola) y reordenarlas arrastrando o desde el menú.
- Snippets: con scroll horizontal el código ya no pasa por encima de los números de línea; las imágenes pegadas se ven (en el editor, como miniaturas en vez de sólo `![img:…]`; en la vista, con Copiar imagen y Ver grande); las variables `{{…}}` se resaltan y se listan ("Pide: usuario, perfil"), y el editor explica cómo escribirlas y tiene un botón "Variable".
- Widget y selector de snippets: pegar cerraba Setto instalado. El Ctrl+V se simulaba lanzando wscript con un .js y el antivirus de la empresa (CrowdStrike) mataba Setto.exe con ese patrón (código 0xE0000027). Ahora la tecla la manda el ayudante que ya está corriendo (con PowerShell de respaldo).
- Widget: si el proceso de la barra se cae, se recarga sola; los cierres de ventanas quedan en el registro.

### Consultas
- Autocompletado de T-SQL con las tablas, vistas, columnas y procedimientos de la base elegida (también `esquema.tabla`).
- Resultados: exportar a Excel (.xlsx con encabezado fijo y filtros) y "Copiar como INSERT" (de a 1000 filas).
- Favoritas: la ★ guarda la consulta; aparecen en Historial y en Ctrl+K (que también busca en el historial y crea una consulta nueva).
- Botón Ejecutar dividido: dice "Ejecutar selección" cuando hay algo seleccionado, menú con Ejecutar todo / selección / lote actual (Ctrl+Shift+Enter) y "Detener" con el tiempo mientras corre.
- Tema de color propio (botón de paleta), independiente del Editor.
- Conexiones desde Consultas: "Nueva conexión" en el selector, "Editar" con el formulario completo y errores de conexión resumidos ("El servidor no responde", "Usuario o contraseña rechazados") con el detalle a un clic.

### Consultas: edición como DataGrip y formateo
- Mucho más rápido: el ejecutor queda encendido y reutiliza las conexiones, y las filas se leen con código compilado (un SELECT de 100 filas pasó de ~2 s a ~0,2 s; el autocompletado, de 13 s a 1 s; probar una conexión, a 20 ms).
- Al editar una celda: escribir NULL la deja en NULL; vaciar un número o una fecha también; en texto, vacío es texto vacío.
- Editar resultados de una tabla: doble clic en la celda, + Fila, clic derecho para NULL o eliminar; ✓ Commit (Ctrl+Enter) aplica en una transacción y ✕ Rollback descarta. Funciona con `USE base` y con tablas sin clave primaria.
- Selección de celdas: Ctrl+A, Shift+clic, arrastrar o Shift+flechas; Ctrl+C copia para Excel.
- Formatear SQL (Ctrl+Shift+F) y tamaño propio de Consultas (interfaz y letra del editor), junto al tema.

### Consultas: más herramientas
- Ordenar por columna (clic en el encabezado; Ctrl+clic selecciona la columna).
- Parámetros: escribí `@cuenta` y al ejecutar te pide el valor (números como número, NULL como NULL); se recuerdan por pestaña.
- Copiar como tabla de Jira o Markdown (todo o la selección), además de Excel e INSERT.
- Visor de valores: doble clic en un resultado no editable (o Shift+Enter / clic derecho) muestra el valor completo, con JSON y XML formateados.
- Estadísticas: muestra lecturas lógicas y CPU por consulta, con las tablas que más leen.
- Pestañas: renombrar con F2 o clic derecho (Duplicar, Guardar en favoritas, Cerrar las demás).
- Sólo se editan tablas de usuario (no vistas ni tablas del sistema) y sin columnas calculadas.

### Editor y Consultas: detalles visuales
- Editor: la ruta muestra carpetas y unidad con su ícono (clic abre esa carpeta en el Explorador, Ctrl+clic copia la ruta), la barra de estado muestra el lenguaje con su ícono y la rama de git, el archivo abierto queda resaltado en el árbol y la pantalla vacía lista los recientes.
- Consultas: filas alternadas, columnas que se agrandan arrastrando el borde (doble clic vuelve al ancho automático), ícono del tipo en cada encabezado, filas compactas o cómodas, la línea del error marcada en rojo en el editor, Mensajes como línea de tiempo (el detalle técnico de estadísticas plegado), ★ en las pestañas favoritas y encabezados fijos en el explorador de objetos.

### Widget
- Ticket en curso: "Trabajar en WIGOS-…" y las capturas nuevas se le asignan solas; abrir en Jira o ver sus capturas desde el widget.
- Recién copiado: según el tipo (ticket, SQL, JSON, ruta, fecha…) sus acciones a un clic, como abrir el SQL en Consultas o pegarlo formateado.
- Lo que más usás: tus claves, snippets y consultas favoritas más usadas, a un clic.
- Elegí qué pestañas ver y en qué orden.

### Claves
- Logos también para claves sin URL: por marca conocida en el nombre (AWS, Atlassian, Bamboo, bancos…), por el dominio del correo o probando "nombre.com".

### Animaciones
- Cambio de módulo con fundido suave (View Transitions), barras que crecen, anillos que se dibujan y números que cuentan en Inicio y Gastos, resultados de Ctrl+K en cascada.
- Detalles: la ★ rebota con chispas, copiar muestra ✓, las filas guardadas destellan en verde y las descartadas vuelven con un fundido, el botón brilla mientras ejecuta, los botones se hunden al apretarlos y las tarjetas tienen una luz que sigue al mouse.
- Festejos chiquitos: al pagar lo último del mes en Gastos y en el primer commit del día en Consultas.
- Ajustes → Apariencia → Animaciones: Completas, Sutiles (sin festejos ni brillos) o Ninguna. Si Windows tiene las animaciones apagadas, se respeta.

### Inicio
- Inicio nuevo en formato bento (tarjetas de distintos tamaños, fondo casi negro): bienvenida con chequeo de estado (conexiones, gastos, claves débiles o repetidas, tickets y consultas con error), Gastos y Conexiones con anillo y botón de acción ("Probar todas"), actividad de Consultas en un gráfico de área de 2 semanas y ajustes rápidos (modo oscuro, animaciones, barra lateral).

### Gastos
- Movimientos: filtros con selector propio, resumen (total, cantidad, promedio y categoría principal) y categorías con su color.
- Tabla: totales del año con mini barras y montos teñidos según su peso (resalta los meses caros).

## 2.15.0 (sin publicar)

### Consultas (nuevo)
- Nuevo módulo Consultas: SQL contra las conexiones de Conexiones → Bases de datos, con pestañas que se guardan solas (cerrar una no la borra: Ctrl+Shift+T la reabre), historial de todo lo ejecutado, F5 / Ctrl+Enter (sólo lo seleccionado si hay selección), varios resultados y mensajes PRINT, "Ir a la línea" del error y modo lectura por defecto (todo corre en una transacción que se deshace).
- Comparar: la misma consulta en dos conexiones y sólo lo distinto (viene lista para los General Params).
- Si la conexión falla (contraseña vencida, IP o instancia que cambió) se abre un aviso para poner el dato nuevo: se prueba, se guarda en la conexión y la consulta se reintenta sola.
- Explorador de objetos: tablas (con filas), vistas, procedimientos, funciones, disparadores y sinónimos de la base; columnas y parámetros; doble clic trae 100 filas o abre la definición; clic derecho para Modificar (ALTER), script CREATE, plantilla EXEC y copiar o insertar el nombre.
- Selectores de conexión y de base propios (con búsqueda), ícono de SQL Server, color por ambiente sólo para lo que no es Prod (QA ámbar, LPS celeste, Dev verde), barra de estado al pie y botón Ejecutar verde.

### Gastos
- Panorama del mes con mini barras y anillos con brillo (este mes, variables, pendientes y presupuesto); gráfico del año con degradé, el mes elegido encendido y la curva del año anterior suavizada.

### Diseño
- Botones, chips, controles segmentados, buscadores y avisos rectangulares con esquinas redondeadas (sin forma de píldora).
- El encabezado se integra a la barra lateral; modo foco (F11); menús contextuales con atajos; esqueletos de carga; scrollbars finas.
- Claves agrupadas de la A a la Z con índice de letras; íconos de archivos del Editor que siguen al tema; widget flotante renovado con apertura suave.
- Estilo oscuro Negro con fondo negro puro.

## 2.14.0 (sin publicar)

### Gastos
- Presupuesto por categoría: en "Presupuestos…" ponés un tope mensual para cada categoría (variables y de servicios) y, si querés, un total. El Resumen muestra una barra por categoría ordenada por lo que usaste (amarilla desde el 80 %, roja al pasarte) y avisos como "Superaste Supermercado por $ 12.000"; Inicio muestra las 2 categorías más comprometidas.
- Gastos recurrentes que se cargan solos: marcá un gasto como "Se repite" (todos los meses, semanas o años) o escribí "netflix 5000 todos los meses" en el agregado rápido. Al abrir Gastos o Inicio se cargan los vencidos (recupera hasta 3 meses, nunca duplica) con un aviso "Cargamos N gastos recurrentes" y Deshacer. Nueva vista Recurrentes para pausar, editar o eliminar.

### Portapapeles
- Buscar en todo lo copiado, también dentro de las capturas: la búsqueda de la barra flotante, del módulo Portapapeles y de Ctrl+K usa una búsqueda única en main sobre los textos (historial y fijados; nunca los sensibles) y las capturas (texto de la imagen por OCR, nota, ticket, app y ventana), ordenada por frase exacta > todas las palabras > parecido (tolera errores de tipeo) y lo más reciente. Cada resultado muestra el texto que coincidió con las palabras resaltadas, el tipo y la miniatura de las capturas. En la barra: filtros Todo · Texto · Capturas, Enter pega como siempre y Alt+Enter copia el texto de una captura.
- OCR en segundo plano: las capturas nuevas se leen al momento (cola, de a una) y las viejas sin texto se completan de a poco (2 por minuto mientras usás la compu, 6 si está quieta), así la búsqueda alcanza el historial sin cargar la máquina.

### Tickets
- Nuevo módulo Tickets: un lugar por ticket (WIGOS-132764). Lista los tickets que aparecen en lo copiado, las capturas (ticket asignado o texto de la imagen), las notas (incluido el Bloc), los snippets y los archivos recientes del editor, ordenados por última actividad y con cuántas referencias hay de cada fuente; se pueden buscar, fijar y agregar a mano. La página del ticket junta capturas (arrastrables), notas, snippets, copiados y archivos, con título opcional, «Abrir en Jira» (URL de Conexiones), «Comentario de evidencia», «Nueva nota del ticket» (plantilla Resumen / Análisis / Pasos / Pendientes) y «Exportar todo» (carpeta con las imágenes y un .md). Escribir una clave en Ctrl+K abre su página. Los copiados sensibles nunca aparecen.
- El módulo de IA que analizaba tickets ahora se llama «Resolver con IA».

### Claves
- Nuevo: sincronizar contraseñas entre computadoras (Claves → ⋯ → Sincronizar contraseñas). Se cifran de extremo a extremo con una contraseña maestra que no sale de tu PC; en otra computadora, al ingresarla, aparecen las que faltan. Cada credencial muestra si está sincronizada o sólo en esta PC; si una contraseña difiere y no se sabe cuál es más nueva, no se pisa: queda en «Conflicto» y elegís cuál usar (con Deshacer). Se puede cambiar la contraseña maestra o desactivar (borra las copias de la nube). Requiere correr la migración 004 en Supabase; en modo local no está disponible.
- Claves con el estilo de líneas finas: ítem activo como tarjeta con borde fino, encabezados de sección chicos en mayúsculas y atajos en chips.

### Diseño
- Nuevo estilo de líneas finas: barra lateral clara con la marca, el buscador (Ctrl K) y secciones plegables; el módulo activo es una tarjeta blanca con borde fino.
- El contenido va en un panel flotante con bordes redondeados; el encabezado claro muestra el módulo actual, "Nuevo" y los controles de ventana.
- Íconos de trazo fino en toda la app y botones de contorno con forma de píldora.

### Diseño: Inicio, Gastos, Conexiones, Ajustes y Utilidades
- Inicio más tranquilo: "Hola" y la fecha en una línea, sin halo de color; los widgets son tarjetas blancas con borde fino y encabezado chico.
- Gastos: gráficos de trazo fino (barras finas sin degradé, ejes y grilla grises, dona más delgada que pasa la leyenda abajo si no entra); filtros de Movimientos en una sola fila; los "Rápidos" son píldoras de contorno.
- Tarjetas de indicadores, conexiones y estados vacíos con íconos grises en tile de borde fino (sin tiles lila ni degradés); controles segmentados claros con el segmento activo blanco.
- Conexiones: la descripción de cada servicio ya no se corta y el estado va en su propia línea. Ajustes y Utilidades marcan la sección activa como tarjeta blanca con borde fino. Acerca de en una tarjeta simple, sin halo.

### Diseño: Snippets, Portapapeles, Editor, Terminal, API Lab, Repos, Comparar y Tickets
- Los paneles laterales internos son grises como la barra de la app, con filas de 30 px y el ítem activo como tarjeta blanca con borde fino; encabezados de sección chicos en mayúsculas.
- Barras de herramientas de 42 px con línea fina abajo; filtros, etiquetas y lenguajes como píldoras de borde fino; tarjetas blancas con borde fino en lugar de rellenos grises.
- Terminal: las sesiones son píldoras sobre una barra clara. API Lab: pestañas en píldora y panel más ancho para que no se corten. Tickets: pasos y tarjetas sin rellenos de color.
- Ctrl+K, modales, paneles laterales, la búsqueda en archivos y los avisos: blancos con borde fino, sombra suave, 14 px de radio y encabezado y pie separados por líneas finas. La ventana de atajos ya no encima las descripciones largas.

### Comodidad
- Al cerrar la ventana con cambios sin guardar, Setto pregunta antes de perderlos.
- Ctrl+Z deshace la última acción con "Deshacer" (borrar una clave, un snippet, un gasto…), salvo mientras escribís.
- Al abrir una versión nueva se muestran sus novedades una sola vez.

### Plataforma
- Instalador mucho más liviano: los paquetes que sólo usa la interfaz ya no se copian aparte (se empaquetan con Vite) y se quitaron dependencias sin uso (devicon, vscode-material-icons, openai, electron-store).
- Ninguna clave de servicio queda dentro de la app: la de Supabase se configura en Conexiones → Supabase.
- Actualizaciones: los chequeos automáticos ya no muestran errores cuando no hay versiones publicadas o no hay red. "Buscar actualizaciones" a mano en Ajustes → Acerca de; el aviso muestra el progreso de la descarga y los errores, con "Reintentar".
- Más estable: un error en segundo plano ya no cierra la app (se registra y se avisa); si una ventana falla al cargar aparece una pantalla con "Recargar"; las consolas de Terminal se cierran al salir.
- Datos más seguros: un archivo cifrado que no se puede leer se aparta como `.corrupt-<fecha>` en vez de pisarse; las escrituras cifradas son atómicas; el historial del portapapeles y el índice de Capturas hacen copia antes de reescribir.
- Capturas: la limpieza automática nunca borra las fijadas, anotadas o con ticket, nota o etiquetas, y manda a la papelera del sistema en vez de borrar.
- Sincronización: se cancela (con un mensaje claro) si la carpeta de notas no está disponible, si en esta PC no hay nada pero en la nube sí, o si borraría más del 30 % de lo remoto.
- Arranque más rápido: la ventana principal carga ~26 % menos JavaScript al abrir (íconos sin los estilos que no se usan, Novedades y Markdown se cargan cuando hacen falta).
- Cada ventana sólo puede usar lo suyo: la barra flotante y el selector de snippets no acceden a la terminal, archivos, ajustes ni respaldos (también se verifica en el proceso principal).
- API Lab: los scripts pre/post corren en un hilo aislado con límite de memoria y se cortan a los 2 s pase lo que pase.
- Privacidad en Notas y Editor: la vista previa de Markdown ya no descarga imágenes de internet por su cuenta; aparece "Cargar imagen remota" y se baja sólo si hacés clic. Se quitan iframes y videos remotos.
- Restaurar un respaldo es todo o nada: se prepara aparte, se valida y recién ahí reemplaza los datos (lo que no estaba en el respaldo se quita, con copia en `restore-backup-<fecha>`); si algo falla, todo queda como estaba.
- Más liviano en segundo plano: el sondeo de Capturas no hashea la imagen entera cada vez, el log no consulta el disco en cada línea y el respaldo automático espera a que la PC esté ociosa.
- Fuentes incluidas en la app (sin Google Fonts).
- La copia de desarrollo ya no registra atajos globales (no le roba los atajos a la app instalada).

### Gastos e Inicio
- Un gasto escrito en la captura rápida (Ctrl+Shift+Espacio) o en Inicio se guarda directo, con "Deshacer", sin salir de donde estás; sólo se abre Gastos si no se entiende el monto.
- Sin conexión los cambios quedan en este equipo y se suben en orden: ya no se pierden ediciones hechas mientras sincroniza, un cambio viejo no pisa uno nuevo y uno que Supabase rechaza se descarta con aviso en vez de trabar la cola.
- Se cargan todos los movimientos (antes se cortaba en 1000 por tabla), Supabase tiene 12 s para responder (nunca más "sincronizando" eterno) y los borrados hechos en otra PC se detectan al sincronizar.
- Inicio y el dock leen sólo los totales del mes, sin la carga completa. Cada widget de Inicio distingue "no conectado", "sin conexión (copia local)" y "error, Reintentar"; un error ya no se muestra como lista vacía.
- Inicio: los snippets con `{{variables}}` se completan ahí mismo; los archivos recientes abren en la línea guardada; los widgets se llaman "Claves" y "Portapapeles".
- Borrar un gasto o un pago usa el aviso con "Deshacer" de toda la app. Se quitó "Importar histórico 2024–2025".

### Claves, Portapapeles, Snippets, Barra y Conexiones
- Claves: mismas teclas en Ctrl+K, la barra y el módulo (Enter copia la contraseña, Shift+Enter el usuario); con PIN, Ctrl+K y la barra abren Claves, piden el PIN y copian. Sin Supabase (o en modo solo local) funciona tranquila: "Solo en esta computadora", sin reintentos ni avisos de sin conexión.
- Borrar una clave, un snippet, una captura o un copiado es inmediato con "Deshacer"; "Vaciar" el historial pide confirmación.
- Portapapeles: abre en Texto si no hay imágenes, deja de consultar cuando no está a la vista, el orden ya no se corta y Ctrl+K busca desde 2 letras (hasta 6 resultados).
- Pegar desde el selector o la barra devuelve lo que tenías copiado; si wscript falla se prueba PowerShell y si no, aviso "Copiado — pegalo con Ctrl+V".
- Utilidades conserva lo escrito en cada herramienta; Ctrl+K sólo carga su herramienta. Editor en Ctrl+K muestra recientes sin escribir y marca los que ya no existen.
- La barra aparece en el monitor del cursor y Claves ya no espera a Gastos. Conexiones muestra "Modo solo local" en Supabase.

### Navegación y bienvenida
- Sin pestañas arriba: la barra lateral es la navegación y la barra superior muestra el módulo actual. Los últimos 6 módulos usados conservan su estado (Terminal, Editor y los que tienen cambios sin guardar nunca se cierran) y se recuerda el último.
- Atajos: Ctrl+1…9 abre el módulo N de la barra lateral; Ctrl+` (y Ctrl+Tab fuera del Editor) recorre los recientes.
- Nombres unificados: Claves, Portapapeles, Conexiones; la barra plegada muestra el nombre completo (sólo Portapapeles → "Copiado" y Buscar en repos → "Repos", porque no entran).
- Bienvenida en el primer arranque (tema y tamaño, módulos, Supabase o modo solo local, atajos); se vuelve a ver desde Ajustes → Acerca de, donde también están "Buscar actualizaciones" y "Ver novedades".
- Avisos con acción ("Deshacer", 6 s), apilables, que se pausan con el mouse encima y se leen con lector de pantalla. Ctrl+K muestra "Recientes" sin escribir y la acción de Shift+Enter de cada resultado.
- Sincronización: si se frena por borrar muchas notas o snippets en la nube, Ajustes ofrece confirmar y reintentar.

### Bloc y barra flotante
- Nueva pestaña "Bloc" en la barra flotante: un anotador siempre a mano que se guarda solo (es la nota `Bloc.md`, así que se sincroniza con las notas). Muestra caracteres y líneas, y tiene "Copiar todo", "Limpiar" (con "Deshacer") y "Abrir en Notas" (activa el módulo si estaba oculto), más las 3 últimas notas.
- Con Ctrl+Alt+D y la pestaña Bloc activa, escribís directo en el Bloc. En Ctrl+K, "Bloc" abre la barra en esa pestaña.
- La barra flotante adopta el estilo de líneas finas: panel blanco con borde fino, pestañas con una raya debajo de la activa, botones de píldora y teclas en chips, en claro y oscuro.

## Cómo publicar una versión

1. Subir `version` en `package.json` (y `npm install` para actualizar el lock) y pasar "(sin publicar)" a la fecha en este archivo.
2. Commit en `main`.
3. `git tag vX.Y.Z && git push origin vX.Y.Z`.
4. El workflow `.github/workflows/release.yml` (Windows) instala, corre typecheck y tests, compila, verifica que no haya claves embebidas y publica el instalador en GitHub Releases. Las instalaciones existentes lo ven en el próximo chequeo (al abrir y cada 4 h) o con "Buscar actualizaciones".

`npm run package` arma el instalador localmente sin publicar nada (`--publish never`).
