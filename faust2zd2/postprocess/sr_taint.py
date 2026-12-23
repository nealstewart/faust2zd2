"""
faust2zd2/postprocess/sr_taint.py — General two-rule, two-bit sample-rate (SR)
taint analysis on raw Faust `-lang c` output (prior to 44.1 kHz constant folding).

Because stateless math is always sample-rate invariant, sample-rate dependence can
only enter a discrete-time DSP graph through two time operators:
  1. `delay_read_index` (`z^-D`): any multi-sample ring-buffer read
     `dsp->fVecK[(IOTA - idx) & mask]` with `idx > 2`.
  2. `state_recurrence` (`z^-1` feedback): any self-recursive `dsp->fRecK[0]`
     depending on `dsp->fRecK[1..2]` (excluding pure `ba.latch` holds and 1st-order
     allpass phase dispersers `pd_allpass1`). This single rule covers 1-pole EMAs,
     biquads, SVFs, `[0, 1)` and arbitrary-modulus phase accumulators, sample-counting
     timers, linear ramp slopes, and nonlinear slew-rate limiters without separate
     pattern matchers.

Two independent taint bits are tracked across `instanceConstants` and `compute`:
  - `SR_TAINTED` (4-value dimensional lattice: `NONE`, `POS`, `NEG`, `ANY`), seeded
    at `sample_rate` / `dsp->fSampleRate`.
  - `EXEMPT_TAINTED`, seeded at `__pd_sr_exempt(...)` via a shadow `pedal.lib`.

Audio-path expressions (`is_audio = True`, seeded at `input0`/`input1`, `no.noise`,
and audio `fRec`/`fVec` reads) do not confer `SR_TAINTED` onto downstream recurrences,
so an unscaled filter placed after an SR-scaled filter is still caught.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import Enum
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from typing import Optional

from tree_sitter import Node

from .c_ast import (
    dsp_field_access,
    find_nodes,
    node_text,
    parse_c,
    strip_leading_cast,
)


class SRDegree(Enum):
    """Dimensional sample-rate dependence lattice (`SR_TAINTED` when != NONE)."""

    NONE = "none"  # Independent of fSampleRate
    POS = "pos"  # Scales ~proportional to fSampleRate (e.g., pd_ms2samp, ma.SR/44100)
    NEG = "neg"  # Scales ~inversely with fSampleRate (e.g., 1/SR, 2*pi*fc/SR)
    ANY = "any"  # General SR-dependent expression (e.g., 1 - exp(-w/SR), 1 - 44.1/SR)

    @property
    def is_tainted(self) -> bool:
        return self is not SRDegree.NONE


_OPT_OUT_RE = re.compile(
    r'^\s*declare\s+(?:zd2_host_sr_only|zd2_sr_taint_ignore)\s+"(true|yes|1)"\s*;',
    re.MULTILINE | re.IGNORECASE,
)


@dataclass(slots=True)
class SRTaintFinding:
    """One static SR-provenance finding or explicit `pd_sr_exempt` record."""

    kind: str  # state_recurrence | delay_read_index | sr_exempt_value
    symbol: str  # e.g. "dsp->fRec9" or "dsp->fVec2"
    expr: str  # offending or exempt C expression snippet
    hint: str  # actionable fix suggestion (or exemption note)
    partial_branch: bool = False  # True if only some Mode/ternary branches were covered
    exempt: bool = False  # True when explicitly covered by `pd_sr_exempt(...)`

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass(slots=True)
class SRTaintReport:
    """Structured result of two-rule, two-bit static SR-taint analysis."""

    name: str
    passed: bool
    status: str  # pass | fail | skipped
    opt_out: bool = False
    findings: list[SRTaintFinding] = field(default_factory=list)
    exemptions: list[SRTaintFinding] = field(default_factory=list)
    summary: str = ""

    def to_dict(self) -> dict:
        return {
            "name": self.name,
            "passed": self.passed,
            "status": self.status,
            "opt_out": self.opt_out,
            "findings": [f.to_dict() for f in self.findings],
            "exemptions": [e.to_dict() for e in self.exemptions],
            "summary": self.summary,
        }


def has_sr_taint_opt_out(dsp_source: str) -> bool:
    """Return True if `.dsp` declares `zd2_host_sr_only` or `zd2_sr_taint_ignore`."""
    return bool(_OPT_OUT_RE.search(str(dsp_source or "")))


def _parse_number_literal(node: Node, src: bytes) -> Optional[float]:
    n = strip_leading_cast(node)
    if n.type == "unary_expression":
        op = n.child_by_field_name("operator")
        arg = n.child_by_field_name("argument")
        if op is not None and arg is not None:
            op_s = node_text(op, src)
            val = _parse_number_literal(arg, src)
            if val is not None:
                if op_s == "-":
                    return -val
                if op_s == "+":
                    return val
        return None
    if n.type == "number_literal":
        txt = node_text(n, src).strip().rstrip("fFuUlL")
        try:
            return float(txt)
        except ValueError:
            try:
                return float(int(txt, 0))
            except ValueError:
                return None
    return None


def _is_trivial_sentinel(node: Node, src: bytes) -> bool:
    val = _parse_number_literal(node, src)
    return val is not None and abs(val) in (0.0, 1.0)


def _extract_struct_array_sizes(root: Node, src: bytes) -> dict[str, int]:
    sizes: dict[str, int] = {}
    for fd in find_nodes(root, "field_declaration"):
        for arr in find_nodes(fd, "array_declarator"):
            decl = arr.child_by_field_name("declarator")
            size_node = arr.child_by_field_name("size")
            if decl is not None and size_node is not None and decl.type == "field_identifier":
                val = _parse_number_literal(size_node, src)
                if val is not None:
                    sizes[node_text(decl, src)] = int(val)
    return sizes


def _find_function_by_prefix(root: Node, src: bytes, prefix: str) -> Optional[Node]:
    for fn in find_nodes(root, "function_definition"):
        decl = fn.child_by_field_name("declarator")
        if decl is None:
            continue
        for ident in find_nodes(decl, "identifier"):
            if node_text(ident, src).startswith(prefix):
                return fn
    return None


def _mul_degree(a: SRDegree, b: SRDegree) -> SRDegree:
    if a is SRDegree.NONE:
        return b
    if b is SRDegree.NONE:
        return a
    if (a is SRDegree.POS and b is SRDegree.NEG) or (a is SRDegree.NEG and b is SRDegree.POS):
        return SRDegree.NONE
    if a is b and a in (SRDegree.POS, SRDegree.NEG):
        return a
    return SRDegree.ANY


def _div_degree(num: SRDegree, den: SRDegree) -> SRDegree:
    if den is SRDegree.NONE:
        return num
    if num is SRDegree.NONE:
        if den is SRDegree.POS:
            return SRDegree.NEG
        if den is SRDegree.NEG:
            return SRDegree.POS
        return SRDegree.ANY
    if num is den and num in (SRDegree.POS, SRDegree.NEG):
        return SRDegree.NONE
    return SRDegree.ANY


def _add_degree(a: SRDegree, b: SRDegree) -> SRDegree:
    if a is SRDegree.NONE:
        return b
    if b is SRDegree.NONE:
        return a
    if a is b:
        return a
    return SRDegree.ANY


class _SRTaintEnv:
    """Tracks `(SRDegree, is_exempt, is_partial, is_audio)` across C statements."""

    def __init__(self, src: bytes, ring_sizes: dict[str, int] | None = None) -> None:
        self.src = src
        self.ring_sizes: dict[str, int] = dict(ring_sizes or {})
        self.ring_arrays: set[str] = set(self.ring_sizes.keys())
        self.degrees: dict[str, SRDegree] = {
            "sample_rate": SRDegree.POS,
            "dsp->fSampleRate": SRDegree.POS,
        }
        self.exempt: set[str] = set()
        self.partial: set[str] = set()
        self.audio: set[str] = {"input0", "input1"}
        self.defs: dict[str, Node] = {}

    def _is_scaled_ring_cap(self, val: Optional[float]) -> bool:
        """Return True if `val` is Faust's `192000` SR cap or a `PD_BUF_SCALE=64`-scaled ring capacity."""
        if val is None:
            return False
        if val >= 192000.0:
            return True
        # With shadow `PD_BUF_SCALE = 64`, `N * PD_BUF_SCALE - margin` (margin in 0..5, or +1 for de.fdelay)
        # lands in [-5, +1] mod 64 for N >= 8 (val >= 512), whereas hardcoded 44.1 kHz caps (e.g. 2000) do not.
        if val >= 512.0 and abs(val - round(val)) < 1e-3:
            rem = int(round(val)) % 64
            if rem <= 1 or rem >= 59:
                return True
        return False
    def _is_rec_hold_branch(self, node: Node) -> bool:
        """Return True if a ternary branch is simply holding `dsp->fRecK[1]` (nested latch/playhead)."""
        n = strip_leading_cast(node)
        if n.type == "identifier":
            defn = self.defs.get(node_text(n, self.src))
            if defn is not None:
                n = strip_leading_cast(defn)
        acc = dsp_field_access(n, self.src)
        if acc is not None and acc[0].startswith("fRec") and acc[1] is not None:
            v = _parse_number_literal(acc[1], self.src)
            return v is not None and v >= 1.0
        return False

    def lookup(self, key: str) -> tuple[SRDegree, bool, bool, bool]:
        return (
            self.degrees.get(key, SRDegree.NONE),
            key in self.exempt,
            key in self.partial,
            key in self.audio,
        )

    def eval_expr(self, node: Node) -> tuple[SRDegree, bool, bool, bool]:
        """Return `(sr_degree, is_exempt, is_partial_branch, is_audio)` for a C expression."""
        n = strip_leading_cast(node)
        ntype = n.type

        if ntype == "number_literal":
            return (SRDegree.NONE, False, False, False)

        if ntype == "identifier":
            return self.lookup(node_text(n, self.src))

        if ntype == "subscript_expression":
            arg = n.child_by_field_name("argument")
            if arg is not None and arg.type == "identifier" and node_text(arg, self.src) in ("input0", "input1"):
                return (SRDegree.NONE, False, False, True)
            acc = dsp_field_access(n, self.src)
            if acc is not None:
                key = f"dsp->{acc[0]}"
                d, e, p, a = self.lookup(key)
                if acc[0].startswith(("fVec", "iVec")) or acc[0] in self.ring_arrays:
                    return (SRDegree.NONE, False, False, True)
                return (d, e, p, a)
            return (SRDegree.NONE, False, False, False)

        acc = dsp_field_access(n, self.src)
        if acc is not None:
            return self.lookup(f"dsp->{acc[0]}")

        if ntype == "unary_expression":
            arg = n.child_by_field_name("argument")
            if arg is not None:
                return self.eval_expr(arg)
            return (SRDegree.NONE, False, False, False)

        if ntype == "binary_expression":
            left = n.child_by_field_name("left")
            right = n.child_by_field_name("right")
            op_node = n.child_by_field_name("operator")
            if left is None or right is None or op_node is None:
                return (SRDegree.NONE, False, False, False)
            op = node_text(op_node, self.src)
            ld, le, lp, la = self.eval_expr(left)
            rd, re_, rp, ra = self.eval_expr(right)
            aud = la or ra
            if op in ("<", "<=", ">", ">=", "==", "!=", "&&", "||"):
                return (SRDegree.NONE, False, False, aud)
            ex = le or re_
            if op == "*":
                return (_mul_degree(ld, rd), ex, lp or rp, aud)
            if op == "/":
                res_deg = _div_degree(ld, rd)
                # Non-audio SR-tainted numerator divided by modulated denominator (e.g. jittered clock rate) is a parameter
                res_aud = aud and not (ld.is_tainted and not la)
                return (res_deg, ex, lp or rp, res_aud)
            if op in ("+", "-"):
                lv = _parse_number_literal(left, self.src)
                rv = _parse_number_literal(right, self.src)
                if op == "-" and lv is not None and abs(lv - 1.0) < 1e-6 and rd is SRDegree.NEG:
                    return (SRDegree.ANY, ex, rp, aud)
                if op == "+" and rv is not None and abs(rv - 1.0) < 1e-6 and ld is SRDegree.NEG:
                    return (SRDegree.ANY, ex, lp, aud)
                return (_add_degree(ld, rd), ex, lp or rp, aud)
            return (_add_degree(ld, rd), ex, lp or rp, aud)

        if ntype == "conditional_expression":
            cons = n.child_by_field_name("consequence")
            alt = n.child_by_field_name("alternative")
            if cons is None or alt is None:
                return (SRDegree.NONE, False, False, False)
            cd, ce, cp, ca = self.eval_expr(cons)
            ad, ae, ap, aa_ = self.eval_expr(alt)
            aud = ca or aa_
            c_cov = cd.is_tainted or ce
            a_cov = ad.is_tainted or ae
            c_triv = _is_trivial_sentinel(cons, self.src) or self._is_rec_hold_branch(cons)
            a_triv = _is_trivial_sentinel(alt, self.src) or self._is_rec_hold_branch(alt)
            if c_cov and a_cov:
                if cd.is_tainted and ad.is_tainted:
                    deg = cd if cd is ad else SRDegree.ANY
                elif cd.is_tainted:
                    deg = cd
                elif ad.is_tainted:
                    deg = ad
                else:
                    deg = SRDegree.NONE
                return (deg, ce or ae, cp or ap, aud)
            if c_cov and a_triv:
                return (cd, ce, cp, aud)
            if a_cov and c_triv:
                return (ad, ae, ap, aud)
            if c_cov or a_cov:
                return (SRDegree.NONE, False, True, aud)
            return (SRDegree.NONE, False, cp or ap, aud)

        if ntype == "call_expression":
            fn_node = n.child_by_field_name("function")
            args_node = n.child_by_field_name("arguments")
            fn_name = node_text(fn_node, self.src) if fn_node is not None else ""
            arg_nodes = [c for c in (args_node.children if args_node else []) if c.is_named]

            if fn_name == "__pd_sr_exempt":
                if len(arg_nodes) == 1:
                    ad, _ae, ap, aa_ = self.eval_expr(arg_nodes[0])
                    return (ad, True, ap, aa_)
                return (SRDegree.NONE, True, False, False)

            if fn_name in ("faust_wrap_add", "faust_wrap_sub") and len(arg_nodes) == 2:
                ld, le, lp, la = self.eval_expr(arg_nodes[0])
                rd, re_, rp, ra = self.eval_expr(arg_nodes[1])
                return (_add_degree(ld, rd), le or re_, lp or rp, la or ra)
            if fn_name == "faust_wrap_mul" and len(arg_nodes) == 2:
                ld, le, lp, la = self.eval_expr(arg_nodes[0])
                rd, re_, rp, ra = self.eval_expr(arg_nodes[1])
                return (_mul_degree(ld, rd), le or re_, lp or rp, la or ra)
            if fn_name in ("fminf", "fmaxf", "faustmini", "faustmaxi") and len(arg_nodes) == 2:
                ld, le, lp, la = self.eval_expr(arg_nodes[0])
                rd, re_, rp, ra = self.eval_expr(arg_nodes[1])
                ex = le or re_
                aud = la or ra
                l_val = _parse_number_literal(arg_nodes[0], self.src)
                r_val = _parse_number_literal(arg_nodes[1], self.src)
                l_lit = l_val is not None
                r_lit = r_val is not None
                if ld.is_tainted and rd.is_tainted:
                    return (ld if ld is rd else SRDegree.ANY, ex, lp or rp, aud)
                if ld.is_tainted and not rd.is_tainted:
                    if ld is SRDegree.POS and fn_name in ("fminf", "faustmini"):
                        # Nyquist clamp `fminf(fc, 0.45*SR)` or hardcoded upper delay cap `fminf(2000.0, pd_ms2samp(...))`
                        if not r_lit or (r_val is not None and r_val > 8.0 and not self._is_scaled_ring_cap(r_val)):
                            return (SRDegree.NONE, ex, lp or rp, aud)
                    return (ld, ex, lp or rp, aud)
                if rd.is_tainted and not ld.is_tainted:
                    if rd is SRDegree.POS and fn_name in ("fminf", "faustmini"):
                        if not l_lit or (l_val is not None and l_val > 8.0 and not self._is_scaled_ring_cap(l_val)):
                            return (SRDegree.NONE, ex, lp or rp, aud)
                    return (rd, ex, lp or rp, aud)
                return (SRDegree.NONE, ex, lp or rp, aud)
            if fn_name in ("floorf", "ceilf", "roundf", "fabsf", "sqrtf") and len(arg_nodes) == 1:
                return self.eval_expr(arg_nodes[0])
            if fn_name in ("expf", "tanf"):
                any_t = any(self.eval_expr(a)[0].is_tainted for a in arg_nodes)
                any_e = any(self.eval_expr(a)[1] for a in arg_nodes)
                any_p = any(self.eval_expr(a)[2] for a in arg_nodes)
                return (SRDegree.ANY if any_t else SRDegree.NONE, any_e, any_p, False)

            any_t = False
            any_e = False
            any_p = False
            any_a = False
            for a in arg_nodes:
                d, e, p, aud = self.eval_expr(a)
                if d.is_tainted:
                    any_t = True
                if e:
                    any_e = True
                if p:
                    any_p = True
                if aud:
                    any_a = True
            return (SRDegree.ANY if any_t else SRDegree.NONE, any_e, any_p, any_a)

        return (SRDegree.NONE, False, False, False)

    def assign(
        self,
        lhs_key: str,
        rhs: Node,
        override: Optional[tuple[SRDegree, bool, bool, bool]] = None,
    ) -> None:
        deg, ex, part, aud = override if override is not None else self.eval_expr(rhs)
        self.degrees[lhs_key] = deg
        if ex:
            self.exempt.add(lhs_key)
        else:
            self.exempt.discard(lhs_key)
        if part:
            self.partial.add(lhs_key)
        else:
            self.partial.discard(lhs_key)
        if aud:
            self.audio.add(lhs_key)
        else:
            self.audio.discard(lhs_key)
        self.defs[lhs_key] = rhs


def _contains_self_rec_prev(node: Node, src: bytes, rec_field: str) -> bool:
    for sub in find_nodes(node, "subscript_expression"):
        acc = dsp_field_access(sub, src)
        if acc is not None and acc[0] == rec_field and acc[1] is not None:
            idx_val = _parse_number_literal(acc[1], src)
            if idx_val is not None and idx_val >= 1.0:
                return True
    return False


def _is_self_rec_prev_node(node: Node, src: bytes, rec_field: str) -> bool:
    n = strip_leading_cast(node)
    acc = dsp_field_access(n, src)
    if acc is not None and acc[0] == rec_field and acc[1] is not None:
        idx_val = _parse_number_literal(acc[1], src)
        return idx_val is not None and idx_val >= 1.0
    return False


def _is_bool_int_expr(node: Node, src: bytes, env: _SRTaintEnv, depth: int = 0) -> bool:
    """Return True if `node` is a 0/1 integer trigger cast to float (for `ba.sAndH`)."""
    if depth > 3:
        return False
    n = strip_leading_cast(node)
    if n.type == "identifier":
        name = node_text(n, src)
        if name.startswith(("iTemp", "iSlow")):
            return True
        defn = env.defs.get(name)
        if defn is not None and name.startswith("fTemp"):
            return _is_bool_int_expr(defn, src, env, depth + 1)
    if n.type == "binary_expression":
        op = n.child_by_field_name("operator")
        if op is not None and node_text(op, src) in ("<", "<=", ">", ">=", "==", "!=", "&", "|", "&&", "||"):
            return True
    if n.type == "conditional_expression":
        cons = n.child_by_field_name("consequence")
        alt = n.child_by_field_name("alternative")
        if cons is not None and alt is not None:
            return _is_trivial_sentinel(cons, src) and _is_trivial_sentinel(alt, src)
    return False


def _is_one_minus_bool_trig(node: Node, src: bytes, env: _SRTaintEnv, depth: int = 0) -> bool:
    """Return True if `node` is `1 - trig` where `trig` is a 0/1 boolean trigger."""
    if depth > 3:
        return False
    n = strip_leading_cast(node)
    txt = node_text(n, src)
    if "faust_wrap_sub(1," in txt or "1 - i" in txt:
        return True
    if n.type == "identifier":
        name = txt
        defn = env.defs.get(name)
        if defn is not None and name.startswith(("fTemp", "iTemp")):
            return _is_one_minus_bool_trig(defn, src, env, depth + 1)
    if n.type == "binary_expression":
        op = n.child_by_field_name("operator")
        left = n.child_by_field_name("left")
        right = n.child_by_field_name("right")
        if op is not None and left is not None and right is not None and node_text(op, src) == "-":
            lv = _parse_number_literal(left, src)
            if lv is not None and abs(lv - 1.0) < 1e-6:
                return _is_bool_int_expr(right, src, env, depth + 1)
    return False


def _is_latch_recurrence(rhs: Node, src: bytes, rec_field: str, env: _SRTaintEnv) -> Optional[Node]:
    """Detect pure `ba.latch` / `ba.sAndH` (`cond ? val : fRec[1]` or `fRec[1]*(1-trig) + val*trig`)."""
    n = strip_leading_cast(rhs)
    if n.type == "identifier":
        defn = env.defs.get(node_text(n, src))
        if defn is not None:
            n = strip_leading_cast(defn)

    if n.type == "conditional_expression":
        cons = n.child_by_field_name("consequence")
        alt = n.child_by_field_name("alternative")
        if cons is None or alt is None:
            return None
        if _is_self_rec_prev_node(alt, src, rec_field) and not _contains_self_rec_prev(cons, src, rec_field):
            return cons
        if _is_self_rec_prev_node(cons, src, rec_field) and not _contains_self_rec_prev(alt, src, rec_field):
            return alt
        return None

    # Faust `ba.sAndH(trig, val)` form: `fRec[1] * (1 - trig) + val * trig`
    if n.type == "binary_expression":
        op = n.child_by_field_name("operator")
        left = n.child_by_field_name("left")
        right = n.child_by_field_name("right")
        if op is not None and node_text(op, src) == "+" and left is not None and right is not None:
            if _contains_self_rec_prev(left, src, rec_field) and not _contains_self_rec_prev(right, src, rec_field):
                rec_side, val_side = left, right
            elif _contains_self_rec_prev(right, src, rec_field) and not _contains_self_rec_prev(left, src, rec_field):
                rec_side, val_side = right, left
            else:
                return None
            rn = strip_leading_cast(rec_side)
            if rn.type == "binary_expression":
                ro = rn.child_by_field_name("operator")
                rl = rn.child_by_field_name("left")
                rr = rn.child_by_field_name("right")
                if ro is not None and rl is not None and rr is not None and node_text(ro, src) == "*":
                    coeff_node = rl if _is_self_rec_prev_node(rr, src, rec_field) else (rr if _is_self_rec_prev_node(rl, src, rec_field) else None)
                    if coeff_node is not None and _is_one_minus_bool_trig(coeff_node, src, env):
                        return val_side
    return None


def _is_allpass1_pattern(
    rec_field: str, rhs: Node, next_stmts: list[Node], src: bytes, env: _SRTaintEnv
) -> bool:
    """Detect 1st-order allpass phase dispersers (`pd_allpass1` / HIIR halfband allpass)."""
    n = strip_leading_cast(rhs)
    rhs_alias = ""
    if n.type == "identifier":
        rhs_alias = node_text(n, src)
        defn = env.defs.get(rhs_alias)
        if defn is not None:
            n = strip_leading_cast(defn)
    rhs_txt = node_text(n, src)
    # Direct-form I: `prev_in + g * (in - fRec[1])`, `prev_in - g * (fRec[1] - in)`,
    # or `prev_in - fTemp` where `fTemp = g * (in - fRec[1])`.
    # Never match integrators/slew-limiters (`fRec[1] + ...` or `... + fRec[1]`).
    has_pos_self = (
        f"+ dsp->{rec_field}[1]" in rhs_txt
        or rhs_txt.startswith(f"dsp->{rec_field}[1] +")
        or f"(dsp->{rec_field}[1] +" in rhs_txt
    )
    if not has_pos_self:
        if f"- dsp->{rec_field}[1]" in rhs_txt or f"(dsp->{rec_field}[1] -" in rhs_txt:
            return True
        for ident in find_nodes(n, "identifier"):
            iname = node_text(ident, src)
            if iname.startswith("fTemp") and iname in env.defs:
                itxt = node_text(env.defs[iname], src)
                if (
                    (f"- dsp->{rec_field}[1]" in itxt and f"+ dsp->{rec_field}[1]" not in itxt)
                    or f"(dsp->{rec_field}[1] -" in itxt
                ):
                    return True
    # Direct-form II: `dsp->fRecK[0] = x - g * dsp->fRecK[1]` followed by `g * fRecK[0] + fRecK[1]`
    # (including 1-hop `fTemp` aliases like `fTemp4 = g * fTemp3; out = fRec[1] - fTemp4`)
    r0_pat = f"dsp->{rec_field}[0]"
    r1_pat = f"dsp->{rec_field}[1]"
    shift_pat = f"{r1_pat} = {r0_pat}"
    aliases = {r0_pat}
    if rhs_alias:
        aliases.add(rhs_alias)
    for st in next_stmts:
        t = node_text(st, src)
        if shift_pat in t:
            continue
        has_r0 = any(a in t for a in aliases)
        if has_r0 and r1_pat in t:
            return True
        if has_r0:
            parsed = _extract_assignment(st, src)
            if parsed is not None and parsed[0].startswith("fTemp"):
                aliases.add(parsed[0])
    return False


def _is_input_driven_smoother(
    rhs: Node, src: bytes, rec_field: str, env: _SRTaintEnv
) -> Optional[tuple[SRDegree, bool, bool, bool]]:
    """
    Detect control-rate `si.smoo` / `si.smooth` smoothers (`inp + pole * fRec[1]` where
    `pole` is SR-tainted) and return steady-state `(sr_degree, is_exempt, partial, False)`.
    """
    n = strip_leading_cast(rhs)
    if n.type != "binary_expression":
        return None
    op_node = n.child_by_field_name("operator")
    left = n.child_by_field_name("left")
    right = n.child_by_field_name("right")
    if op_node is None or left is None or right is None or node_text(op_node, src) != "+":
        return None

    if _contains_self_rec_prev(right, src, rec_field) and not _contains_self_rec_prev(left, src, rec_field):
        inp_node, rec_side = left, right
    elif _contains_self_rec_prev(left, src, rec_field) and not _contains_self_rec_prev(right, src, rec_field):
        inp_node, rec_side = right, left
    else:
        return None

    inp_txt = node_text(strip_leading_cast(inp_node), src)
    if not (
        inp_txt.startswith("fSlow")
        or inp_txt.startswith("dsp->fConst")
        or _parse_number_literal(inp_node, src) is not None
    ):
        return None

    # Verify the multiplier on `fRec[1]` is SR-tainted
    rn = strip_leading_cast(rec_side)
    if rn.type != "binary_expression":
        return None
    ro = rn.child_by_field_name("operator")
    rl = rn.child_by_field_name("left")
    rr = rn.child_by_field_name("right")
    if ro is None or rl is None or rr is None or node_text(ro, src) != "*":
        return None
    pole_node = rl if _is_self_rec_prev_node(rr, src, rec_field) else (rr if _is_self_rec_prev_node(rl, src, rec_field) else None)
    if pole_node is None:
        return None
    pole_deg, _pe, _pp, _pa = env.eval_expr(pole_node)
    if not pole_deg.is_tainted:
        return None

    inp_deg, inp_ex, inp_part, _ia = env.eval_expr(inp_node)
    return (_div_degree(inp_deg, SRDegree.NEG), inp_ex, inp_part, False)


def _recurrence_param_taint(
    rhs: Node, rec_field: str, env: _SRTaintEnv, src: bytes, max_depth: int = 5
) -> tuple[bool, bool, bool, bool]:
    """
    General Rule 2 check for ANY self-recursive `dsp->fRecK[0] = rhs`.

    Walks `rhs` (and traces non-audio local `fTemp*` / `iTemp*` definitions up to
    `max_depth`) to determine whether the recurrence's state-transition parameters
    carry `SR_TAINTED` or `EXEMPT_TAINTED`:
      - Returns `(has_sr, has_exempt, has_partial, has_self_rec_ref)`.
      - Audio-path variables (`is_audio = True`, e.g., `input0` or upstream SVF audio)
        are NOT counted as SR-tainted parameters so an unscaled filter after an
        SR-scaled filter is still caught.
    """
    has_sr = False
    has_exempt = False
    has_partial = False
    has_self_ref = False
    visited_vars: set[str] = set()

    def _walk(node: Node, depth: int) -> None:
        nonlocal has_sr, has_exempt, has_partial, has_self_ref
        n = strip_leading_cast(node)
        ntype = n.type

        if ntype == "number_literal":
            return

        if ntype == "identifier":
            name = node_text(n, src)
            d, e, p, aud = env.lookup(name)
            if p:
                has_partial = True
            if not aud:
                if d.is_tainted:
                    has_sr = True
                if e:
                    has_exempt = True
            # Trace through local `fTemp*`/`iTemp*` wrappers if they are non-audio
            # control expressions OR part of this recurrence's own self-loop (up to 2 hops,
            # e.g. SVF `fTemp38 -> fTemp36 -> fRec3[1]` or phasor `fTemp2 = fSlow11 + fRec2[1]`).
            # Never trace into an unrelated audio temp (e.g. `fTemp = svf_coeff * input0`).
            if depth < max_depth and name not in visited_vars and name.startswith(("fTemp", "iTemp")):
                defn = env.defs.get(name)
                if defn is not None:
                    reaches_self = not aud or _contains_self_rec_prev(defn, src, rec_field) or any(
                        (iname := node_text(idn, src)).startswith(("fTemp", "iTemp"))
                        and iname in env.defs
                        and _contains_self_rec_prev(env.defs[iname], src, rec_field)
                        for idn in find_nodes(defn, "identifier")
                    )
                    if reaches_self:
                        visited_vars.add(name)
                        _walk(defn, depth + 1)
            return

        acc = dsp_field_access(n, src)
        if acc is not None:
            if acc[0] == rec_field and acc[1] is not None:
                idx_v = _parse_number_literal(acc[1], src)
                if idx_v is not None and idx_v >= 1.0:
                    has_self_ref = True
                return
            d, e, p, aud = env.lookup(f"dsp->{acc[0]}")
            if p:
                has_partial = True
            if not aud:
                if d.is_tainted:
                    has_sr = True
                if e:
                    has_exempt = True
            return

        if ntype == "binary_expression":
            if not _contains_self_rec_prev(n, src, rec_field):
                # Do not walk into an inlined ring-buffer fractional-delay interpolation
                # expression (e.g. `0.5 * dsp->fRec1[(IOTA - ...) & mask] * fTemp4`),
                # whose fractional weights (`fTemp4`) belong to the delay tap, not `rec_field`.
                has_ring_read = any(
                    (acc := dsp_field_access(sub, src)) is not None and acc[0] in env.ring_arrays
                    for sub in find_nodes(n, "subscript_expression")
                )
                if has_ring_read:
                    return

        if ntype == "call_expression":
            fn_node = n.child_by_field_name("function")
            if fn_node is not None and node_text(fn_node, src) == "__pd_sr_exempt":
                has_exempt = True
                return
            args = n.child_by_field_name("arguments")
            if args is not None:
                for c in args.children:
                    if c.is_named:
                        _walk(c, depth)
            return

        if ntype == "conditional_expression":
            # Evaluate branch coverage on the ternary itself
            cd, ce, cp, ca = env.eval_expr(n)
            if cp:
                has_partial = True
            if not ca:
                if cd.is_tainted:
                    has_sr = True
                if ce:
                    has_exempt = True
            # Also walk condition + branches to see self-ref and transition params
            for fld in ("condition", "consequence", "alternative"):
                ch = n.child_by_field_name(fld)
                if ch is not None:
                    _walk(ch, depth)
            return

        for ch in n.children:
            if ch.is_named:
                _walk(ch, depth)

    _walk(rhs, 0)
    return (has_sr, has_exempt, has_partial, has_self_ref)


def _unwrap_delay_index(idx_node: Node, src: bytes, ring_size: int = 0) -> Node:
    """Unwrap small lower safety floors (`<= 8`), Faust `de.fdelay*` ring-capacity caps, and interpolation offsets."""
    cur = strip_leading_cast(idx_node)
    for _ in range(6):
        if cur.type == "call_expression":
            fn = cur.child_by_field_name("function")
            args = cur.child_by_field_name("arguments")
            fn_name = node_text(fn, src) if fn is not None else ""
            arg_list = [c for c in (args.children if args else []) if c.is_named]
            if fn_name in ("faustmaxi", "fmaxf") and len(arg_list) == 2:
                v0 = _parse_number_literal(arg_list[0], src)
                v1 = _parse_number_literal(arg_list[1], src)
                if v0 is not None and v0 <= 8.0:
                    cur = strip_leading_cast(arg_list[1])
                    continue
                if v1 is not None and v1 <= 8.0:
                    cur = strip_leading_cast(arg_list[0])
                    continue
            if fn_name in ("faustmini", "fminf") and len(arg_list) == 2:
                v0 = _parse_number_literal(arg_list[0], src)
                v1 = _parse_number_literal(arg_list[1], src)
                # Only strip Faust's internal `de.delay`/`de.fdelay*` ring-capacity clamp (near ring_size or 2*ring_size)
                is_cap0 = v0 is not None and ring_size > 0 and (v0 >= ring_size - 8)
                is_cap1 = v1 is not None and ring_size > 0 and (v1 >= ring_size - 8)
                if is_cap0:
                    cur = strip_leading_cast(arg_list[1])
                    continue
                if is_cap1:
                    cur = strip_leading_cast(arg_list[0])
                    continue
            if fn_name == "faust_wrap_add" and len(arg_list) == 2:
                v0 = _parse_number_literal(arg_list[0], src)
                v1 = _parse_number_literal(arg_list[1], src)
                if v0 is not None and 0.0 <= v0 <= 4.0:
                    cur = strip_leading_cast(arg_list[1])
                    continue
                if v1 is not None and 0.0 <= v1 <= 4.0:
                    cur = strip_leading_cast(arg_list[0])
                    continue
        if cur.type == "binary_expression":
            op = cur.child_by_field_name("operator")
            left = cur.child_by_field_name("left")
            right = cur.child_by_field_name("right")
            if op is not None and node_text(op, src) in ("+", "-") and left is not None and right is not None:
                vl = _parse_number_literal(left, src)
                vr = _parse_number_literal(right, src)
                if vl is not None and abs(vl) <= 4.0:
                    cur = strip_leading_cast(right)
                    continue
                if vr is not None and abs(vr) <= 4.0:
                    cur = strip_leading_cast(left)
                    continue
        break
    return cur


def _extract_ring_read_index(subscript_node: Node, src: bytes) -> Optional[Node]:
    idx = subscript_node.child_by_field_name("index")
    if idx is None:
        return None
    n = strip_leading_cast(idx)
    if n.type == "binary_expression":
        op = n.child_by_field_name("operator")
        left = n.child_by_field_name("left")
        if op is not None and node_text(op, src) == "&" and left is not None:
            n = strip_leading_cast(left)
    if n.type == "call_expression":
        fn = n.child_by_field_name("function")
        args = n.child_by_field_name("arguments")
        if fn is not None and node_text(fn, src) == "faust_wrap_sub" and args is not None:
            arg_list = [c for c in args.children if c.is_named]
            if len(arg_list) == 2 and "IOTA" in node_text(arg_list[0], src):
                return arg_list[1]
    if n.type == "binary_expression":
        op = n.child_by_field_name("operator")
        left = n.child_by_field_name("left")
        right = n.child_by_field_name("right")
        if op is not None and node_text(op, src) == "-" and left is not None and right is not None:
            if "IOTA" in node_text(left, src):
                return right
    return None


def _iter_statements(body_node: Node) -> list[Node]:
    stmts: list[Node] = []
    for child in body_node.children:
        if child.type in ("declaration", "expression_statement"):
            stmts.append(child)
        elif child.type == "compound_statement":
            stmts.extend(_iter_statements(child))
    return stmts


def _extract_assignment(stmt: Node, src: bytes) -> Optional[tuple[str, Node, Node]]:
    if stmt.type == "declaration":
        for init_decl in find_nodes(stmt, "init_declarator"):
            decl = init_decl.child_by_field_name("declarator")
            val = init_decl.child_by_field_name("value")
            if decl is not None and val is not None and decl.type == "identifier":
                return (node_text(decl, src), decl, val)
        return None
    if stmt.type == "expression_statement":
        for assign in find_nodes(stmt, "assignment_expression"):
            lhs = assign.child_by_field_name("left")
            rhs = assign.child_by_field_name("right")
            if lhs is None or rhs is None:
                continue
            acc = dsp_field_access(lhs, src)
            if acc is not None:
                return (f"dsp->{acc[0]}", lhs, rhs)
            if lhs.type == "identifier":
                return (node_text(lhs, src), lhs, rhs)
    return None


def analyze_c_sr_taint(
    faust_c_code: str,
    *,
    name: str = "dsp",
    dsp_source: str = "",
) -> SRTaintReport:
    """Run general two-rule (`delay_read_index` + `state_recurrence`) SR-taint analysis."""
    if dsp_source and has_sr_taint_opt_out(dsp_source):
        return SRTaintReport(
            name=name,
            passed=True,
            status="skipped",
            opt_out=True,
            findings=[],
            exemptions=[],
            summary="SKIPPED (zd2_host_sr_only / zd2_sr_taint_ignore declared)",
        )

    src, tree = parse_c(faust_c_code)
    root = tree.root_node

    arr_sizes = _extract_struct_array_sizes(root, src)
    ring_sizes = {k: sz for k, sz in arr_sizes.items() if sz >= 8 and k.startswith(("fVec", "fRec"))}
    ring_vecs = set(ring_sizes.keys())

    env = _SRTaintEnv(src, ring_sizes=ring_sizes)

    # 1. Propagate taint through `instanceConstants*`
    inst_fn = _find_function_by_prefix(root, src, "instanceConstants")
    if inst_fn is not None:
        body = inst_fn.child_by_field_name("body")
        if body is not None:
            for stmt in _iter_statements(body):
                parsed = _extract_assignment(stmt, src)
                if parsed is not None:
                    lhs_key, _lhs, rhs = parsed
                    if lhs_key != "dsp->fSampleRate":
                        env.assign(lhs_key, rhs)

    # 2. Propagate through `compute*` prologue and sample loop
    comp_fn = _find_function_by_prefix(root, src, "compute")
    if comp_fn is None:
        return SRTaintReport(
            name=name,
            passed=True,
            status="pass",
            summary="PASS (no compute function found)",
        )

    comp_body = comp_fn.child_by_field_name("body")
    if comp_body is None:
        return SRTaintReport(name=name, passed=True, status="pass", summary="PASS")

    for child in comp_body.children:
        if child.type in ("declaration", "expression_statement"):
            parsed = _extract_assignment(child, src)
            if parsed is not None:
                lhs_key, _lhs, rhs = parsed
                env.assign(lhs_key, rhs)

    loop_stmts: list[Node] = []
    for for_stmt in find_nodes(comp_body, "for_statement"):
        lbody = for_stmt.child_by_field_name("body")
        if lbody is not None:
            loop_stmts = _iter_statements(lbody)
            break

    findings: list[SRTaintFinding] = []
    exemptions: list[SRTaintFinding] = []
    seen_findings: set[tuple[str, str, str]] = set()
    seen_exemptions: set[tuple[str, str, str]] = set()

    def _add_finding(kind: str, symbol: str, expr: str, hint: str, partial_branch: bool = False) -> None:
        dedup_key = (kind, symbol, expr[:60])
        if dedup_key in seen_findings:
            return
        seen_findings.add(dedup_key)
        findings.append(
            SRTaintFinding(
                kind=kind,
                symbol=symbol,
                expr=expr[:120],
                hint=hint,
                partial_branch=partial_branch,
                exempt=False,
            )
        )

    def _add_exemption(kind: str, symbol: str, expr: str) -> None:
        dedup_key = (kind, symbol, expr[:60])
        if dedup_key in seen_exemptions:
            return
        seen_exemptions.add(dedup_key)
        exemptions.append(
            SRTaintFinding(
                kind=kind,
                symbol=symbol,
                expr=expr[:120],
                hint="Explicitly exempted via `pd_sr_exempt(...)`.",
                partial_branch=False,
                exempt=True,
            )
        )

    for idx_st, stmt in enumerate(loop_stmts):
        # Rule 1: Multi-sample ring-buffer delay read indices (`z^-D`, D > 2)
        for sub in find_nodes(stmt, "subscript_expression"):
            acc = dsp_field_access(sub, src)
            if acc is None or acc[0] not in ring_vecs:
                continue
            raw_idx = _extract_ring_read_index(sub, src)
            if raw_idx is None:
                continue
            base_idx = _unwrap_delay_index(raw_idx, src, ring_size=arr_sizes.get(acc[0], 0))
            lit = _parse_number_literal(base_idx, src)
            if lit is not None:
                if lit > 2.0:
                    _add_finding(
                        kind="delay_read_index",
                        symbol=f"dsp->{acc[0]}",
                        expr=node_text(base_idx, src),
                        hint="Convert hardcoded sample delay to milliseconds via `pd_ms2samp(ms)` or mark intentionally fixed with `pd_sr_exempt(...)`.",
                    )
                continue
            deg, ex, part, _aud = env.eval_expr(base_idx)
            if deg.is_tainted:
                continue
            if ex:
                _add_exemption("delay_read_index", f"dsp->{acc[0]}", node_text(base_idx, src))
                continue
            _add_finding(
                kind="delay_read_index",
                symbol=f"dsp->{acc[0]}",
                expr=node_text(base_idx, src),
                hint=(
                    "Some Mode/conditional branches of this delay tap are not SR-scaled; use `pd_ms2samp(ms)` in all branches."
                    if part
                    else "Delay read index does not depend on `ma.SR`; scale with `pd_ms2samp(...)` or mark intentionally fixed with `pd_sr_exempt(...)`."
                ),
                partial_branch=part,
            )

        # Propagate assignment and apply Rule 2 on `dsp->fRecK[0] = rhs`
        parsed = _extract_assignment(stmt, src)
        if parsed is None:
            continue
        lhs_key, lhs_node, rhs = parsed

        # Ignore state-shift statements `dsp->fRecK[1] = dsp->fRecK[0];`
        lhs_acc = dsp_field_access(lhs_node, src)
        if lhs_acc is not None and lhs_acc[1] is not None:
            slot_val = _parse_number_literal(lhs_acc[1], src)
            if slot_val is not None and slot_val >= 1.0:
                continue

        if lhs_acc is not None and lhs_acc[0].startswith("fRec") and lhs_acc[1] is not None:
            rec_field = lhs_acc[0]

            # 1) Pure `ba.latch` / `ba.sAndH` hold: propagate latched value's taint
            latch_val = _is_latch_recurrence(rhs, src, rec_field, env)
            if latch_val is not None:
                env.assign(lhs_key, latch_val)
                continue

            # 2) Control-rate `si.smoo` smoother: resolve steady-state SR-degree
            smoo_res = _is_input_driven_smoother(rhs, src, rec_field, env)
            if smoo_res is not None:
                env.assign(lhs_key, rhs, override=smoo_res)
                continue

            # Rule 2: General state-crossing recurrence check (`fRecK[0]` using `fRecK[1..2]`)
            has_sr, has_ex, has_part, has_self = _recurrence_param_taint(rhs, rec_field, env, src)
            if has_self and not _is_allpass1_pattern(rec_field, rhs, loop_stmts[idx_st + 1 :], src, env):
                if has_part and not has_sr and not has_ex:
                    _add_finding(
                        kind="state_recurrence",
                        symbol=f"dsp->{rec_field}",
                        expr=node_text(rhs, src),
                        hint="Some Mode/conditional branches of this recursive filter/clock/counter are not SR-scaled; scale all branches with `ma.SR` or `pd_sr_exempt(...)`.",
                        partial_branch=True,
                    )
                elif has_sr:
                    pass
                elif has_ex:
                    _add_exemption("state_recurrence", f"dsp->{rec_field}", node_text(rhs, src))
                else:
                    _add_finding(
                        kind="state_recurrence",
                        symbol=f"dsp->{rec_field}",
                        expr=node_text(rhs, src),
                        hint="State recurrence has no `ma.SR`-scaled parameter (filter pole, phase step, counter bound, or slew step); scale with `ma.SR` (`pd_ema_hz`, `pd_ms2samp`, `pd_osc`) or mark with `pd_sr_exempt(...)`.",
                    )

            # Audio/filter state outputs do not carry SR_TAINTED downstream;
            # non-audio SR-scaled playhead/index accumulators (e.g. stutter read pointers)
            # keep SR_TAINTED when used as delay read indices.
            _rd, _re, _rp, rhs_aud = env.eval_expr(rhs)
            out_deg = SRDegree.NONE
            if not rhs_aud and has_sr and _rd.is_tainted:
                out_deg = _rd
            elif not rhs_aud and has_sr and not has_part:
                out_deg = SRDegree.ANY
            env.assign(lhs_key, rhs, override=(out_deg, False, False, rhs_aud))
            continue

        env.assign(lhs_key, rhs)

    # Also record any `__pd_sr_exempt(...)` calls that did not hit a sink directly
    if not exemptions and "__pd_sr_exempt(" in faust_c_code:
        for call in find_nodes(root, "call_expression"):
            fn_node = call.child_by_field_name("function")
            if fn_node is not None and node_text(fn_node, src) == "__pd_sr_exempt":
                _add_exemption("sr_exempt_value", "pd_sr_exempt", node_text(call, src))

    passed = len(findings) == 0
    ex_note = f", {len(exemptions)} exempt" if exemptions else ""
    if passed:
        summary = f"PASS: {name} — 0 unscaled sample-rate constants detected{ex_note}"
    else:
        kinds = sorted({f.kind for f in findings})
        summary = f"FAIL: {name} — {len(findings)} unscaled SR finding(s) ({', '.join(kinds)}){ex_note}"
    return SRTaintReport(
        name=name,
        passed=passed,
        status="pass" if passed else "fail",
        opt_out=False,
        findings=findings,
        exemptions=exemptions,
        summary=summary,
    )


def _write_shadow_pedal_lib(shadow_dir: Path, sdk_lib_dir: Path) -> None:
    """Write shadow `pedal.lib` overriding `pd_sr_exempt(x)` with an `ffunction` marker."""
    pedal_src = (sdk_lib_dir / "pedal.lib").read_text(encoding="utf-8")
    shadow_src = pedal_src.replace(
        "pd_sr_exempt(x) = x;",
        'pd_sr_exempt(x) = ffunction(float __pd_sr_exempt(float), "", "")(x);',
        1,
    )
    (shadow_dir / "pedal.lib").write_text(shadow_src, encoding="utf-8")
    cfg = sdk_lib_dir / "pedal_config.lib"
    if cfg.is_file():
        cfg_src = cfg.read_text(encoding="utf-8")
        # Scale `PD_BUF_SCALE = 64` in shadow analysis so `N * PD_BUF_SCALE` caps are
        # cleanly distinguishable from hardcoded 44.1 kHz sample-count clamps (e.g. `2000.0`).
        cfg_src = re.sub(r"\bPD_BUF_SCALE\s*=\s*\d+\s*;", "PD_BUF_SCALE = 64;", cfg_src)
        (shadow_dir / "pedal_config.lib").write_text(cfg_src, encoding="utf-8")


def analyze_dsp_sr_taint(
    dsp_code_or_path: str | Path,
    *,
    name: str | None = None,
    search_dirs: list[Path] | None = None,
    faust_bin: str | None = None,
) -> SRTaintReport:
    """Compile a Faust `.dsp` with shadow `pedal.lib` (`__pd_sr_exempt`) and run SR-taint analysis."""
    if isinstance(dsp_code_or_path, Path):
        dsp_path = dsp_code_or_path.resolve()
        dsp_source = dsp_path.read_text(encoding="utf-8")
        eff_name = name or dsp_path.stem
        inc_dirs = list(search_dirs or [])
        if dsp_path.parent not in inc_dirs:
            inc_dirs.insert(0, dsp_path.parent)
        if dsp_path.parent.parent not in inc_dirs:
            inc_dirs.append(dsp_path.parent.parent)
    else:
        dsp_source = str(dsp_code_or_path)
        eff_name = name or "draft"
        inc_dirs = list(search_dirs or [])

    if has_sr_taint_opt_out(dsp_source):
        return SRTaintReport(
            name=eff_name,
            passed=True,
            status="skipped",
            opt_out=True,
            findings=[],
            exemptions=[],
            summary="SKIPPED (zd2_host_sr_only / zd2_sr_taint_ignore declared)",
        )

    sdk_lib_dir = Path(__file__).resolve().parent.parent / "lib"

    exe_name = faust_bin or os.environ.get("FAUST_BIN", "faust")
    faust_exe = shutil.which(exe_name)
    if not faust_exe and exe_name == "faust":
        win_default = Path(r"C:\Program Files\Faust\bin\faust.exe")
        if win_default.is_file():
            faust_exe = str(win_default)
    if not faust_exe:
        raise FileNotFoundError(
            f"Faust CLI '{exe_name}' was not found on PATH. Install Faust or set FAUST_BIN."
        )

    with tempfile.TemporaryDirectory(prefix="zfx_srtaint_") as tmp:
        tmp_path = Path(tmp)
        shadow_dir = tmp_path / "shadow_lib"
        shadow_dir.mkdir(parents=True, exist_ok=True)
        _write_shadow_pedal_lib(shadow_dir, sdk_lib_dir)

        tmp_dsp = tmp_path / "input.dsp"
        tmp_dsp.write_text(dsp_source, encoding="utf-8")

        inc_args: list[str] = []
        for d in inc_dirs:
            if d.is_dir():
                inc_args.extend(["-I", str(d)])
        inc_args.extend(["-I", str(shadow_dir)])

        res = subprocess.run(
            [faust_exe, "-lang", "c", "-cn", "mydsp", *inc_args, str(tmp_dsp)],
            capture_output=True,
            text=True,
            timeout=120,
        )
        if res.returncode != 0:
            raise RuntimeError(f"faust failed on {eff_name}:\n{res.stderr or res.stdout}")
        faust_c = res.stdout

    return analyze_c_sr_taint(faust_c, name=eff_name, dsp_source=dsp_source)
