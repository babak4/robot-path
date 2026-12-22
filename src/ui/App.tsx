import { stepLabel } from "./stepLabel";

// A placeholder screen for milestone M0. Milestone M1 replaces it with step 1.1.
export function App() {
  return (
    <div class="screen">
      <header class="header">
        <div class="subject">
          <h1>Calling functions</h1>
          <a
            href="https://doc.rust-lang.org/book/ch03-00-common-programming-concepts.html"
            target="_blank"
            rel="noreferrer"
          >
            Read the Rust docs (free)
          </a>
        </div>
        <div class="status">{stepLabel("1.1")}</div>
      </header>
      <main class="body">
        <section class="map" aria-label="Map">
          <p>Ferro is waking up.</p>
        </section>
        <section class="code" aria-label="Code">
          <p>The code editor arrives in the next build.</p>
        </section>
      </main>
    </div>
  );
}
