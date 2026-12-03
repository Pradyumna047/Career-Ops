# Prime's career-ops: apply early, with an ATS-ready CV

A private copy of [career-ops](https://github.com/career-ops-hq/career-ops) (MIT)
with two additions:

1. **Fresh-job alerts** from two scans that share one "already seen" list:
   - **Fast scan** (every 20 min on weekdays): Arbeitsagentur nationwide keyword
     search, Arbeitnow, GermanTechJobs, Welcome to the Jungle Germany, and ~75
     employers you most want (`portals.yml`).
   - **Wide scan** (4× a weekday): every board in the bundled employer registry
     on Personio, SmartRecruiters, Teamtailor, Recruitee, Pinpoint and Homerun
     (~15,000 boards in `portals-wide/`), plus the complete public company
     directories of Greenhouse, Lever, Ashby, Workday, Workable and JOIN.
   Each new posting goes to your phone through ntfy with a skill-match score.
   Jobs in Germany are marked 🇩🇪 and sent at top priority.
   - **Morning digest** (weekdays 07:45): one list of every German data job
     found in the last day. Run *German jobs digest* by hand with a bigger
     "days" value to get the whole backlog.
2. **Fast-apply.** One command turns a posting into a tailored copy of your own
   LaTeX CV. Every JD keyword is included, and the ones you can't back up yet
   are highlighted for you to review before sending.

## One-time setup (about 15 minutes)

### 1. Phone alerts
1. Install **ntfy** (Android/iOS).
2. Choose a long random topic name, e.g. `prime-jobs-7f3k9q2x`. Anyone who knows
   it can read your alerts, so treat it like a password.
3. In the app: **Subscribe to topic** → that name → server `ntfy.sh`.

### 2. GitHub
1. In this repo: **Settings → Secrets and variables → Actions → New repository
   secret**, name `NTFY_TOPIC`, value your topic name.
2. **Actions** tab → *Fresh job scan* → **Run workflow**. Within a few minutes
   you should get "Job alerts are live". From then on you only hear about new
   postings.
3. **Private or public?** The wide scan takes 1–3 hours per run. Private repos
   get 2,000 free Actions minutes a month, which covers the fast scan only, so
   in a private repo the wide scan runs only when you start it by hand
   (Actions → *Wide job scan* → Run workflow). Public repos have no minute
   limit, and the wide scan then runs on its own schedule.
   Making it public exposes: your target-company list, title/location filters
   and `config/prime-skills.yml`. It does NOT expose your CV (`cv/` never leaves
   your laptop), your ntfy topic (a secret) or the jobs found (kept in the
   Actions cache, not in the repo). Settings → General → Danger Zone → Change
   visibility.

### 3. Fast-apply on your laptop
```bash
git clone <this repo> && cd <repo>
npm install
npx playwright install chromium     # only needed for some JD pages
```
You also need a LaTeX install with `pdflatex` (MacTeX / MiKTeX / TeX Live) and
`poppler` (`pdftotext`, `pdfinfo`).

Put your master CV at `cv/master.tex` (gitignored, stays on your laptop), with
any `.cls`/`.sty` it needs.

## Daily flow
1. Phone buzzes: role, company, city, age, "Skills: 7/9 match · Missing: Kafka".
2. Decide in 30 seconds. If yes, on the laptop in Claude Code:
   `/career-ops fast-apply <posting URL>`
3. Claude writes the tailored text, builds `cv.pdf` and `cv-review.pdf`, and
   lists the review keywords. Open `cv-review.pdf`. For each yellow keyword,
   keep it only if you could answer two interview questions on it. Otherwise
   delete it and rebuild.
4. Apply. Target: under 15 minutes from alert to submit.

Without Claude Code you can still run both steps by hand:
```bash
node fast-apply.mjs plan --url <url> --company "X" --role "Y"
# write output/fast-apply/<slug>/patches.json yourself
node fast-apply.mjs build output/fast-apply/<slug>
```

## Tuning
- **Wide list:** generated, don't edit by hand. After changing filters in
  `portals.yml`, run `node tools/build-wide-portals.mjs` and commit.
- **Which jobs:** `portals.yml`: `title_filter` (role words), `location_filter`
  (cities and countries), `tracked_companies` (add any company's careers page
  URL; most ATS boards are detected automatically), `job_boards`.
- **Your skills:** `config/prime-skills.yml`. Move a skill into `backed` once
  you have real work behind it, e.g. Kafka after the Debezium project. This
  changes both the alert scores and which keywords get the review highlight.
- **Alert volume:** `MAX_PUSHES` in the workflow (default 15 per run; the rest
  arrive as one summary).

## Limits
- GitHub sometimes starts scheduled runs 5–15 minutes late.
- No list covers every company that has ever hired in Germany. The wide scan
  covers the big public ATS directories plus the registry; a company with its
  own homegrown careers site only shows up via Arbeitsagentur or if you add it
  to `portals.yml`.
- LinkedIn and StepStone are not scanned directly. Most of their German postings
  also reach the Arbeitsagentur feed, though that can take hours. Keep
  LinkedIn's instant alerts on as well.
- The upstream project's other workflows were removed from this copy so they
  don't use up your Actions minutes.
