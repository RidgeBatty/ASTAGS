# Local private test input

This is the permanent local input directory. The supplied ASTAGS-9 archive contained all four original files, with the hashes below verified. Keep them in local development archives (even though ignored by Git). If absent, populate it from the previously supplied `ASTAGS-private-test-input.zip` (extract at the repository root), or copy the unmodified files from the historical `astags-master.zip` (`astags-master/astags/resources/{maintext,apparatus}/`) or from the corresponding SharePoint `ASTAGS/Input/Data/{Maintext,Apparatus}/` folders. The two historical copies were verified byte-identical. Do not copy the files into a public repository or upload them to a service. `.gitignore` keeps the corpus private; this README keeps the directory present in source archives even when the data is absent.

```
test-input/
  maintext/gen.txt
  maintext/isa.txt
  apparatus/gen.txt
  apparatus/isa.txt
```

| Relative path | SHA-256 of archived original |
| --- | --- |
| `maintext/gen.txt` | `36248c3e9452433319af5f6abc6a8fd45a6f877db9ee14c53a9b88910583faba` |
| `apparatus/gen.txt` | `4e8c793b8a0db6c663ff3a202dacc3e81da0c6fb5d66e5bda74a5c70990ecd13` |
| `maintext/isa.txt` | `5184799c4881c354e897276f70115f93c897d35a3b0e27c6d096cd24d2ab5aab` |
| `apparatus/isa.txt` | `c6605753293a74b89e1f91a8f88b35eab9526f053633d51d243dc117c196c59d` |

Main texts cover the books; apparatuses are samples. Preserve the exact bytes (including line endings). The original edition, transcription provenance and licensing are discussed in `docs/research/SHAREPOINT_AUDIT.md` (private research material). Access for local testing is not a redistribution license. The server intentionally returns 404 for static URLs in this directory. The default M03-P03 catalogue reads only the explicitly configured Genesis pair through a constrained read-only API; the legacy XML and other private files remain unserved. Open corpus in the app or use the individual-file fallback.

Run `npm run test:corpus` after installing the originals. It requires all four files and verifies their hashes, so a missing or changed corpus fails explicitly. `npm run check` remains independently runnable without the private corpus. Run both before subsequent parser passes where these files are available. Isaiah is tested only for lossless ingestion, lexical preservation and document organization with a separate test-only profile identity; no Isaiah semantic profile is established.

## Frozen legacy benchmark input

For the CLI benchmark, copy the unmodified `astags-master/output_gen.xml` from `astags-master.zip` to `test-input/legacy/output_gen.xml` (or extract the private P06 local overlay or separate P05 benchmark overlay). SHA-256: `105fefc4e321856d134a43eadb0d4d5bcc61cbcb03f38f46edaeaee8b6b01cc4`. The existing ignore rules cover this directory. The XML is private historical output, not ground truth or a dependency of the parser. Keep it in local development archives, not public repositories. See [benchmark/README.md](../benchmark/README.md).

The P06 local overlay restores the missing XML at the exact required path. Do not make private files Git-tracked to fix local archive packaging; configure the local archiver to include ignored inputs explicitly.

## Optional organization for additional local corpora

No migration of the existing four originals or the pinned XML is needed. Their paths and hashes are part of the private tests. A different trusted local root may contain the same fixed layout, with additional sources kept separately:

```
my-corpus-library/
  maintext/gen.txt
  apparatus/gen.txt
  another-edition/
    maintext/gen.txt
    apparatus/gen.txt
```

The app no longer lists folders. The fixed catalogue uses only the root Genesis pair; Isaiah remains unsupported. Use **Individual files (local development)** and an appropriate profile for other local sources. The historical discovery API is disabled by default; local developer tools may opt in using `ASTAGS_LOCAL_DISCOVERY=1`, never in a hosted deployment. Set `ASTAGS_CORPUS_ROOT` when starting the local server to select a different fixed root, or `off` to disable server corpus access. Do not move benchmark inputs from `test-input/`. Keep these files private and out of distributable overlays.
