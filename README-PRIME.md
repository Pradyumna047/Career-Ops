# Prime's career-ops: apply early, with an ATS-ready CV

A private copy of [career-ops](https://github.com/career-ops-hq/career-ops) (MIT)
with two additions:

1. **Fresh-job alerts** from two scans that share one "already seen" list:
   - **Fast scan** (every 15 min on weekdays, once the external trigger in
     "Reliable alert timing" is set up): Arbeitsagentur nationwide keyword
     search, Arbeitnow, GermanTechJobs, Welcome to the Jungle Germany, ~75
     German employers you most want, plus the Netherlands / Nordics sources
     below (`portals.yml`).
   - **Wide scan** (4× a weekday): every board in the bundled employer registry
     on Personio, SmartRecruiters, Teamtailor, Recruitee, Pinpoint and Homerun
     (~15,000 boards in `portals-wide/`), plus the complete public company
     directories of Greenhouse, Lever, Ashby, Workday, Workable and JOIN.
   Each new posting goes to your phone through ntfy with a skill-match score.
   Jobs in Germany are marked 🇩🇪 and sent at top priority; jobs in the other
   target countries get their flag (🇳🇱 🇩🇰 🇫🇮 🇦🇪 🇸🇦 🇶🇦 …).

### Netherlands, Denmark, Finland and the Gulf
The location filter also accepts the Netherlands, Denmark, Finland, the UAE,
Saudi Arabia, Qatar, Kuwait, Bahrain and Oman (both scans). Extra sources:

| Source | How it's read | Notes |
|---|---|---|
| IamExpat (NL) | IT & technology category page | only the 20 newest per run (later pages load by script) |
| Undutchables (NL) | vacancy sitemap + job page details | mostly non-data roles |
| Adams Recruitment (NL) | vacancy sitemap (title from URL) | mostly finance/sales roles |
| MyHelsinki "Hire Helsinki" (FI) | the page's own jobs feed | ~675 jobs, Helsinki/Espoo/Vantaa |
| The Hub (DK, FI) | public API | Nordic startups |
| Jobindex (DK) | RSS search for "data engineer" / "analytics engineer" | ads placed on Jobindex only |
| Danish Fast-track companies | ~33 tech employers with readable boards in `tracked_companies` | the rest of SIRI's list that uses a public ATS is covered by the wide scan |
| **Bayt.com (Gulf)** | **not scanned** | answers 403 to cloud servers, so GitHub can't read it. Use Bayt's own email alerts |

Big Danish employers on the Fast-track list (Novo Nordisk, Maersk, LEGO,
Vestas, Ørsted, Danske Bank, Pandora…) mostly use Workday or their own sites,
which GitHub's servers can't read; many of their Danish ads reach Jobindex.
SIRI's list: <https://nyidanmark.dk/en-GB/Words-and-concepts/SIRI/Certified-companies/The-Fast-track-Scheme's-certified-companies>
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

### 2b. Reliable alert timing (external trigger, ~10 minutes, free)
GitHub starts scheduled runs whenever it has spare capacity, which for this
repo meant 2–3 fast scans a day instead of one every 20 minutes. A free
external scheduler fixes that by pressing the workflow's "Run workflow"
button through GitHub's API every 15 minutes.

**a) Make a GitHub token that can only start workflows in this repo**
1. GitHub → your avatar → **Settings → Developer settings → Personal access
   tokens → Fine-grained tokens → Generate new token**.
2. Name `cron-job.org fresh scan`. Expiration: the longest offered (put a
   calendar reminder a week before it ends).
3. **Repository access → Only select repositories →** this repo.
4. **Permissions → Repository permissions → Actions: Read and write.** Leave
   everything else at "No access". (This token can start and cancel workflow
   runs here, nothing more: it can't read secrets or push code.)
5. Generate, and copy the token (`github_pat_...`).

**b) Create the job on cron-job.org**
1. Sign up at <https://cron-job.org> (free) and click **Create cronjob**.
2. **Title:** `Fresh job scan`.
   **URL:**
   `https://api.github.com/repos/Pradyumna047/Career-Ops/actions/workflows/fresh-scan.yml/dispatches`
3. **Execution schedule → Custom**, time zone **Europe/Berlin**:
   - Minutes: `0,15,30,45` · Hours: `6-20` · Days of week: Mon–Fri
     (crontab `*/15 6-20 * * 1-5`). Because the time zone is Berlin, this
     follows summer time on its own.
   - Optional weekend job: a second cronjob with the same settings and
     crontab `0 8-20/2 * * 0,6`.
4. **Advanced** tab:
   - Request method: **POST**
   - Headers (add three):
     - `Accept` = `application/vnd.github+json`
     - `Authorization` = `Bearer github_pat_...` (your token)
     - `X-GitHub-Api-Version` = `2022-11-28`
   - Request body: `{"ref":"main"}`
5. **Notifications:** turn on "execution fails" so you get an email if the
   token expires or GitHub refuses the call.
6. Save, then **Test run**. A good call answers **204 No Content** or **200** (an empty
   reply is correct), and a new *Fresh job scan* run appears in the Actions tab
   with the event "workflow_dispatch". `401` = wrong or expired token,
   `403` = token lacks Actions write, `404` = wrong URL or token not given this
   repo, `422` = body is not exactly `{"ref":"main"}`.

To check the call from a terminal instead:
```bash
curl -i -X POST \
  -H "Accept: application/vnd.github+json" \
  -H "Authorization: Bearer $TOKEN" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  https://api.github.com/repos/Pradyumna047/Career-Ops/actions/workflows/fresh-scan.yml/dispatches \
  -d '{"ref":"main"}'
```

To pause alerts, disable the cronjob on cron-job.org (GitHub's backup schedule
keeps running a few times a day); to stop them completely, also disable the
workflow in the Actions tab.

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

**Which projects go on the CV.** `node project-picker.mjs --jd <jd.txt>` ranks
every project block in `cv/master.tex` (live and commented out) and
`cv/projects.tex` against the ad and names the best 1-2, with the terms each
one matches. `fast-apply plan` prints the same picks in `plan.md`. To put the
top pick on the CV, pass its name to `cv/tailor.mjs --project "<name>"`. To
make a GitHub project pickable, add it to `cv/projects.tex` in the same
`\project{...}` + `Tech Stack:` + `itemize` shape.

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
- GitHub's own schedule is unreliable (here it ran the 20-minute fast scan only
  2–3 times a day). The external trigger below fixes that; GitHub's schedule
  stays as a backup.
- No list covers every company that has ever hired in Germany. The wide scan
  covers the big public ATS directories plus the registry; a company with its
  own homegrown careers site only shows up via Arbeitsagentur or if you add it
  to `portals.yml`.
- LinkedIn and StepStone are not scanned directly. Most of their German postings
  also reach the Arbeitsagentur feed, though that can take hours. Keep
  LinkedIn's instant alerts on as well.
- The upstream project's other workflows were removed from this copy so they
  don't use up your Actions minutes.
