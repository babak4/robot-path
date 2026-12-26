import type { ComponentChildren } from "preact";
import { setUp, share } from "../steps/checklists";
import { levels } from "../steps/levels";
import { Checklists } from "./Checklists";

type Props = { status: ComponentChildren }; // the header's right-hand end

const replies = [
  { robot: "Dot", says: "It runs! My lights are on. Which way is home?" },
  { robot: "Moss", says: "Installed, and engines warm. Thank you, little one." },
  { robot: "Pip", says: "I have no Rust at all, and it still runs. Wait until I tell the others." },
  { robot: "Dot, Moss and Pip", says: "Signal received. Going home." },
];

// Shown after 7.4: the robots answer, the crew's story in full, and what to do for real.
export function EndingScreen({ status }: Props) {
  return (
    <div class="screen level-screen">
      <header class="header">
        <div class="subject">
          <h1 tabIndex={-1}>Signal home</h1>
          <a
            href="https://doc.rust-lang.org/book/ch14-00-more-about-cargo.html"
            target="_blank"
            rel="noreferrer"
          >
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{status}</div>
      </header>
      <main class="level-body">
        <section class="card replies" aria-label="Replies">
          <h2>The robots answer</h2>
          <dl>
            {replies.map(({ robot, says }) => (
              <div key={says}>
                <dt>{robot}</dt>
                <dd>{says}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section class="card" aria-label="What you can do now">
          <h2>You have finished Robot Path</h2>
          <p>
            You can read Rust, write small programs, and fix what the compiler finds. You know who
            owns a value and who has borrowed it. You can build a program and share it.
          </p>
        </section>
        <Checklists heading="Set up Rust on your own computer" checklist={setUp} />
        <Checklists heading="Share a program of your own" checklist={share} />
        <section class="card crew-logs" aria-label="Crew logs">
          <h2>The crew’s logs</h2>
          {levels
            .filter(({ log }) => log !== "")
            .map(({ level, log }) => (
              <blockquote key={level} class="log">
                {log}
              </blockquote>
            ))}
        </section>
      </main>
    </div>
  );
}
