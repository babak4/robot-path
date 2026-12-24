// The Playground exercise at the end of each of levels 1 to 6. Each answer is a full
// program. npm run verify:rust builds and runs it, and compares what it prints.

export type Exercise = {
  task: string; // what to write, in plain words
  answer: string; // one answer, shown behind a button
  prints: string; // what the answer prints, line by line
};

export const PLAYGROUND_URL = "https://play.rust-lang.org/?edition=2024";

const exercise1: Exercise = {
  task:
    "A fuel tank holds 40 litres. Ferro drives 12 km and burns 3 litres each km. " +
    'Print what is left. Then print "Turn back" if fewer than 10 litres are left, or ' +
    '"Carry on" if not. println! prints a line of text, and {fuel} puts the value of fuel in it.',
  answer: `fn main() {
    let mut fuel = 40;
    fuel -= 12 * 3;
    println!("{fuel} litres left");
    if fuel < 10 {
        println!("Turn back");
    } else {
        println!("Carry on");
    }
}`,
  prints: "4 litres left\nTurn back",
};

const exercise2: Exercise = {
  task:
    "Write a function that gives the fuel for a distance: 3 litres a km, and 2 to start. " +
    "Print the fuel for 1 to 5 km, one line for each.",
  answer: `fn fuel_needed(distance: u32) -> u32 {
    distance * 3 + 2
}

fn main() {
    for distance in 1..=5 {
        println!("{distance} km: {} litres", fuel_needed(distance));
    }
}`,
  prints: "1 km: 5 litres\n2 km: 8 litres\n3 km: 11 litres\n4 km: 14 litres\n5 km: 17 litres",
};

const exercise3: Exercise = {
  task:
    "Put the beeps 3, 1, 2 and 9 in an array. Turn each into a word with match, join the " +
    "words in one String, and print it.",
  answer: `fn main() {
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
}`,
  prints: "the crew safe ? ",
};

const exercise4: Exercise = {
  task:
    'Write a function that takes a String label, adds " (checked)" to it and gives it back. ' +
    "Keep a clone of the first label, and print both.",
  answer: `fn check(mut label: String) -> String {
    label.push_str(" (checked)");
    label
}

fn main() {
    let label = String::from("Crate 7");
    let before = label.clone();
    let after = check(label);
    println!("{before}");
    println!("{after}");
}`,
  prints: "Crate 7\nCrate 7 (checked)",
};

const exercise5: Exercise = {
  task:
    "Write one function that adds up a slice of numbers, and one that adds 1 to a number " +
    "through &mut. Print the sum of the first 3 of 5 numbers, and the number after two calls.",
  answer: `fn total(parts: &[u32]) -> u32 {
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
}`,
  prints: "27\n2",
};

const exercise6: Exercise = {
  task:
    "Make a struct for a ship, with its name and a Vec of crew names. Give it a method that " +
    'adds a name, and one that gives the first name as an Option. Print the first name, or "Nobody aboard".',
  answer: `struct Ship {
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
}`,
  prints: "Aboard the Wren:\nAda",
};

// By level, 1 to 6.
export const exercises: Exercise[] = [
  exercise1,
  exercise2,
  exercise3,
  exercise4,
  exercise5,
  exercise6,
];
