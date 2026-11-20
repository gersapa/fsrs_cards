---
title: "0132 — FSZC multi-volume sets"
summary: "A .fszc is one ZIP container. Large UWorld sets can exceed what a FAT32 drive or an upload service accepts per file, and the user wants every file under 4 GB…"
status: "Accepted"
date: "2026-11-12"
---

# 0132 — FSZC multi-volume sets

- **Status:** Accepted
- **Date:** 2026-11-12
- **Amended:** 2026-11-19 — sidecar sets are replaced by partNN archives with an in-archive set block and atomic import; see ADR 0157.
- **Amends:** 0125 (FSZC container import), 0129 (archive and uncompressed limits)

## Context

A `.fszc` is one ZIP container. Large UWorld sets can exceed what a FAT32 drive or an upload
service accepts per file, and the user wants every file under 4 GB with fast storage rather
than maximum compression.

True multi-disk ZIP is not usable here: Python's `zipfile` rejects archives whose ZIP64
locator reports a non-zero disk or more than one disk, and concatenating split segments does
not repair the per-disk offsets. Split 7z volumes are also unattractive: `py7zr` does not
read them, so the app would need the 7-Zip CLI or libarchive on every desktop platform and
in the hosted image, plus a second parser. 7z store mode is not faster than stored ZIP for
already-compressed media.

## Decision

- **Independent stored ZIP volumes.** A set is a directory `<base>.fszc-set/` containing
  `fs01.fszc`, `fs02.fszc`, … and `<base>.fszc-set.json`. Every `fsNN.fszc` is a complete,
  valid `.fszc` with its own `manifest.json`, records, and only the media it needs. The
  existing importer reads each part unchanged; there is no backend set protocol, database
  change, or API change.
- **Part cap.** The default and maximum part size is **4,000,000,000 bytes** (decimal 4 GB).
  `MAX_CONTAINER_BYTES` rises from 1 GiB to 4,000,000,000; `MAX_UNCOMPRESSED_BYTES` rises
  from 4 GiB to 6 GiB so a stored 4 GB part plus deflated JSON fits. `MAX_ENTRIES`,
  `MAX_RECORDS`, the 1 MiB manifest/record limits, and the 1,000:1 ratio remain per part.
- **Compression policy.** Media entries are `ZIP_STORED`; `manifest.json` and record JSON are
  `ZIP_DEFLATED`. Media is already compressed, so this is the fastest write and read.
- **Splitter.** `scripts/split_fszc.py` is a stdlib-only writer so it can read sources larger
  than the import caps. It validates the source like the importer, resolves each record's
  `asset:` references, packs records greedily under all per-part caps, copies media as
  stored bytes, writes deterministic temp parts, verifies them (CRC, manifest, media
  SHA-256, size), and writes the set manifest last. A backend test checks its constants and
  asset pattern against `fszc.py`.
- **Set manifest.** It records format/version, container name, note-type hint, part size,
  ordered parts with size/SHA-256/record/media counts, totals, and an advisory `set_sha256`
  over the ordered part hashes. The backend never reads it; the workbench uses it for
  grouping, ordering, size checks, and the grouped preview.
- **Grouped import.** The Transfer panel detects a selected `*.fszc-set.json`, matches parts
  by file name, blocks missing/renamed/duplicate/size-mismatched parts, inspects every part
  sequentially, and shows a set summary plus a per-part table. Import then sends one request
  per part in manifest order and aggregates the reports; a part failure does not abort the
  rest. Without a manifest, the existing independent-container behavior is preserved.
- **Shared media.** Media referenced by records in several volumes is written into each
  volume that needs it. Import deduplicates by SHA-256, so the aggregate import count is the
  number of unique assets, while per-part media counts may be higher.
- **Non-atomic.** A set import is a sequence of independent container imports. There is no
  cross-part transaction, rollback, or cancellation; reports and the Recycle Bin follow the
  existing per-container rules.

Out of scope: true multi-disk ZIP or 7z volumes, a new archive dependency, in-app splitting
or export, per-part packaging of a single record whose media exceeds the part cap, browser
SHA-256 verification, and streaming/chunked uploads.

## Consequences

- A 4 GB part is a Zip64 archive; `zipfile` handles it automatically, but the writer and
  verifier account for the extra headers.
- Every part upload is spooled to the backend's temp directory; inspect and import upload it
  separately. Large sets need temp disk and a reverse-proxy body limit above the part size;
  hosted deployments can lower `--part-size` (for example to a 100 MB proxy cap).
- The set manifest must be selected with the parts because browsers cannot discover sibling
  files. The file input accepts `.json` for this reason and excludes the manifest from the
  import list.
- Source record/media ordering and fixed timestamps make the splitter output deterministic
  within a zlib version.
