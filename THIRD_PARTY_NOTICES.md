# Third-party components
- Gety official sample connector: https://github.com/gety-ai/gety-sample-connector, commit 8e24ceed33610a58b28b6b933403bd6b78627d0e. The SDK/host files in vendor/gety-deno are byte-exact copies supplied by that sample, with upstream copyright and provenance intact. The sample repository has no standalone LICENSE at the checked commit; consult upstream terms before redistributing or publishing beyond your local use.
- unpdf 3.1.0 (MIT) and PDF.js and codec components (see bundled license texts). Only text extraction is used, no external worker or OCR provider.
- html-to-text 9.0.5 (MIT) and transitive dependencies. See licenses/.
- esbuild and development dependencies are used for builds/tests only; dependencies are pinned in package-lock.json.
- This is an independently developed connector and is not an official Gety or Karakeep product.
