# AIRSIDE ARCHITECT — Technical Architecture

## 1. Visión General de Módulos

```text
airport-game/
├── docs/                       # Documentación viva (GDD, ARCHITECTURE, ART_BIBLE, DECISIONS, PROGRESS)
├── src/
│   ├── main.ts                 # Punto de entrada, bootstrapping, ciclo de render e integración
│   ├── core/                   # Tipos compartidos, constantes, i18n (ES/EN), PRNG, utilidades, guardado/migraciones
│   │   ├── types.ts            # Contratos de estado, comandos, edificios, vuelos, clima, escenarios
│   │   ├── rng.ts              # Mulberry32 PRNG determinista con semilla y serialización de estado
│   │   ├── i18n.ts             # Localización completa ES / EN
│   │   ├── save.ts             # Serialización versionada, migraciones, autoguardado, export/import
│   │   └── settings.ts         # Presets gráficos, audio, accesibilidad/daltonismo, keybinds reasignables
│   ├── data/                   # Catálogos de datos puros (100 % IP original)
│   │   ├── aircraft.ts         # 8 familias de aeronaves con físicas de pista, rendimiento por calor/lluvia
│   │   ├── airlines.ts         # 8 aerolíneas con libreas, personalidades, contratos y penalizaciones
│   │   ├── scenarios.ts        # 5 escenarios diseñados a mano + campaña + sandbox
│   │   ├── phases.ts           # 5 fases de progresión + 5 especializaciones + edificios/costes
│   │   └── events.ts           # Definición de eventos sistémicos (meteorología, emergencias, economía)
│   ├── sim/                    # Motor de simulación determinista (Web Worker + ejecutable headless)
│   │   ├── ecs.ts              # Almacenamiento ECS orientado a datos (pools de entidades)
│   │   ├── taxiGraph.ts        # Grafo de pistas/rodajes, A* ponderado, reservas anti-deadlock
│   │   ├── passengerFlow.ts    # Flow fields 2D (Dijkstra) + simulación de 1.500–3.000+ pasajeros
│   │   ├── economy.ts          # Tasas aeronáuticas/no aeronáuticas, préstamos, bonos, aerolíneas, rival IA
│   │   ├── weather.ts          # Simulación atmosférica: frentes, viento, lluvia, niebla, nieve, deshielo
│   │   ├── towerAndRamp.ts     # Lógica de modo torre, modo rampa, turnaround, GSE AI y controladores IA
│   │   ├── eventsEngine.ts     # Generación y resolución causal de eventos sistémicos
│   │   ├── engine.ts           # SimEngine determinista (FIXED_DT = 0.05 s, comandos, snapshots, undo/redo)
│   │   └── worker.ts           # Envoltorio Web Worker con envío de snapshots interpolables
│   ├── assets/                 # Generación procedural de alta fidelidad PBR y geometría 3D
│   │   ├── textures.ts         # Texturas PBR (asfalto, goma TDZ, hormigón, marcas, charcos, nieve, señalética)
│   │   ├── aircraftModels.ts   # Modelos 3D detallados + LOD para las 8 familias y 8 libreas
│   │   ├── buildings.ts        # Torres, terminales con interior en corte, pasarelas animadas, hangares, carga, metro
│   │   ├── vehicles.ts         # 7 tipos de vehículos GSE + tráfico vial/parking
│   │   └── airfieldLights.ts   # ALS secuencial, PAPI, luces de pista, rodaje, barras de parada y focos
│   ├── render/                 # Motor 3D Three.js (WebGPU + TSL con fallback automático a WebGL2)
│   │   ├── rendererFactory.ts  # Detección WebGPU + TSL NodeMaterials / fallback WebGL2 + postprocesado
│   │   ├── skyAtmosphere.ts    # Cielo físico ciclo 24h, nubes volumétricas, sol/luna, CSM/sombras sin parpadeo
│   │   ├── terrain.ts          # Terreno y biomas específicos de los 5 escenarios (montaña, isla, desierto, nórdico, metrópoli)
│   │   ├── sceneController.ts  # Interpolación entre ticks, instancing (pasajeros, árboles, luces), cámara y modo foto
│   │   ├── dataOverlays.ts     # 5 capas de datos 3D (congestión, flujo pax, satisfacción, ruido, rentabilidad)
│   │   └── fx.ts               # Lluvia, nieve, calor de turbinas, vapor en alas, estelas de goma y partículas
│   ├── audio/                  # Web Audio API con espacialización 3D
│   │   └── audioEngine.ts      # Motores 3D, ambiente terminal, radio VHF + squelch, clima y música adaptativa
│   └── ui/                     # Interfaz profesional de aviación (TypeScript + CSS modular)
│       ├── hud.ts              # Barra superior, controles de tiempo, alertas, subtítulos radio, tutorial Fase 1
│       ├── panels.ts           # Modo Torre, Modo Rampa, Construcción, Economía/Aerolíneas/Rival, Personal/IA, Fases
│       ├── overlays.ts         # Menú principal, Selector de Escenario/Campaña/Sandbox, Modo Foto, Ajustes, Guardado, Dev Metrics
│       └── styles.css          # Sistema de diseño aeronáutico + temas de daltonismo + escalado de UI
├── src-tauri/                  # Empaquetado nativo Tauri 2 (Windows MSI/NSIS, macOS, Linux)
├── tests/
│   ├── unit/                   # Vitest: economía, A*/reservas, flow fields, guardado, clima, soak test 2h+
│   └── e2e/                    # Playwright: smoke tests, interacción y capturas en 4 cámaras de referencia
└── .github/workflows/          # CI (typecheck/lint/test/build) y Release (instaladores Tauri en tags)
```

---

## 2. Flujo de Datos Determinista (Worker <-> Main Thread)

1. **Entrada del Jugador (Main Thread):** Cualquier acción de construcción, torre, rampa, contrato, personal, política o velocidad envía un `SimCommand` tipado al `SimWorker`.
2. **Paso Fijo Determinista (Web Worker):** `SimEngine` acumula tiempo real multiplicado por `timeScale` (`0`, `1`, `3`, `10`) y avanza en pasos exactos de `FIXED_DT = 0.05 s` (20 Hz). Toda aleatoriedad deriva del PRNG `Mulberry32` almacenado en el estado.
3. **Snapshot Interpolable:** Al cerrar cada paquete de ticks (hasta 20 Hz), el Worker envía un `SimSnapshot` compacto con:
   - Posición previa y actual + orientación + fases de animación de aeronaves y vehículos GSE.
   - Buffers planos (`Float32Array`) de posiciones/estados de pasajeros para actualizar `InstancedMesh` con cero GC.
   - Estado económico, vuelos, contratos, rival IA, clima, nieve/humedad, eventos activos, transmisiones de radio y datos de capas analíticas.
4. **Render Interpolado (60+ FPS):** `SceneController` interpola suavemente (`alpha` entre `0` y `1`) entre el snapshot anterior y el actual, actualiza los uniforms de shader (hora solar, humedad/charcos, nieve, nubes, luces) y ejecuta el pase de postprocesado.

---

## 3. Pipeline de Renderizado WebGPU / TSL + Fallback WebGL2

- **Detección en Arranque (`rendererFactory.ts`):**
  1. Comprueba `navigator.gpu` y solicita un adaptador válido (evitando adaptadores fallback defectuosos cuando es preferible WebGL2 acelerado, salvo que WebGPU responda correctamente).
  2. Cuando WebGPU está disponible, instancia `WebGPURenderer` de `three/webgpu` y activa shaders TSL (`three/tsl`) para respuesta de pista mojada/nieve, cielo atmosférico y postprocesado.
  3. Cuando WebGPU no está disponible (p. ej., entornos sin Vulkan/DX12/Metal o CI headless), cambia automáticamente a `WebGLRenderer` (WebGL2) con `AgXToneMapping`, `SRGBColorSpace`, sombras `PCFSoftShadowMap` con *texel snapping* anti-shimmering, entorno PMREM dinámico y compositor de postprocesado (`EffectComposer` con `UnrealBloomPass` + pase personalizado de gradación de color, viñeta y Tilt-Shift/DoF para Modo Foto).
- **Presupuesto de Rendimiento (Preset Alto, 1440p, RTX 4060):**
  - Pasajeros: 1 `InstancedMesh` (hasta 3.000 agentes).
  - Balizamiento aeronáutico: `InstancedMesh` agrupado por color/función (< 10 draw calls para > 600 luces).
  - Vegetación / coches / edificios repetitivos: `InstancedMesh` + frustum culling + LOD en aeronaves (3 niveles: detalle completo < 220 m, medio < 650 m, silueta simplificada/impostor > 650 m).
  - Objetivo: < 180 draw calls en Fase 5 con > 60 aeronaves activas y > 1.500 pasajeros.

---

## 4. Algoritmo de Tráfico en Tierra Sin Bloqueos (`taxiGraph.ts`)

- **Representación:** Nodos tipados (`RUNWAY_ENTRY`, `RUNWAY_EXIT`, `HOLD_SHORT`, `TAXIWAY`, `PUSHBACK`, `STAND`) y segmentos con longitud, envergadura máxima permitida y contador de congestión.
- **Búsqueda A*:** Heurística euclídea más penalización por segmentos ocupados o congestionados y preferencia por salidas rápidas en la dirección de aterrizaje.
- **Reserva de Segmentos y Prevención de Deadlocks:**
  - Antes de entrar en un segmento `u -> v`, la aeronave solicita bloqueo del nodo `v` y del segmento `u-v`.
  - Si dos aeronaves se bloquean mutuamente o esperan más de `DEADLOCK_WAIT_LIMIT` segundos, el árbitro determinista concede paso al avión con mayor prioridad operativa (emergencia > salida de pista > rodaje a puerta > pushback) y re-enruta o aparta temporalmente al secundario hacia un nodo libre adyacente.
  - Verificado mediante pruebas de estrés de 2+ horas simuladas con 60+ aeronaves simultáneas: **0 deadlocks permanentes**.

---

## 5. Estrategia de Calidad y Verificación

- **Typecheck:** `tsc --noEmit` en modo strict.
- **Lint:** ESLint 9 flat config con reglas TypeScript estrictas.
- **Unit & Soak Tests (Vitest):**
  - Tráfico en tierra (A*, reservas, resolución de conflictos, 0 deadlocks).
  - Flow fields de pasajeros (convergencia, colas, conexiones).
  - Economía y balance (ingresos, costes, préstamos, contratos, rival IA).
  - Clima y eventos sistémicos (frentes, viento/cambio de pista, nieve/deshielo, emergencias).
  - Guardado, carga y migración de esquema.
  - **Soak Test de 2+ horas simuladas aceleradas** (Phase 1 hasta Phase 5 con 60+ aviones y 1.500+ pasajeros) comprobando equilibrio económico, ausencia de `NaN`, ausencia de fugas de entidades y 0 deadlocks.
- **E2E & Visual Verification (Playwright):**
  - Arranque limpio con 0 errores de consola y carga < 10 s.
  - Capturas automatizadas en **4 cámaras de referencia fijas** (Amanecer despejado, Mediodía, Atardecer, Noche con lluvia) en los 5 escenarios, evaluadas con la rúbrica visual (objetivo >= 9/10 en cada criterio).
