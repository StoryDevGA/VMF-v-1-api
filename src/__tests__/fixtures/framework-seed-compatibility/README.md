# Historical seed compatibility unit fixtures

`historical-seeds.json.gz` contains exact original files for three importer compatibility fixtures. It is test input only: not a current Framework or Knowledge Pack release, seed adoption, import instruction, installed package or authority to activate anything.

Recovered on 7 December 2026 from the preserved 6 November workspace relocation archive:

| Fixture key | Original workspace location | Files |
| --- | --- | --- |
| v312 | `.tmp/ss-013-source` |294 |
| v312Amended | `.tmp/ss-013-amended-source` |294 |
| v316 | `.tmp/ss-020-v3-1-6-drive-source-2026-09-07/zip-extract/vmf_framework_seed_pack_v3-1-6_excluding_deal_analysis_schema_faithful` |300 |

All 888 regular files were checked byte-for-byte by SHA256 against the original `_relocation-record/.tmp-before.json` under `C:/Dev/StoryLineOS/VMF-Evidence/workspace-cleanup/2026-11-06-105516-relocated-folders/`. No historical source bytes were edited. Recovery inventory and verification are retained at `C:/Dev/StoryLineOS/VMF-Evidence/ss-058/2026-12-07-residual-repairs/recovered-seed-fixture-inventory.json`; tests do not depend on that external location.

Compressed SHA256: `0c91f57e256b05746805daa6e1425e042546668aff739ddde34f0bd15c05e709`. Compressed size 2,043,054 bytes; original files total 18,094,741 bytes. JSON format `exact-historical-seed-fixtures.v1` stores each file's pack key, relative path, byte count, SHA256 and exact base64 bytes. Gzip avoids 888 loose repository files while retaining the complete original layouts and source manifests.

The maintained caller is `frameworkSeedImport.test.js`. It verifies the archive and every file, extracts once into its own unique OS temporary root, runs existing normalization/negative tests without modifying production seed data, and removes only that root afterward, including extraction failure cleanup. Changes for individual tests use their separate temporary copies. Never run archived scripts as part of fixture extraction.
