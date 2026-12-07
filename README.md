# inspecciones-app

App de inspecciones de propiedades. Funciona en el navegador del celular (iPhone o Android) y en la computadora.
Toda la app y el reporte están en **inglés**.

## Qué hace (versión 1)

- Crear una inspección: dirección, cliente, inquilino, fecha, tipo e inspectores.
- Áreas de la casa ya preparadas (exterior, entrada, sala, comedor, cocina, habitaciones, baños, lavandería, garaje, ático, sótano, sistemas generales). Se pueden agregar, quitar o renombrar.
- En cada área hay una lista de puntos a revisar. Cada punto se marca como **OK / Repair / Replace / N/A**, con **Comments** (solo el daño: Dirty, Damaged, Broken, Missing…, con botones rápidos) y fotos. Cada foto lleva su propia leyenda del daño (ej. "Faucet leaking").
- Foto de portada de la casa y comentarios generales del técnico.
- **Smell test** por área (Musty, Pet, Smoke, Mildew…).
- **Key ancillary items**: filtros de A/C, alarmas de humo/CO y extintores con ubicación, tamaño o vencimiento y estado.
- Se pueden agregar puntos propios en cualquier área.
- **Reporte PDF** en inglés que se descarga al teléfono (en iPhone queda en Archivos > Descargas): portada con foto y datos, tabla de **Observations** (Area / Item / Status / Comments), fotos con leyenda por área y resumen de áreas.
- Las notas antiguas de "Work needed" se conservan en la app como notas internas, pero no salen en el reporte.
- **Respaldo**: descarga la inspección completa (con fotos) en un archivo `.json` que se puede importar en otro teléfono.

## Dónde se guardan los datos

Por ahora todo se guarda **en el teléfono** donde se hace la inspección. No hay servidor ni nube todavía.

- En iPhone, usar siempre la app desde el ícono de la pantalla de inicio. Los datos de Safari y los del ícono están separados.
- Al terminar cada inspección, tocar **Download PDF report** y **Download backup**.

## Instalar en el iPhone

1. Abrir el enlace de la app en **Safari**.
2. Tocar el botón **Compartir** y luego **Agregar a pantalla de inicio**.

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | Página principal |
| `app.js` | Pantallas, guardado en el teléfono y fotos |
| `checklist.js` | Áreas y puntos de inspección |
| `report.js` | Generación del PDF |
| `styles.css` | Diseño |
| `sw.js`, `manifest.webmanifest`, `icons/` | Para instalarla como app y abrirla sin señal |
| `vendor/jspdf.umd.min.js` | Librería jsPDF 2.5.2 (licencia MIT) |

No necesita compilación: son archivos estáticos que se pueden publicar en GitHub Pages.

## Próximas mejoras (ideas)

- Datos en la nube con inicio de sesión (inspectores y clientes).
- Que el cliente vea las inspecciones desde su propio acceso.
- Recorrido 3D con escaneo LiDAR y puntos marcados.
