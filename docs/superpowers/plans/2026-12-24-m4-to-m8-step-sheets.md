# M4 to M8: step sheets

The content of every step that is not built yet. The [plan](2026-12-24-m4-to-m8.md) says how to build it.

**Checked on 24 December 2026** with rustc 1.100.1, edition 2024, each program inside `fn main` with empty stand-ins for the commands: every solution compiles with no warning, and the first error of every mistake has the code and line given here. The documentation pages and sections exist. **Not checked:** that a map can be solved, because the maps are yours to draw.

## How to read a sheet

- **Docs** goes after `https://doc.rust-lang.org/book/`.
- **The three moves** are `fn walk(tiles: u32)`, `fn turn_left()` and `fn turn_right()`.
- **Goal** is what the world must see. Write `goalText` from it in plain words, and name what the step must use, as in "Reach the beacon, with a for loop".
- **Must use** becomes the step's `needs`. It is part of the goal, so the player is always told.
- **Remix** is what changes. It keeps the commands and the idea. Port the mistakes to it, and settle their lines with rustc.
- Write the briefing, Python note, hint and success text yourself. Follow the table in the plan's Task 5.4.

## Names and story

The ship is the **Wren**. The crew are **Ada** (captain), **Bo** (engineer) and **Chidi** (navigator). Refer to each of them by name or as "they".

**Why the ship was brought down:** the planet has an old caretaker, a machine in the caves that looks after the crystals. Years ago a survey ship took a crystal and never brought it back. Since then the caretaker brings down any ship that carries something of the planet's. The Wren was carrying that crystal home to be studied, and nobody aboard knew where it came from. The crew give it back, so the caretaker lets them leave. This is the lesson of levels 4 and 5: what you take, you own. What you borrow, you give back.

| Level | Ability | System repaired | Crew log, shown on the level screen |
| --- | --- | --- | --- |
| 1 | Scanner | Hatch | "Day 1. Ada here. We are all alive. The Wren will not fly, and Ferro will not wake. We have left a beacon near the ship and gone east on foot. If Ferro wakes, follow the tracks." |
| 2 | Treads | Fuel tank | "Day 3. Bo here. We buried half the supplies, because sand is heavy enough on its own. The hatch dial is stiff. Ferro will manage. Ferro always does." |
| 3 | Radio | Radio | "Day 5. Chidi here. I have played the landing back nine times. It was no fault of ours. Something took hold of the Wren and set it down. The ship was brought down on purpose." |
| 4 | Claw | Cargo bay | "Day 8. Bo here. The drones will trade, but what you give them, they keep. I asked for my spanner back. The drone looked at me as if I had asked for its arm." |
| 5 | Tether | Lights | "Day 12. Ada here. We are in the caves, and safe. There is a caretaker down here. It lends us light, and each morning it counts what it lent. It is missing one crystal." |
| 6 | Ship controls | Engines | "Day 15. Ada here. The missing crystal was in our own hold. An old survey took it, and we were carrying it. The caretaker was only asking for it back. We have put it back. The sky is open, Ferro. Take us home." |

## Step 1.1, changed for blocks

Everything stays as it is in `src/steps/step-1-1.ts`, apart from `mode: "blocks"` and one mistake. Blocks cannot make `turnleft();`, so it is replaced by a second missing semicolon, `walk(2);`, `turn_left()`, `walk(6);` on three lines: no code (syntax), line 2. **Remix:** walks of 3 and 4, turning right.

## Level 1: Crash site (blocks)

### 1.2 Variables with let

- **Docs:** `ch03-01-variables-and-mutability.html`
- **Commands:** the three moves
- **Goal:** Reach the beacon.
- **Must use:** let
- **Remix:** Distance 3, turning left.

```rust
let distance = 4;
walk(distance);
turn_right();
walk(distance);
```

Mistakes:

- `E0425`, line 2: line 2 is `walk(distanse);`
- no code (syntax), line 1: line 1 is `let distance = 4`
- `E0308`, line 2: line 1 is `let distance = true;`

### 1.3 Changing a variable with mut

- **Docs:** `ch03-01-variables-and-mutability.html`
- **Commands:** the three moves, `fn show_battery(level: u32)`
- **Goal:** Reach the beacon, with `show_battery` called with 7 and then 3.
- **Must use:** mut
- **Remix:** Battery starts at 12, walks of 5 and 2, shown as 7 and 5.

```rust
let mut battery = 10;
walk(3);
battery -= 3;
show_battery(battery);
turn_left();
walk(4);
battery -= 4;
show_battery(battery);
```

Mistakes:

- `E0384`, line 3: line 1 is `let battery = 10;`
- `E0425`, line 4: line 4 is `show_battery(batery);`
- `E0061`, line 4: line 4 is `show_battery();`

### 1.4 Integer types and bool

- **Docs:** `ch03-02-data-types.html#integer-types`
- **Commands:** `fn set_range(tiles: u8)`, `fn set_offset(tiles: i32)`, `fn set_power(on: bool)`
- **Goal:** `set_range(5)`, `set_offset(-2)` and `set_power(true)`, in any order.
- **Must use:** a type written after a name
- **Remix:** Range 9, offset -4, power true.

```rust
let range: u8 = 5;
let offset: i32 = -2;
let power: bool = true;
set_range(range);
set_offset(offset);
set_power(power);
```

Mistakes:

- `overflowing_literals`, line 1: line 1 is `let range: u8 = 300;`
- `arithmetic_overflow`, line 1: line 1 is `let range: u8 = 250 + 10;`
- `E0308`, line 3: line 3 is `let power: bool = 1;`
- `E0308`, line 5: line 2 is `let offset: u32 = 2;`

### 1.5 if and else

- **Docs:** `ch03-05-control-flow.html#if-expressions`
- **Commands:** the three moves, `fn rock_ahead() -> bool`
- **Goal:** Reach the beacon.
- **Must use:** if
- **Remix:** No rock ahead, so the else branch is the way to the beacon.

```rust
walk(2);
if rock_ahead() {
  turn_left();
} else {
  turn_right();
}
walk(3);
```

Mistakes:

- `E0308`, line 2: line 2 is `if 1 {`
- `E0425`, line 2: line 2 is `if rock_ahed() {`
- no code (syntax), line 1: line 1 is `walk(2)`

### 1.6 Putting level 1 together

- **Docs:** `ch03-00-common-programming-concepts.html#keywords`
- **Commands:** the three moves, `fn rock_ahead() -> bool`, `fn open_hatch(code: u32)`
- **Goal:** Stand on the tile beside the ship, then `open_hatch(2)`. The code is the battery that is left.
- **Must use:** mut, if
- **Remix:** Battery starts at 12, walks of 2 and 5, code 5.

```rust
let mut battery = 9;
walk(4);
battery -= 4;
if rock_ahead() {
  turn_right();
}
walk(3);
battery -= 3;
open_hatch(battery);
```

Mistakes:

- `E0384`, line 3: line 1 is `let battery = 9;`
- `E0425`, line 9: line 9 is `open_hatch(batery);`
- `E0061`, line 9: line 9 is `open_hatch();`

## Level 2: The dunes (gaps)

The solution is the filled-in program. The gaps are the parts that carry the idea: ranges, conditions, the parameter with its type, the result and the names. Leave 2 to 4 gaps in each step. Every mistake must be possible by filling the gaps in another way.

### 2.1 for loops and ranges

- **Docs:** `ch03-05-control-flow.html#looping-through-a-collection-with-for`
- **Commands:** the three moves
- **Goal:** Reach the beacon across the sand.
- **Must use:** for
- **Remix:** Range 2..5, with the turns swapped.

```rust
for distance in 1..4 {
  walk(distance);
  turn_left();
  walk(1);
  turn_right();
}
```

Mistakes:

- `E0277`, line 1: line 1 is `for distance in 4 {`
- `E0425`, line 2: line 2 is `walk(distanse);`
- `E0308`, line 1: line 1 is `for distance in 1..true {`

### 2.2 while loops

- **Docs:** `ch03-05-control-flow.html#streamlining-conditional-loops-with-while`
- **Commands:** the three moves, `fn tracks_ahead() -> bool`
- **Goal:** Reach the beacon.
- **Must use:** while
- **Remix:** Longer tracks, then left and 3 tiles.

```rust
while tracks_ahead() {
  walk(1);
}
turn_right();
walk(2);
```

Mistakes:

- `E0308`, line 1: line 1 is `while 1 {`
- `E0425`, line 1: line 1 is `while tracks_ahed() {`
- `E0061`, line 2: line 2 is `walk();`

### 2.3 loop and break

- **Docs:** `ch03-05-control-flow.html#repeating-code-with-loop`
- **Commands:** the three moves, `fn dig() -> bool`, `fn report_holes(count: u32)`
- **Goal:** Dig until `dig` gives true, then `report_holes` with the number of digs (4).
- **Must use:** loop, break
- **Remix:** The find is under the sixth hole.

```rust
let mut holes = 0;
loop {
  holes += 1;
  if dig() {
    break;
  }
  walk(1);
}
report_holes(holes);
```

Mistakes:

- `E0384`, line 3: line 1 is `let holes = 0;`
- `E0425`, line 9: line 9 is `report_holes(hole);`
- `E0308`, line 4: line 4 is `if holes {`

### 2.4 Functions and parameters

- **Docs:** `ch03-03-how-functions-work.html#parameters`
- **Commands:** the three moves
- **Goal:** Reach the beacon.
- **Must use:** fn
- **Remix:** Sizes 3, 1 and 2, with the turns swapped.

```rust
fn zigzag(size: u32) {
  walk(size);
  turn_left();
  walk(size);
  turn_right();
}
zigzag(1);
zigzag(2);
zigzag(3);
```

Mistakes:

- `E0061`, line 7: line 7 is `zigzag();`
- `E0308`, line 7: line 1 is `fn zigzag(size: bool) {`
- `E0425`, line 8: line 8 is `zigzg(2);`

### 2.5 Return values

- **Docs:** `ch03-03-how-functions-work.html#functions-with-return-values`
- **Commands:** the three moves, `fn load_fuel(litres: u32)`
- **Goal:** `load_fuel(13)` first, then reach the beacon.
- **Must use:** fn with a result
- **Remix:** 3 litres a tile and 2 to start, over 5 tiles: 17.

```rust
fn fuel_needed(distance: u32) -> u32 {
  distance * 2 + 1
}
load_fuel(fuel_needed(6));
walk(6);
```

Mistakes:

- `E0308`, line 1: line 2 is `distance * 2 + 1;`
- `E0308`, line 4: line 1 is `fn fuel_needed(distance: u32) {`
- `E0061`, line 4: line 4 is `load_fuel(fuel_needed());`

### 2.6 Putting level 2 together

- **Docs:** `ch03-00-common-programming-concepts.html`
- **Commands:** the three moves, `fn tracks_ahead() -> bool`, `fn open_cache(turns: u32)`
- **Goal:** Stand beside the cache, then `open_cache(18)`.
- **Must use:** fn, for, while
- **Remix:** 4 dials at twice their number: 20.

```rust
fn turns_needed(dial: u32) -> u32 {
  dial * 3
}
while tracks_ahead() {
  walk(1);
}
let mut total = 0;
for dial in 1..=3 {
  total += turns_needed(dial);
}
open_cache(total);
```

Mistakes:

- `E0384`, line 9: line 7 is `let total = 0;`
- `E0308`, line 1: line 2 is `dial * 3;`
- `E0061`, line 11: line 11 is `open_cache();`

## Level 3: Signal tower (typed)

### 3.1 String and &str

- **Docs:** `ch08-02-strings.html#creating-a-new-string`
- **Commands:** `fn send(message: &str)`
- **Goal:** `send("FERRO-7")`.
- **Must use:** String
- **Remix:** Send "WREN-CREW" from "WREN" and "-CREW".

```rust
let mut sign = String::from("FERRO");
sign.push_str("-7");
send(&sign);
```

Mistakes:

- `E0308`, line 1: line 1 is `let mut sign: String = "FERRO";`
- `E0596`, line 2: line 1 is `let sign = String::from("FERRO");`
- `E0308`, line 3: line 3 is `send(sign);`
- `E0369`, line 1: the whole program is

  ```rust
  let sign = "FERRO" + "-7";
  send(sign);
  ```


### 3.2 Shadowing and conversion

- **Docs:** `ch03-01-variables-and-mutability.html#shadowing`
- **Commands:** `fn receive() -> String`, `fn tune(frequency: u32)`, `fn set_volume(level: u8)`
- **Goal:** `tune(97)` and `set_volume(97)`. `receive` gives "  97 ".
- **Must use:** two variables with one name
- **Remix:** `receive` gives " 64  ".

```rust
let signal = receive();
let signal = signal.trim();
let signal: u32 = signal.parse().unwrap();
tune(signal);
set_volume(signal as u8);
```

Mistakes:

- `E0308`, line 3: line 3 is `let signal: u32 = signal.parse();`
- `E0308`, line 5: line 5 is `set_volume(signal);`
- `E0308`, line 3: the whole program is

  ```rust
  let signal = receive();
  let signal = signal.trim();
  tune(signal);
  ```


### 3.3 Tuples

- **Docs:** `ch03-02-data-types.html#the-tuple-type`
- **Commands:** `fn locate() -> (i32, i32)`, `fn send_position(position: (i32, i32))`
- **Goal:** `send_position((6, 2))`. `locate` gives (4, 3).
- **Must use:** tuple
- **Remix:** `locate` gives (-1, 5). Send 3 left and 4 down: (-4, 9).

```rust
let (x, y) = locate();
let target = (x + 2, y - 1);
send_position(target);
```

Mistakes:

- `E0308`, line 1: line 1 is `let (x, y, z) = locate();`
- `E0308`, line 3: line 3 is `send_position(target.0);`
- `E0308`, line 3: line 2 is `let target = (x + 2, true);`

### 3.4 Arrays and indexing

- **Docs:** `ch03-02-data-types.html#the-array-type`
- **Commands:** `fn tune(frequency: u32)`
- **Goal:** `tune` with 88, 91, 97 and 104, in that order.
- **Must use:** array index
- **Remix:** Five frequencies, given in the briefing.

```rust
let frequencies = [88, 91, 97, 104];
for i in 0..frequencies.len() {
  tune(frequencies[i]);
}
```

Mistakes:

- `unconditional_panic`, line 2: the whole program is

  ```rust
  let frequencies = [88, 91, 97, 104];
  tune(frequencies[4]);
  ```

- `E0277`, line 3: the whole program is

  ```rust
  let frequencies = [88, 91, 97, 104];
  let i: u32 = 1;
  tune(frequencies[i]);
  ```

- `E0308`, line 1: line 1 is `let frequencies = [88, 91, true, 104];`

### 3.5 match on numbers

- **Docs:** `ch06-02-match.html`
- **Commands:** the three moves, `fn next_beep() -> u32`
- **Goal:** Reach the beacon. `next_beep` gives 1, 2, 1, 1.
- **Must use:** match
- **Remix:** Beeps 1, 3, 1, 9, 1. The 9 is noise.

```rust
for _ in 0..4 {
  match next_beep() {
    1 => walk(2),
    2 => turn_left(),
    3 => turn_right(),
    _ => {}
  }
}
```

Mistakes:

- `E0004`, line 2: leave out line 6.
- `E0308`, line 3: line 3 is `true => walk(2),`
- `E0061`, line 3: line 3 is `1 => walk(),`

### 3.6 Putting level 3 together

- **Docs:** `ch06-02-match.html#catch-all-patterns-and-the-_-placeholder`
- **Commands:** `fn read_order() -> [u32; 3]`, `fn play(recording: &str)`
- **Goal:** `play("The ship was brought down on purpose")`. `read_order` gives [3, 1, 2].
- **Must use:** match, array index, String
- **Remix:** Three other pieces: "The crew went east on foot".

```rust
let order = read_order();
let mut recording = String::from("");
for i in 0..order.len() {
  let words = match order[i] {
    1 => "was brought down ",
    2 => "on purpose",
    3 => "The ship ",
    _ => "",
  };
  recording.push_str(words);
}
play(&recording);
```

Mistakes:

- `E0004`, line 4: leave out line 8.
- `E0596`, line 10: line 2 is `let recording = String::from("");`
- `E0308`, line 12: line 12 is `play(recording);`

## Level 4: Cargo drones (typed)

Step 4.3 is built. **Its remix:** the drone is 2 tiles away round a corner, and there are two crates to scan and hand over.

### 4.1 One owner per value

- **Docs:** `ch04-01-what-is-ownership.html#ownership-rules`
- **Commands:** `fn take_crate(bay: u32) -> Crate`, `fn label(item: &Crate, holder: &str)`, `fn store(item: Crate)`. Types: `Crate`
- **Goal:** Both crates labelled with the name of the variable that owns them, then stored.
- **Must use:** nothing in particular
- **Remix:** Three crates.

```rust
let food = take_crate(1);
let tools = take_crate(2);
label(&food, "food");
label(&tools, "tools");
store(food);
store(tools);
```

Mistakes:

- `E0308`, line 3: line 3 is `label(food, "food");`
- `E0382`, line 6: line 6 is `store(food);`
- `E0382`, line 3: the whole program is

  ```rust
  let food = take_crate(1);
  store(food);
  label(&food, "food");
  ```


### 4.2 Moves between variables

- **Docs:** `ch04-01-what-is-ownership.html#variables-and-data-interacting-with-move`
- **Commands:** `fn take_crate(bay: u32) -> Crate`, `fn scan(item: &Crate)`, `fn store(item: Crate)`. Types: `Crate`
- **Goal:** Scan the crate while `bay_a` owns it, move it to a second variable, then store it from there.
- **Must use:** let from a variable
- **Remix:** Two crates swap bays through a third variable.

```rust
let bay_a = take_crate(1);
scan(&bay_a);
let bay_b = bay_a;
store(bay_b);
```

Mistakes:

- `E0382`, line 4: line 4 is `store(bay_a);`
- `E0382`, line 4: line 4 is `scan(&bay_a);`
- `E0308`, line 4: line 3 is `let bay_b = &bay_a;`

### 4.4 Returning ownership

- **Docs:** `ch04-01-what-is-ownership.html#return-values-and-scope`
- **Commands:** `fn take_part() -> Part`, `fn scan(item: &Part)`, `fn repair(item: Part) -> Part`, `fn fit(item: Part)`. Types: `Part`
- **Goal:** The part is scanned, repaired and then fitted.
- **Must use:** fn with a result
- **Remix:** Two parts through the same function.

```rust
fn service(part: Part) -> Part {
  scan(&part);
  repair(part)
}
let part = take_part();
let part = service(part);
fit(part);
```

Mistakes:

- `E0382`, line 7: line 6 is `service(part);`
- `E0308`, line 1: line 3 is `repair(part);`
- `E0308`, line 6: line 6 is `let part = service(&part);`

### 4.5 Clone and Copy

- **Docs:** `ch04-01-what-is-ownership.html#variables-and-data-interacting-with-clone`
- **Commands:** `fn take_map() -> Map`, `fn take_battery() -> Battery`, `fn give_to_drone(item: Map)`, `fn keep(item: Map)`, `fn install(item: Battery)`, `fn show_charge(level: u32)`. Types: `Map` (can be cloned), `Battery`
- **Goal:** The drone has one map, Ferro keeps the other, and the battery is installed.
- **Must use:** clone
- **Remix:** Two drones, so two clones.

```rust
let map = take_map();
let copy = map.clone();
give_to_drone(copy);
keep(map);
let charge = 5;
let shown = charge;
show_charge(shown);
show_charge(charge);
let battery = take_battery();
install(battery);
```

Mistakes:

- `E0382`, line 3: the whole program is

  ```rust
  let map = take_map();
  give_to_drone(map);
  keep(map);
  ```

- `E0599`, line 10: line 10 becomes

  ```rust
  let spare = battery.clone();
  install(spare);
  ```

- `E0382`, line 4: line 2 is `let copy = map;`

### 4.6 Scope and drop

- **Docs:** `ch04-01-what-is-ownership.html#variable-scope`
- **Commands:** `fn take_crate(bay: u32) -> Crate`, `fn scan(item: &Crate)`, `fn close_bay()`. Types: `Crate`
- **Goal:** Every crate is scanned, and the crates are dropped in the order top, middle, base before `close_bay`.
- **Must use:** an inner block
- **Remix:** Four crates, with two in the inner block and two dropped by name.

```rust
let base = take_crate(1);
{
  let middle = take_crate(2);
  let top = take_crate(3);
  scan(&middle);
  scan(&top);
}
scan(&base);
drop(base);
close_bay();
```

Mistakes:

- `E0425`, line 8: line 8 is `scan(&top);`
- `E0382`, line 9: line 8 becomes

  ```rust
  drop(base);
  scan(&base);
  ```

- `E0382`, line 10: line 10 becomes

  ```rust
  drop(base);
  close_bay();
  ```


## Level 5: The crystal caves (typed)

Step 5.4 is written in `src/steps/drafts.ts`. Move it into the game as it is, with its three mistakes. **Its remix:** the charger is borrowed first in the starter, so the reader must wait.

### 5.1 Borrowing with &

- **Docs:** `ch04-02-references-and-borrowing.html`
- **Commands:** `fn take_tool() -> Tool`, `fn inspect(item: &Tool)`, `fn pack(item: Tool)`. Types: `Tool`
- **Goal:** Two helpers inspect the tool, and Ferro still packs it.
- **Must use:** fn with a & parameter
- **Remix:** Two tools, each shown once.

```rust
fn show(tool: &Tool) {
  inspect(tool);
}
let wrench = take_tool();
show(&wrench);
show(&wrench);
pack(wrench);
```

Mistakes:

- `E0308`, line 5: line 5 is `show(wrench);`
- `E0382`, line 6: the whole program is

  ```rust
  fn show(tool: Tool) {
    inspect(&tool);
  }
  let wrench = take_tool();
  show(wrench);
  pack(wrench);
  ```

- `E0308`, line 5: line 1 is `fn show(tool: Tool) {`

### 5.2 Borrowing with &mut

- **Docs:** `ch04-02-references-and-borrowing.html#mutable-references`
- **Commands:** `fn take_lamp() -> Lamp`, `fn charge(lamp: &mut Lamp)`, `fn read_by(lamp: &Lamp)`. Types: `Lamp`
- **Goal:** Charge the lamp 3 times, then read by it.
- **Must use:** &mut
- **Remix:** A second helper charges it twice more: 5 in all.

```rust
fn recharge(lamp: &mut Lamp, times: &mut u32) {
  charge(lamp);
  *times += 1;
}
let mut lamp = take_lamp();
let mut times = 0;
while times < 3 {
  recharge(&mut lamp, &mut times);
}
read_by(&lamp);
```

Mistakes:

- `E0596`, line 8: line 5 is `let lamp = take_lamp();`
- `E0308`, line 8: line 8 is `recharge(&lamp, &mut times);`
- `E0308`, line 2: line 1 is `fn recharge(lamp: &Lamp, times: &mut u32) {`

### 5.3 Many readers or one writer

- **Docs:** `ch04-02-references-and-borrowing.html#the-rules-of-references`
- **Commands:** `fn take_map() -> Map`, `fn read(map: &Map)`, `fn draw_route(map: &mut Map)`, `fn pack(map: Map)`. Types: `Map`
- **Goal:** Two readers read the map, the route is drawn, and the map is read once more.
- **Must use:** nothing in particular
- **Remix:** Draw first, then three readers.

```rust
let mut map = take_map();
let first = &map;
let second = &map;
read(first);
read(second);
let editor = &mut map;
draw_route(editor);
read(&map);
```

Mistakes:

- `E0502`, line 3: the whole program is

  ```rust
  let mut map = take_map();
  let first = &map;
  draw_route(&mut map);
  read(first);
  ```

- `E0499`, line 3: the whole program is

  ```rust
  let mut map = take_map();
  let first = &mut map;
  let second = &mut map;
  draw_route(first);
  draw_route(second);
  ```

- `E0505`, line 4: line 4 becomes

  ```rust
  pack(map);
  read(first);
  ```


### 5.5 Slices

- **Docs:** `ch04-03-slices.html#other-slices`
- **Commands:** `fn take_rope() -> [u32; 6]`, `fn tie(part: &[u32])`
- **Goal:** `tie` with the first 2 knots, then with the other 4.
- **Must use:** slice
- **Remix:** Three parts of 1, 2 and 3 knots.

```rust
let rope = take_rope();
let short = &rope[..2];
let long = &rope[2..];
tie(short);
tie(long);
```

Mistakes:

- `E0308`, line 4: line 4 is `tie(rope);`
- `E0277`, line 2: line 2 is `let short = rope[..2];`
- `E0502`, line 3: the whole program is

  ```rust
  let mut rope = take_rope();
  let short = &rope[..2];
  let long = &mut rope[2..];
  tie(long);
  tie(short);
  ```


### 5.6 Dangling references

- **Docs:** `ch04-02-references-and-borrowing.html#dangling-references`
- **Commands:** the three moves, `fn take_rope() -> [u32; 6]`, `fn tie(part: &[u32])`
- **Goal:** Tie on with the 4 middle knots, then walk to the beacon.
- **Must use:** fn that gives back a reference
- **Remix:** The safe part is the last 3 knots.

```rust
fn safe_part(rope: &[u32]) -> &[u32] {
  &rope[1..5]
}
let rope = take_rope();
let safe = safe_part(&rope);
tie(safe);
walk(5);
```

Mistakes:

- `E0106`, line 1: the whole program is

  ```rust
  fn safe_part() -> &[u32] {
    let rope = take_rope();
    &rope[1..5]
  }
  tie(safe_part());
  ```

- `E0515`, line 3: the whole program is

  ```rust
  fn safe_part(rope: &[u32]) -> &[u32] {
    let rope = take_rope();
    &rope[1..5]
  }
  ```

- `E0597`, line 7: the whole program is

  ```rust
  fn safe_part(rope: &[u32]) -> &[u32] {
    &rope[1..5]
  }
  let safe;
  {
    let rope = take_rope();
    safe = safe_part(&rope);
  }
  tie(safe);
  ```


## Level 6: Launch (typed)

### 6.1 Structs

- **Docs:** `ch05-01-defining-structs.html`
- **Commands:** `fn set_fuel(level: u32)`, `fn set_doors(closed: bool)`
- **Goal:** `set_fuel(90)` and `set_doors(true)`.
- **Must use:** struct
- **Remix:** A third field, `engines: u32`, with `set_engines(2)`.

```rust
struct Ship {
  fuel: u32,
  doors_closed: bool,
}
let ship = Ship { fuel: 90, doors_closed: true };
set_fuel(ship.fuel);
set_doors(ship.doors_closed);
```

Mistakes:

- `E0063`, line 5: line 5 is `let ship = Ship { fuel: 90 };`
- `E0560`, line 5: line 5 is `let ship = Ship { fuel: 90, doors_closed: true, engines: 2 };`
- `E0609`, line 6: line 6 is `set_fuel(ship.fule);`

### 6.2 Methods

- **Docs:** `ch05-03-method-syntax.html#method-syntax`
- **Commands:** `fn show_fuel(level: u32)`, `fn start_engines(fuel: u32)`
- **Goal:** `show_fuel(90)`, then `start_engines(90)`.
- **Must use:** impl
- **Remix:** Starts at 70, burns 20 with a `burn` method, then launches with 50.

```rust
struct Ship {
  fuel: u32,
}
impl Ship {
  fn level(&self) -> u32 {
    self.fuel
  }
  fn refuel(&mut self, amount: u32) {
    self.fuel += amount;
  }
  fn launch(self) {
    start_engines(self.fuel);
  }
}
let mut ship = Ship { fuel: 40 };
ship.refuel(50);
show_fuel(ship.level());
ship.launch();
```

Mistakes:

- `E0596`, line 16: line 15 is `let ship = Ship { fuel: 40 };`
- `E0599`, line 16: line 16 is `ship.refule(50);`
- `E0382`, line 19: line 18 becomes

  ```rust
  ship.launch();
  show_fuel(ship.level());
  ```


### 6.3 Vec

- **Docs:** `ch08-01-vectors.html#iterating-over-the-values-in-a-vector`
- **Commands:** `fn crew_list() -> Vec<String>`, `fn board(name: &str)`, `fn close_hatch(aboard: usize)`
- **Goal:** Ada, Bo, Chidi and Ferro board in that order, then `close_hatch(4)`.
- **Must use:** Vec
- **Remix:** Cargo instead: five crates by name.

```rust
let mut list = crew_list();
list.push(String::from("Ferro"));
for name in &list {
  board(name);
}
close_hatch(list.len());
```

Mistakes:

- `E0382`, line 6: from line 3 on, the program is

  ```rust
  for name in list {
    board(&name);
  }
  close_hatch(list.len());
  ```

- `E0596`, line 2: line 1 is `let list = crew_list();`
- `E0308`, line 2: line 2 is `list.push(7);`
- `E0507`, line 2: the whole program is

  ```rust
  let list = crew_list();
  let first = list[0];
  board(&first);
  ```


### 6.4 Option and match

- **Docs:** `ch06-02-match.html#the-optiont-match-pattern`
- **Commands:** `fn find_part(name: &str) -> Option<Part>`, `fn fit(part: Part)`, `fn use_spare()`. Types: `Part`
- **Goal:** The coil is there and is fitted. The valve is missing, so the spare is used.
- **Must use:** match
- **Remix:** The first part is missing and the second is there.

```rust
match find_part("coil") {
  Some(coil) => fit(coil),
  None => use_spare(),
}
match find_part("valve") {
  Some(valve) => fit(valve),
  None => use_spare(),
}
```

Mistakes:

- `E0004`, line 1: leave out line 3.
- `E0308`, line 2: the whole program is

  ```rust
  let coil = find_part("coil");
  fit(coil);
  ```

- `E0061`, line 2: line 2 is `Some(coil) => fit(),`

### 6.5 Lifetimes

- **Docs:** `ch10-03-lifetime-syntax.html#lifetime-annotation-syntax`
- **Commands:** `fn read_log(name: &str) -> String`, `fn broadcast(message: &str)`
- **Goal:** `broadcast` with the longer of the two logs.
- **Must use:** a lifetime
- **Remix:** The shorter of the two.

```rust
fn longer<'a>(first: &'a str, second: &'a str) -> &'a str {
  if first.len() > second.len() {
    first
  } else {
    second
  }
}
let coast = read_log("coast");
let ridge = read_log("ridge");
broadcast(longer(&coast, &ridge));
```

Mistakes:

- `E0106`, line 1: line 1 is `fn longer(first: &str, second: &str) -> &str {`
- `E0597`, line 12: the whole program is

  ```rust
  fn longer<'a>(first: &'a str, second: &'a str) -> &'a str {
    if first.len() > second.len() {
      first
    } else {
      second
    }
  }
  let coast = read_log("coast");
  let best;
  {
    let ridge = read_log("ridge");
    best = longer(&coast, &ridge);
  }
  broadcast(best);
  ```

- `E0505`, line 11: line 10 becomes

  ```rust
  let best = longer(&coast, &ridge);
  drop(ridge);
  broadcast(best);
  ```


### 6.6 The launch program

- **Docs:** `ch05-00-structs.html`
- **Commands:** `fn crew_list() -> Vec<String>`, `fn board(name: &str)`, `fn read_fuel() -> u32`, `fn add_fuel(litres: u32)`, `fn find_part(name: &str) -> Option<Part>`, `fn fit(part: Part)`, `fn use_spare()`, `fn close_hatch()`, `fn launch()`. Types: `Part`
- **Goal:** `launch` works only when everyone is aboard, fuel is 100, the coil or its spare is fitted and the hatch is closed.
- **Must use:** nothing in particular
- **Remix:** The coil is missing, and fuel starts at 35 and must be exactly 100.

```rust
let crew = crew_list();
for name in &crew {
  board(name);
}
while read_fuel() < 100 {
  add_fuel(10);
}
match find_part("coil") {
  Some(coil) => fit(coil),
  None => use_spare(),
}
close_hatch();
launch();
```

Mistakes:

- `E0004`, line 8: leave out line 10.
- `E0308`, line 5: line 5 is `while read_fuel() {`
- `E0382`, line 5: the whole program is

  ```rust
  let crew = crew_list();
  for name in crew {
    board(&name);
  }
  board(&crew[0]);
  ```


**Two more answers to 6.6 that must be accepted.** With the solution above, these are the three that M6 asks for. Both compile with no warning.

```rust
struct Tank {
  level: u32,
}
impl Tank {
  fn fill(&mut self) {
    while self.level < 100 {
      add_fuel(5);
      self.level += 5;
    }
  }
}
let mut tank = Tank { level: read_fuel() };
tank.fill();
if let Some(coil) = find_part("coil") {
  fit(coil);
} else {
  use_spare();
}
let crew = crew_list();
for i in 0..crew.len() {
  board(&crew[i]);
}
close_hatch();
launch();
```

```rust
fn board_all(crew: &Vec<String>) -> usize {
  for name in crew {
    board(name);
  }
  crew.len()
}
fn prepare(part: Option<Part>) {
  match part {
    Some(part) => fit(part),
    None => use_spare(),
  }
}
let crew = crew_list();
let aboard = board_all(&crew);
if aboard > 0 {
  add_fuel(100 - read_fuel());
  prepare(find_part("coil"));
  close_hatch();
  launch();
}
```

## Playground exercises

One for each of levels 1 to 6. The level screen shows the task, an "Open the Rust Playground" link to `https://play.rust-lang.org/?edition=2024`, and the sample answer behind a "Show one answer" button. These are full programs, so each starts from `fn main()`. Exercise 1 must explain `println!` in one line: it prints a line of text, and `{name}` puts a value in it. All six answers were built and run.

### Exercise 1

A fuel tank holds 40 litres. Ferro drives 12 km and burns 3 litres each km. Print what is left. Then print "Turn back" if fewer than 10 litres are left, or "Carry on" if not.

```rust
fn main() {
    let mut fuel = 40;
    fuel -= 12 * 3;
    println!("{fuel} litres left");
    if fuel < 10 {
        println!("Turn back");
    } else {
        println!("Carry on");
    }
}
```

Prints:

```text
4 litres left
Turn back
```

### Exercise 2

Write a function that gives the fuel for a distance: 3 litres a km, and 2 to start. Print the fuel for 1 to 5 km, one line for each.

```rust
fn fuel_needed(distance: u32) -> u32 {
    distance * 3 + 2
}

fn main() {
    for distance in 1..=5 {
        println!("{distance} km: {} litres", fuel_needed(distance));
    }
}
```

Prints:

```text
1 km: 5 litres
2 km: 8 litres
3 km: 11 litres
4 km: 14 litres
5 km: 17 litres
```

### Exercise 3

Put the beeps 3, 1, 2 and 9 in an array. Turn each into a word with match, join the words in one String, and print it.

```rust
fn main() {
    let beeps = [3, 1, 2, 9];
    let mut message = String::new();
    for i in 0..beeps.len() {
        let word = match beeps[i] {
            1 => "crew ",
            2 => "safe ",
            3 => "the ",
            _ => "? ",
        };
        message.push_str(word);
    }
    println!("{message}");
}
```

Prints:

```text
the crew safe ?
```

### Exercise 4

Write a function that takes a String label, adds " (checked)" to it and gives it back. Keep a clone of the first label, and print both.

```rust
fn check(mut label: String) -> String {
    label.push_str(" (checked)");
    label
}

fn main() {
    let label = String::from("Crate 7");
    let before = label.clone();
    let after = check(label);
    println!("{before}");
    println!("{after}");
}
```

Prints:

```text
Crate 7
Crate 7 (checked)
```

### Exercise 5

Write one function that adds up a slice of numbers, and one that adds 1 to a number through &mut. Print the sum of the first 3 of 5 numbers, and the number after two calls.

```rust
fn total(parts: &[u32]) -> u32 {
    let mut sum = 0;
    for part in parts {
        sum += *part;
    }
    sum
}

fn add_one(count: &mut u32) {
    *count += 1;
}

fn main() {
    let knots = [4, 8, 15, 16, 23];
    println!("{}", total(&knots[..3]));
    let mut count = 0;
    add_one(&mut count);
    add_one(&mut count);
    println!("{count}");
}
```

Prints:

```text
27
2
```

### Exercise 6

Make a struct for a ship, with its name and a Vec of crew names. Give it a method that adds a name, and one that gives the first name as an Option. Print the first name, or "Nobody aboard".

```rust
struct Ship {
    name: String,
    crew: Vec<String>,
}

impl Ship {
    fn board(&mut self, name: &str) {
        self.crew.push(name.to_string());
    }

    fn first(&self) -> Option<&String> {
        self.crew.first()
    }
}

fn main() {
    let mut ship = Ship { name: String::from("Wren"), crew: Vec::new() };
    ship.board("Ada");
    ship.board("Bo");
    println!("Aboard the {}:", ship.name);
    match ship.first() {
        Some(name) => println!("{name}"),
        None => println!("Nobody aboard"),
    }
}
```

Prints:

```text
Aboard the Wren:
Ada
```

## Terminal steps (levels 0 and 7)

Task 7.2 ran these on 24 December 2026, with cargo 1.100.1. Where the real tool disagreed with this list, the list was corrected. `docs/decisions/M7.md` says what was not run.

### 0 Boot Ferro (docs: `ch01-03-hello-cargo.html#building-and-running-a-cargo-project`)

1. `rustup --version`: is the installer there?
2. `rustc --version`: is the compiler there?
3. `cargo new ferro`: make a project. The reply is followed by the file tree and `src/main.rs`.
4. `cd ferro`
5. `cargo check`: look for mistakes without building.
6. `cargo build`: check, turn into machine code, link into one file.
7. `./target/debug/ferro`: run that file. Rust is not needed for this.
8. `cargo run`: build and run in one go. Ferro wakes.

Between tasks, one or two sentences each cover the PRD's four points in "What Level 0 teaches", including rust-analyzer.

### 7.1 Cargo.toml (docs: `ch14-02-publishing-to-crates-io.html#adding-metadata-to-a-new-crate`)

1. `cargo new signal-home`, then `cd signal-home`
2. Fill four gaps in `Cargo.toml`: `name`, `version = "0.1.0"`, `description` and `license`. Any name that crates.io allows, any version in three parts, any text of 10 letters or more, and `MIT` or `Apache-2.0` are accepted.
3. `cargo add rand`: add a dependency, and see its line appear in `Cargo.toml`.
4. `cargo check`: it passes, with a warning that nothing uses `rand` yet.

### 7.2 Debug and release builds (docs: `ch14-01-release-profiles.html`)

1. `cargo build`, then `./target/debug/signal-home`: too slow to broadcast.
2. `cargo build --release` (or `-r`), then `./target/release/signal-home`: fast enough.

### 7.3 Builds for each system (docs: `https://rust-lang.github.io/rustup/cross-compilation.html`)

Three robots, one for each system. For each, `rustup target add` and then `cargo build --release --target` with `x86_64-pc-windows-msvc`, `aarch64-apple-darwin` or `x86_64-unknown-linux-gnu`. Say plainly that a real build for another system also needs that system's linker, so most projects build on each system, often with GitHub Actions.

### 7.4 Ways to share (docs: `ch14-04-installing-binaries.html`)

1. `git add .`, then `git commit -qm "Ready to send"`: `cargo package` refuses files that git has not saved.
2. `cargo package`: see what would be sent.
3. `cargo publish --dry-run`: try it without sending. Say that a real `cargo publish` needs an account and cannot be undone.
4. A robot with Rust: `cargo install signal-home`
5. A robot without Rust: choose the ready-made download for its system, with `download signal-home-linux`. This is the one command that is made up, so its reply says that on a real computer you would click a link.

Ending: the robots answer, one by one. The last line is "Signal received. Going home."
