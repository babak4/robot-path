export declare const FEATURES: string[];
export declare function seeded(seed: number, index: number): () => number;
export declare function generate(random: () => number, features: string[]): string;
