#!/usr/bin/env python3
"""
extract_classes_ids.py

Scans a directory (recursively) for .html and .js files and extracts all
CSS class names and ids referenced in them. Also optionally scans .css
files for selectors actually defined, so you can compare "defined vs used".

Output: plain text report grouped by file.

Usage:
    python extract_classes_ids.py /path/to/project
    python extract_classes_ids.py /path/to/project -o report.txt
    python extract_classes_ids.py /path/to/project --css-defined-only
"""

import argparse
import os
import re
import sys
from collections import OrderedDict

# ---------- Regex patterns ----------

# HTML: class="foo bar" or class='foo bar'
HTML_CLASS_RE = re.compile(r'class\s*=\s*["\']([^"\']+)["\']', re.IGNORECASE)
# HTML: id="foo"
HTML_ID_RE = re.compile(r'\bid\s*=\s*["\']([^"\']+)["\']', re.IGNORECASE)

# JS: classList.add('foo'), classList.remove("foo"), classList.toggle(`foo`)
JS_CLASSLIST_RE = re.compile(
    r'classList\.(?:add|remove|toggle|contains|replace)\(\s*([^)]+)\)'
)
# JS: el.className = "foo bar"  or  +=
JS_CLASSNAME_RE = re.compile(
    r'\.className\s*[+]?=\s*["\']([^"\']+)["\']'
)
# JS: el.id = "foo"
JS_ID_ASSIGN_RE = re.compile(
    r'\.id\s*=\s*["\']([^"\']+)["\']'
)
# JS: querySelector('.foo') / querySelectorAll('#bar')
JS_QUERY_SELECTOR_RE = re.compile(
    r'querySelector(?:All)?\(\s*["\']([^"\']+)["\']\s*\)'
)
# JS: getElementById('foo')
JS_GET_BY_ID_RE = re.compile(
    r'getElementById\(\s*["\']([^"\']+)["\']\s*\)'
)
# Generic string literal that LOOKS like a class/id token list (heuristic, broad net)
# e.g. "btn-primary", 'modal-open', `card active`
JS_GENERIC_STRING_RE = re.compile(r'["\']([a-zA-Z][\w\-]*(?:\s+[a-zA-Z][\w\-]*)*)["\']')

# CSS selectors: .class-name or #id-name
CSS_CLASS_DEF_RE = re.compile(r'\.([a-zA-Z][\w\-]*)')
CSS_ID_DEF_RE = re.compile(r'#([a-zA-Z][\w\-]*)')

SKIP_DIRS = {'.git', 'node_modules', '__pycache__', 'venv', '.venv', 'dist', 'build'}

# HTML: extract content between <style> ... </style> tags
HTML_STYLE_BLOCK_RE = re.compile(r'<style[^>]*>(.*?)</style>', re.DOTALL | re.IGNORECASE)


def find_files(root, extensions):
    matches = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames[:] = [d for d in dirnames if d not in SKIP_DIRS]
        for fname in filenames:
            if any(fname.endswith(ext) for ext in extensions):
                matches.append(os.path.join(dirpath, fname))
    return sorted(matches)


def extract_html(content):
    classes, ids = set(), set()
    for m in HTML_CLASS_RE.finditer(content):
        for c in m.group(1).split():
            classes.add(c)
    for m in HTML_ID_RE.finditer(content):
        ids.add(m.group(1))
    return classes, ids


def extract_inline_styles(content):
    """Extract CSS class and id selectors defined in <style> blocks within HTML."""
    classes, ids = set(), set()
    for block_match in HTML_STYLE_BLOCK_RE.finditer(content):
        css_text = block_match.group(1)
        classes |= set(CSS_CLASS_DEF_RE.findall(css_text))
        ids |= set(CSS_ID_DEF_RE.findall(css_text))
    return classes, ids


def split_quoted_tokens(raw_arg_str):
    """Pull out quoted string tokens from something like: 'foo', 'bar' """
    tokens = set()
    for m in re.finditer(r'["\']([^"\']+)["\']', raw_arg_str):
        for t in m.group(1).split():
            tokens.add(t)
    return tokens


def extract_js(content, broad=True):
    classes, ids = set(), set()
    unresolved_dynamic = []

    for m in JS_CLASSLIST_RE.finditer(content):
        arg = m.group(1)
        if '`' in arg or '${' in arg or ('+' in arg and '"' not in arg and "'" not in arg):
            unresolved_dynamic.append(f"classList(...) -> {arg.strip()}")
        classes |= split_quoted_tokens(arg)

    for m in JS_CLASSNAME_RE.finditer(content):
        for c in m.group(1).split():
            classes.add(c)

    for m in JS_ID_ASSIGN_RE.finditer(content):
        ids.add(m.group(1))

    for m in JS_GET_BY_ID_RE.finditer(content):
        ids.add(m.group(1))

    for m in JS_QUERY_SELECTOR_RE.finditer(content):
        sel = m.group(1).strip()
        # selector string may contain multiple selectors / combinators
        for piece in re.split(r'[,\s>]+', sel):
            piece = piece.strip()
            if piece.startswith('.'):
                classes.add(piece[1:])
            elif piece.startswith('#'):
                ids.add(piece[1:])

    # Broad heuristic pass: catch template literals with class-like tokens
    # e.g. `class="${active ? 'is-open' : ''}"` or `el.classList.add(\`item-${i}\`)`
    if broad:
        for m in re.finditer(r'`([^`]*)`', content):
            literal = m.group(1)
            # find quoted sub-tokens inside template literal (ternaries etc.)
            for sub in re.finditer(r'["\']([a-zA-Z][\w\-]*)["\']', literal):
                classes.add(sub.group(1))
            if '${' in literal and re.search(r'class|id', literal, re.IGNORECASE):
                unresolved_dynamic.append(f"template literal -> `{literal.strip()}`")

    return classes, ids, unresolved_dynamic


def extract_css_defined(content):
    classes = set(CSS_CLASS_DEF_RE.findall(content))
    ids = set(CSS_ID_DEF_RE.findall(content))
    return classes, ids


def main():
    parser = argparse.ArgumentParser(description="Extract class/id usage from HTML/JS files.")
    parser.add_argument("directory", help="Root directory to scan")
    parser.add_argument("-o", "--output", default="class_id_report.txt",
                         help="Output text file (default: class_id_report.txt)")
    parser.add_argument("--include-css", action="store_true",
                         help="Also scan .css files for defined selectors, and show unused ones")
    args = parser.parse_args()

    root = args.directory
    if not os.path.isdir(root):
        print(f"Error: {root} is not a directory", file=sys.stderr)
        sys.exit(1)

    html_js_files = find_files(root, (".html", ".htm", ".js"))
    css_files = find_files(root, (".css",)) if args.include_css else []

    per_file_results = OrderedDict()
    all_used_classes = set()
    all_used_ids = set()
    inline_style_per_file = OrderedDict()   # HTML files with <style> blocks
    inline_defined_classes = set()
    inline_defined_ids = set()

    for fpath in html_js_files:
        try:
            with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                content = f.read()
        except Exception as e:
            print(f"Warning: could not read {fpath}: {e}", file=sys.stderr)
            continue

        if fpath.endswith((".html", ".htm")):
            classes, ids = extract_html(content)
            dynamic = []
            # Also harvest any inline <style> blocks
            i_classes, i_ids = extract_inline_styles(content)
            if i_classes or i_ids:
                inline_style_per_file[fpath] = {
                    "classes": sorted(i_classes),
                    "ids": sorted(i_ids),
                }
                inline_defined_classes |= i_classes
                inline_defined_ids |= i_ids
        else:  # .js
            classes, ids, dynamic = extract_js(content)

        if classes or ids or dynamic:
            per_file_results[fpath] = {
                "classes": sorted(classes),
                "ids": sorted(ids),
                "dynamic": dynamic,
            }
            all_used_classes |= classes
            all_used_ids |= ids

    css_defined_classes, css_defined_ids = set(), set()
    css_per_file = OrderedDict()
    if css_files:
        for fpath in css_files:
            try:
                with open(fpath, "r", encoding="utf-8", errors="ignore") as f:
                    content = f.read()
            except Exception as e:
                print(f"Warning: could not read {fpath}: {e}", file=sys.stderr)
                continue
            c, i = extract_css_defined(content)
            css_per_file[fpath] = {"classes": sorted(c), "ids": sorted(i)}
            css_defined_classes |= c
            css_defined_ids |= i

    # ---------- Write report ----------
    lines = []
    lines.append("=" * 70)
    lines.append("CLASS / ID USAGE REPORT")
    lines.append(f"Root: {os.path.abspath(root)}")
    lines.append("=" * 70)
    lines.append("")

    for fpath, data in per_file_results.items():
        rel = os.path.relpath(fpath, root)
        lines.append(f"--- {rel} ---")
        if data["classes"]:
            lines.append(f"  Classes ({len(data['classes'])}): " + ", ".join(data["classes"]))
        if data["ids"]:
            lines.append(f"  IDs ({len(data['ids'])}): " + ", ".join(data["ids"]))
        if data["dynamic"]:
            lines.append("  Dynamic/unresolved (manual check needed):")
            for d in data["dynamic"]:
                lines.append(f"    - {d}")
        lines.append("")

    lines.append("=" * 70)
    lines.append("SUMMARY")
    lines.append("=" * 70)
    lines.append(f"Total files scanned (html/js): {len(html_js_files)}")
    lines.append(f"Files with matches: {len(per_file_results)}")
    lines.append(f"Unique classes used overall: {len(all_used_classes)}")
    lines.append(f"Unique ids used overall: {len(all_used_ids)}")
    lines.append("")
    lines.append("All unique classes used:")
    lines.append(", ".join(sorted(all_used_classes)) if all_used_classes else "(none)")
    lines.append("")
    lines.append("All unique ids used:")
    lines.append(", ".join(sorted(all_used_ids)) if all_used_ids else "(none)")
    lines.append("")

    if css_files:
        lines.append("=" * 70)
        lines.append("CSS CROSS-REFERENCE")
        lines.append("=" * 70)
        for fpath, data in css_per_file.items():
            rel = os.path.relpath(fpath, root)
            lines.append(f"--- {rel} (external .css) ---")
            if data["classes"]:
                lines.append(f"  Classes defined ({len(data['classes'])}): " + ", ".join(data["classes"]))
            if data["ids"]:
                lines.append(f"  IDs defined ({len(data['ids'])}): " + ", ".join(data["ids"]))
            lines.append("")

    if inline_style_per_file:
        if not css_files:
            lines.append("=" * 70)
            lines.append("CSS CROSS-REFERENCE")
            lines.append("=" * 70)
        lines.append("Inline <style> blocks found in HTML files:")
        lines.append("")
        for fpath, data in inline_style_per_file.items():
            rel = os.path.relpath(fpath, root)
            lines.append(f"--- {rel} (inline <style>) ---")
            if data["classes"]:
                lines.append(f"  Classes defined ({len(data['classes'])}): " + ", ".join(data["classes"]))
            if data["ids"]:
                lines.append(f"  IDs defined ({len(data['ids'])}): " + ", ".join(data["ids"]))
            lines.append("")

    if css_files or inline_style_per_file:
        all_defined_classes = css_defined_classes | inline_defined_classes
        all_defined_ids = css_defined_ids | inline_defined_ids

        unused_classes = sorted(all_defined_classes - all_used_classes)
        unused_ids = sorted(all_defined_ids - all_used_ids)
        used_but_undefined_classes = sorted(all_used_classes - all_defined_classes)
        used_but_undefined_ids = sorted(all_used_ids - all_defined_ids)

        lines.append("-" * 70)
        lines.append("Potentially UNUSED CSS classes (defined in CSS/inline style, not found in HTML/JS):")
        lines.append(", ".join(unused_classes) if unused_classes else "(none found)")
        lines.append("")
        lines.append("Potentially UNUSED CSS ids (defined in CSS/inline style, not found in HTML/JS):")
        lines.append(", ".join(unused_ids) if unused_ids else "(none found)")
        lines.append("")
        lines.append("Used in HTML/JS but NOT defined in any CSS file or inline style:")
        lines.append("(These may be styled inline via style= attributes, or missing — check manually)")
        lines.append(", ".join(used_but_undefined_classes) if used_but_undefined_classes else "(none found)")
        lines.append("")
        lines.append("IDs used in HTML/JS but NOT defined in any CSS file or inline style:")
        lines.append(", ".join(used_but_undefined_ids) if used_but_undefined_ids else "(none found)")
        lines.append("")
        lines.append("NOTE: 'unused' here means not matched by static regex scan.")
        lines.append("Classes built dynamically at runtime (see 'Dynamic/unresolved' notes")
        lines.append("above) may still be in use even if not listed here. Verify before deleting.")

    report = "\n".join(lines)

    with open(args.output, "w", encoding="utf-8") as f:
        f.write(report)

    print(report)
    print(f"\nReport written to: {args.output}")


if __name__ == "__main__":
    main()