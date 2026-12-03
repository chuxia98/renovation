# Asset Credits

## Procedural geometry

The apartment shell and most furniture are generated at runtime with three.js.
Four hero furniture pieces use scanned CC0 models from Poly Haven (see below).
Models are loaded asynchronously at runtime; the procedural versions remain as
fallbacks when a model cannot be loaded.

## CC0 scanned furniture (Poly Haven)

Poly Haven models are released under CC0 (public domain).
https://polyhaven.com/license

- `public/models/modern_wooden_cabinet/` — Modern Wooden Cabinet
- `public/models/coffee_table_round_01/` — Coffee Table Round 01
- `public/models/side_table_01/` — Side Table 01
- `public/models/modern_arm_chair_01/` — Modern Arm Chair 01

## CC0 textures and HDRI

- `public/textures/oak-*`, `walnut-*`, `linen-*`, `marble-*`, `plaster-*`,
  `weave-*` (Fabric019), `boucle-*` (Fabric066), `steel-*` (Metal032) —
  1K PBR textures from [ambientCG](https://ambientcg.com/) (CC0).
- `public/hdri/kloofendal_48d_partly_cloudy_puresky_1k.hdr` —
  Pure Sky HDRI from [Poly Haven](https://polyhaven.com/) (CC0).
  https://polyhaven.com/license

## Three.js

Runtime and add-on modules from [three.js](https://github.com/mrdoob/three.js),
MIT License.
