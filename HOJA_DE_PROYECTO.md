# Hoja de proyecto — Sample Pack Builder (web)

## Qué es
App 100 % en el navegador: cargas una canción, la analiza (tempo, tonalidad), separa stems y genera un pack de samples (breaks, loops de bajo/instrumentos, golpes de batería, notas de bajo, acordes). Todo mono, normalizado a -1 dBFS, nombres con tempo, ZIP por carpetas, con lista previa para escuchar y excluir.

## Arquitectura
Tres archivos en el repo (GitHub Pages): `index.html`, `app.js`, `worker.js`. `spb-standalone.html` es una copia de un solo archivo para probar en local/móvil.
- worker.js: DSP puro (FFT, onsets, tempo, tonalidad, loops, golpes, HPSS, escaneo de batería sola).
- app.js: interfaz, decodificación, Demucs (onnxruntime-web, opcional), previsualización, ZIP.

## Reglas permanentes (aplican a TODAS las apps)
- **Móvil y zoom (regla de todas las apps de Sampled Head, desde 26.12.7)**: toda zona que se pueda ampliar (rejillas, piano roll, formas de onda, secuenciadores…) se amplía pellizcando con dos dedos y se desplaza con dos dedos; un dedo sigue editando. En el móvil (desde 360 px de ancho): una vista cada vez con pestañas grandes abajo, botones de ~44 px, textos de 12 px o más, etiquetas estrechas, lo poco usado tras «⋯ Más» y nada cortado. Probar con tamaños de móvil y gestos de dos dedos. Detalle en la hoja de SH-apps («Móvil y zoom — REGLA»).
1. Cada actualización se entrega **numerada y en un zip** (`nombre-vN.zip`, carpeta `nombre-vN`, versión visible en el pie de página).
2. **Informe de error automático**: ante cualquier error la app genera y descarga un `.txt` con todo lo necesario para diagnosticarlo, y deja un botón "Descargar informe (.txt)". Debe incluir: versión de la app, fecha, dónde ocurrió, etapa/progreso, mensaje y stack del error (también del worker), navegador/UA, plataforma, núcleos, RAM, pantalla, URL/protocolo, contexto seguro, COOP/COEP, WebGPU, estado de audio, memoria JS, almacenamiento, opciones elegidas, nombre/tamaño/tipo del archivo (nunca el contenido), resultado parcial, cronología de pasos y últimas ~300 líneas de consola. Captura `window.onerror` y `unhandledrejection`.
3. Estructura de tres archivos + versión standalone para pruebas locales.

## Historial
- **26.12.31 (05-12-2026): Stems (Editor, CrazyHead, SP Bank Head)**: el modelo Demucs 6s (fp16weights) con onnxruntime-web 1.20.1 falla siempre al crearse en WASM con optimización 'all'/'basic'/'extended' (lanza un número, p. ej. 2425937888, y luego «Aborted()»); solo funciona con `graphOptimizationLevel:'disabled'`. Ahora se usa siempre 'disabled' en WASM. El Editor además reinicia el motor solo (recarga ort con otra URL) tras un fallo, sin recargar la página.
- **26.12.0** (01-12-2026): **versión común de Sampled Head.** Todas las apps (web, escritorio, plataforma, Android y portal) llevan el mismo número AA.MM.N y avanza en todas con cada entrega (`SH-apps/scripts/version.py --next`). Los plugins VST y MPC siguen con su número.
- **v18** (01-12-2026): soltar un audio en cualquier sitio de la app lo carga (antes solo en la zona/pad; fuera, el navegador abría el archivo y te sacaba de la app).
- **v17** (01-12-2026): «🔗 Cargar enlace» debajo de la zona de arrastre (caja `SH.media.box`, sh-core 1.7.0): YouTube, SoundCloud, Bandcamp… en escritorio (yt-dlp) y Android (NewPipeExtractor). Probado en Chrome con el puente de escritorio y el de Android simulados; sin probar en el programa ni en el móvil reales.
- **v16** (28-11-2026): icono nuevo con el estilo del logo de Sampled Head (círculo naranja con sombra, aparato en crema con huecos naranjas y pegatina negra inclinada con el nombre), como FuzzHead, GlitchHead y TapeHead. Archivos `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png` y `favicon-32.png` (los iconos ya no van incrustados en base64 en el HTML ni en el manifiesto). Fuente: `gen.py` del chat (SVG → PNG con Chrome).
- **v15** (24-11-2026): botón ☰ arriba a la derecha con el **menú común «☰ Menú»** de todas las apps (sh-core 1.5.0, `SH.ui.menu`): mismas secciones desplegables y en el mismo orden — Proyecto · Importar · Exportar · Otras apps · Copia de tus datos · Ajustes · Ayuda (guía e informe .txt) —; recuerda la sección abierta; los botones de siempre siguen haciendo lo mismo (el menú los pulsa); «⇄ Apps» va dentro (Otras apps, con el número de recibidos en el botón ☰). Informe manual con `SH.report`.
- **v14** (19-11-2026): conexión con todas las apps de Sampled Head (sh-core): botón «⇄ Apps» con «Recibido» y «Enviar a…»; en Windows/Mac usa la carpeta Documentos/SampledHead. Recibe una canción o un stem. Modelos en la caché común `sh-models-v1` (reaprovecha `spb-models-v1`); en escritorio, carpeta compartida.
- **v13** (19-11-2026) — zona segura: la cabecera (y, donde las hay, las ventanas a pantalla completa y la barra inferior) deja libre la franja de la hora, la batería y la cámara del móvil con `env(safe-area-inset-*)`. Comprobado en Chrome simulando un móvil con 48 px arriba y 24 px abajo: ningún botón tapado. En ordenador no cambia nada. También en `spb-standalone.html`.
- v1–v2: versión Python, luego port a navegador; avisos al abrir en local.
- v3: script clásico + fallback sin Worker. v4: standalone de un archivo.
- v5: reducción de memoria (Demucs por trozos, límites, defaults móvil).
- v6: (retirado en v7) escaneo previo de batería sola en la mezcla original (breaks sin stems, sin pérdida; categoría `Solo_Original`), modo "Solo batería sola del original", informe de error .txt automático.
- v7: se quita la detección de batería sola. Rejilla de tempo **variable** (sigue el pulso real; antes era rígida y en canciones con tempo no fijo se desplazaba hasta segundos). Estructura por secciones y frases: los loops no cruzan cambios de sección, empiezan a inicio de frase y se descartan los que son un loop más corto repetido. Cortes al inicio real del ataque y final justo antes del ataque siguiente. Cada loop lleva su tempo local en el nombre. Golpes sueltos recortados antes del siguiente golpe y sacados de su pieza; filtro de ruidos que no son caja. Batería separada por piezas (bombo/caja/hats/toms, por DSP) y `01_Drum_Breaks/Parts`. Modo Demucs 6 stems (guitarra y piano) → `03_Instrument_Loops/Guitar` y `/Keys`.
- v8: se quitan los breaks por piezas. Golpes sueltos sin hats colados: se eligen los bombos/cajas/toms con menos agudos ajenos y se filtra el hat tras el ataque (bombo >2,5 kHz, tom >4,5 kHz, caja >9 kHz).
- v9: caja/tom se distinguen por el ruido de bordonera tras el ataque, comparando los golpes de la propia canción (antes salían intercambiados).
- v10: seguimiento de pulsos nuevo (curva de tempo local + programación dinámica); en prueba con tempo variable ±3 % y posiciones conocidas: 0 de 24 loops mal colocados (v9: 9 de 24), error máx. 6 ms. "By SampledHead" en cabecera y en pack_info.txt (con versión, fecha, canción y separador). Un color por sección.
- v11: logo nuevo (en la cabecera, como icono de pestaña y en `logo.svg`).
- v12: instalable como app (PWA): `manifest.json`, `icon-192.png`, `icon-512.png`, `sw.js`. Estos 4 archivos van al repo junto a los tres principales.

## Límites conocidos
- En móvil la separación con IA no es viable (memoria); solo separación rápida.
- El modo de 6 stems (modelo StemSplitio/htdemucs-6s-onnx) solo se probó con un motor simulado; si falla cae a 4 stems y genera informe. Separa piano, no cualquier teclado.
- La separación de piezas de batería es por DSP (máscaras por bandas), no un modelo de IA: hay algo de sangrado entre piezas.
- El motor nuevo se probó con la canción real del usuario usando stems DSP, no Demucs (no disponible en desarrollo).
- Demucs en navegador no se pudo probar en el entorno de desarrollo (sin acceso a CDN); si falla, cae a DSP básico y genera informe.
- Compás 4/4.

## Bloque estándar para pegar en la hoja de proyecto de otras apps
> **Estándares de entrega:** (1) Cada versión se entrega numerada y en un zip (`app-vN.zip`), con la versión en el pie. (2) Ante cualquier error la app genera y descarga automáticamente un `.txt` de diagnóstico (versión, fecha, etapa, mensaje+stack, navegador/UA, plataforma, RAM/CPU, URL/protocolo, opciones elegidas, metadatos del archivo sin contenido, cronología de pasos, últimas líneas de consola; captura errores globales y promesas rechazadas) y ofrece un botón "Descargar informe (.txt)". Incluir en la siguiente versión generada.
