# AIRSIDE ARCHITECT — Architecture & Decision Log

Este documento registra todas las decisiones de diseño, producto y arquitectura tomadas de forma autónoma y su justificación técnica.

---

## DEC-001: Título Original del Juego — `AIRSIDE ARCHITECT`
- **Decisión:** Nombrar el juego **AIRSIDE ARCHITECT**.
- **Justificación:** Verificado mediante búsqueda web que no coincide con ningún videojuego comercial ni proyecto indie conocido (descartamos *Hold Short* por existir un simulador web ATC reciente de 2026 y *Glideslope* por existir el estudio *Glideslope Pro* de escenarios MSFS). El nombre comunica inmediatamente gestión aeroportuaria + operaciones airside y funciona bien tanto en inglés como en español.

## DEC-002: Pipeline de Arte 3D Procedural de Alta Fidelidad (Sin Blender en el Entorno)
- **Decisión:** Al no estar disponible Blender en el entorno de ejecución (`which blender` -> no instalado), todos los modelos 3D (8 familias de aeronaves, torres de control, terminales con interior en corte, pasarelas articuladas, flota GSE de 7 tipos, balizamiento y mobiliario aeroportuario) y todas las texturas PBR (albedo, normal, roughness, metalness, emissive, marcas horizontales y señales) se generan mediante un sistema procedural modular en TypeScript (`src/assets/`) con geometría lofted/lathed suavizada, UVs limpias y caché de recursos compartidos.
- **Justificación:** Garantiza 100 % de originalidad de propiedad intelectual, licencias 100 % propias (cero riesgo legal), tiempos de carga iniciales muy inferiores a 10 segundos (< 1,5 s), total versionabilidad en texto y calidad visual consistente de cerca y de lejos con niveles LOD e instancing.

## DEC-003: Motor de Renderizado WebGPU + TSL con Fallback Automático a WebGL2
- **Decisión:** Utilizar la última versión estable de Three.js (`three/webgpu` + `three/tsl`) intentando inicializar `WebGPURenderer` cuando el entorno dispone de WebGPU funcional, con detección robusta y fallback automático transparente a `WebGLRenderer` (WebGL2) con Tone Mapping AgX, sombras PCFSoft/CSM, PMREM cielo físico y pipeline de postprocesado (bloom selectivo, vignette/gradación de color, tilt-shift/DoF en modo foto).
- **Justificación:** Permite aprovechar WebGPU + TSL en GPUs modernas de escritorio (Windows/macOS/Linux en Tauri 2) y asegura ejecución fiable al 100 % en entornos sin WebGPU físico (incluido Chromium headless en CI/Playwright con SwiftShader/ANGLE).

## DEC-004: Arquitectura de Simulación Determinista ECS en Web Worker
- **Decisión:** Separar estrictamente el motor de simulación (`src/sim/`) de la capa de renderizado (`src/render/`) y UI (`src/ui/`). La simulación usa un diseño ECS orientado a datos con paso fijo (`FIXED_DT = 0.05 s`, 20 Hz) y PRNG determinista con semilla (`Mulberry32`), ejecutándose en un Web Worker dedicado (`src/sim/worker.ts`) y permitiendo además ejecución síncrona directa en Vitest para pruebas unitarias y soak tests de 2+ horas aceleradas.
- **Justificación:** Mantiene el hilo principal libre para renderizar a 60 FPS incluso con > 60 aeronaves y > 1.500 pasajeros; garantiza partidas deterministas, depurables y serializables limpiamente.

## DEC-005: Tráfico en Tierra con Grafo A* + Reserva de Segmentos Anti-Deadlock
- **Decisión:** Modelar pistas, salidas rápidas, calles de rodaje, puntos de espera y stands como un grafo dirigido/bidireccional con búsqueda A* ponderada por congestión y un gestor de reservas exclusivas de nodos y aristas con resolución determinista de prioridades y detección/ruptura de interbloqueos (*deadlock breaker* con re-enrutamiento automático y tiempo máximo de espera).
- **Justificación:** Evita solapamientos de aeronaves, incursiones de pista no autorizadas y bloqueos mutuos frontales en sesiones largas de alta densidad.

## DEC-006: Simulación de Pasajeros con Flow Fields + Instancing 3D
- **Decisión:** Calcular campos de flujo 2D (*flow fields* por Dijkstra sobre la malla interior de la terminal) hacia cada zona clave (Facturación, Seguridad, Aduanas, Puertas, Comercio/Duty Free, Equipajes, Salida/Metro). Los agentes de pasajeros (hasta 2.500+) muestrean el gradiente O(1) por tick y se renderizan mediante `InstancedMesh` con LOD y visibilidad controlada por el modo corte de terminal.
- **Justificación:** Coste computacional O(N) muy bajo en CPU y una sola llamada de dibujo (*draw call*) en GPU para miles de pasajeros visibles dentro de las terminales.

## DEC-007: Formato de Guardado Versionado con Migraciones + Autoguardado
- **Decisión:** Esquema JSON versionado (`SaveFileV1`, `schemaVersion: 1`) con pipeline de migración (`migrateSave()`), validación de integridad, ranuras múltiples + autoguardado periódico en `localStorage` (web) / sistema de archivos nativo (Tauri 2) y exportación/importación directa de archivo `.airside.json`.
- **Justificación:** Garantiza compatibilidad futura y resistencia ante cierres inesperados.

## DEC-008: Empaquetado Nativo PC con Tauri 2 y GitHub Actions
- **Decisión:** Configurar Tauri 2 en `src-tauri/` con identificador `com.airsidearchitect.game`, objetivos MSI/NSIS para Windows, DMG para macOS y AppImage/Deb para Linux, más un workflow `.github/workflows/release.yml` que construye y publica los instaladores automáticamente en cada tag `v*.*.*`, y `.github/workflows/ci.yml` para typecheck, lint, Vitest y build en cada push/PR.
- **Justificación:** Cumple con la distribución nativa PC solicitada con footprint ligero y automatización reproducible.
