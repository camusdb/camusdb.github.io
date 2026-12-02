#!/usr/bin/env python3
"""Show which translated docs pages are out of date, and check a translation.

A translated page lives in i18n/<locale>/docusaurus-plugin-content-docs/current/,
with the same file name as the English page in docs/. Its front matter records
the English text it was translated from, as a git blob hash:

    translation_source: 3f2a9c...

Usage:
    python3 scripts/translation-status.py                   # status of every docs page
    python3 scripts/translation-status.py --diff docs/cluster.md
                                                            # English changes since the translation
    python3 scripts/translation-status.py --check docs/cluster.md
                                                            # compare code blocks and heading IDs,
                                                            # and check the Spanish words
    python3 scripts/translation-status.py --mark docs/cluster.md
                                                            # record that the translation matches the
                                                            # current English page
    --locale es                                             # the default

Statuses:
    current     The translation matches the current English page.
    stale       The English page changed after the translation. Use --diff.
    unmarked    The translated page has no translation_source. Use --mark after a review.
    english     No translated page. The site shows the English page, with a notice.

--check also reads the Spanish text. It reports the words that i18n/es/STYLE.md
replaces with an English term ("bloqueo" for "lock"), words used only in Spain,
"usted", dashes used as punctuation, and lines that look like English. A line
marked "check" can be correct in some senses: read it and decide.

Exit status 1 if a page is stale or unmarked, or if --check finds a problem.
"""
import argparse
import pathlib
import re
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
KEY = "translation_source"
FENCE = re.compile(r"^\s*(`{3,}|~{3,})(.*)$")
HEADING = re.compile(r"^(#{2,6})\s+(.*?)\s*$")
HEADING_ID = re.compile(r"\{#([^}]+)\}$")
# The comment markers of each code block language: a line comment marker, and
# the start and end of a block comment. The code before a marker must not change.
# A language that is not listed uses all the markers.
HASH = (r"(?:^|\s)#", None)
SLASH = (r"//", ("/*", "*/"))
COMMENT_SYNTAX = {
    "camussql": (r"--", ("/*", "*/")), "sql": (r"--", ("/*", "*/")),
    "csharp": SLASH, "ts": SLASH, "js": SLASH, "javascript": SLASH, "typescript": SLASH,
    "bash": HASH, "sh": HASH, "shell": HASH, "yaml": HASH, "yml": HASH, "python": HASH,
    "xml": (None, ("<!--", "-->")),
    "text": (None, None), "json": (None, None), "http": (None, None),
}
ANY_COMMENT = (r"--|//|#|<!--|^\s*\*", ("/*", "*/"))


def code_line_ok(en, tr, syntax, inside):
    """Return (ok, inside_after). A translated code line may differ from the
    English line only in comment text. inside is True when the English line
    starts in a block comment."""
    line_re, block = syntax
    start, end = block or (None, None)
    i, keep, state = 0, None, inside
    while True:
        if state:
            j = en.find(end, i)
            if j < 0:
                break
            i, state = j + len(end), False
            continue
        found = []
        if line_re:
            m = re.compile(line_re).search(en, i)
            if m:
                found.append((m.end(), "line"))
        if start and en.find(start, i) >= 0:
            found.append((en.find(start, i) + len(start), "block"))
        if not found:
            break
        pos, kind = min(found)
        if keep is None:
            keep = pos  # The comment text starts here.
        if kind == "line":
            break
        i, state = pos, True
    if en == tr:
        return True, state
    if inside:
        # The code after the end of the comment must not change.
        j = en.find(end)
        return (j < 0 or tr.endswith(en[j:])), state
    return (keep is not None and tr.startswith(en[:keep])), state


# Spanish words that i18n/es/STYLE.md replaces with the English term that
# developers use. Each one is an error.
ES_REPLACED = [
    "bloqueo", "bloqueos", "interbloqueo", "interbloqueos", "trabajador", "trabajadores",
    "registro de escritura anticipada", "instantánea", "instantáneas", "volcado", "volcados",
    "disparador", "disparadores", "almacén de clave", "tablero", "tableros",
    "prueba de rendimiento", "pruebas de rendimiento", "conmutación por error",
    "copia de seguridad", "copias de seguridad", "marca de tiempo", "marcas de tiempo",
    "lote", "lotes", "punto caliente", "puntos calientes", "fila caliente", "filas calientes",
    "concesión temporal", "intención de escritura", "intenciones de escritura", "aprendiz",
    "aprendices", "seguidor", "seguidores", "réplica seguidora", "réplicas seguidoras",
    "modo autónomo", "recolector de basura", "recolección de basura", "hilo", "hilos",
    "carga de trabajo", "cargas de trabajo", "fragmentación", "fragmentar", "escaneo",
    "escaneos", "manual de operación", "retraso de replicación", "actualización escalonada",
    "reinicio escalonado", "token de portador", "token de renovación", "malla de servicios",
    "límite de frecuencia", "cerebro dividido", "bifurcación", "cambio de base", "lápida",
    "lápidas", "piso de snapshots", "sesgo de lectura", "sesgo de escritura", "espera-muere",
    "plazo de elección", "sonda", "sondas", "variación aleatoria", "latido", "latidos",
    "tabla de salida", "tabla de preparación", "prueba de resistencia",
    "agrupador de conexiones", "confirmación automática", "derrame", "desborde",
    "copia en escritura", "operaciones en vivo", "lockear", "commitear", "dumpear",
]
# Words that STYLE.md keeps in some senses only. Each one is a "check".
ES_SENSE = [
    "tiempo de espera", "fragmento", "fragmentos", "revertir", "reversión", "punto de control",
    "puntos de control", "relleno", "pista", "pistas", "fusión", "compilación", "confirmar",
    "confirmación", "corte",
]
# Words used only in Spain, and the formal "usted". Each one is an error.
ES_REGIONAL = ["ordenador", "ordenadores", "fichero", "ficheros", "coger", "vosotros"]
ES_FORMAL = ["usted", "ustedes"]
VOSOTROS = re.compile(r"\b\w+(?:áis|éis)\b", re.I)
ENGLISH_WORDS = {"the", "and", "is", "are", "this", "that", "with", "which", "you", "your",
                 "of", "to", "it", "for", "when", "an", "be", "can", "not"}


def word_pattern(words):
    alternatives = "|".join(re.escape(w) for w in sorted(words, key=len, reverse=True))
    return re.compile(r"(?<![\wáéíóúñü-])(%s)(?![\wáéíóúñü-])" % alternatives, re.I)


ES_REPLACED_RE = word_pattern(ES_REPLACED)
ES_SENSE_RE = word_pattern(ES_SENSE)
ES_REGIONAL_RE = word_pattern(ES_REGIONAL)
ES_FORMAL_RE = word_pattern(ES_FORMAL)


def slug(text):
    """The anchor ID that Docusaurus makes from a heading without {#id}."""
    text = re.sub(r"`([^`]*)`", r"\1", text)
    text = re.sub(r"!?\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"(\*\*|__|\*|(?<!\w)_(?=\w)|(?<=\w)_(?!\w))", "", text)
    return re.sub(r"[^\w\- ]", "", text.strip().lower()).replace(" ", "-")


def git(*args, stdin=None):
    result = subprocess.run(["git", *args], cwd=ROOT, input=stdin, capture_output=True, text=True)
    return result.returncode, result.stdout


def translated_path(english, locale):
    return ROOT / "i18n" / locale / "docusaurus-plugin-content-docs" / "current" / english.relative_to(ROOT / "docs")


def front_matter_value(path, key):
    lines = path.read_text(encoding="utf-8").split("\n")
    if not lines or lines[0].strip() != "---":
        return None
    for line in lines[1:]:
        if line.strip() == "---":
            return None
        if line.startswith(key + ":"):
            return line.split(":", 1)[1].strip().strip("'\"") or None
    return None


def set_front_matter_value(path, key, value):
    lines = path.read_text(encoding="utf-8").split("\n")
    if not lines or lines[0].strip() != "---":
        lines = ["---", f"{key}: {value}", "---"] + lines
    else:
        end = next(i for i in range(1, len(lines)) if lines[i].strip() == "---")
        for i in range(1, end):
            if lines[i].startswith(key + ":"):
                lines[i] = f"{key}: {value}"
                break
        else:
            lines.insert(end, f"{key}: {value}")
    path.write_text("\n".join(lines), encoding="utf-8")


def blob_hashes(paths, write=False):
    args = ["hash-object", "--stdin-paths"] + (["-w"] if write else [])
    _, out = git(*args, stdin="\n".join(str(p) for p in paths) + "\n")
    return dict(zip(paths, out.split()))


def english_pages(args):
    if args:
        pages = [(ROOT / a).resolve() for a in args]
        for page in pages:
            if not page.is_file() or (ROOT / "docs") not in page.parents:
                sys.exit(f"{page}: not a file in docs/")
        return pages
    return sorted((ROOT / "docs").glob("*.md")) + sorted((ROOT / "docs").glob("*.mdx"))


def status(locale):
    pages = english_pages([])
    hashes = blob_hashes(pages)
    counts, problems = {}, 0
    rows = []
    for page in pages:
        target = translated_path(page, locale)
        source = front_matter_value(target, KEY) if target.exists() else None
        if not target.exists():
            state, detail = "english", ""
        elif not source:
            state, detail = "unmarked", ""
        elif source == hashes[page]:
            state, detail = "current", ""
        else:
            state, detail = "stale", changed_lines(source, page)
        counts[state] = counts.get(state, 0) + 1
        problems += state in ("stale", "unmarked")
        if state != "english":
            rows.append(f"{page.name:<40} {state:<9} {detail}")
    print("\n".join(rows) or f"No page is translated to '{locale}' yet.")
    print()
    print(", ".join(f"{counts.get(s, 0)} {s}" for s in ("current", "stale", "unmarked", "english")))
    return 1 if problems else 0


def old_english(source):
    code, text = git("cat-file", "-p", source)
    return text if code == 0 else None


def changed_lines(source, page):
    old = old_english(source)
    if old is None:
        return "(the old English text is not in this git repository)"
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as fh:
        fh.write(old)
    _, out = git("diff", "--no-index", "--numstat", fh.name, str(page))
    pathlib.Path(fh.name).unlink()
    added, deleted = (out.split()[:2] + ["0", "0"])[:2]
    return f"+{added} -{deleted} English lines"


def diff(page, locale):
    target = translated_path(page, locale)
    source = front_matter_value(target, KEY) if target.exists() else None
    if not source:
        sys.exit(f"{target.relative_to(ROOT)}: no {KEY}, so there is no old English text to compare with.")
    old = old_english(source)
    if old is None:
        sys.exit(f"Blob {source} is not in this git repository. Compare the pages by hand.")
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as fh:
        fh.write(old)
    rel = page.relative_to(ROOT)
    subprocess.run(["diff", "-u", "--label", f"{rel} (translated)", "--label", f"{rel} (now)", fh.name, str(page)])
    pathlib.Path(fh.name).unlink()
    return 0


def mark(pages, locale):
    hashes = blob_hashes(pages, write=True)  # -w keeps the English text for a later --diff
    for page in pages:
        target = translated_path(page, locale)
        if not target.exists():
            sys.exit(f"{target.relative_to(ROOT)}: not found")
        set_front_matter_value(target, KEY, hashes[page])
        print(f"{target.relative_to(ROOT)}: {KEY} = {hashes[page]}")
    return 0


def code_blocks(path):
    blocks, current, fence, info = [], None, None, ""
    lines = path.read_text(encoding="utf-8").split("\n")
    for number, line in enumerate(lines, 1):
        m = FENCE.match(line)
        if current is None and m:
            fence, info, current = m.group(1), m.group(2).strip(), []
            start = number
        elif current is not None and line.strip().startswith(fence) and not line.strip().strip(fence[0]):
            blocks.append((start, info, current))
            current = None
        elif current is not None:
            current.append(line)
    return blocks


def heading_ids(path, derive=False):
    """Return (line, id, explicit) for each heading. With derive, a heading with no
    {#id} gets the ID that Docusaurus makes from its text."""
    ids, in_fence, seen = [], False, {}
    for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if FENCE.match(line):
            in_fence = not in_fence
        m = None if in_fence else HEADING.match(line)
        if m:
            found = HEADING_ID.search(m.group(2))
            if found:
                ids.append((number, found.group(1), True))
            elif derive:
                base = slug(m.group(2))
                count = seen.get(base, 0)
                seen[base] = count + 1
                ids.append((number, f"{base}-{count}" if count else base, False))
            else:
                ids.append((number, None, False))
    return ids


def prose_lines(path):
    """Return (line, text) for the translated text of a page: the title,
    description, and sidebar_label front matter, and the lines outside code
    blocks, with inline code, URLs, link targets, and tags removed."""
    out, in_fence, in_front = [], False, False
    for number, line in enumerate(path.read_text(encoding="utf-8").split("\n"), 1):
        if number == 1 and line.strip() == "---":
            in_front = True
            continue
        if in_front:
            if line.strip() == "---":
                in_front = False
            elif re.match(r"^(title|description|sidebar_label):", line):
                out.append((number, line.split(":", 1)[1]))
            continue
        if FENCE.match(line):
            in_fence = not in_fence
            continue
        if in_fence or re.match(r"^\s*(import|export)\s", line):
            continue
        text = HEADING_ID.sub("", line.rstrip())
        text = re.sub(r"`[^`]*`", " ", text)
        text = re.sub(r"\]\([^)]*\)", "]", text)
        text = re.sub(r"https?://\S+", " ", text)
        text = re.sub(r"<[^>]*>", " ", text)
        out.append((number, text))
    return out


def spanish_problems(path):
    """Return (errors, checks), each a list of (line, message)."""
    errors, checks = [], []
    for number, text in prose_lines(path):
        for m in ES_REPLACED_RE.finditer(text):
            errors.append((number, f"'{m.group(1)}': use the English term from i18n/es/STYLE.md"))
        for m in ES_REGIONAL_RE.finditer(text):
            errors.append((number, f"'{m.group(1)}': not neutral Latin American Spanish"))
        for m in ES_FORMAL_RE.finditer(text):
            errors.append((number, f"'{m.group(1)}': address the reader as 'tú'"))
        for m in VOSOTROS.finditer(text):
            errors.append((number, f"'{m.group(0)}': a 'vosotros' form; address the reader as 'tú'"))
        if re.search(r"[—–]| -- ", text):
            errors.append((number, "a dash used as punctuation; use a period, a comma, or parentheses"))
        for m in ES_SENSE_RE.finditer(text):
            checks.append((number, f"'{m.group(1)}': correct only in some senses (i18n/es/STYLE.md)"))
        words = re.findall(r"[a-z]+", text.lower())
        if sum(w in ENGLISH_WORDS for w in words) >= 3:
            checks.append((number, f"looks like English: {text.strip()[:70]!r}"))
    return errors, checks


def check(page, locale):
    target = translated_path(page, locale)
    if not target.exists():
        sys.exit(f"{target.relative_to(ROOT)}: not found")
    rel = target.relative_to(ROOT)
    problems = []

    en_blocks, tr_blocks = code_blocks(page), code_blocks(target)
    if len(en_blocks) != len(tr_blocks):
        problems.append(f"{len(en_blocks)} code blocks in English, {len(tr_blocks)} in the translation")
    for (_, en_info, en_lines), (line, tr_info, tr_lines) in zip(en_blocks, tr_blocks):
        if en_info != tr_info:
            problems.append(f"line {line}: code block info '{tr_info}', English has '{en_info}'")
            continue
        if en_info.startswith("mermaid"):
            continue  # Mermaid labels are translated.
        if len(en_lines) != len(tr_lines):
            problems.append(f"line {line}: code block has {len(tr_lines)} lines, English has {len(en_lines)}")
            continue
        words = en_info.split()
        syntax = COMMENT_SYNTAX.get(words[0].lower(), ANY_COMMENT) if words else ANY_COMMENT
        inside = False
        for offset, (en, tr) in enumerate(zip(en_lines, tr_lines), 1):
            ok, inside = code_line_ok(en, tr, syntax, inside)
            if not ok:
                problems.append(f"line {line + offset}: code changed: {tr.strip()!r}, English: {en.strip()!r}")

    # docs/why-camusdb.md has no explicit IDs (AGENTS.md), so the English IDs
    # of its headings come from their text.
    en_ids, tr_ids = heading_ids(page, derive=True), heading_ids(target)
    if len(en_ids) != len(tr_ids):
        problems.append(f"{len(en_ids)} headings in English, {len(tr_ids)} in the translation")
    for (_, en_id, _), (tr_line, tr_id, _) in zip(en_ids, tr_ids):
        if tr_id is None:
            problems.append(f"line {tr_line}: the heading has no ID. Add {{#{en_id}}}, as in English.")
        elif tr_id != en_id:
            problems.append(f"line {tr_line}: heading ID {{#{tr_id}}}, English has {{#{en_id}}}")

    errors, checks = spanish_problems(target)
    problems += [f"line {n}: {msg}" for n, msg in errors]
    for p in problems:
        print(f"{rel}: {p}")
    for n, msg in checks:
        print(f"{rel}: check: line {n}: {msg}")
    if not problems:
        print(f"{rel}: code blocks, heading IDs, and Spanish words pass")
    return 1 if problems else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--locale", default="es")
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--diff", metavar="PAGE")
    group.add_argument("--check", metavar="PAGE", nargs="+")
    group.add_argument("--mark", metavar="PAGE", nargs="+")
    args = parser.parse_args()
    if args.diff:
        return diff(english_pages([args.diff])[0], args.locale)
    if args.check:
        return max(check(p, args.locale) for p in english_pages(args.check))
    if args.mark:
        return mark(english_pages(args.mark), args.locale)
    return status(args.locale)


if __name__ == "__main__":
    sys.exit(main())
