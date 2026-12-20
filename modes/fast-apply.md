# Mode: fast-apply — fresh posting to a sendable CV in about 10 minutes

Used right after a fresh-alert notification. Speed matters, but every word in
the CV must stay something Prime can talk about in an interview.

The CV is Prime's own LaTeX template (`cv/master.tex`). Only the TEXT inside
existing slots changes. Never add or remove sections, change layout, spacing,
fonts, colours, the photo setting or page count.

## Steps

1. **Plan.** Run
   `node fast-apply.mjs plan --url {url} --company "{company}" --role "{role}"`
   If the JD can't be fetched, ask the user to paste it, save it to a file with
   your file tool, and use `--jd {file}` instead.

2. **Read** `plan.md`, `plan.json` (slots + keyword buckets) and `jd.txt` in the
   printed folder. Add to `extra_keywords` in plan.json any JD terms that the
   skill list missed and an ATS would search for: role title wording, methods
   (data modelling, data quality, CDC, streaming), domain terms, named AWS/GCP
   services (S3, Glue, Redshift). Max 12.
   `plan.md` also names the 1-2 best-fit projects (from `project-picker.mjs`).
   If the top pick is marked "not on this CV", tell the user and offer
   `cv/tailor.mjs --project "<name>"` to swap it in; patches never add a project.

3. **Write `patches.json`** in that folder: `{"patches":[{"id":"…","text":"…"}]}`.
   Plain text, no LaTeX; the script escapes it. Cover every keyword:
   - `in_cv`: already there. Move the most JD-relevant bullets' wording closer
     to the JD's terms only where the meaning stays the same.
   - `backed` and `light`: weave into the summary, skills lines or an existing
     bullet where it is true. `light` skills get honest wording ("exposure to",
     "built a project on"), never "expert".
   - `review` and any extra keyword Prime has no backing for: add it ONLY to a
     skills line or the summary, wrapped as `[[review:Keyword]]`. Never write a
     new achievement, number or project around an unbacked keyword.
   Rules for every patch:
   - Keep each bullet within ~15 % of its original length so the page count
     holds.
   - Keep the X-accomplished-as-measured-by-Y-by-doing-Z shape and every number
     exactly as in the master CV. No new numbers.
   - Use the JD's exact spelling for keywords (ATS matching is literal:
     "PostgreSQL" vs "Postgres", "CI/CD").
   - No AI writing tells: no "spearheaded", "leveraged", "robust", "seamless",
     "cutting-edge", no em dashes, no rule-of-three padding.

4. **Build.** Run `node fast-apply.mjs build {folder}`. If it reports missing
   keywords, a page-count change or a compile error, fix patches.json and run
   build again. Aim for 100 % coverage.

5. **Hand over.** Show the user, briefly:
   - coverage % and the `cv.pdf` path
   - the review list, one line per keyword: where it was placed, and the
     question to ask themselves ("could I answer two interview questions on
     this?"). Point them to `cv-review.pdf`, where these are highlighted.
   - the apply link
   The user removes any review keyword they can't defend (delete the marker in
   patches.json, re-run build) and submits the application themselves. Never
   submit anything.
