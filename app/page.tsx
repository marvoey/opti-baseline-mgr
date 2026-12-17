import Image from "next/image";
import { Suspense, type ReactNode } from "react";
import BaseRepoStatus, { BaseRepoChecking } from "./_components/BaseRepoStatus";
import s from "./home.module.css";

const SETUP_GUIDE_URL = "https://setup-guide.optimoey.com/setup-guide";

// Simple line icons (2px stroke, rounded caps) in the Dark Fir stroke style.
const icons: Record<string, ReactNode> = {
  plus: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M12 5v14M5 12h14" />
    </svg>
  ),
  list: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01" />
    </svg>
  ),
  play: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M8 5.5v13l11-6.5z" />
    </svg>
  ),
  check: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="m8 12.5 3 3 5-6" />
    </svg>
  ),
  trash: (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />
    </svg>
  ),
};

const jobs = [
  {
    icon: "plus",
    title: "Create a demo",
    body: "Fill in a short form with the site name, the opportunity and a prefix. Preview the plan first, then create everything in one click.",
  },
  {
    icon: "list",
    title: "See all your demos",
    body: "One list with every demo: its branch, its folder, its port and whether it's healthy.",
  },
  {
    icon: "play",
    title: "Run a demo",
    body: "Start a demo on your laptop and open it in the browser, without opening a terminal.",
  },
  {
    icon: "check",
    title: "Keep demos healthy",
    body: "Check that a demo is still connected to the CMS and add any content types it's missing.",
  },
  {
    icon: "trash",
    title: "Remove a demo cleanly",
    body: "Take away the demo's folder and branch together with its CMS application, start page and asset folder, so nothing's left behind.",
  },
];

const steps = [
  {
    title: "Fill in the form",
    body: "Give the site a name, like Acme Corp, and say which opportunity it's for.",
    command: 'yarn site:new:local acme --prefix Acme --name "Acme Corp" --opp acme',
  },
  {
    title: "Preview the plan",
    body: "See exactly what will be created. Nothing changes yet.",
    command: "… --dry",
  },
  {
    title: "Create the demo",
    body: "The manager creates the start page, asset folder and application in the CMS. It also creates the demo's folder and settings file, and installs its packages.",
    command: "yarn site:new:local …",
  },
  {
    title: "Open the new site",
    body: "Start the demo and open it in your browser. If a run stops halfway, pick it up where it left off.",
    command: "yarn dev        (or --resume after a failed run)",
  },
];

const notes = [
  {
    title: "CMS (SaaS) only",
    body: "It works with Optimizely CMS (SaaS). It doesn't work with CMS (PaaS).",
  },
  {
    title: "Runs on your laptop",
    body: "The manager isn't meant to be deployed. It works with the folders on your own machine.",
  },
  {
    title: "Your keys stay private",
    body: "CMS keys stay in each demo's settings file. They're never shown on screen.",
  },
];

export default function Home() {
  return (
    <div className={s.page}>
      <header className={s.topbar}>
        <div className={s.topbarIn}>
          <Image
            className={s.logo}
            src="/optimizely-logo.svg"
            alt="Optimizely"
            width={128}
            height={44}
            priority
          />
          <span className={s.spacer} />
          <span className={s.caption}>Demo Manager</span>
        </div>
      </header>

      <main className={s.wrap}>
        {/* First thing the app does: check the base code */}
        <Suspense fallback={<BaseRepoChecking />}>
          <BaseRepoStatus />
        </Suspense>

        {/* Hero */}
        <section className={s.hero}>
          <div>
            <div className={s.eyebrow}>Demo Manager · Custom demos</div>
            <h1>Build demo sites without the terminal</h1>
            <p className={s.lede}>
              Create, run and clean up customer demo sites from one place. No
              more copying and pasting commands from the setup guide.
            </p>
            <div className={s.actions}>
              <button
                type="button"
                className={`${s.button} ${s.buttonPrimary}`}
                disabled
              >
                Create a demo
              </button>
              <button type="button" className={s.button} disabled>
                View demos
              </button>
              <span className={`${s.chip} ${s.chipSoon}`}>Coming soon</span>
            </div>
          </div>

          <div className={s.tree}>
            <div className={s.treeTitle}>How it&apos;s laid out</div>
            <pre aria-label="Example folder layout">
              {`Opps/
├─ `}
              <span className={s.hl}>000-base-code/</span>
              {`
│    the clean starting point
├─ `}
              <span className={s.hl}>000-mgr-app/</span>
              {`
│    this manager
├─ acme/
│  └─ opti-baseline-acme/
│       `}
              <span className={s.dim}>demo · branch acme</span>
              {`
└─ corel/
   └─ opti-baseline-corel/
        `}
              <span className={s.dim}>demo · branch corel</span>
            </pre>
          </div>
        </section>

        {/* The idea */}
        <section className={s.card}>
          <div className={s.sectionHead}>
            <h2>How demos are organised</h2>
            <p>
              Every demo is its own website, kept apart from the others. So
              changing one never breaks another.
            </p>
          </div>
          <div className={s.two}>
            <div className={s.idea}>
              <h3>The base code</h3>
              <p>
                One clean starting project, kept in the{" "}
                <code>000-base-code</code> folder. Nobody builds a customer
                demo in it. It holds the CMS keys that every demo shares.
              </p>
            </div>
            <div className={`${s.idea} ${s.ideaAlt}`}>
              <h3>One demo per branch</h3>
              <p>
                Each demo is a branch of the base code, placed in its own
                folder next to it. That&apos;s a git worktree: a second working
                folder that shares the same history instead of making a full
                copy.
              </p>
            </div>
          </div>
        </section>

        {/* What it does */}
        <section className={s.card}>
          <div className={s.sectionHead}>
            <h2>What the manager does</h2>
            <p>
              Everything the setup guide asks you to do in the terminal, as
              buttons and forms.
            </p>
          </div>
          <div className={s.jobs}>
            {jobs.map((job) => (
              <div key={job.title} className={s.job}>
                <div className={s.icon}>{icons[job.icon]}</div>
                <h3>{job.title}</h3>
                <p>{job.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How creating works */}
        <section className={s.card}>
          <div className={s.sectionHead}>
            <h2>How creating a demo works</h2>
            <p>
              Four steps. Under each one, you can see the command it replaces,
              so you know what&apos;s being done for you.
            </p>
          </div>
          <ol className={s.steps}>
            {steps.map((step, index) => (
              <li key={step.title} className={s.step}>
                <div className={s.num}>{index + 1}</div>
                <div className={s.stepBody}>
                  <h3>{step.title}</h3>
                  <p>{step.body}</p>
                  <div className={s.codeBox}>
                    <div className={s.codeLabel}>Replaces this command</div>
                    <pre>
                      <code>{step.command}</code>
                    </pre>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* Good to know */}
        <section>
          <div className={s.sectionHead}>
            <h2>Good to know</h2>
          </div>
          <div className={s.notes}>
            {notes.map((note) => (
              <div key={note.title} className={s.note}>
                <b>{note.title}</b>
                <p>{note.body}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Closing band */}
        <section className={s.cta}>
          <div>
            <h2>New to this?</h2>
            <p>
              Set up your laptop first. The setup guide walks you through it
              step by step, and no coding experience is needed.
            </p>
          </div>
          <a
            className={s.ctaLink}
            href={SETUP_GUIDE_URL}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open the setup guide
          </a>
        </section>
      </main>

      <footer className={s.foot}>Optimizely · Demo Manager</footer>
    </div>
  );
}
