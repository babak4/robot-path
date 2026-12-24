import type { Holding } from "../lang";
import { borrowWords, itemName, type MapSpec } from "../world";

// Who owns each item just now, and who has borrowed it.
export function Holdings({ holdings, map }: { holdings: Holding[]; map: MapSpec }) {
  return (
    <table class="holdings" data-testid="holdings">
      <caption class="visually-hidden">Who holds what</caption>
      <thead>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Owner</th>
          <th scope="col">Borrowed by</th>
        </tr>
      </thead>
      <tbody>
        {holdings.length === 0 && (
          <tr>
            <td colSpan={3}>Nobody holds anything.</td>
          </tr>
        )}
        {holdings.map((holding) => (
          <tr key={`${holding.item.type} ${holding.item.id}`}>
            <th scope="row">{itemName(holding, map)}</th>
            <td>{holding.owner}</td>
            <td>{borrowWords(holding) ?? "nobody"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
