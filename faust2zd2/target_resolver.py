"""Universal target resolution for faust2zd2 CLI commands.

Normalizes bare effect slugs (``rotgnaw``), effect directories (``effects/rotgnaw``),
Faust source files (``effects/rotgnaw/rotgnaw.dsp``), ``.ZD2`` binaries
(``effects/rotgnaw/build/XXRTGNAW.ZD2``), and ``--all`` / ``effects/`` collections
into concrete paths expected by each CLI command.
"""

from __future__ import annotations

import os
from pathlib import Path


def repo_root() -> Path:
    """Return the faust2zd2 repository root."""
    return Path(__file__).resolve().parent.parent


def default_effects_dir() -> Path:
    """Return the default effects directory (``FAUST2ZD2_EFFECTS_DIR``, ``./effects``, or ``examples/``)."""
    env_dir = os.environ.get("FAUST2ZD2_EFFECTS_DIR", "").strip()
    if env_dir:
        return Path(env_dir).resolve()
    cwd_effects = Path.cwd() / "effects"
    if cwd_effects.is_dir():
        return cwd_effects
    repo_effects = repo_root() / "effects"
    if repo_effects.is_dir():
        return repo_effects
    repo_examples = repo_root() / "examples"
    if repo_examples.is_dir():
        return repo_examples
    return cwd_effects


def list_faust_effect_dirs(effects_dir: Path | None = None) -> list[Path]:
    """Return sorted effect directories containing ``<slug>.dsp``."""
    base = effects_dir or default_effects_dir()
    if not base.is_dir():
        return []
    out: list[Path] = []
    for d in sorted(base.iterdir()):
        if d.is_dir() and (d / f"{d.name}.dsp").is_file():
            out.append(d)
    return out


def _is_effects_collection_dir(path: Path) -> bool:
    """Return True if *path* is a collection directory like ``effects/`` rather than one effect."""
    if not path.is_dir():
        return False
    if (path / f"{path.name}.dsp").is_file() or (path / "manifest.json").is_file():
        return False
    return any(
        child.is_dir() and (child / f"{child.name}.dsp").is_file()
        for child in path.iterdir()
    )


def normalize_effect_slug(raw: str) -> str:
    """Normalize a bare slug, effect dir, ``.dsp``, or ``.ZD2`` path into an effect slug."""
    p = Path(raw)
    suffix_lower = p.suffix.lower()
    if suffix_lower == ".dsp":
        return p.stem
    if suffix_lower == ".zd2":
        if p.parent.name.lower() == "build" and p.parent.parent.name:
            return p.parent.parent.name
        return p.stem
    if "/" in raw or "\\" in raw or p.is_dir():
        return p.name
    return raw


def _find_zd2_in_effect_dir(effect_dir: Path) -> Path | None:
    """Find the built ``.ZD2`` file inside an effect directory's ``build/`` folder."""
    search_dirs = [effect_dir / "build", effect_dir]
    for sdir in search_dirs:
        if not sdir.is_dir():
            continue
        matches = sorted(
            f for f in sdir.iterdir() if f.is_file() and f.suffix.lower() == ".zd2"
        )
        if matches:
            return matches[0]
    return None


def resolve_build_targets(
    raw_targets: list[str],
    *,
    all_effects: bool = False,
    effects_dir: Path | None = None,
) -> list[Path]:
    """Resolve one or more build targets (slugs, dirs, ``.dsp`` files, or ``--all``)."""
    base = effects_dir or default_effects_dir()
    if all_effects:
        dirs = list_faust_effect_dirs(base)
        if not dirs:
            raise FileNotFoundError(f"No Faust effects found in {base}")
        return dirs

    resolved: list[Path] = []
    for raw in raw_targets:
        p = Path(raw)
        if p.exists():
            if _is_effects_collection_dir(p):
                resolved.extend(list_faust_effect_dirs(p))
            else:
                resolved.append(p)
            continue

        cand_dir = base / raw
        if cand_dir.is_dir():
            resolved.append(cand_dir)
            continue

        raise FileNotFoundError(
            f"Build target not found: '{raw}' (tried path '{p}' and '{cand_dir}')"
        )

    return resolved


def resolve_zd2_targets(
    raw_targets: list[str],
    *,
    all_effects: bool = False,
    effects_dir: Path | None = None,
) -> list[Path]:
    """Resolve one or more ``.ZD2`` paths from slugs, effect dirs, ``.dsp``, or ``.ZD2`` files."""
    base = effects_dir or default_effects_dir()
    if all_effects:
        found: list[Path] = []
        for eff_dir in list_faust_effect_dirs(base):
            zd2 = _find_zd2_in_effect_dir(eff_dir)
            if zd2 is not None:
                found.append(zd2)
        if not found:
            raise FileNotFoundError(
                f"No built .ZD2 files found under {base}/*/build/. Run `faust2zd2 build <slug>` first."
            )
        return found

    resolved: list[Path] = []
    for raw in raw_targets:
        p = Path(raw)
        if p.is_file() and p.suffix.lower() == ".zd2":
            resolved.append(p)
            continue
        if p.is_file() and p.suffix.lower() == ".dsp":
            zd2 = _find_zd2_in_effect_dir(p.parent)
            if zd2 is None:
                raise FileNotFoundError(
                    f"No built .ZD2 found for '{raw}'. Run `faust2zd2 build {p.parent.name}` first."
                )
            resolved.append(zd2)
            continue
        if p.is_dir():
            if _is_effects_collection_dir(p):
                resolved.extend(resolve_zd2_targets([], all_effects=True, effects_dir=p))
                continue
            zd2 = _find_zd2_in_effect_dir(p)
            if zd2 is None:
                raise FileNotFoundError(
                    f"No built .ZD2 found in '{p}'. Run `faust2zd2 build {p.name}` first."
                )
            resolved.append(zd2)
            continue

        cand_dir = base / raw
        if cand_dir.is_dir():
            zd2 = _find_zd2_in_effect_dir(cand_dir)
            if zd2 is None:
                raise FileNotFoundError(
                    f"No built .ZD2 found for slug '{raw}' in '{cand_dir / 'build'}'. "
                    f"Run `faust2zd2 build {raw}` first."
                )
            resolved.append(zd2)
            continue

        raise FileNotFoundError(
            f".ZD2 target not found: '{raw}' (tried path '{p}' and '{cand_dir / 'build'}')"
        )

    return resolved


def resolve_benchmark_targets(
    raw_targets: list[str],
    *,
    all_effects: bool = False,
    effects_dir: Path | None = None,
) -> list[Path]:
    """Resolve benchmark targets (slugs, ``.dsp``, ``.audio.dis``, effect dirs, or ``--all``)."""
    base = effects_dir or default_effects_dir()
    if all_effects or not raw_targets:
        if not base.is_dir():
            raise FileNotFoundError(f"Effects directory not found: {base}")
        return [base]

    resolved: list[Path] = []
    for raw in raw_targets:
        p = Path(raw)
        if p.exists():
            resolved.append(p)
            continue
        cand_dir = base / raw
        if cand_dir.is_dir():
            resolved.append(cand_dir)
            continue
        raise FileNotFoundError(
            f"Benchmark target not found: '{raw}' (tried path '{p}' and '{cand_dir}')"
        )

    return resolved
