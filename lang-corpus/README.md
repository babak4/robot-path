Small Rust programs, accepted and rejected, that are not tied to steps.

Each `.json` file is a list of `{ "name", "source", "expect" }`. `source` is what a player could type,
using the commands `walk(tiles: u32)`, `turn_left()` and `turn_right()`. `expect` lists every error
rustc gives, in its order, as `{ "code", "line" }`. `code` is `null` for a syntax error. An empty
list means rustc accepts the program.

`npm run verify:rust` compares each list with the real rustc and with the game's interpreter, and
`npm test` compares it with the interpreter alone. Never change `expect` just to make a check pass.
