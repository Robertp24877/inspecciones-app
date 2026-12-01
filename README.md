# inspecciones-app

App de inspecciones de propiedades. Funciona en el navegador del celular (iPhone o Android) y en la computadora.

## Qué hace (versión 1)

- Crear una inspección: dirección, cliente, inquilino, fecha, tipo e inspectores.
- Áreas de la casa ya preparadas (exterior, entrada, sala, comedor, cocina, habitaciones, baños, lavandería, garaje, ático, sótano, sistemas generales). Se pueden agregar, quitar o renombrar.
- En cada área hay una lista de puntos a revisar. Cada punto se marca como **OK / Reparar / Reemplazar / N/A**, con el problema, lo que hay que hacer y fotos.
- Se pueden agregar puntos propios en cualquier área.
- **Reporte PDF** en español o inglés: resumen de trabajos y detalle por área con fotos.
- **Respaldo**: guarda la inspección completa (con fotos) en un archivo `.json` que se puede importar en otro teléfono.

## Dónde se guardan los datos

Por ahora todo se guarda **en el teléfono** donde se hace la inspección. No hay servidor ni nube todavía.

- En iPhone, usar siempre la app desde el ícono de la pantalla de inicio. Los datos de Safari y los del ícono están separados.
- Al terminar cada inspección, generar el PDF y tocar **Guardar respaldo** (por ejemplo, en Archivos o iCloud Drive).

## Instalar en el iPhone

1. Abrir el enlace de la app en **Safari**.
2. Tocar el botón **Compartir** y luego **Agregar a pantalla de inicio**.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Página principal |
| `app.js` | Pantallas, guardado en el teléfono y fotos |
| `checklist.js` | Áreas y puntos de inspección (español / inglés) |
| `report.js` | Generación del PDF |
| `styles.css` | Diseño |
| `sw.js`, `manifest.webmanifest`, `icons/` | Para instalarla como app y abrirla sin señal |
| `vendor/jspdf.umd.min.js` | Librería jsPDF 2.5.2 (licencia MIT) |

No necesita compilación: son archivos estáticos que se pueden publicar en GitHub Pages.

## Próximas mejoras (ideas)

- Datos en la nube con inicio de sesión (inspectores y clientes).
- Que el cliente vea las inspecciones desde su propio acceso.
- Recorrido 3D con escaneo LiDAR y puntos marcados.
