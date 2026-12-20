#!/usr/bin/env bash
# Keeps the "Key Config Files" table in CLAUDE.md in sync with the filesystem.
# - Removes rows for files that no longer exist
# - Appends rows for new config files with a placeholder description
# - Keeps the existing row order and aligns columns the way Prettier does
# - Excludes gitignored files (they are per-machine, not part of the committed state)
# Preserves all existing hand-written descriptions.
# Invoked automatically by the pre-commit hook.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLAUDE_MD="$ROOT/CLAUDE.md"

if [[ ! -f "$CLAUDE_MD" ]]; then
  echo "sync-config-table: CLAUDE.md not found, skipping"
  exit 0
fi

# Collect config files
config_files=()

# Root-level config files (by extension)
while IFS= read -r -d '' f; do
  name="$(basename "$f")"
  # Skip non-config files
  case "$name" in
    package-lock.json|README.md|CHANGELOG.md|AGENTS.md|CLAUDE.md|LICENSE) continue ;;
  esac
  config_files+=("$name")
done < <(find "$ROOT" -maxdepth 1 -type f \( -name '*.json' -o -name '*.js' -o -name '*.ts' -o -name '*.mjs' -o -name '*.cjs' -o -name '*.yaml' -o -name '*.yml' \) -print0 2>/dev/null | sort -z)

# Root-level dotfiles that are config files
for dotfile in .gitignore .npmignore .prettierignore .editorconfig .nvmrc .node-version; do
  [[ -f "$ROOT/$dotfile" ]] && config_files+=("$dotfile")
done

# .claude/ direct children (skip subdirectories like skills/)
if [[ -d "$ROOT/.claude" ]]; then
  while IFS= read -r -d '' f; do
    config_files+=(".claude/$(basename "$f")")
  done < <(find "$ROOT/.claude" -maxdepth 1 -type f -print0 2>/dev/null | sort -z)
fi

# Skills under .claude/skills/ are intentionally excluded: each SKILL.md
# carries its own description in YAML frontmatter, so listing them in the
# config table only produces TODO placeholders that never get filled in.

# .github/workflows/
if [[ -d "$ROOT/.github/workflows" ]]; then
  while IFS= read -r -d '' f; do
    config_files+=(".github/workflows/$(basename "$f")")
  done < <(find "$ROOT/.github/workflows" -maxdepth 1 -type f -print0 2>/dev/null | sort -z)
fi

# Filter out gitignored files (per-machine / personal files don't belong
# in the committed config table — they may not exist on other clones).
# git check-ignore exits 0 if the path is ignored, 1 if tracked/untracked-but-not-ignored.
filtered_files=()
cd "$ROOT"
for file in "${config_files[@]}"; do
  if ! git check-ignore -q "$file" 2>/dev/null; then
    filtered_files+=("$file")
  fi
done
config_files=("${filtered_files[@]}")

# Parse the existing table: remember each row's description and its position,
# so hand-written descriptions and the hand-curated row order are preserved.
declare -A descriptions
existing_order=()
section_found=false
table_started=false
while IFS= read -r line; do
  if [[ "$line" == *"## Key Config Files"* ]]; then
    section_found=true
    continue
  fi
  $section_found || continue
  if [[ "$line" == "|"* ]]; then
    table_started=true
    if [[ "$line" =~ ^\|[[:space:]]*\`([^\`]+)\`[[:space:]]*\|[[:space:]]*(.*[^[:space:]])[[:space:]]*\|[[:space:]]*$ ]]; then
      file="${BASH_REMATCH[1]}"
      descriptions["$file"]="${BASH_REMATCH[2]}"
      existing_order+=("$file")
    fi
  elif $table_started; then
    break # first line after the table ends the section
  fi
done < "$CLAUDE_MD"

# Keep existing rows (in their current order) for files that still exist,
# then append rows for new files in alphabetical order.
declare -A present
for file in "${config_files[@]}"; do present["$file"]=1; done

rows=()
for file in "${existing_order[@]}"; do
  [[ -n "${present[$file]:-}" ]] && rows+=("$file")
done
while IFS= read -r file; do
  [[ -z "$file" ]] && continue
  [[ -z "${descriptions[$file]+set}" ]] && rows+=("$file")
done < <(printf '%s\n' "${config_files[@]}" | sort)

# Build the new table, padded the same way Prettier formats Markdown tables
# so that a Prettier run afterwards produces no diff.
w1=4 # "File"
w2=7 # "Purpose"
for file in "${rows[@]}"; do
  desc="${descriptions[$file]:-TODO: add description}"
  (( ${#file} + 2 > w1 )) && w1=$(( ${#file} + 2 ))
  (( ${#desc} > w2 )) && w2=${#desc}
done

pad() { printf '%-*s' "$2" "$1"; }
dashes() { printf '%*s' "$1" '' | tr ' ' '-'; }

new_table="| $(pad File "$w1") | $(pad Purpose "$w2") |"
new_table+=$'\n'"| $(dashes "$w1") | $(dashes "$w2") |"
for file in "${rows[@]}"; do
  desc="${descriptions[$file]:-TODO: add description}"
  new_table+=$'\n'"| $(pad "\`$file\`" "$w1") | $(pad "$desc" "$w2") |"
done

# Replace the table in CLAUDE.md
# Find the section, skip old blank lines + table rows, emit new table
tmpfile="$(mktemp)"
in_section=false
table_replaced=false

while IFS= read -r line; do
  if [[ "$line" == *"## Key Config Files"* ]]; then
    in_section=true
    echo "$line" >> "$tmpfile"
    continue
  fi

  if $in_section && ! $table_replaced; then
    # Skip blank lines and old table rows between heading and next content
    if [[ "$line" == "" ]] || [[ "$line" == "|"* ]]; then
      continue
    fi
    # First non-blank, non-table line: emit new table, then this line
    echo "" >> "$tmpfile"
    echo "$new_table" >> "$tmpfile"
    echo "" >> "$tmpfile"
    echo "$line" >> "$tmpfile"
    table_replaced=true
    in_section=false
    continue
  fi

  echo "$line" >> "$tmpfile"
done < "$CLAUDE_MD"

# If we hit EOF while still in the section (table is the last thing)
if $in_section && ! $table_replaced; then
  echo "" >> "$tmpfile"
  echo "$new_table" >> "$tmpfile"
fi

# Check for changes
if diff -q "$CLAUDE_MD" "$tmpfile" > /dev/null 2>&1; then
  echo "sync-config-table: no changes"
  rm "$tmpfile"
else
  mv "$tmpfile" "$CLAUDE_MD"
  echo "sync-config-table: updated CLAUDE.md"
  git add CLAUDE.md
fi
