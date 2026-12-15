# Setto 2.18.0 | Revisión de estabilidad

Base revisada: main, c48343e. Inventario estático de los 18 plugins, revisión
detallada de Notas, Tickets y Capturas y comprobaciones puntuales del shell,
persistencia e IPC. No se midieron tiempos de interacción, RAM ni CPU en vivo.

## Cambios de esta rama

- Notas conserva el borrador si falla la escritura al navegar. Una lectura
  anterior queda invalidada al escribir o seleccionar otra nota.
- Tickets y Capturas comparten la carga en tandas de hasta 12 solicitudes.
  Se quitaron los cortes de 60 y 40 elementos al generar evidencia. El panel
  de Capturas aún consulta hasta 500 elementos.
- Tickets exporta los IDs usados para generar el Markdown. Copia las imágenes
  de forma asíncrona y propaga errores. Si falla una copia, pueden quedar
  archivos parciales en destino. La exportación no es transaccional.

## Backlog por prioridad

| Prioridad | Área | Próxima acción y criterio de aceptación |
|---|---|---|
| P1 | Settings, Connections, Credentials | Revisar los consumidores de settings.service.ts. Con safeStorage indisponible, encrypt devuelve el valor original. Evitar persistir secretos nuevos sin cifrar, informar al usuario y probar migración sin perder acceso a valores previos. |
| P1 | Notes, File Editor | Probar cierre de ventana con escritura pendiente y disco lleno. Antes de cerrar, esperar confirmación de guardado o permitir recuperar el borrador. beforeunload por sí solo no garantiza que termine el IPC. |
| P1 | Tickets, Captures | Probar exportación con títulos repetidos, archivos que desaparecen y más de 500 capturas. Paginar la consulta y validar que cada referencia corresponda a un PNG. Evitar dejar exportaciones parciales. |
| P2 | SQL Runner, Terminal, Tickets | App.tsx mantiene pestañas inactivas montadas. Medir actividad con varias abiertas. Tickets consulta cada 20 s según visibilidad del documento. Pausar refrescos visuales innecesarios sin interrumpir consultas ni terminales. |
| P2 | Gastos, Snippets, Notes | Medir latencia del proceso principal con colecciones grandes. Empezar por notes:list, que lee archivos de forma síncrona. Verificar que recordatorios sigan funcionando en segundo plano. |
| P2 | Smart Diff, File Editor, API Lab | Medir primera apertura y reapertura. El bundle compartido de CodeMirror ocupa unos 1,62 MB sin comprimir. Separar lenguajes sólo si mejora el tiempo medido. |
| P2 | Ticket Resolver, Repo Search, Terminal | Añadir pruebas de cancelación, reconexión y restauración de sesión con proveedores simulados. |
| P3 | Dashboard, Utilities, About | Revisar navegación por teclado y consistencia con la paleta. Actualizar documentación de versiones según package.json (Electron 43, Tailwind 4, Vitest 5). |

## Validación manual pendiente

1. En un perfil de prueba, provocar un fallo de escritura en una nota, intentar
   cambiar de nota y comprobar que el texto sigue editable. Restablecer escritura y reintentar.
2. Alternar rápidamente entre notas y escribir mientras carga otra. Comprobar
   que una respuesta tardía no sustituye la edición.
3. Con 81 capturas en un ticket, comparar comentario, Markdown y archivos
   exportados. Repetir con un PNG ausente y verificar el aviso.
4. Medir CPU, RAM y latencia de teclado en frío y con diez pestañas abiertas,
   con la misma colección de prueba y tres repeticiones por escenario.
