#!/usr/bin/env python3
"""Fetch (or copy) public anti-money-laundering datasets used by MONEY TRAIL.

The Phase 5 transaction pipeline can ingest two well-known public datasets:

* PaySim  - mobile-money simulation (Kaggle, synthetic)
* IBM AMLSim - synthetic AML transactions plus an optional alerts file

This helper keeps dataset acquisition reproducible and offline-friendly:

    # list the supported datasets
    python scripts/fetch_datasets.py --list

    # copy the committed fixtures into a scratch directory (no network)
    python scripts/fetch_datasets.py --offline --dataset all --out build/datasets

    # verify the committed fixtures against the checked-in manifest
    python scripts/fetch_datasets.py --offline --dataset all --verify-only

    # download the upstream files and verify their SHA-256
    python scripts/fetch_datasets.py --dataset amlsim --out build/datasets

Upstream datasets are large. They are intentionally NOT committed; only a small,
licence-safe sample lives under ``data/fixtures`` so tests and demos run offline.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import urllib.request
from dataclasses import dataclass
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
FIXTURE_DIR = REPO_ROOT / "data" / "fixtures"
MANIFEST_PATH = FIXTURE_DIR / "manifest.json"
CHUNK_SIZE = 1024 * 1024


@dataclass(frozen=True)
class Dataset:
    key: str
    filename: str
    url: str | None
    description: str
    fixture: str
    manual_hint: str | None = None


DATASETS: dict[str, Dataset] = {
    "paysim": Dataset(
        key="paysim",
        filename="paysim_sample.csv",
        # PaySim is distributed through Kaggle and requires an authenticated
        # download, so there is no anonymous direct URL. Use --offline, or place
        # the Kaggle CSV at the target path and re-run with --verify-only.
        url=None,
        description="PaySim synthetic mobile-money transactions (Kaggle: ealaxi/paysim1).",
        fixture="paysim_sample.csv",
        manual_hint=(
            "Download PS_20174392719_1491204439457_log.csv from "
            "https://www.kaggle.com/datasets/ealaxi/paysim1 and save it as "
            "paysim_sample.csv in the output directory, or use --offline."
        ),
    ),
    "amlsim": Dataset(
        key="amlsim",
        filename="amlsim_sample.csv",
        url="https://raw.githubusercontent.com/IBM/AMLSim/master/sample/outputs/tx.csv",
        description="IBM AMLSim sample transaction ledger (tx.csv).",
        fixture="amlsim_sample.csv",
    ),
    "amlsim-alerts": Dataset(
        key="amlsim-alerts",
        filename="amlsim_alerts_sample.csv",
        url="https://raw.githubusercontent.com/IBM/AMLSim/master/sample/outputs/alerts.csv",
        description="IBM AMLSim sample alerts keyed by ACCOUNT_ID (alerts.csv).",
        fixture="amlsim_alerts_sample.csv",
    ),
}


def sha256_of(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(CHUNK_SIZE), b""):
            digest.update(chunk)
    return digest.hexdigest()


def load_manifest() -> dict[str, str]:
    if not MANIFEST_PATH.exists():
        return {}
    return json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))


def write_manifest() -> int:
    manifest = {
        name: sha256_of(FIXTURE_DIR / dataset.fixture)
        for name, dataset in sorted(DATASETS.items())
        if (FIXTURE_DIR / dataset.fixture).exists()
    }
    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    print(f"Wrote {MANIFEST_PATH.relative_to(REPO_ROOT)} with {len(manifest)} entries.")
    return 0


def resolve(selection: str) -> list[Dataset]:
    if selection == "all":
        return list(DATASETS.values())
    if selection not in DATASETS:
        raise SystemExit(
            f"Unknown dataset '{selection}'. Known: {', '.join(sorted(DATASETS))}, all"
        )
    return [DATASETS[selection]]


def verify_file(path: Path, expected: str | None) -> bool:
    actual = sha256_of(path)
    if expected is None:
        print(f"  {path.name}: sha256={actual} (no expected checksum supplied)")
        return True
    if actual.lower() != expected.lower():
        print(f"  {path.name}: CHECKSUM MISMATCH\n    expected {expected}\n    actual   {actual}")
        return False
    print(f"  {path.name}: checksum OK ({actual})")
    return True


def copy_fixture(dataset: Dataset, out_dir: Path, expected: str | None) -> bool:
    source = FIXTURE_DIR / dataset.fixture
    if not source.exists():
        print(f"  {dataset.fixture}: missing committed fixture at {source}")
        return False
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / dataset.filename
    shutil.copyfile(source, target)
    print(f"  {dataset.filename}: copied from fixtures")
    return verify_file(target, expected)


def download(dataset: Dataset, out_dir: Path, expected: str | None, timeout: float) -> bool:
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / dataset.filename
    if dataset.url is None:
        print(f"  {dataset.filename}: no anonymous download URL available")
        if dataset.manual_hint:
            print(f"  {dataset.manual_hint}")
        if target.exists():
            print("  found an existing copy; verifying it instead.")
            return verify_file(target, expected)
        return False
    print(f"  downloading {dataset.url}")
    try:
        request = urllib.request.Request(dataset.url, headers={"User-Agent": "moneytrail-fetch/1.0"})
        with urllib.request.urlopen(request, timeout=timeout) as response, target.open("wb") as handle:
            shutil.copyfileobj(response, handle, CHUNK_SIZE)
    except Exception as exc:  # noqa: BLE001 - surfaced to the CLI user
        print(f"  {dataset.filename}: download failed: {exc}")
        print("  hint: use --offline to work from the committed fixtures instead.")
        return False
    return verify_file(target, expected)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--dataset", default="all", help="paysim | amlsim | amlsim-alerts | all (default: all)")
    parser.add_argument("--out", default="build/datasets", help="output directory (default: build/datasets)")
    parser.add_argument("--offline", action="store_true", help="copy committed fixtures instead of downloading")
    parser.add_argument("--verify-only", action="store_true", help="verify existing files / fixtures without copying")
    parser.add_argument("--sha256", default=None, help="expected SHA-256 for the selected single dataset")
    parser.add_argument("--timeout", type=float, default=60.0, help="download timeout in seconds")
    parser.add_argument("--list", action="store_true", help="list supported datasets and exit")
    parser.add_argument("--write-manifest", action="store_true", help="rewrite data/fixtures/manifest.json from fixtures")
    args = parser.parse_args(argv)

    if args.list:
        for dataset in DATASETS.values():
            print(f"{dataset.key:14s} {dataset.filename:24s} {dataset.description}")
            print(f"{'':14s} fixture: {dataset.fixture}")
        return 0

    if args.write_manifest:
        return write_manifest()

    selected = resolve(args.dataset)
    if args.sha256 and len(selected) != 1:
        raise SystemExit("--sha256 can only be used with a single --dataset")

    manifest = load_manifest()
    out_dir = (REPO_ROOT / args.out).resolve() if not Path(args.out).is_absolute() else Path(args.out)
    print(f"Datasets: {', '.join(d.key for d in selected)} -> {out_dir}")

    ok = True
    for dataset in selected:
        expected = args.sha256 or manifest.get(dataset.key)
        if args.verify_only:
            target = out_dir / dataset.filename
            source = target if target.exists() else FIXTURE_DIR / dataset.fixture
            if not source.exists():
                print(f"  {dataset.filename}: not found for verification")
                ok = False
                continue
            print(f"  verifying {source}")
            ok = verify_file(source, expected) and ok
        elif args.offline:
            ok = copy_fixture(dataset, out_dir, expected) and ok
        else:
            ok = download(dataset, out_dir, expected, args.timeout) and ok

    if not ok:
        print("One or more datasets failed verification.")
        return 1
    print("Done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
