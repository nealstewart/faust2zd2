"""Integration & coverage test ensuring `examples/*/*.dsp` covers 100% of `pedal.lib`."""

from __future__ import annotations

import re
import unittest
from pathlib import Path

from faust2zd2.faust_bridge import compile_dsp_to_kernel


ROOT = Path(__file__).resolve().parent.parent
PEDAL_LIB = ROOT / "faust2zd2" / "lib" / "pedal.lib"
PEDAL_CONFIG_LIB = ROOT / "faust2zd2" / "lib" / "pedal_config.lib"
EXAMPLES_DIR = ROOT / "examples"

_DEF_RE = re.compile(r"^\s*((?:pd_[a-z0-9_]+|PD_[A-Z0-9_]+))\s*(?:\(|=)", re.MULTILINE)


def _public_pedal_lib_symbols() -> set[str]:
    syms: set[str] = set()
    for path in (PEDAL_LIB, PEDAL_CONFIG_LIB):
        text = path.read_text(encoding="utf-8")
        syms.update(_DEF_RE.findall(text))
    return syms


class TestPedalLibCoverage(unittest.TestCase):
    def test_100_percent_pedal_lib_coverage(self) -> None:
        all_syms = _public_pedal_lib_symbols()
        self.assertTrue(all_syms, "No symbols found in faust2zd2/lib/pedal.lib")

        example_dsps = sorted(EXAMPLES_DIR.glob("*/*.dsp"))
        self.assertGreaterEqual(len(example_dsps), 4, "Expected at least 4 example DSPs")

        combined_src = "\n".join(p.read_text(encoding="utf-8") for p in example_dsps)
        missing = sorted(
            sym for sym in all_syms if not re.search(rf"\b{re.escape(sym)}\b", combined_src)
        )
        self.assertEqual(
            missing,
            [],
            f"Uncovered pedal.lib symbols in examples/*/*.dsp: {missing}",
        )

    def test_all_examples_compile_cleanly_to_c674x_kernel(self) -> None:
        example_dsps = sorted(EXAMPLES_DIR.glob("*/*.dsp"))
        self.assertTrue(example_dsps)
        for dsp_path in example_dsps:
            with self.subTest(effect=dsp_path.stem):
                out = compile_dsp_to_kernel(dsp_path)
                self.assertGreater(len(out.kernel_c), 200)
                self.assertGreater(out.state_bytes, 0)
                self.assertTrue(out.params)


if __name__ == "__main__":
    unittest.main()
