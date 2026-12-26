import type { Checklist } from "../terminal";
import { Words } from "./Words";

type Props = { heading: string; checklist: Checklist };

// The same work on a real computer, one list for each system.
export function Checklists({ heading, checklist }: Props) {
  return (
    <section class="card checklists" aria-label={heading}>
      <h2>{heading}</h2>
      <p>Open the list for your computer.</p>
      {Object.entries(checklist).map(([system, items]) => (
        <details key={system}>
          <summary>{system}</summary>
          <ol>
            {items.map((item) => (
              <li key={item}>
                <Words text={item} />
              </li>
            ))}
          </ol>
        </details>
      ))}
    </section>
  );
}
