# CREDITS & LICENSES — AIRSIDE ARCHITECT

Todos los recursos visuales, modelos 3D, texturas PBR, shaders, síntesis de audio, marcas ficticias, aerolíneas y diseño de interfaz incluidos en **AIRSIDE ARCHITECT** han sido creados de forma original y procedural específicamente para este proyecto.

## Recursos Externos y Librerías Open Source

| Proyecto | Uso | Licencia |
| :--- | :--- | :--- |
| **Three.js** | Motor de renderizado 3D (WebGPU / TSL / WebGL2) | MIT License |
| **Vite** | Bundler y servidor de desarrollo | MIT License |
| **TypeScript** | Tipado estático estricto | Apache-2.0 License |
| **Tauri 2** | Empaquetado nativo de escritorio (Windows, macOS, Linux) | MIT / Apache-2.0 |
| **Vitest** | Suite de pruebas unitarias, economía y soak tests | MIT License |
| **Playwright** | Pruebas end-to-end y verificación visual automatizada | Apache-2.0 License |
| **ESLint** | Análisis estático de calidad de código | MIT License |

## Activos 3D, Texturas y Audio
- **Geometría 3D (8 familias de aeronaves, torres, terminales, pasarelas, vehículos GSE, balizamiento, entorno):** Generados proceduralmente en `src/assets/` — Propiedad original del proyecto (MIT).
- **Texturas PBR (asfalto, goma en pista, hormigón, marcas horizontales, señalética, libreas, nieve):** Generadas proceduralmente en tiempo de carga en `src/assets/textures.ts` — Propiedad original del proyecto (MIT).
- **Audio 3D y Música Adaptativa:** Sintetizados proceduralmente mediante Web Audio API en `src/audio/` — Propiedad original del proyecto (MIT).
- **Tipografías:** Pilas de sistema seguras (`Inter`, `JetBrains Mono`, fallbacks nativos del sistema operativo) sin dependencia obligatoria de CDN externos para funcionamiento offline nativo en escritorio.
