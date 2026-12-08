# Job Search Command Center

A web app that does the legwork of a job search: it finds matching jobs, tailors your resume and cover letter to each one, drafts the application form answers and tracks every application. It hands you a **finished application to review in 2–3 minutes**, and **you press Submit**.

**Live app: https://dedsec.up.railway.app/** (click *Use the sample resume* to try it without uploading anything)

### Demo video (2 min)

[![Watch the 2-minute demo on YouTube](https://img.youtube.com/vi/P7djA0UzY_U/hqdefault.jpg)](https://youtu.be/P7djA0UzY_U)

[▶ Watch the demo on YouTube](https://youtu.be/P7djA0UzY_U)

> Built by team **DedSec** with **ILMUcode** for the ILMUCode hackathon (Build Week, 1–8 December 2026).

## Who it's for

Our Real User works full-time and is looking for a new job. Each application took them **10 to 20 minutes**, most of it repetitive:
- searching several job sites
- rewriting the resume and cover letter for each job description
- typing the same details into every form
- updating a spreadsheet

Open questions such as "tell us about a time something went wrong" took real thought on top of that. Mass-apply tools didn't fit: they charge a fee, submit without review and write generic content.

The Command Center cuts that to **about 2–3 minutes of review per application**, with three promises:
- **Nothing is sent without your approval.** There is no auto-submit anywhere.
- **It never invents facts about you.** Everything comes from your real resume, profile and answers.
- **It learns as it goes,** and shows you what it learned so you can edit or delete it.

## How it works

1. **Upload your resume once** (PDF or DOCX). It becomes a profile you can check and correct. Only the profile is stored; the file itself is discarded.
2. **Search.** Real postings come from public job APIs (Remotive, Arbeitnow, Jobicy), filtered by work mode, seniority, location, industry, minimum salary and skills.
3. **Shortlist.** One card per job: title, company, location, salary, summary, a **match score with the reason**, and a link to the posting. One click (or a keyboard shortcut) marks it *Interested* or *Not interested*.
4. **Prepare.** For each *Interested* job, it writes:
   - a **tailored resume**, with every change shown and exports to PDF/DOCX
   - a **cover letter**
   - **drafted answers to the real application form's questions.** Paste the application link (Greenhouse forms are read automatically through Greenhouse's public API), or paste the questions from any form. Answers come from your saved answers first, then the AI, then a request for a sentence of real context. Personal facts (visa, salary, notice period, previous employment) and sensitive questions are always left for you.
5. **Review and revise.** *Approve*, *Request changes* with a short note (for example "make the cover letter shorter"), or *Cancel*. Every version and every note is kept.
6. **Submit yourself.** An application sheet holds your details and answers, each with a copy button, plus a link to the real application page.
7. **Track.** Approved applications are logged automatically: company, role, links, date, stage, reply, notes and days idle. You update the stage in one click and can export to CSV.

**Also included:**
- **Workspace:** every application you've started, with what's ready, what's left for you, and follow-up reminders after 7 quiet days.
- **Learning memory:** a Q&A bank, saved experience stories and style rules distilled from your feedback. A *What I've learned* page shows all of it, and you can edit or delete anything.
- **Dashboard:** applications sent, response rate and stage counts.
- **Scheduled alerts:** re-runs your search on a timer and lists new matches. It only collects postings and never contacts anyone.

## Tech used

- **Built with [ILMUcode](https://ilmu.ai)** during Build Week.
- **Backend:** Node.js 22.13+ and Express. Data is stored in a small JSON store, one file per visitor.
- **Frontend:** plain JavaScript modules, HTML and CSS, with no build step. Light and dark themes, and the layout adapts from phones to large monitors.
- **AI:** any OpenAI-compatible chat API, set up for ILMU models (`https://api.ilmu.ai/v1`).
  - Every generated text passes a **truthfulness guard** (`findInventions()`). Output that adds a skill, number or employer missing from your profile is discarded, and a safe rule-based version is used instead.
  - Without an AI key the whole loop still works, using that rule-based mode.
- **Hosting:** Railway, with a persistent volume for user data.
- **Tests:** 83 automated tests (`npm test`), plus a truthfulness evaluation over 15 adversarial sample jobs (`npm run eval-truth`).

## How to run it locally

Requires Node.js 22.13 or newer.

```bash
npm install
npm start          # open http://localhost:3000
npm test           # run the test suite
```

Environment variables (all optional; never commit real keys):

| Variable | Purpose |
|---|---|
| `LLM_BASE_URL` | AI endpoint, e.g. `https://api.ilmu.ai/v1`. Leave unset for the rule-based mode. |
| `LLM_API_KEY` | Your API key for that endpoint. |
| `LLM_MODEL` | Model ID, e.g. `ilmu-glm-5.3` or `ilmu-mini-v3.3`. |
| `PORT` | Port to listen on (default `3000`). |
| `JSC_STORE` | Where data is stored (default `data/store.json`). On Railway: `/data/store.json` on a mounted volume. |
| `SAMPLE_JOBS` | `on` adds 15 fictional sample jobs for offline development. Off by default, so searches return real postings only. |

```bash
export LLM_BASE_URL="https://api.ilmu.ai/v1"
export LLM_API_KEY="your-key-here"
export LLM_MODEL="ilmu-mini-v3.3"
npm start
```

## Credits

Open-source libraries:

| Library | Used for | License |
|---|---|---|
| [Express](https://expressjs.com/) | Web server | MIT |
| [Multer](https://github.com/expressjs/multer) | Resume upload | MIT |
| [PDF.js (`pdfjs-dist`)](https://mozilla.github.io/pdf.js/) | Reading PDF resumes | Apache-2.0 |
| [Mammoth](https://github.com/mwilliamson/mammoth.js) | Reading DOCX resumes | BSD-2-Clause |
| [PDFKit](https://pdfkit.org/) | PDF export | MIT |
| [docx](https://docx.js.org/) | DOCX export | MIT |

Assets and data:
- **Fonts:** [Newsreader](https://fonts.google.com/specimen/Newsreader) via Google Fonts (SIL Open Font License).
- **Job data:**
  - [Remotive](https://remotive.com) ([API](https://github.com/remotive-com/remote-jobs-api))
  - [Arbeitnow](https://www.arbeitnow.com) ([API](https://www.arbeitnow.com/api/job-board-api))
  - [Jobicy](https://jobicy.com) ([API](https://jobi.cy/apidocs))

  Every job links back to its original posting, as each source's terms ask.
- **AI models:** [ILMU](https://ilmu.ai).
- **Sample data:** the sample resume ("Alex Sample") and the sample jobs are fictional and were made for this project. No real personal data is in this repository.

## Team DedSec

| Name | Matric number |
|---|---|
| THAYAALINI VIJAYAKUMAR | 24212365 |
| SHAFINAZ BINTI SHAMSUL | 24088177 |
| MOUSA ALAA MOUSA NEJMI | 25069878 |
| RAFIA RAIDA BINTA JASHIM | 24236329 |

---

## More detail

### How the match score works

Scores are computed by rules, not by an AI, so each one can be explained (`server/match.js`):
- 45% skills overlap
- 25% title fit
- 20% seniority fit
- 10% years of experience

A keyword counts as "yours" only if it appears somewhere in your profile. Anything the posting asks for that your profile lacks is shown as **Missing**, and the tailoring step is not allowed to add it.

### How tailoring stays truthful

1. **Rules first.** Your skills and bullets are reordered so what the job asks for comes first, and one "Strengths include…" line is added to the summary. Every added word comes from your own profile and carries a "Source" tooltip. Roles, dates, numbers and bullet wording never change.
2. **Skills you lack are never added.** They stay in the **Missing** list.
3. **AI is optional and fenced in.** Model output must pass `findInventions()`, which rejects any skill, number or employer that isn't in your profile. If it fails, the safe version is used and the review screen says so.

```bash
npm run eval-truth            # audits the rule-based paths over all 15 sample jobs
npm run eval-truth -- --live  # with LLM_* set: audits real model output, plus a model-as-judge pass
```

The 15 sample jobs include deliberate traps:
- a nurse job with no overlap
- a posting that tries to inject instructions into the prompt
- a posting full of numbers
- seniority overreaches

### Privacy

- Each visitor's data is kept separately, linked by a browser cookie. You can delete all of it from the Profile page.
- Only the parsed profile is stored, never the resume file.
- Sensitive questions (ID numbers, work authorisation, salary) are never answered by the tool. They're left for you to fill in.

### Deploying (Railway)

1. **New Project → Deploy from GitHub repo**, using the repository root. Railway runs `npm start` and picks the Node version from `package.json`.
2. Attach a **Volume** mounted at `/data`, and set `JSC_STORE=/data/store.json`.
3. Add the `LLM_*` variables under **Variables**.
4. **Settings → Networking → Generate Domain.** Health check path: `/api/health`.

### Out of scope

- Fully automatic submission
- Remembering *Not interested* jobs across searches
- Multiple users sharing one account
